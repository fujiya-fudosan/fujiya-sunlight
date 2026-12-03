// PLATEAU CityGML → 日影計算用の軽量データ（500m区画ごとのJSON）
// 使い方: node converter/convert.mjs [出力先フォルダ]（既定: out）
// 1GB超のZIP全体はダウンロードせず、HTTPの範囲指定で建物ファイルだけを取得する。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { parseCityGml, halfMeshCode, centroid } from './parse.mjs';

const OUT = process.argv[2] || 'out';
const CKAN = 'https://www.geospatial.jp/ckan/api/3/action/package_show?id=';
const wards = JSON.parse(await readFile(new URL('./wards.json', import.meta.url), 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, opt = {}, tries = 5) {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(url, opt);
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return r;
    } catch (e) {
      if (k >= tries) throw e;
      console.warn(`再試行 ${k}: ${e.message}`);
      await sleep(3000 * k);
    }
  }
}
const range = async (url, a, b) => Buffer.from(await (await get(url, { headers: { Range: `bytes=${a}-${b}` } })).arrayBuffer());

// ZIPの中央ディレクトリを読む（ZIP64対応）
async function listZip(url) {
  const len = Number((await get(url, { method: 'HEAD' })).headers.get('content-length'));
  const tail = await range(url, Math.max(0, len - 65557), len - 1);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('ZIPの終端が見つかりません');
  let n = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
  if (cdOff === 0xffffffff || n === 0xffff) {
    const z64 = Number(tail.readBigUInt64LE(e - 20 + 8));
    const z = await range(url, z64, z64 + 55);
    n = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOff = Number(z.readBigUInt64LE(48));
  }
  const cd = await range(url, cdOff, cdOff + cdSize - 1);
  const files = [];
  for (let p = 0; p < cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
    const method = cd.readUInt16LE(p + 10);
    let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24);
    const fl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
    let off = cd.readUInt32LE(p + 42);
    const name = cd.subarray(p + 46, p + 46 + fl).toString('utf8');
    for (let q = p + 46 + fl, qe = q + el; q < qe;) {
      const id = cd.readUInt16LE(q), sz = cd.readUInt16LE(q + 2);
      if (id === 1) {
        let k = q + 4;
        if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(k)); k += 8; }
        if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(k)); k += 8; }
        if (off === 0xffffffff) { off = Number(cd.readBigUInt64LE(k)); k += 8; }
      }
      q += 4 + sz;
    }
    files.push({ name, method, csize, usize, off });
    p += 46 + fl + el + cl;
  }
  return files;
}

async function readEntry(url, f) {
  const lh = await range(url, f.off, f.off + 29);
  const start = f.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  const comp = await range(url, start, start + f.csize - 1);
  return (f.method === 8 ? inflateRawSync(comp) : comp).toString('utf8');
}

const meshes = new Map(); // 区画コード → 建物配列
const sources = [];
const started = Date.now();

for (const w of wards) {
  const pkg = (await (await get(CKAN + w.dataset)).json()).result;
  const res = pkg.resources.find((r) => /CityGML/.test(r.name) && /\.zip$/i.test(r.url));
  if (!res) throw new Error(`${w.name}: CityGMLのZIPが見つかりません`);
  const files = (await listZip(res.url)).filter((f) => /^udx\/bldg\/[^/]+_bldg_\d+_op\.gml$/.test(f.name));
  console.log(`${w.name}: 建物ファイル ${files.length} 個`);
  let count = 0;
  for (const f of files) {
    // 抜き出した文字列が元の全文（約100MB）を参照し続けないよう、JSON経由で完全に複製する
    const recs = JSON.parse(JSON.stringify(parseCityGml(await readEntry(res.url, f))));
    for (const b of recs) {
      const [x, y] = centroid(b.g[0]);
      const code = halfMeshCode(x, y);
      // 区のデータには区境の区画で隣接区の建物も含まれるため、所属は建物IDの自治体コードで判定する
      b.w = (b.i.match(/^(\d{5})-bldg-/) || [])[1] || null;
      if (!meshes.has(code)) meshes.set(code, []);
      meshes.get(code).push(b);
    }
    count += recs.length;
    console.log(`  ${f.name}: ${recs.length} 棟`);
  }
  sources.push({ code: w.code, name: w.name, year: w.year, dataset: w.dataset, title: pkg.title, url: res.url, modified: pkg.metadata_modified, buildingsInZip: count });
}

await mkdir(`${OUT}/bldg`, { recursive: true });
const index = [];
for (const [code, list] of [...meshes].sort()) {
  // 区の境界で重複した建物（同じID）は1つにまとめる
  const seen = new Set();
  const uniq = list.filter((b) => (seen.has(b.i) ? false : seen.add(b.i)));
  let minx = 180, miny = 90, maxx = -180, maxy = -90, maxTop = -Infinity;
  for (const b of uniq) {
    for (const p of b.g[0]) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
    maxTop = Math.max(maxTop, b.t - b.b, ...(b.p || []).map((x) => x.t - b.b));
  }
  await writeFile(`${OUT}/bldg/${code}.json`, JSON.stringify(uniq));
  index.push({ m: code, n: uniq.length, bbox: [minx, miny, maxx, maxy].map((v) => Math.round(v * 1e6) / 1e6), maxH: Math.round(maxTop * 10) / 10 });
}

const byCity = {};
for (const list of meshes.values()) for (const b of new Map(list.map((x) => [x.i, x])).values()) byCity[b.w] = (byCity[b.w] || 0) + 1;

const meta = {
  format: 'fujiya-sunlight-bldg/1',
  generated: new Date().toISOString(),
  crs: 'EPSG:6697（JGD2011 経度・緯度、高さは標高m）',
  fields: {
    i: '建物ID（uro:buildingID）', g: '外周 [外周リング, 穴リング...] の [経度,緯度]', b: '地盤の標高(m)', t: 'LOD1上端の標高(m)',
    h: '実測高さ(m)・未取得はnull', s: '地上階数・未取得はnull', u: '用途コード(bldg:usage)', y: '調査年', c: '作成日',
    ht: 'LOD1高さの取得方法コード', l2: 'LOD2の有無', w: '自治体コード',
    p: 'LOD2の屋根面から取り出した高さの違う部分 [{ g: 外周の[経度,緯度], t: 上端の標高(m) }]（実測高さがLOD1より大きく高い建物だけ）',
  },
  attribution: '出典：国土交通省 Project PLATEAU 3D都市モデル（G空間情報センター）を加工して作成',
  sources,
  buildingsByCity: byCity,
  meshes: index,
};
await writeFile(`${OUT}/index.json`, JSON.stringify(meta, null, 1));
console.log(`完了: ${index.length} 区画、${index.reduce((s, m) => s + m.n, 0)} 棟、${Math.round((Date.now() - started) / 1000)} 秒`);

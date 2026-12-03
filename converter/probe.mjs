// PLATEAU CityGML → 日影計算用の軽量データ（500m区画ごとのJSON）
// 使い方: node converter/convert.mjs [出力先フォルダ]（既定: out）
// 1GB超のZIP全体はダウンロードせず、HTTPの範囲指定で建物ファイルだけを取得する。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { parseCityGml } from './parse.mjs';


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

// 一時的な調査用：3区のLOD3（窓・扉を含む建物）の数を数える
const TAGS = ['bldg:lod3Solid', 'bldg:lod3MultiSurface', 'bldg:Window', 'bldg:Door', 'bldg:lod2Solid'];
for (const w of wards) {
  const pkg = (await (await get(CKAN + w.dataset)).json()).result;
  const res = pkg.resources.find((r) => /CityGML/.test(r.name) && /\.zip$/i.test(r.url));
  const all = await listZip(res.url);
  const bldgFiles = all.filter((f) => /^udx\/bldg\//.test(f.name) && /\.gml$/i.test(f.name));
  const odd = bldgFiles.filter((f) => !/^udx\/bldg\/[^/]+_bldg_\d+_op\.gml$/.test(f.name));
  console.log(`## ${w.name}: bldgのGML ${bldgFiles.length}個（通常と違う名前 ${odd.length}個 ${odd.slice(0, 5).map((f) => f.name).join(', ')}）`);
  const lod3Dirs = [...new Set(all.filter((f) => /lod3/i.test(f.name)).map((f) => f.name.split('/').slice(0, 3).join('/')))];
  console.log('  名前にlod3を含むもの', lod3Dirs.slice(0, 10));
  let nB = 0, nL2 = 0, nL3 = 0, nWin = 0, nDoor = 0; const ex = [];
  for (const f of bldgFiles) {
    const txt = await readEntry(res.url, f);
    const members = txt.split('<core:cityObjectMember>').slice(1);
    for (const s of members) {
      if (!s.includes('<bldg:Building ')) continue;
      nB++;
      if (s.includes('<bldg:lod2Solid')) nL2++;
      const l3 = s.includes('<bldg:lod3Solid') || s.includes('<bldg:lod3MultiSurface');
      if (!l3) continue;
      nL3++;
      const wn = (s.match(/<bldg:Window[\s>]/g) || []).length, dr = (s.match(/<bldg:Door[\s>]/g) || []).length;
      nWin += wn; nDoor += dr;
      const id = (s.match(/<uro:buildingID>([^<]+)</) || [])[1];
      const u = (s.match(/<bldg:usage[^>]*>([^<]+)</) || [])[1];
      const st = (s.match(/<bldg:storeysAboveGround>([^<]+)</) || [])[1];
      const pos = (s.match(/<gml:posList[^>]*>\s*([\d.]+)\s+([\d.]+)/) || []);
      if (ex.length < 60) ex.push(`${id} 用途${u} ${st}階 窓${wn} 扉${dr} ${pos[1]},${pos[2]} ${f.name.split('/').pop()}`);
    }
  }
  console.log(`  建物 ${nB} / LOD2あり ${nL2} / LOD3あり ${nL3} / 窓 ${nWin} / 扉 ${nDoor}`);
  for (const e of ex) console.log('   ', e);
}

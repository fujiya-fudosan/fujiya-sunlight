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

// 一時的な調査用：豊島区・板橋区のLOD2部分の取り出し結果を確かめる
const want = ['13116-bldg-2315', '13116-bldg-2072', '13119-bldg-992', '13119-bldg-2484', '13116-bldg-3646'];
let nP = 0, parts = [];
for (const w of wards.filter((x) => x.code !== '13117')) {
  const pkg = (await (await get(CKAN + w.dataset)).json()).result;
  const res = pkg.resources.find((r) => /CityGML/.test(r.name) && /\.zip$/i.test(r.url));
  const files = (await listZip(res.url)).filter((f) => /^udx\/bldg\/[^/]+_bldg_\d+_op\.gml$/.test(f.name));
  for (const f of files) {
    const txt = await readEntry(res.url, f);
    if (!want.some((id) => txt.includes(id)) && !/5339457[67]|5339467/.test(f.name)) continue;
    for (const id of want) {
      const k = txt.indexOf(`<uro:buildingID>${id}<`);
      if (k < 0) continue;
      const st = txt.lastIndexOf('<core:cityObjectMember>', k), en = txt.indexOf('</core:cityObjectMember>', k);
      const s = txt.slice(st, en);
      const tags = {}; for (const m of s.matchAll(/<(bldg:[A-Za-z0-9]+)[\s>]/g)) tags[m[1]] = (tags[m[1]] || 0) + 1;
      console.log('==', id, f.name, '文字数', s.length, JSON.stringify(tags));
    }
    const recs = parseCityGml(txt);
    for (const r of recs) if (r.p) {
      nP++; parts.push(r.p.length);
      if (want.includes(r.i)) {
        const hs = r.p.map((x) => +(x.t - r.b).toFixed(1)).sort((a, b) => b - a);
        console.log('部分', r.i, 'LOD1', (r.t - r.b).toFixed(1), '実測', r.h, '部分数', r.p.length, '高さ上位', hs.slice(0, 8).join(','), '下位', hs.slice(-5).join(','), 'JSON', JSON.stringify(r.p).length);
      }
    }
    console.log(f.name, '建物', recs.length, 'p付き累計', nP);
  }
}
parts.sort((a, b) => a - b);
console.log('p付き', nP, '部分数 中央値', parts[parts.length >> 1], '最大', parts.at(-1), '合計', parts.reduce((s, x) => s + x, 0));

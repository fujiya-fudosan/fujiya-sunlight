// 作業用：荒川本流のデータを探し、3区の範囲の浸水面を約5m四方の格子に直す
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { get, listZip, readEntry } from './zip.mjs';
import { halfMeshCode } from '../converter/parse.mjs';
const wards = JSON.parse(await readFile(new URL('../converter/wards.json', import.meta.url), 'utf8'));
const M = new Map(), DLA = 1 / 24000, DLO = 1 / 16000; // 500m区画の100分の1
const cell = (lo, la) => { const r = Math.floor((la + 1e-9) / DLA), c = Math.floor((lo - 100 + 1e-9) / DLO); return [r, c]; };
function put(r, c, key, z, rank) {
  const la = (r + 0.5) * DLA, lo = 100 + (c + 0.5) * DLO, code = halfMeshCode(lo, la), k = `${code}|${key}`;
  let g = M.get(k); if (!g) M.set(k, (g = { z: new Int16Array(10000).fill(-32768), r: new Uint8Array(10000) }));
  const i = (((r % 100) + 100) % 100) * 100 + (((c % 100) + 100) % 100), v = Math.round(z * 100); if (g.z[i] === -32768 || rank > g.r[i]) { g.z[i] = v; g.r[i] = rank; }
}
function parse(t, key) {
  let n = 0;
  for (const m of t.split('<wtr:WaterBody ').slice(1)) {
    const rank = Number((m.match(/<uro:rank[^>]*>(\d+)</) || [])[1] || 0);
    for (const p of m.matchAll(/<gml:posList[^>]*>([^<]+)</g)) {
      const v = p[1].trim().split(/\s+/).map(Number); if (v.length < 9) continue; n++;
      const [a1, o1, z1, a2, o2, z2, a3, o3, z3] = v, d = (a2 - a3) * (o1 - o3) + (o3 - o2) * (a1 - a3), [r0, c0] = cell(Math.min(o1, o2, o3), Math.min(a1, a2, a3)), [r9, c9] = cell(Math.max(o1, o2, o3), Math.max(a1, a2, a3));
      const [rm, cm] = cell((o1 + o2 + o3) / 3, (a1 + a2 + a3) / 3); put(rm, cm, key, (z1 + z2 + z3) / 3, rank);
      if (d && (r9 - r0) * (c9 - c0) < 4e4) for (let r = r0; r <= r9; r++) for (let c = c0; c <= c9; c++) { const la = (r + 0.5) * DLA, lo = 100 + (c + 0.5) * DLO, u = ((a2 - a3) * (lo - o3) + (o3 - o2) * (la - a3)) / d, w = ((a3 - a1) * (lo - o3) + (o1 - o3) * (la - a3)) / d; if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) put(r, c, key, u * z1 + w * z2 + (1 - u - w) * z3, rank); }
    }
  }
  return n;
}
const open = async (id) => { const p = (await (await get('https://www.geospatial.jp/ckan/api/3/action/package_show?id=' + id)).json()).result; return p.resources.filter((r) => /CityGML/i.test(r.name) && /\.(zip|7z)$/i.test(r.url)); };
const stat = {};
for (const w of wards) {
  const url = (await open(w.dataset))[0].url;
  for (const f of (await listZip(url)).filter((q) => /^udx\/fld\/.*_l2_op\.gml$/.test(q.name))) { const key = f.name.split('/')[3]; stat[key] = (stat[key] || 0) + parse(await readEntry(url, f), key); }
  console.log(w.name, 'ok');
}
for (const id of ['plateau-tokyo23ku']) {
  try {
    const rs = await open(id); console.log('##', id, rs.map((r) => r.name + ' ' + r.url).join('\n'));
    for (const r of rs) {
      if (!/\.zip$/.test(r.url) || stat.arakawa) continue; const all = await listZip(r.url), fs = all.filter((f) => /\/?fld\/.*\.gml$/.test(f.name));
      const g = {}; for (const f of fs) { const k = f.name.split('/').slice(0, -1).join('/'); g[k] = (g[k] || 0) + 1; } console.log(all.length, JSON.stringify(g));
      const ar = fs.filter((f) => /natl\/arakawa_arakawa|natl\/[^/]*arakawa/i.test(f.name) && !/irumagawa/.test(f.name) && /_l2_/.test(f.name)); console.log(ar.map((f) => f.name.split('/').pop() + ' ' + Math.round(f.usize / 1e6) + 'MB').join(' '));
      let first = true; for (const f of ar) { if (!/(533954|533955|533944|533945)\d\d_|533964|533965/.test(f.name) || M.arDone) continue; const t = await readEntry(r.url, f); if (first) { console.log(t.slice(t.indexOf('<wtr:WaterBody'), t.indexOf('<wtr:WaterBody') + 900)); first = false; } stat.arakawa = (stat.arakawa || 0) + parse(t, 'arakawa'); }
      if (stat.arakawa) M.arDone = true;
    }
  } catch (e) { console.log(id, String(e)); }
  if (stat.arakawa) break;
}
console.log(JSON.stringify(stat));
const out = {}; for (const [k, g] of M) { const [code, key] = k.split('|'); (out[code] ||= {})[key] = { z: Buffer.from(g.z.buffer).toString('base64'), r: Buffer.from(g.r.buffer).toString('base64') }; }
await mkdir('fldout', { recursive: true }); for (const [c, o] of Object.entries(out)) await writeFile(`fldout/${c}.json.gz`, gzipSync(JSON.stringify(o))); console.log('区画', Object.keys(out).length);

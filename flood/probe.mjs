import { readFile } from 'node:fs/promises';
import { get, listZip, readEntry } from './zip.mjs';
const wards = JSON.parse(await readFile(new URL('../converter/wards.json', import.meta.url), 'utf8'));
for (const w of wards) {
  const pkg = (await (await get('https://www.geospatial.jp/ckan/api/3/action/package_show?id=' + w.dataset)).json()).result;
  const url = pkg.resources.find((r) => /CityGML/.test(r.name) && /\.zip$/i.test(r.url)).url, all = await listZip(url);
  const fs = all.filter((f) => /^udx\/(fld|htd|ifld)\/.*\.gml$/.test(f.name));
  const g = {}; for (const f of fs) { const k = f.name.split('/').slice(1, -1).join('/') + ' ' + (f.name.match(/_(l\d)_/) || [])[1]; (g[k] ||= [0, 0]); g[k][0]++; g[k][1] += f.usize; }
  console.log('##', w.name); for (const [k, v] of Object.entries(g)) console.log(k, v[0] + '個', Math.round(v[1] / 1e6) + 'MB');
  console.log(fs.slice(0, 3).map((f) => f.name).join('\n'));
  if (w.code === '13117') {
    for (const k of ['natl', 'htd', 'sumidagaw']) { const f = fs.filter((q) => q.name.includes(k)).sort((a, b) => a.csize - b.csize)[0]; if (!f) continue; const t = await readEntry(url, f); console.log('----', f.name, f.usize); console.log(t.slice(0, 2600)); const i = t.indexOf('RiskAttribute'); console.log('....', t.slice(Math.max(0, i - 400), i + 1500)); }
    for (const c of all.filter((q) => /codelists\/.*(River|Flood|flood|Tsunami|HighTide|hightide|waterlevel|WaterLevel)/.test(q.name))) { const t = await readEntry(url, c); console.log('==', c.name); console.log([...t.matchAll(/<gml:description>([^<]*)<[\s\S]*?<gml:name>([^<]*)</g)].map((m) => m[2] + ':' + m[1]).filter((x) => /river/i.test(c.name) === false || /荒川|入間|石神井|神田|隅田/.test(x)).join(' / ').slice(0, 1500)); }
  }
}

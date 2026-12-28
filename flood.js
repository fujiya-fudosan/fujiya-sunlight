// 浸水を見る：川があふれたときの水面を、3D表示に重ねる（当社用だけ）。
// 元の値：PLATEAU 災害リスク（浸水）モデルの水面の標高を、約5m四方の格子に直したもの（fld/区画コード.json。cm、−32768＝浸水の想定なし）
// この機能をやめるときは、このファイルと「flood」「浸水」の付く行（app.js・features.js・view3d.js・style.css）を消す。
const DLA = 1 / 24000, DLO = 1 / 16000; // 格子の大きさ（500m区画の100分の1）
export const FN = 132, FS = 5; // 3Dに渡す水面：対象地点を中心に 5m×132（660m四方）
export const RIVERS = [ // keys：先に書いたものを優先する
  { id: 'shaku', name: '石神井川', keys: ['arakawa_shakujiigawa-shirakogawa-2', 'shakujiigawa-shirakogawa-ryuiki'] },
  { id: 'ara', name: '荒川', keys: ['arakawa'] },
  { id: 'shin', name: '新河岸川・隅田川', keys: ['arakawa_sumidagawa-shingashigawa-2', 'sumidagaw-shingashigawa-ryuiki'] },
  { id: 'kanda', name: '神田川', keys: ['arakawa_kandagawa-zenpukujigawa-etc-2', 'kandagawa-ryuiki'] },
  { id: 'iruma', name: '入間川', keys: ['arakawa_irumagawa'] },
];
const RANK = ['', '0.5m未満', '0.5m以上3m未満', '3m以上5m未満', '5m以上10m未満', '10m以上20m未満', '20m以上'];
const BAND = [[0, 99], [0, 0.5], [0.5, 3], [3, 5], [5, 10], [10, 20], [20, 99]];
/** 深さ＝水面の標高−地面の標高。崖ぎわなどで公表の区分から0.3mより外れるときは、区分の端に合わせる（fix：合わせた） */
export function floodDepth(z, g0, rank) { const e = z - g0, [lo, hi] = BAND[rank] || BAND[0]; if (e > hi + 0.3) return { d: hi, fix: true }; if (e < lo - 0.3) return { d: Math.max(0.1, lo), fix: true }; return { d: Math.max(0.1, e), fix: false }; }
export function meshCode(lng, lat) { // 2分の1地域メッシュ（converter/parse.mjs と同じ）
  const y = lat * 1.5, x = lng - 100, p = Math.floor(y), u = Math.floor(x), y2 = (y - p) * 8, x2 = (x - u) * 8, q = Math.floor(y2), v = Math.floor(x2), y3 = (y2 - q) * 10, x3 = (x2 - v) * 10, r = Math.floor(y3), w = Math.floor(x3);
  return `${p}${u}${q}${v}${r}${w}${1 + (x3 - w >= 0.5 ? 1 : 0) + 2 * (y3 - r >= 0.5 ? 1 : 0)}`;
}
const dec = (s) => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const words = (d, f1, f2, H) => (d < 0.03 ? '水は来ていません' : d < f1 - 0.1 ? '1階の床より下' : d < f1 + 0.1 ? '1階の床と同じくらい' : d < Math.min(f2, f1 + 2.6) ? `1階の床から${(d - f1).toFixed(1)}m上（床上浸水）` : d < f2 ? '1階の天井の近く' : d < H ? `2階の床から${(d - f2).toFixed(1)}m上` : '屋根より上');

export function initFlood({ S, map, V, F, $, el, toast, openSheet }) {
  const files = new Map(); let on = false, river = null, p = 1, raf = 0, info = null, seq = 0;
  const load = async (c) => { if (!files.has(c)) files.set(c, fetch(`./fld/${c}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!j) return null; const o = {}; for (const [k, v] of Object.entries(j)) { const z = dec(v.z); o[k] = { z: new Int16Array(z.buffer), r: dec(v.r) }; } return o; }).catch(() => { files.delete(c); return null; })); return files.get(c); };
  const got = new Map();
  function at(lng, lat, keys) { // その地点の水面の標高（m）と深さの区分。想定がなければ null
    const f = got.get(meshCode(lng, lat)); if (!f) return null;
    const i = (Math.floor((lat + 1e-9) / DLA) % 100) * 100 + (Math.floor((lng - 100 + 1e-9) / DLO) % 100);
    for (const k of keys) if (f[k] && f[k].z[i] !== -32768) return { z: f[k].z[i] / 100, r: f[k].r[i], k };
    return null;
  }
  const plan = () => S.buildings.find((b) => b.kind === 'plan' && !b.deleted) || S.targetBldg;
  const box = el('div', 'flood-box'), btn = el('button', 'flood-btn', '浸水を見る'), body = el('div', 'flood-body'), chips = el('div', 'flood-row'), read = el('div', 'flood-read'), sl = el('input'), play = el('button', 'mini', '▶ 水が上がる'), eye = el('button', 'mini', '道に立った目線で見る'), note = el('p', 'hint', '想定できる最大の大雨のときの目安です（高潮・内水専用の想定は含みません）。出典：国土交通省 PLATEAU を加工');
  btn.type = play.type = eye.type = 'button'; btn.setAttribute('aria-pressed', 'false'); Object.assign(sl, { type: 'range', min: '0', max: '1', step: '0.01', value: '1' }); sl.setAttribute('aria-label', '水の高さ');
  { const r = el('div', 'flood-row'); r.append(play, sl, eye); body.append(chips, read, r, note); } body.hidden = true; box.append(btn, body); $('mapWrap').append(box);
  const show = () => { $('navFlood').hidden = box.hidden = !S.view3d || S.viewOnly || !S.target; };
  function paint() {
    if (!info) { read.textContent = river ? `${river.name}：この地点は、この想定では浸水の区域外です（安全を保証するものではありません）` : 'この地点は、川の浸水の想定では区域外です（安全を保証するものではありません）'; V.setFlood?.(river && on ? grid() : null); return; }
    const d = Math.max(0, info.d * p), b = plan(), f1 = b?.kind === 'plan' ? F.floorAt(b, 0) : 0.45, f2 = b?.kind === 'plan' ? F.floorAt(b, 1) : 3.15, H = b ? b.top - b.base : 6;
    read.replaceChildren(el('span', null, '水の深さ 約'), el('b', null, d.toFixed(1)), el('span', null, 'm　'), el('strong', null, words(d, f1, f2, H)), el('small', null, `${river.name}の想定 ${info.d.toFixed(1)}m（公表の区分 ${RANK[info.r] || ''}）・地面から道に立つ人の目まで1.5m${info.fix ? '。まわりに高低差があるため、公表の区分に合わせています' : ''}`));
    sl.value = String(p); V.setFloodLevel?.((1 - p) * info.d);
  }
  let gk = '', ga = null;
  function grid() { // 対象地点の地面からの水面の高さ（想定なしは −999）
    const k = `${river.id}|${S.target.lat}|${S.target.lng}|${S.groundZ}|${info?.d}`; if (k === gk) return ga; gk = k;
    const a = new Float32Array(FN * FN), g0 = (S.groundZ ?? 0) - (info ? info.d - info.e : 0); // 区分に合わせたときは、水面もその分だけ動かす
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) { const [lng, lat] = S.proj.toLL((i + 0.5 - FN / 2) * FS, (j + 0.5 - FN / 2) * FS), w = at(lng, lat, river.keys); a[j * FN + i] = w ? w.z - g0 : -999; }
    const b = plan(), e = b && F.streetSpot(b); return (ga = { a, pole: e ? e.pole : null });
  }
  function pick(r) {
    river = r; const g0 = S.groundZ ?? 0, b = plan(), c = b ? S.proj.toLL(b.cx, b.cy) : [S.target.lng, S.target.lat], w = r && at(c[0], c[1], r.keys);
    info = w ? { ...floodDepth(w.z, g0, w.r), r: w.r, e: w.z - g0 } : null; p = 1;
    for (const x of chips.children) x.setAttribute('aria-pressed', String(x._r === r)); if (r) V.setFlood?.(grid()); else V.setFlood?.(null); paint();
  }
  async function start() {
    const q = ++seq, t = S.target, cs = new Set(); for (const dx of [-330, 0, 330]) for (const dy of [-330, 0, 330]) cs.add(meshCode(...S.proj.toLL(dx, dy)));
    read.textContent = '浸水データを読み込み中…'; chips.replaceChildren();
    for (const c of cs) { const f = await load(c); if (f) got.set(c, f); } if (q !== seq || !on || t !== S.target) return;
    const g0 = S.groundZ ?? 0, b = plan(), c = b ? S.proj.toLL(b.cx, b.cy) : [t.lng, t.lat], have = RIVERS.map((r) => ({ r, w: at(c[0], c[1], r.keys) })).filter((x) => x.w);
    for (const { r, w } of have) { const x = el('button', 'mini', `${r.name} ${floodDepth(w.z, g0, w.r).d.toFixed(1)}m`); x.type = 'button'; x._r = r; x.addEventListener('click', () => pick(r)); chips.append(x); }
    pick(have[0]?.r || null);
  }
  function set(v) { on = v; for (const b of [btn, $('navFlood')]) b.setAttribute('aria-pressed', String(v)); if (v && matchMedia('(max-width: 899px)').matches) openSheet?.(false); /* スマホ：下のパネルを下げて地図を見せる */ btn.textContent = v ? '浸水を消す' : '浸水を見る'; body.hidden = !v; cancelAnimationFrame(raf); if (v) start(); else V.setFlood?.(null); }
  btn.addEventListener('click', () => set(!on)); $('navFlood').addEventListener('click', () => set(!on)); // 操作パネルの見出しの「浸水」も同じ
  sl.addEventListener('input', () => { cancelAnimationFrame(raf); p = Number(sl.value); if (info) paint(); });
  play.addEventListener('click', () => { if (!info) return; cancelAnimationFrame(raf); let t0 = 0; const T = Math.max(2500, info.d * 1300); const f = (t) => { t0 ||= t; p = Math.min(1, (t - t0) / T); paint(); if (p < 1 && on) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); });
  eye.addEventListener('click', () => { const b = plan(); if (!b || !F.lookStreet(b)) toast('家の前に立てる場所が見つかりませんでした'); });
  let last = null; const sync = () => { show(); const k = S.target ? `${S.target.lat},${S.target.lng},${S.groundZ},${plan()?.id}` : ''; if (k !== last) { last = k; gk = ''; if (on) start(); } if (on && box.hidden) set(false); }; show();
  return { sync, set, pick: (id) => pick(RIVERS.find((r) => r.id === id)), level: (v) => { p = v; paint(); } };
}

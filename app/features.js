// 第3段階の機能：検討プラン、新築建物の配置、窓の日照時間、累積日影図、画像保存
import { sunPosition, jstDate, fmtTime, seasonalPoints, sunTimes, glassAngle, GLASS_DIFFUSE } from './sun.js?v=606';
import { BRI_PEOPLE, BRI_COOK_VAPOR, BRI_APP, BRI_LIGHT, briRow, briRooms, briHouseGain, psnS, psnL, PSN_TOTAL, DEAD, sameDoor, MDOOR_MIN, MDOOR_MAX, ROOM_NAMES, TATAMI, AC_SIZES, SCHED_DEF, STD_AC, isHol, U_PART, U_DOOR, U_FLOOR, roomKind, isLiving, nameFromLabel, detectRooms, moveAcKeys, roomAtPoint, okFan, fanRuns, fanG, FAN_DEF, stairRings, fitDoors, roomEdges, acSpot, acFor, opOn as rmOpOn, doorClosed, doorAutoText, simulateRooms, AC_K, typicalDay, MM_ERA, mmEra, MM_WIN, MM_ADJ, mmAdj0, mmPeople, mmSurf, mmLoss, mmYear, mmPlanRooms, mmExtLen, mmNbr, MM_HUM, MM_VAP } from './rooms.js?v=606';
import { A3_UNIT, WALL_MAT, ROOF_MAT, LOAN_CAT, NEW_UNIT, woodRate, computeMoney, buildA3Html, a3FileName, a3Place } from './a3report.js?v=606';
import { planeZ, roofFacets, clipLinear, snapWall, readOutline, readOpenings, readPartitions, snapMasu, masuArea, editRing, fitScale, parsePlan, planToXY, alignUp, roadBearing, roadWidth, pinCenter, pinPlace, boxOnWall, lineOnWall, wallAt, planArea, buildingShadow, slopePlanes, slopeLayers, capLevel, northWalls, roofZ, splitByConvex, isSunlit, pointInShadow, sunBlocker, partsBox, dayTimeline, pointInRing, placeWindow, facingWall, walkWall, sunPatch, clearRate, SUNSHINE_W, ringDistance, windowSunlit, rectRing, wallList, azDiff, wallRun, recessRing, recessPartitions, splitStrip, minRect, fitSite, attachPieces, roofPlanes, gableAsym, annexRect, shedFromWalls, depthFromWalls, shedPieces } from './shadow.js?v=606';

const SCEN_KEY = 'fujiya-sunlight-scenarios-v1';
const WIN_KEY = 'fujiya-sunlight-windows-v1';
const EXTRA_KEY = 'fujiya-sunlight-added-v1'; // 地図にない既存建物（現況に追加）
const TRASH_KEY = 'fujiya-sunlight-trash-v1'; // 削除した建物（あとで戻せるように残す）
const ATT_KEY = 'fujiya-sunlight-attach-v1'; // バルコニー・庇（建物ごと）
const DIRS = [['北', 0], ['北東', 45], ['東', 90], ['南東', 135], ['南', 180], ['南西', 225], ['西', 270], ['北西', 315]];
const dirName = (az) => DIRS.reduce((b, d) => (azDiff(az, d[1]) < azDiff(az, b[1]) ? d : b))[0];
const hm = (m) => `${Math.floor(Math.round(m) / 60)}時間${Math.round(m) % 60}分`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
let saveHook = null; // 保存のたびに「1つ戻す」の履歴を取る
const save = (k, v) => { if (document.body.classList.contains('viewer')) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境 */ } saveHook?.(); };
/** app.js 側で保存したとき（建物の修正）に呼ぶ */
export const noteSaved = () => saveHook?.();
const uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- 「1つ戻す」「やり直す」：保存データを小さな単位に分けて、変わった所だけを覚える ----------
// 単位のキーは「種類\n持ち主（検討プランなど）\n建物や項目」。検討プランごとに戻せるように、ほかのプランの単位には触らない
const UK = '\n', jstr = (v) => JSON.stringify(v);
/** 保存データ → Map（単位のキー → JSON文字列）。中身が空の一覧は数えない */
export function undoUnits(st) {
  const m = new Map(), put = (k, v) => { if (v !== undefined) m.set(k.join(UK), jstr(v)); };
  for (const [id, v] of Object.entries(st.edits || {})) put(['edits', '', id], v);
  for (const sc of st.scenarios || []) for (const [f, v] of Object.entries(sc)) if (f !== 'id') put(['scen', sc.id, f], v);
  for (const [kind, o] of [['win', st.windows], ['att', st.attach]]) for (const [s, map] of [...Object.entries(o?.scopes || {}), ['_legacy', o?.legacy || {}]]) for (const [id, l] of Object.entries(map || {})) if (Array.isArray(l) && l.length) put([kind, s, id], l);
  for (const [s, l] of Object.entries(st.nbr || {})) if (l?.length) put(['nbr', s, ''], l);
  for (const a of st.extra || []) put(['extra', '', a.id], a);
  for (const t of st.trash || []) put(['trash', '', t.id], t);
  for (const [id, v] of Object.entries(st.load || {})) put(['load', '', id], v);
  for (const [k, v] of Object.entries(st.a3 || {})) put(['a3', k.split('|')[1] || '', k], v);
  return m;
}
const LOAD_MARK = new Set(['specV', 'copV', 'priceV', 'opV', 'housanV', 'roofV', 'extraV', 'renewV', 'presetV', 'pg', 'cvalSet']); // 画面に出ない目印
/** 見比べるための形：窓の「計算済み」の印と、冷暖房の設定の目印は数えない */
export const undoBare = (k, j) => (j === undefined ? undefined : k.startsWith('win' + UK) ? jstr(JSON.parse(j).map(({ heat, ...w }) => w)) : k.startsWith('load' + UK) ? jstr(Object.fromEntries(Object.entries(JSON.parse(j)).filter(([f]) => !LOAD_MARK.has(f)).sort(([p], [q]) => (p < q ? -1 : 1)))) : j);
/** 2つの状態の違い → Map（キー → { b：前, a：後 }） */
export function undoDiff(A, B) {
  const d = new Map();
  for (const [k, b] of A) { const a = B.get(k); if (a !== b && undoBare(k, a) !== undoBare(k, b)) d.set(k, { b, a }); }
  for (const [k, a] of B) if (!A.has(k)) d.set(k, { b: undefined, a });
  return d;
}
const A3_LAB = { customer: 'お客様名', staff: '担当', landP: '土地の価格|万円', landF: '土地の諸費用|万円', bldP: '建物の価格|万円', bldF: '建物の諸費用|万円', propP: '物件価格|万円', propF: '諸費用|万円', built: '建築年月', age0: '購入時の築年数|年', lastPaint: '前回の外壁の修繕|年', lastRoof: '前回の屋根の修繕|年', lastWater: '前回の給湯器の交換|年', lastWet: '前回の水回りの交換|年', kind: '物件の種類', water: '給湯器', down: '自己資金|万円', loanAmt: '借入額|万円', rate: '住宅ローンの金利|%', years: '返済期間|年', loanCat: '住宅ローン減税の区分', kosodate: '子育て世帯・若者夫婦世帯', propName: '資料に出す物件名', landArea: '土地の面積|㎡', rosenka: '固定資産税路線価|円/㎡', landVal: '土地の評価額|万円', bldVal: '建物の評価額|万円', struct: '構造（保険）', seismic: '耐震', chouki: '長期優良住宅', taika: '準耐火建築物', after1981: '1981年6月以降の新築', shindan: '耐震診断・適合証明書', fireAmt: '火災保険の保険金額', fire: '火災保険料', wallMat: '外壁材', roofMat: '屋根材', renewMethod: '更新の工法', rRenewAge: '屋根の更新 築|年', wRenewAge: '外壁の更新 築|年', toiletN: 'トイレの台数|台', rebuildAge: '建て替えの目安 築|年', road: '道路使用許可', men: 'ガードマン|人', roofScaf: '屋根足場', hiSeal: '高耐久シーリング', housan: 'ホウ酸処理' };
const nameMap = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.name || v]));
const A3_VAL = { kind: { custom: '注文住宅', tateuri: '建売', used: '中古' }, water: { gas: 'ガス給湯器', eco: 'エコキュート' }, loanCat: LOAN_CAT, struct: { ro: '木造', i: '準耐火・鉄骨など' }, seismic: { '': 'なし', g1: '等級1', g2: '等級2', g3: '等級3', menshin: '免震' }, renewMethod: { cover: 'カバー工法', replace: '張り替え・葺き替え' }, wallMat: nameMap(WALL_MAT), roofMat: nameMap(ROOF_MAT) };
const A3_DEF0 = { customer: '', staff: '山本 亮', kind: 'custom', landP: 0, landF: 0, bldP: 0, bldF: 0, propP: 0, propF: 0, age0: 0, lastPaint: 0, lastWater: 0, water: 'gas', struct: 'ro', seismic: '', after1981: true, shindan: false, fireAmt: 0, road: false, men: 0, roofScaf: false, wallMat: 'siding', roofMat: 'slate', lastRoof: 0, down: 0, loanAmt: 0, rate: 1.5, years: 35, loanCat: 'sho', kosodate: false, renewMethod: 'cover', wRenewAge: 30, rRenewAge: 30, chouki: false, taika: false, built: '', landArea: 0, rosenka: 0, propName: '', rebuildAge: 50, toiletN: 1, lastWet: 0 };
const GRADE_NAME = { g3: '等級4未満', g4: '等級4', g5: '等級5', g6: '等級6' }, PRE_NAME = { tateuri: '建売仕様', asset: '高性能仕様', '': '指定なし' };
const LOAD_LAB = { ins: '断熱の位置', n: '住む人数|人', ach: '換気回数|回/h', vent: '換気の種類', hx: '熱交換の効率|%', hxT: '熱交換の種類', rhH: '冬の湿度|%', rhC: '夏の湿度|%', winAOv: '窓の面積|㎡', copH: '暖房のCOP', copC: '冷房のCOP', price: '電気代の単価|円/kWh', cap: '熱容量の設定', capV: '熱容量', tUp: '冷房を始める室温|℃', cval: 'C値', uW: '外壁のU値', uC: '天井のU値', uR: '屋根のU値', uF: '床のU値', tbV: '熱橋の割増' };
const LOAD_VAL = { ins: { ceil: '天井断熱', roof: '屋根断熱' }, vent: { 1: '第一種', 3: '第三種' }, hxT: { 0: '顕熱交換', 1: '全熱交換' }, cap: { std: '標準', mass: '蓄熱あり', '': '手入力' } };
const LOAD_DEF0 = { ins: 'ceil', n: 4, ach: 0.5, vent: 3, hx: 0, hxT: 1, rhH: 40, rhC: 60, winAOv: null, copH: 4, copC: 4, price: 32, cap: 'std', capV: 90, tUp: 25 };
/**
 * 1回分の変更を、文の一覧にする（はじめがいちばん大事な内容）。units：undoDiff の形、plan：いまの検討プランのID
 * ctx：{ bname(建物ID)→建物の呼び名（1棟だけなら空）, win(窓, 建物ID)→窓の名前, wtype(種類)→名前, gl(ガラス)→名前, floor(部材, 建物ID)→階, a3base(キー)→前の値, toXY([経度,緯度]) }
 */
export function undoText(units, plan, ctx = {}) {
  const out = [], tail = [], P = (j) => (j === undefined ? undefined : JSON.parse(j)), eq = (a, b) => jstr(a) === jstr(b);
  const num = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v === undefined || v === null || v === '' ? 'なし' : String(v)), M = (v) => (Number.isFinite(v) ? `${v.toFixed(2)}m` : 'なし');
  const arrow = (l, a, b) => `${l} ${a}→${b}`, q = (s) => `「${s}」`, of = (n) => (n ? `${n}の` : '');
  const xy = ctx.toXY || ((p) => p), cen = (r) => { const s = r.map(xy); return [s.reduce((t, p) => t + p[0], 0) / s.length, s.reduce((t, p) => t + p[1], 0) / s.length]; };
  const area = (r) => { const s = r.map(xy); let t = 0; s.forEach((p, i) => { const n = s[(i + 1) % s.length]; t += p[0] * n[1] - n[0] * p[1]; }); return Math.abs(t) / 2; };
  /** 形の違い：同じ形のまま動いたなら { mv：移動 m, deg：回転（右回りが正）}、形が変わったなら null */
  const rigid = (r0, r1) => {
    if (!r0 || !r1 || r0.length !== r1.length) return null; const a = r0.map(xy), b = r1.map(xy), n = a.length, e = (s, i) => [s[(i + 1) % n][0] - s[i][0], s[(i + 1) % n][1] - s[i][1]];
    let k = 0, best = 0, deg = 0; for (let i = 0; i < n; i++) { const p = Math.hypot(...e(a, i)); if (Math.abs(p - Math.hypot(...e(b, i))) > 0.02) return null; if (p > best) { best = p; k = i; } }
    const [p, s] = [e(a, k), e(b, k)]; deg = ((Math.atan2(p[1], p[0]) - Math.atan2(s[1], s[0])) * 180) / Math.PI; deg = ((deg + 540) % 360) - 180;
    const c0 = cen(r0), c1 = cen(r1), t = (deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t);
    for (let i = 0; i < n; i++) { const x = a[i][0] - c0[0], y = a[i][1] - c0[1]; if (Math.hypot(c1[0] + x * cs + y * sn - b[i][0], c1[1] - x * sn + y * cs - b[i][1]) > 0.05) return null; }
    return { mv: Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), deg };
  };
  const rigidTxt = (g) => [g.mv >= 0.005 ? `${g.mv.toFixed(2)}m移動` : '', Math.abs(g.deg) >= 0.05 ? `${g.deg > 0 ? '右' : '左'}へ${Math.abs(g.deg).toFixed(1)}°回転` : ''].filter(Boolean).join('・') || '少し移動';
  const roofN = (s) => ({ gable: '切妻', shed: '片流れ', hip: '寄棟', flat: '陸屋根' }[s?.roof?.type] || 'なし');
  const slopeTxt = (a, b, o) => {
    const r = [];
    if (!eq(a?.roof, b?.roof)) {
      if (roofN(a) !== roofN(b)) r.push(arrow(`${o}屋根の形`, roofN(a), roofN(b)));
      else { const A = a.roof, B = b.roof, n0 = r.length; for (const [f, l] of [['eave', '軒の高さ'], ['ridge', '棟の高さ']]) if (A[f] !== B[f]) r.push(arrow(`${o}屋根の${l}`, M(A[f]), M(B[f]))); if (Number.isFinite(B.sun) && A.sun !== B.sun) r.push(arrow(`${o}屋根の勾配`, `${num(A.sun)}寸`, `${num(B.sun)}寸`)); if (r.length === n0) r.push(`${o}屋根の向き・位置の変更`); }
    }
    const no = (s) => (s && typeof s === 'object' ? { ...s, roof: 0 } : s ?? null), on = (s) => !!s && [1, 2, 3].includes(s.kind);
    if (!eq(no(a), no(b)) && (on(a) || on(b) || a === 0 || b === 0)) r.push(on(a) === on(b) ? `${o}斜線の設定の変更` : `${o}斜線を${on(b) ? 'あり' : 'なし'}に変更`);
    return r;
  };
  /** 一覧（間仕切り・ドアなど）の増減 */
  const count = (l, a, b, unit, o, moved) => { a = a || []; b = b || []; if (eq(a, b)) return null; const d = b.length - a.length; return d > 0 ? `${o}${l}を${d}${unit}追加` : d < 0 ? `${o}${l}を${-d}${unit}削除` : moved ? null : `${o}${l}の変更`; };
  const bldg = (a, b, o) => { // 計画建物・地図にない建物の中の違い
    const r = [], add = (t) => t && r.push(t);
    if (a.name !== b.name) add(`建物の名前 ${q(a.name)}→${q(b.name)}`);
    const R = (x) => (x.levels?.length ? x.levels.map((l) => l.ring) : [x.ring]), ra = R(a), rb = R(b); let mv = null;
    if (ra.length !== rb.length) add(arrow(`${o}階ごとの形`, a.levels ? `${ra.length}階分` : 'なし', b.levels ? `${rb.length}階分` : 'なし'));
    else if (!eq(ra, rb)) {
      const g = ra.map((x, i) => rigid(x, rb[i]));
      if (g.every((x, i) => x && Math.abs(x.mv - g[0].mv) < 0.5 && Math.abs(x.deg - g[0].deg) < 0.1)) { mv = g[0]; add(`${o || '建物'.concat('の')}`.replace(/の$/, 'を') + rigidTxt(mv)); }
      else ra.forEach((x, i) => { if (!eq(x, rb[i])) add(arrow(`${o}${ra.length > 1 ? `${i + 1}階の` : ''}外形の変更（面積`, `${area(x).toFixed(1)}㎡`, `${area(rb[i]).toFixed(1)}㎡）`)); });
    }
    if (a.levels && b.levels && ra.length === rb.length) a.levels.forEach((l, i) => { if (Math.abs(l.h - b.levels[i].h) > 1e-4) add(arrow(`${o}${i + 1}階の高さ`, M(l.h), M(b.levels[i].h))); });
    else if (ra.length === rb.length && Math.abs((a.H ?? 0) - (b.H ?? 0)) > 1e-4) add(arrow(`${o}高さ`, M(a.H), M(b.H)));
    if (a.fl1 !== b.fl1 && (a.fl1 !== undefined || !r.length)) add(arrow(`${o}1階の床の高さ`, M(a.fl1), M(b.fl1)));
    if (!mv || roofN(a.slope) !== roofN(b.slope)) r.push(...slopeTxt(a.slope, b.slope, o));
    for (const [f, l, u] of [['parts', '間仕切り', '本'], ['mdoors', '室内ドア', 'か所'], ['voids', '吹き抜け', 'か所'], ['deads', 'デッドスペース', 'か所'], ['garages', 'ガレージ', 'か所'], ['cuts', '一部の高さ', 'か所']]) add(count(l, a[f], b[f], u, o, mv));
    if (!mv && !eq(a.doors, b.doors) && eq(a.mdoors, b.mdoors) && eq(a.parts, b.parts)) add(`${o}室内ドアの設定の変更`);
    if (!mv && !eq(a.rooms, b.rooms)) { const A = (a.rooms || []).map((x) => x.name), B = (b.rooms || []).map((x) => x.name), out1 = A.slice(), in1 = []; for (const n of B) { const i = out1.indexOf(n); if (i >= 0) out1.splice(i, 1); else in1.push(n); } add(in1.length === 1 && out1.length === 1 ? `部屋名 ${q(out1[0])}→${q(in1[0])}` : in1.length && !out1.length ? `部屋名${q(in1.slice(0, 2).join('・'))}を追加` : out1.length && !in1.length ? `部屋名${q(out1.slice(0, 2).join('・'))}を削除` : `${o}部屋名の変更`); }
    if (a.demolish !== b.demolish) add(`${o}敷地の既存建物を${b.demolish ? '取り壊す' : '残す'}設定に変更`);
    if (!r.length) add(a.base !== b.base ? `${o}地盤の高さの変更` : `${o || '建物の'}設定の変更`);
    return r;
  };
  const existing = (a, b, o) => { // PLATEAUの建物の修正
    a = a || {}; b = b || {}; const r = [];
    if (!!a.deleted !== !!b.deleted) r.push(b.deleted ? `${o}を取り壊し（除外）` : `${o}の取り壊し（除外）を取り消し`);
    if (a.H !== b.H) r.push(arrow(`${o}の高さ`, a.H === undefined ? '元の高さ' : M(a.H), b.H === undefined ? '元の高さ' : M(b.H)));
    if (!eq(a.ring, b.ring)) { const g = rigid(a.ring, b.ring); r.push(!b.ring ? `${o}の形を元に戻す` : g ? `${o}を${rigidTxt(g)}` : `${o}の形・位置の変更`); }
    if (!eq(a.cuts, b.cuts)) r.push(`${o}の一部の高さの変更`);
    r.push(...slopeTxt(a.slope, b.slope, `${o}の`));
    return r.length ? r : [`${o}の修正`];
  };
  const byId = (a, b) => { const A = new Map((a || []).map((x) => [x.id, x])), B = new Map((b || []).map((x) => [x.id, x])); return { add: [...B.values()].filter((x) => !A.has(x.id)), del: [...A.values()].filter((x) => !B.has(x.id)), chg: [...B.values()].filter((x) => A.has(x.id) && !eq(A.get(x.id), x)).map((x) => [A.get(x.id), x]) }; };
  /** 名前つきの部品の一覧：追加・削除・項目ごとの変更。4つ以上の変更は「◯か所の位置など」にまとめる */
  const items = (d, word, name, fields) => {
    const r = [], many = (l, t) => { if (l.length > 3) r.push(`${word}${l.length}か所を${t}`); else for (const x of l) r.push(`${name(x)}を${t}`); };
    many(d.add, '追加'); many(d.del, '削除');
    if (d.chg.length > 3) { const ks = [...new Set(d.chg.flatMap(([a, b]) => fields(a, b).map((f) => f[0])))]; r.push(`${word}${d.chg.length}か所の${ks.slice(0, 2).join('・')}${ks.length > 2 ? 'など' : ''}の変更`); }
    else for (const [a, b] of d.chg) { const f = fields(a, b); r.push(`${name(b)}の${f.slice(0, 3).map(([l, x, y]) => (x === undefined ? `${l}の変更` : arrow(l, x, y))).join('、')}${f.length > 3 ? ' ほか' : ''}`); }
    return r;
  };
  const other = (a, b, known) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => !known.includes(k) && !eq(a[k], b[k]));
  const winF = (a, b) => {
    const f = [], kn = ['id', 'name', 't', 'ww', 'wh', 'h', 'pos', 'edge', 'az', 'gar', 'uv', 'gl', 'eta', 'flv', 'heat'];
    if (a.name !== b.name) f.push(['名前', q(a.name), q(b.name)]); if (a.t !== b.t) f.push(['種類', ctx.wtype?.(a.t) || '—', ctx.wtype?.(b.t) || '—']);
    if (a.ww !== b.ww) f.push(['幅', M(a.ww), M(b.ww)]); if (a.wh !== b.wh) f.push(['高さ', M(a.wh), M(b.wh)]);
    if (a.edge !== b.edge && a.edge != null && b.edge != null || !eq(a.gar, b.gar)) f.push(['付ける壁']); else if (a.pos !== b.pos || a.az !== b.az) f.push(['左右の位置']);
    if (Math.abs(a.h - b.h) > 1e-3 && a.wh === b.wh) f.push(['取り付け高さ（中心）', M(a.h), M(b.h)]);
    if (a.uv !== b.uv) f.push(['U値', a.uv ? num(a.uv) : 'プランの値', b.uv ? num(b.uv) : 'プランの値']); if (a.gl !== b.gl || a.eta !== b.eta) f.push(['ガラス', ctx.gl?.(a) || 'プランの値', ctx.gl?.(b) || 'プランの値']);
    if (other(a, b, kn)) f.push(['カーテン・シャッターなどの設定']); return f.length ? f : [['設定']];
  };
  const attF = (a, b) => {
    const f = []; for (const [k, l] of [['w', '幅'], ['d', b.kind === 'recess' ? '奥行' : '出幅'], ['h', '高さ'], ['z', '取り付け高さ']]) if (a[k] !== b[k]) f.push([l, M(a[k]), M(b[k])]);
    if (a.sun !== b.sun) f.push(['勾配', `${num(a.sun)}寸`, `${num(b.sun)}寸`]); if (!eq(a.ring, b.ring)) f.push(['形・範囲']); else if (a.edge !== b.edge || a.az !== b.az || a.pos !== b.pos) f.push(['位置']); if (a.dir !== b.dir) f.push(['向き']);
    if (!f.length || other(a, b, ['w', 'd', 'h', 'z', 'sun', 'ring', 'edge', 'az', 'pos', 'dir', 'zfix', 'auto'])) f.push(['設定']); return f;
  };
  const attN = (a, bid) => { const n = { eave: '庇', wing: '袖壁', parapet: 'パラペット', shedroof: '下屋', recess: 'マンションのバルコニー', mmodel: '図面から作った形' }[a.kind] || (a.kind === 'lroof' ? (a.type === 'parapet' ? 'パラペット' : '下屋') : 'バルコニー'), k = ctx.floor?.(a, bid); return `${of(ctx.bname?.(bid))}${k ? `${k}階の` : ''}${n}`; };
  const fieldsOf = (a, b, LAB, VAL) => { const r = []; for (const [k, l0] of Object.entries(LAB)) { if (eq(a[k], b[k]) || a[k] === undefined && !(k in b)) continue; if (a[k] === undefined) { if (b[k] === true) r.push(`${l0.split('|')[0]}をオン`); continue; } const [l, u = ''] = l0.split('|'); if (typeof b[k] === 'boolean') { r.push(`${l}を${b[k] ? 'オン' : 'オフ'}`); continue; } const v = (x) => (VAL[k] ? VAL[k][x] ?? num(x) : typeof x === 'number' ? `${x.toLocaleString()}${u}` : num(x)); r.push(arrow(l, v(a[k]), v(b[k]))); } return r; };
  // ---- 検討プランそのもの（削除・ほかのプランだけの変更） ----
  const G = {}; for (const [k, u] of units) { const [kind, own, id] = k.split(UK); (G[kind] ||= []).push({ own, id, b: P(u.b), a: P(u.a), k }); }
  const gone = new Set(), others = new Set();
  for (const u of G.scen || []) if (u.id === 'name' && u.b !== undefined && u.a === undefined) { gone.add(u.own); out.push(`検討プラン${q(u.b)}を削除`); }
  const mine = (u) => { if (gone.has(u.own)) return false; if (['scen', 'win', 'att', 'nbr'].includes(u.kind) && u.own !== plan) { others.add(u.own); return false; } return true; };
  let perf = false, moved = new Set();
  for (const u of G.scen || []) {
    u.kind = 'scen'; if (!mine(u)) continue; const { a: B, b: A } = u;
    if (u.id === 'name') out.push(`プランの名前 ${q(A)}→${q(B)}`);
    else if (u.id === 'target') { const x = A || {}, y = B || {}; if (x.name !== y.name) out.push(`対象物件の名前 ${q(x.name || 'なし')}→${q(y.name || 'なし')}`); if (x.address !== y.address) out.push(`所在地 ${q(x.address || 'なし')}→${q(y.address || 'なし')}`); if (x.lat !== y.lat || x.lng !== y.lng) out.push('対象物件の位置の変更'); }
    else if (u.id === 'perf') {
      perf = true; const x = { grade: 'g5', winU: 2.33, doorU: 2.04, gl: 'loweS', ...(A || {}) }, y = { grade: 'g5', winU: 2.33, doorU: 2.04, gl: 'loweS', ...(B || {}) }, n0 = out.length;
      if (x.grade !== y.grade) out.push(arrow('断熱等級', GRADE_NAME[x.grade] || '—', GRADE_NAME[y.grade] || '—'));
      if (x.winU !== y.winU) out.push(arrow('窓のU値', num(x.winU), num(y.winU))); if (x.gl !== y.gl) out.push(arrow('窓ガラス', ctx.gl?.({ gl: x.gl }) || '—', ctx.gl?.({ gl: y.gl }) || '—')); if (x.doorU !== y.doorU) out.push(arrow('玄関ドアのU値', num(x.doorU), num(y.doorU)));
      if (out.length === n0) out.push('断熱の設定の変更');
    } else if (u.id === 'site') {
      const x = A?.ring, y = B?.ring;
      if (!x && y) out.push(`敷地を登録（${area(y).toFixed(2)}㎡）`); else if (x && !y) out.push(`敷地（${area(x).toFixed(2)}㎡）を削除`); else if (eq(x, y)) out.push('敷地の寸法の入力');
      else { const g = rigid(x, y); out.push(g ? `敷地を${rigidTxt(g)}` : `敷地の形の変更（${area(x).toFixed(2)}㎡→${area(y).toFixed(2)}㎡）`); }
    } else if (u.id === 'added') {
      const d = byId(A, B), nm = (x) => `${x.ex ? '' : ''}${q(x.name)}`;
      for (const x of d.add) out.push(`建物${nm(x)}を追加`); for (const x of d.del) { out.push(`建物${nm(x)}を削除`); moved.add(x.id); }
      for (const [x, y] of d.chg) { const t = bldg(x, y, of(ctx.bname?.(y.id))); out.push(...t); if (t.some((s) => /移動|回転|階の高さ|床の高さ|外形|^高さ|の高さ/.test(s))) moved.add(y.id); }
      if (!d.add.length && !d.del.length && !d.chg.length) out.push('建物の並び順の変更');
    } else if (u.id === 'changes') { for (const id of new Set([...Object.keys(A || {}), ...Object.keys(B || {})])) if (!eq(A?.[id], B?.[id])) out.push(...existing(A?.[id], B?.[id], ctx.bname?.(id) || '既存の建物')); }
    else if (u.id === 'mansion') out.push(`建物の種類を${B ? 'マンション' : '一戸建て'}に変更`);
    else tail.push('検討プランの設定の変更');
  }
  for (const u of G.edits || []) out.push(...existing(u.b, u.a, `${ctx.bname?.(u.id) || '既存の建物'}（全プラン共通）`));
  for (const u of G.extra || []) out.push(...(!u.b ? [`建物${q(u.a.name)}を追加`] : !u.a ? [`建物${q(u.b.name)}を削除`] : bldg(u.b, u.a, `${q(u.a.name)}の`)));
  for (const kind of ['win', 'att']) for (const u of G[kind] || []) {
    u.kind = kind; if (!mine(u)) continue;
    const t = kind === 'win' ? items(byId(u.b, u.a), '窓・ドア', (w) => `${of(ctx.bname?.(u.id))}窓${q(ctx.win?.(w, u.id) || w.name)}`.replace(ctx.isDoor ? (ctx.isDoor(w) ? '窓「' : '\u0000') : '\u0000', 'ドア「'), winF) : items(byId(u.b, u.a), 'バルコニー・庇など', (a) => attN(a, u.id), attF);
    (moved.has(u.id) ? tail : out).push(...t); // 建物を動かした・消したのに合わせて動いた分は後ろに
  }
  for (const u of G.nbr || []) { u.kind = 'nbr'; if (mine(u)) out.push(...items(byId(u.b, u.a), '周辺の建物の窓', (v) => `周辺の建物の窓${q(v.name || '窓')}`, (a, b) => { const f = []; if (a.name !== b.name) f.push(['名前', q(a.name), q(b.name)]); if (a.pos !== b.pos || a.e !== b.e) f.push(['左右の位置']); if (a.h !== b.h) f.push(['高さ', M(a.h), M(b.h)]); return f.length ? f : [['設定']]; })); }
  // ---- 冷暖房の設定・A3資料：仕様を切り替えたときは、一緒に変わる細かい項目を省く ----
  let pre = false; const L = G.load || [];
  if (L.length > 2) out.push(`${L.length}棟の冷暖房の設定（運転時間など）の変更`);
  else for (const u of L) {
    const x = { ...LOAD_DEF0, ...(u.b || {}) }, y = { ...LOAD_DEF0, ...(u.a || {}) };
    if (u.b && (x.preset || '') !== (y.preset || '')) { pre = true; out.push(arrow('仕様', PRE_NAME[x.preset || ''], PRE_NAME[y.preset || ''])); continue; }
    const r = []; if (x.spec !== y.spec && x.spec !== undefined) r.push(arrow('断熱仕様', GRADE_NAME[x.spec] || '手入力', GRADE_NAME[y.spec] || '手入力'));
    r.push(...fieldsOf(x, y, r.length ? Object.fromEntries(Object.entries(LOAD_LAB).filter(([k]) => !/^u[WCRF]$/.test(k))) : LOAD_LAB, LOAD_VAL));
    if (u.b?.opH && (!eq(x.opH, y.opH) || !eq(x.opC, y.opC) || x.opStd !== y.opStd)) r.push('エアコンの運転時間の変更');
    if (!eq(x.rm, y.rm) && u.a?.rm) { const p = x.rm || {}, s = y.rm || {}, T = (o) => [o.op, o.wop, o.whm, o.wopC, o.whmC, o.wsep, Object.fromEntries(Object.entries(o.ac || {}).map(([k, v]) => [k, [v?.op, v?.hm, v?.opC, v?.hmC, v?.sep]]).filter(([, v]) => v.some((z) => z !== undefined)))], N = (o) => Object.fromEntries(Object.entries(o.ac || {}).map(([k, v]) => [k, v?.on]).filter(([, v]) => v !== undefined)); if (p.mode && p.mode !== s.mode) r.push(arrow('エアコンの置き方', p.mode === 'whole' ? '家全体' : '部屋ごと', s.mode === 'whole' ? '家全体' : '部屋ごと')); else if (!eq(T(p), T(s)) && p.mode) r.push('エアコンの運転時間の変更'); else if (!eq(p.whole, s.whole) || Object.entries(N(s)).some(([k, v]) => v !== N(p)[k])) r.push('エアコンを付ける部屋の変更'); else r.push('エアコンの位置・能力の変更'); }
    (perf ? tail : out).push(...(r.length ? r : ['冷暖房の設定の変更']));
  }
  for (const u of G.a3 || []) {
    if (gone.has(u.own)) continue; if (u.own && u.own !== plan) { others.add(u.own); continue; } if (pre && u.b) continue;
    const r = fieldsOf({ ...A3_DEF0, ...(u.b || ctx.a3base?.(u.k) || {}) }, { ...A3_DEF0, ...(u.a || {}) }, A3_LAB, A3_VAL);
    (pre ? tail : out).push(...(r.length ? r : ['修繕費・住まいのお金の入力の変更']));
  }
  if (!out.length && !tail.length) for (const u of G.trash || []) out.push(`「削除した建物」の一覧の変更（${u.b?.item?.name || u.a?.item?.name || '建物'}）`);
  if (others.size) tail.push(`ほかの検討プラン${others.size}件の変更`);
  const r = [...new Set([...out, ...tail])]; return r.length ? r : ['設定の変更'];
}
let autoKinds = null; // アプリが自動で直した保存（操作ではないもの）の間だけ、その種類の一覧
const autoSave = (kinds, fn) => { const k0 = autoKinds; autoKinds = kinds; try { return fn(); } finally { autoKinds = k0; } };

export function initFeatures(C) {
  const { S, map, $, el, toast } = C;
  S.scenarios = load(SCEN_KEY, []);
  S.extra = load(EXTRA_KEY, []);
  S.trash = load(TRASH_KEY, []);
  S.scenario = null; // 選択中の検討プラン（null は現況）
  let undoPlanChanged = null; // 検討プランの一覧を出し直したとき（切り替え・削除）に、「1つ戻す」の表示も直す
  // ---------- 窓・バルコニー・庇は検討プランごとに保存する ----------
  // 保存形式：{ _v:2, scopes: { '': 現況の分, 検討プランID: その検討プランの分 }, legacy: 以前の形式で既存建物に付けたもの（振り分け待ち） }
  const isPlanId = (id) => /^(plan|ex|extra)-/.test(id);
  /** 以前の形式（建物ID → 一覧）を、検討プランごとの形式に振り分ける */
  function migrateScoped(raw, scenarios) {
    const st = { _v: 2, scopes: { '': {} }, legacy: {} };
    for (const [id, list] of Object.entries(raw || {})) {
      if (!Array.isArray(list) || !list.length) continue;
      const sc = scenarios.find((x) => x.added?.some((a) => a.id === id));
      if (sc) (st.scopes[sc.id] ||= {})[id] = list;
      else if (isPlanId(id)) st.scopes[''][id] = list;
      else st.legacy[id] = list; // 既存建物：その建物が対象物件の検討プランを開いたときに振り分ける
    }
    return st;
  }
  function makeScoped(key, prop) {
    const raw = load(key, {});
    let st = raw && raw._v === 2 && raw.scopes ? raw : migrateScoped(raw, S.scenarios);
    let viewV = {};
    Object.defineProperty(S, prop, {
      configurable: true,
      get() { if (S.viewOnly) return viewV; const k = S.scenario?.id || ''; return (st.scopes[k] ||= {}); },
      set(v) { if (S.viewOnly) { viewV = v || {}; return; } st.scopes[S.scenario?.id || ''] = v || {}; },
    });
    return {
      save: () => save(key, st),
      all: () => st,
      dump: () => JSON.stringify(st),
      restore: (j) => { st = JSON.parse(j); },
      /** 読み込んだデータ（新旧どちらの形式でも）を足し込む */
      merge: (d, scenarios) => {
        const add = d && d._v === 2 && d.scopes ? d : migrateScoped(d, scenarios);
        for (const [k, obj] of Object.entries(add.scopes || {})) Object.assign((st.scopes[k] ||= {}), obj);
        Object.assign((st.legacy ||= {}), add.legacy || {});
      },
      /** 以前の形式の既存建物の分：いまの検討プランの対象建物（対象地点が建物の中、または中心が15m以内）なら、この検討プランへ移す */
      resolve: () => {
        if (S.viewOnly || !S.scenario || !st.legacy) return false;
        let moved = false;
        for (const [id, list] of Object.entries(st.legacy)) {
          const b = S.byId?.get(id); if (!b?.xy) continue;
          if (pointInRing(0, 0, b.xy) || Math.hypot(b.cx, b.cy) < 15) {
            const scope = (st.scopes[S.scenario.id] ||= {});
            scope[id] = (scope[id] || []).concat(list); delete st.legacy[id]; moved = true;
          }
        }
        return moved;
      },
    };
  }
  const WS = makeScoped(WIN_KEY, 'windows');
  const AS = makeScoped(ATT_KEY, 'attach');
  S.compare = false;
  S.drawMode = null; // { kind:'plan'|'reshape', pts:[[lng,lat]], bid }
  const saveScen = () => save(SCEN_KEY, S.scenarios);
  const saveWin = () => WS.save();
  let wallHostId = null; // 窓の「壁」を選んだ建物。描き直しても同じ建物なら、その壁を選んだままにする
  const saveExtra = () => save(EXTRA_KEY, S.extra);
  const saveTrash = () => save(TRASH_KEY, S.trash);
  const saveAtt = () => AS.save();
  const isGlobalExtra = (b) => b.kind === 'extra' && !b.userItem?.ex; // 以前の仕組みで現況に追加した地図にない建物（全検討プラン共通）
  const persist = (b) => (isGlobalExtra(b) ? saveExtra() : saveScen());

  // ---------- 作業データの書き出し・読み込み（別の端末で使う・バックアップ） ----------
  $('exportData').addEventListener('click', () => {
    const data = { app: 'fujiya-sunlight', format: 1, exported: new Date().toISOString(), edits: S.edits, scenarios: S.scenarios, extra: S.extra, windows: WS.all(), attach: AS.all(), trash: S.trash,
      load: loadStore, season: { ...season }, floors: FLS, wintypes: customTypes, nbr: nbrStore }; // 冷暖房負荷の設定・冷暖房の期間・床の高さ・追加した窓の種類
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date(); const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a'); a.href = url; a.download = `日当たり作業データ_${ymd}.json`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(`作業データを書き出しました（検討プラン${S.scenarios.length}件・建物の修正${Object.keys(S.edits).length}棟・地図にない建物${S.extra.length}棟）`);
  });
  $('importData').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    let d;
    try { d = JSON.parse(await f.text()); } catch { toast('ファイルを読み取れませんでした（作業データのファイルを選んでください）'); return; }
    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
    const ring = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
    if (!isObj(d) || d.app !== 'fujiya-sunlight') { toast('このアプリの作業データではないため、読み込みませんでした'); return; }
    // 建物の修正
    const edits = {};
    if (isObj(d.edits)) for (const [id, v] of Object.entries(d.edits)) if (isObj(v) && /^[\w.#-]{1,80}$/.test(id)) edits[id] = v;
    // 検討プラン
    const scen = (Array.isArray(d.scenarios) ? d.scenarios : []).filter((sc) => isObj(sc) && typeof sc.id === 'string' && isObj(sc.changes) && Array.isArray(sc.added))
      .map((sc) => ({ ...sc, name: str(sc.name, 40) || '検討プラン', added: sc.added.filter((a) => isObj(a) && typeof a.id === 'string' && ring(a.ring)).map((a) => ({ ...a, name: str(a.name, 40) })) }));
    // 地図にない建物
    const extra = (Array.isArray(d.extra) ? d.extra : []).filter((a) => isObj(a) && typeof a.id === 'string' && ring(a.ring) && Number.isFinite(a.H)).map((a) => ({ ...a, name: str(a.name, 40) }));
    // 窓・バルコニー・庇（検討プランごとの形式と、以前の形式のどちらでも）
    const cleanW = (v) => v.filter(isObj).map((w) => ({ ...w, name: str(w.name, 20) }));
    const cleanA = (v) => v.filter((a) => isObj(a) && typeof a.id === 'string' && ['balcony', 'eave', 'wing', 'lroof', 'shedroof', 'parapet'].includes(a.kind) && [a.w, a.d, a.z].every(Number.isFinite)).map((a) => ({ ...a, name: str(a.name, 20) }));
    const cleanMap = (m, fn) => { const o = {}; if (isObj(m)) for (const [id, v] of Object.entries(m)) if (Array.isArray(v)) o[id] = fn(v); return o; };
    const cleanScoped = (d0, fn) => {
      if (isObj(d0) && d0._v === 2 && isObj(d0.scopes)) { const sc = {}; for (const [k, m] of Object.entries(d0.scopes)) sc[k] = cleanMap(m, fn); return { _v: 2, scopes: sc, legacy: cleanMap(d0.legacy, fn) }; }
      return cleanMap(d0, fn);
    };
    const wins = cleanScoped(d.windows, cleanW), atts = cleanScoped(d.attach, cleanA);
    const countOf = (x) => (x._v === 2 ? [...Object.values(x.scopes), x.legacy] : [x]).reduce((t, m) => t + Object.values(m).reduce((u, v) => u + v.length, 0), 0);
    const nE = Object.keys(edits).length, nW = countOf(wins), nA = countOf(atts);
    // 冷暖房負荷の設定（建物ごと）・冷暖房の期間・床の高さ・追加した窓の種類（以前のファイルには入っていない）
    const loadIn = {}; if (isObj(d.load)) for (const [id, c] of Object.entries(d.load)) if (isObj(c) && /^[\w.#-]{1,80}$/.test(id)) loadIn[id] = c;
    const nL = Object.keys(loadIn).length;
    const wtIn = (Array.isArray(d.wintypes) ? d.wintypes : []).filter(okWT);
    if (!nE && !scen.length && !extra.length && !nW && !nA && !nL && !wtIn.length) { toast('読み込める内容がありませんでした'); return; }
    Object.assign(loadStore, loadIn); if (nL) save(LOAD_KEY, loadStore);
    if (isObj(d.season)) { for (const k of ['h1', 'h2', 'c1', 'c2', 'tH', 'tC']) if (Number.isFinite(d.season[k])) season[k] = d.season[k]; season.sv = d.season.sv; fixSeason(); save(SEASON_KEY, season); } // 以前に保存したファイルの設定温度も、初期値の見直しに合わせる
    if (isObj(d.floors)) {
      if (okFlv(d.floors.g)) FLS.g = d.floors.g.slice();
      for (const [k, a] of Object.entries(isObj(d.floors.b) ? d.floors.b : {})) if (okFlv(a)) FLS.b[k] = a.slice();
      for (const [k, a] of Object.entries(isObj(d.floors.last) ? d.floors.last : {})) if (Array.isArray(a) && a.length >= 2 && a.every(Number.isFinite)) (FLS.last ||= {})[k] = a.slice();
      save(FLV_KEY, FLS);
    }
    if (wtIn.length) {
      for (const t of wtIn) { const i = customTypes.findIndex((x) => x.id === t.id); if (i >= 0) customTypes[i] = t; else customTypes.push(t); addTypeDef(t); }
      save(WT_KEY, customTypes); fillTypeSel();
    }
    for (const sc of scen) { const i = S.scenarios.findIndex((x) => x.id === sc.id); if (i >= 0) S.scenarios[i] = sc; else S.scenarios.push(sc); }
    for (const a of extra) { const i = S.extra.findIndex((x) => x.id === a.id); if (i >= 0) S.extra[i] = a; else S.extra.push(a); }
    if (isObj(d.nbr)) { for (const [k, a] of Object.entries(d.nbr)) if (Array.isArray(a) && /^[\w.#-]{0,80}$/.test(k)) nbrStore[k] = a.map(cleanNbr).filter(Boolean).slice(0, 30); saveNbr(); } // 周辺の家の窓の位置
    WS.merge(wins, S.scenarios);
    AS.merge(atts, S.scenarios); saveAtt();
    for (const t of (Array.isArray(d.trash) ? d.trash : []).filter((t) => isObj(t) && typeof t.id === 'string' && isObj(t.item) && ring(t.item.ring))) if (!S.trash.some((x) => x.id === t.id)) S.trash.push(t);
    saveTrash();
    if (S.scenario) S.scenario = S.scenarios.find((x) => x.id === S.scenario.id) || null;
    saveScen(); saveExtra(); saveWin(); C.importEdits(edits);
    renderScenList();
    if (S.target) { C.applyHeights(); C.refreshAll(); } // 対象物件を指定する前でも、保存だけは済ませる
    toast(`読み込みました（検討プラン${scen.length}件・建物の修正${nE}棟・地図にない建物${extra.length}棟・窓${nW}か所・冷暖房負荷の設定${nL}棟${wtIn.length ? `・窓の種類${wtIn.length}件` : ''}）`);
  });

  // ---------- 地図の追加レイヤー ----------
  const cumCanvas = document.createElement('canvas');
  cumCanvas.className = 'cum-overlay';
  map.getCanvasContainer().insertBefore(cumCanvas, C.overlay.nextSibling);
  const cctx = cumCanvas.getContext('2d');
  const winMarkers = [];
  map.on('load', () => {
    const empty = { type: 'FeatureCollection', features: [] };
    map.addSource('draft', { type: 'geojson', data: empty });
    map.addLayer({ id: 'draft-grid', type: 'line', source: 'draft', filter: ['==', ['get', 'grid'], 1], paint: { 'line-color': '#5a6b63', 'line-width': 0.8, 'line-opacity': 0.55, 'line-dasharray': [3, 3] } });
    map.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', ['get', 'prev'], 1], paint: { 'fill-color': '#2f5d50', 'fill-opacity': 0.25 } });
    map.addLayer({ id: 'draft-acc', type: 'line', source: 'draft', filter: ['==', ['get', 'acc'], 1], paint: { 'line-color': '#2f5d50', 'line-width': 3.5, 'line-opacity': 0.85 } });
    map.addLayer({ id: 'draft-sel', type: 'line', source: 'draft', filter: ['==', ['get', 'sel'], 1], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1e7bd6', 'line-width': 7, 'line-opacity': 0.9 } });
    map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', filter: ['all', ['!=', ['get', 'acc'], 1], ['!=', ['get', 'grid'], 1], ['!=', ['get', 'sel'], 1], ['!=', ['get', 'door'], 1]], paint: { 'line-color': '#c8102e', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    map.addLayer({ id: 'draft-door0', type: 'line', source: 'draft', filter: ['==', ['get', 'door'], 1], paint: { 'line-color': '#fff', 'line-width': 13 } }); // 描いたドア（白いふち＋緑の太線）
    map.addLayer({ id: 'draft-door', type: 'line', source: 'draft', filter: ['==', ['get', 'door'], 1], paint: { 'line-color': '#0a8f4a', 'line-width': 9 } });
    map.addSource('wall-hl', { type: 'geojson', data: empty });
    map.addLayer({ id: 'wall-hl-line', type: 'line', source: 'wall-hl', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1e7bd6', 'line-width': 7, 'line-opacity': 0.9 } });
    map.addLayer({ id: 'draft-pt', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#c8102e', 'circle-stroke-width': 2 } });
  });

  // ---------- 建物一覧の組み立て（現況＋検討プラン＋新築） ----------
  function mkBuilding(id, r, extra = {}) {
    const xy = r.g[0].map(([lng, lat]) => S.proj.toXY(lng, lat));
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, cx = 0, cy = 0;
    for (const [x, y] of xy) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); cx += x; cy += y; }
    return { id, r, xy, bbox: [minx, miny, maxx, maxy], cx: cx / xy.length, cy: cy / xy.length, base: r.b, ...extra };
  }
  const ringLL = (xy) => xy.map(([x, y]) => S.proj.toLL(x, y));

  /** 検討プランを適用した建物一覧を作る（scen が null なら現況） */
  function extraBuildings() {
    return S.extra.map((it) => {
      const base = Number.isFinite(it.base) ? it.base : (S.groundZ ?? 0);
      const r = { g: [it.ring], b: base, t: base + it.H, h: it.H, s: it.floors ?? null, u: 'added', y: null, c: it.created?.slice(0, 10) ?? null, ht: null, l2: 0, w: null };
      const nb = mkBuilding(it.id, r, { userItem: it, kind: 'extra' });
      nb.H = it.H; nb.top = base + it.H; nb.lod1H = it.H; nb.estimated = false; nb.deleted = false; nb.state = 'added';
      return it.levels?.length > 1 ? applyLevels(nb, it.levels, it.slope) : nb;
    });
  }
  /**
   * 建物を高さの違う部分に分ける。cuts：一部の高さの変更 [{ ring（[経度,緯度]）, h }]、sl：高度地区の斜線 { kind, north, abs }
   * 分けた部分は nb.parts（[{ xy, top, bbox }]）に入れ、nb.top は最も高い部分の標高にする
   */
  function applyShape(nb, cuts, sl) {
    const useSlope = sl && [1, 2, 3].includes(sl.kind);
    const roof = sl?.roof && ['gable', 'shed', 'hip'].includes(sl.roof.type) && sl.roof.ridge > sl.roof.eave ? sl.roof : null; // 屋根の形（切妻・片流れ）
    const lod2 = nb.usePc ? nb.pc : nb.useLod2 && nb.lod2?.length ? nb.lod2 : null; // 点群・LOD2の屋根面から取り出した部分
    if (sl) nb.slope = sl; // 陸屋根・手すり壁だけの設定も残す
    if (!cuts?.length && !useSlope && !roof && !lod2) return nb;
    let pieces = lod2 ? lod2.map((p) => ({ xy: p.xy, h: p.h, pl: p.pl })) : [{ xy: nb.xy, h: nb.H }];
    if (lod2) for (const s of nb.recess?.strips || []) pieces = pieces.flatMap((p) => splitByConvex(p.xy, s.quad).outside.filter((xy) => !nb.usePc || !thinRing(xy)).map((xy) => ({ xy, h: p.h, pl: p.pl }))); // 既存マンションのバルコニーの分を除く
    for (const c of cuts || []) {
      const cxy = c.ring.map(([lng, lat]) => S.proj.toXY(lng, lat));
      const next = [];
      for (const p of pieces) {
        const { inside, outside } = splitByConvex(p.xy, cxy);
        for (const o of outside) next.push({ xy: o, h: p.h, pl: p.pl });
        if (inside) next.push({ xy: inside, h: c.h });
      }
      pieces = next;
    }
    // 屋根の形：建物本体（いちばん高い部分）を棟の高さまで上げ、屋根の面の下に収める（低くした部分はそのまま）
    let rPlanes = [];
    if (roof) {
      const P = (ll) => S.proj.toXY(ll[0], ll[1]);
      rPlanes = roofPlanes(nb.xy, roof.type === 'hip' ? roof : { ...roof, p: P(roof.p), q: P(roof.q) });
      if (rPlanes.length) { const top = Math.max(...pieces.map((p) => p.h)); pieces = pieces.map((p) => (p.h >= top - 1e-6 ? { ...p, h: roof.ridge } : p)); }
    }
    if (sl?.abs) pieces = pieces.map((p) => ({ ...p, h: Math.min(p.h, sl.abs) }));
    if (useSlope || rPlanes.length) {
      // 北を向いた壁（建物全体の外形）ごとに、壁と平行な境界線からの上限の面を作り、屋根をその下に収める
      // 道路に面する北向きの壁（sl.roadAz：壁の向き）からは高度地区の斜線をかけない（以前の sl.road は北向きの壁すべて）
      const isRoadWall = (az) => sl?.road === true || (sl?.roadAz || []).some((r) => azDiff(r, az) < 12);
      const slopeOn = useSlope;
      const planes = (slopeOn ? slopePlanes(nb.xy, sl.kind, sl.north).filter((pl) => !isRoadWall(pl.wall.az)) : []).concat(rPlanes);
      nb.roofPieces = pieces.filter((p) => p.h > 0).map((p) => ({ xy: p.xy, h: p.h, planes }));
      if (slopeOn) {
        const sp = slopePlanes(nb.xy, sl.kind, sl.north).filter((pl) => !isRoadWall(pl.wall.az));
        nb.slopeWalls = northWalls(nb.xy).filter((w) => !isRoadWall(w.az)).map((w) => {
          const mx = (w.p0[0] + w.p1[0]) / 2, my = (w.p0[1] + w.p1[1]) / 2;
          return { az: w.az, deg: Math.acos(Math.min(1, w.cos)) * 180 / Math.PI, eave: roofZ(sp, mx, my, nb.H), len: w.len };
        }).filter((w) => w.eave < nb.H - 0.005);
      }
      pieces = pieces.flatMap((p) => slopeLayers(p.xy, p.h, planes));
    }
    else if (nb.usePc && !rPlanes.length) { // 点群・LOD2の屋根：勾配のある面は、面どおりの屋根で描き、日影は薄い層に分けて計算する
      nb.roofPieces = pieces.filter((p) => p.h > 0).map((p) => ({ xy: p.xy, h: p.h, planes: p.pl || [] }));
      pieces = pieces.flatMap((p) => (p.pl ? slopeLayers(p.xy, p.h, p.pl) : [p]));
    }
    const parts = pieces.filter((p) => p.h > 0).map((p) => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of p.xy) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      return { xy: p.xy, top: nb.base + p.h, bbox: [a, b, c, d] };
    });
    if (!parts.length) return nb;
    nb.parts = parts;
    if (useSlope || roof) nb.slope = sl; // 斜線・屋根の形の設定（屋根の形は sl.roof）
    if (roof && rPlanes.length) nb.roof = roof;
    if (cuts?.length) nb.cutCount = cuts.length;
    nb.top = Math.max(...parts.map((p) => p.top));
    return nb;
  }
  /**
   * 階ごとに外周を描いた建物：各階を、その階の床から天井までの部分にする（上の階が張り出す部分は宙に浮いた形で計算）
   * levels：[{ ring（[経度,緯度]）, h：階の高さ }]（1階から順）
   */
  function applyLevels(nb, levels, slope) {
    let z = 0;
    const parts = [];
    const bbox = (xy) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of xy) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
    for (const lv of levels) {
      const xy = lv.ring.map(([lng, lat]) => S.proj.toXY(lng, lat));
      parts.push({ xy, base: nb.base + z, top: nb.base + z + lv.h, bbox: bbox(xy) });
      z += lv.h;
    }
    if (slope) nb.slope = slope; // 陸屋根・手すり壁の設定も残す
    nb.levelParts = parts.map((p) => ({ ...p }));
    nb.H = z; nb.top = nb.base + z; nb.lod1H = z;
    // 下の階のはみ出した部分：下屋（片流れ）にした階は、上の階の壁から外へ下がる屋根で切る（ルーフバルコニーは平らなまま）
    const low = [], lowPieces = [];
    let anyShed = false;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i], up = parts[i + 1], rf = null; // 下の階の屋上の下屋は「下屋・パラペット」欄（建物に付けるもの）で付ける（以前の levels[i].roof は使わない）
      const sp = rf?.type === 'shed' && rf.k > 0 && Number.isFinite(rf.hi) && Math.abs(up.base - p.top) < 0.2 ? shedPieces(p.xy, up.xy, rf.hi, rf.k, pcDiff, Number.isFinite(rf.dir) ? rf.dir : null) : null;
      if (!sp?.pieces.length) { low.push(p); lowPieces.push({ xy: p.xy, h: p.top - nb.base, planes: [], base: p.base }); continue; }
      anyShed = true; nb.levelParts[i].shedK = rf.k;
      const baseRel = p.base - nb.base;
      for (const xy of sp.inside) { low.push({ ...p, xy, bbox: bbox(xy) }); lowPieces.push({ xy, h: p.top - nb.base, planes: [], base: p.base }); }
      for (const { xy: o, planes } of sp.pieces) {
        for (const l of slopeLayers(o, rf.hi, planes)) if (l.h > baseRel + 0.01) low.push({ xy: l.xy, base: p.base, top: nb.base + l.h, bbox: bbox(l.xy) });
        lowPieces.push({ xy: o, h: rf.hi, planes, base: p.base });
      }
    }
    const top = parts[parts.length - 1];
    nb.parts = low.concat([top]);
    let topPiece = { xy: top.xy, h: top.top - nb.base, planes: [], base: top.base };
    // 屋根の形：最上階の外周に沿って屋根をかける
    const roof = slope?.roof;
    if (roof && roof.ridge > roof.eave) {
      const P = (ll) => S.proj.toXY(ll[0], ll[1]);
      const rPlanes = roofPlanes(top.xy, roof.type === 'hip' ? roof : { ...roof, p: P(roof.p), q: P(roof.q) });
      if (rPlanes.length) {
        const topBase = top.base - nb.base;
        const layers = slopeLayers(top.xy, roof.ridge, rPlanes).filter((l) => l.h > topBase + 0.01);
        nb.parts = low.concat(layers.map((l) => ({ xy: l.xy, base: top.base, top: nb.base + l.h, bbox: bbox(l.xy) })));
        topPiece = { xy: top.xy, h: roof.ridge, planes: rPlanes, base: top.base };
        nb.roof = roof; nb.slope = slope;
      }
    }
    // 3D表示：下の階は平らな箱（下屋は屋根の面）、最上階は屋根の面で描く
    if (anyShed || topPiece.planes.length) nb.roofPieces = lowPieces.concat([topPiece]);
    // 高度地区の斜線：1階の外周の北を向いた壁から境界線の位置を決め、その上限の面で全部の階を切る（道路に面する壁からはかけない）
    if (slope && [1, 2, 3].includes(slope.kind)) {
      const isRoad = (az) => slope.road === true || (slope.roadAz || []).some((r) => azDiff(r, az) < 12);
      const sp = slopePlanes(nb.xy, slope.kind, slope.north).filter((pl) => !isRoad(pl.wall.az));
      const cap = slope.abs || Infinity, np = [], rp3 = [];
      for (const q of lowPieces.concat([topPiece])) {
        const b0 = q.base - nb.base, h = Math.min(q.h, cap);
        if (h <= b0 + 0.02) { nb.slopeCut = true; continue; } // 絶対高さより上の階
        const own = q.planes.length ? capLevel(q.xy, b0, h, q.planes) : null; // 屋根の形だけで切ったとき
        const r = capLevel(q.xy, b0, h, q.planes.concat(sp));
        if (h < q.h - 1e-6 || (own ? JSON.stringify(own.parts) !== JSON.stringify(r.parts) : r.cut)) nb.slopeCut = true;
        for (const l of r.parts) np.push({ xy: l.xy, base: q.base, top: nb.base + l.h, bbox: bbox(l.xy) });
        if (r.piece) rp3.push({ ...r.piece, base: q.base });
      }
      if (np.length) { nb.parts = np; nb.roofPieces = rp3; }
      // 壁ごとの軒の高さ（その壁の所に建っている、いちばん上の階の高さより低くなったときだけ）
      nb.slopeWalls = northWalls(nb.xy).filter((w) => !isRoad(w.az)).map((w) => {
        const mx = (w.p0[0] + w.p1[0]) / 2, my = (w.p0[1] + w.p1[1]) / 2, ix = mx - w.nx * 0.3, iy = my - w.ny * 0.3;
        const hw = Math.max(0, ...parts.filter((p) => pointInRing(ix, iy, p.xy)).map((p) => p.top - nb.base));
        return { az: w.az, deg: Math.acos(Math.min(1, w.cos)) * 180 / Math.PI, eave: roofZ(sp, mx, my, hw), len: w.len, hw };
      }).filter((w) => w.eave < w.hw - 0.005);
    }
    nb.top = Math.max(...nb.parts.map((p) => p.top));
    // 外接矩形は全部の階を含める（張り出した階の影や選択の判定のため）
    nb.bbox = [Math.min(...parts.map((p) => p.bbox[0])), Math.min(...parts.map((p) => p.bbox[1])), Math.max(...parts.map((p) => p.bbox[2])), Math.max(...parts.map((p) => p.bbox[3]))];
    return nb;
  }
  /**
   * 下の階−上の階（へこみのある上の階の下屋用）。図形の計算の部品（polygon-clipping）がまだ読み込まれていなければ、
   * 読み込んでから建物を作り直す（それまでは null を返し、上の階を囲む形で計算する）
   */
  let pcWait = false, PCX = null;
  function pcDiff(lowerXY, upperXY) {
    const PC = PCX;
    if (!PC) { if (!pcWait) { pcWait = true; import('https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/+esm').then((m) => { PCX = m.default; C.applyHeights(); C.refreshAll(); }).catch(() => {}); } return null; }
    const cl = (r) => { const c = r.map(([x, y]) => [x, y]); c.push([c[0][0], c[0][1]]); return [c]; };
    const rings = (mp) => mp.map((poly) => poly[0].slice(0, -1)); // 穴は使わない（外周だけ）
    try { return { outside: rings(PC.difference(cl(lowerXY), cl(upperXY))), inside: rings(PC.intersection(cl(lowerXY), cl(upperXY))) }; } catch { return null; }
  }
  /** 地面からの高さ h（m）にある階の外周（階ごとに描いた建物以外は建物の外周） */
  function ringAt(b, h) {
    if (!b?.levelParts) return b?.xy;
    const z = b.base + h;
    return (b.levelParts.find((p) => z >= p.base - 1e-6 && z < p.top) || b.levelParts[b.levelParts.length - 1]).xy;
  }

  /** 外周 xy の面積のうち、外周 planXY の中に入る割合（1m前後の格子で数える） */
  function overlapRatio(xy, bb, planXY, pb) {
    if (bb[2] < pb[0] || bb[0] > pb[2] || bb[3] < pb[1] || bb[1] > pb[3]) return 0;
    const st = Math.max(0.3, Math.min(1, Math.sqrt((bb[2] - bb[0]) * (bb[3] - bb[1])) / 15));
    let n = 0, k = 0;
    for (let x = bb[0] + st / 2; x < bb[2]; x += st) for (let y = bb[1] + st / 2; y < bb[3]; y += st) {
      if (!pointInRing(x, y, xy)) continue;
      n++; if (pointInRing(x, y, planXY)) k++;
    }
    return n ? k / n : 0;
  }
  // ---------- 既存マンションのバルコニー（S.attach の kind: 'recess'。{ edge, az, d：奥行, rail：手すりの高さ〈0＝格子・ガラス〉, unit：住戸の幅〈なければ仕切り板なし〉, uh：仕切り板の高さ, at：住戸の真ん中の位置〈0〜100〉 }） ----------
  const recessOf = (id) => (S.attach?.[id] || []).filter((a) => a.kind === 'recess' && a.d > 0);
  const canRecess = (b) => !!b && b.kind !== 'plan' && b.kind !== 'attach' && !b.levelParts && !(b.userItem?.levels?.length > 1) && b.xy?.length >= 3;
  /** 付いている壁の辺の番号（元の外周で。外周が変わって向きが合わなくなったら、向きの近い壁） */
  function recessEdge(ring, a) {
    const w = wallList(ring).find((x) => x.i === a.edge); if (w && (!Number.isFinite(a.az) || azDiff(w.az, a.az) <= 30)) return a.edge;
    return placeWindow(ring, a.az ?? 180, 0.5, null)?.edge ?? -1;
  }
  /** バルコニーの奥行の分だけ壁をへこませた建物を返す（設定がなければそのまま）。元の外周は xyOuter に残す */
  function recessed(b) {
    { const m = !b.deleted && mmItem(b.id); if (m) { const d = mmData[m.m]; if (d) return mmBuilding(b, d); mmLoad(m.m); } }
    const items = recessOf(b.id); if (!items.length || b.deleted || !canRecess(b)) return b;
    const r = recessRing(b.xy, items.map((a) => ({ edge: recessEdge(b.xy, a), d: a.d }))); if (!r) return b;
    return { ...b, xy: r.xy, xyOuter: b.xy, recess: { strips: r.strips, ids: items.map((a) => a.id) } };
  }
  /** へこませた所の、各階のバルコニーの床（厚さ20cm）・手すりと、いちばん上の屋根。1つの壁の分を1つの付属物にまとめる */
  function recessBuilding(host, a) {
    const k = host.recess?.ids.indexOf(a.id) ?? -1, st = k < 0 ? [] : host.recess.strips.filter((s) => s.k === k); if (!st.length) return null;
    const bb = (xy) => { let p = Infinity, q = Infinity, u = -Infinity, t = -Infinity; for (const [x, y] of xy) { p = Math.min(p, x); q = Math.min(q, y); u = Math.max(u, x); t = Math.max(t, y); } return [p, q, u, t]; };
    const parts = [], add = (xy, z0, z1) => { if (z1 - z0 > 0.02) parts.push({ xy, base: host.base + z0, top: host.base + z1, bbox: bb(xy) }); }, T = 0.2, n = nFloors(host);
    const e0 = recessEdge(host.xyOuter, a), pt = a.unit > 0 ? recessPartitions(host.xy, wallRun(host.xyOuter, e0), e0, (a.at ?? 50) / 100, a.unit, a.d, a.rail > 0 ? 0.1 : 0) : []; // 隣の住戸との仕切り板
    for (const s of st) {
      const [nx, ny] = s.n, az = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360, HB = host.top - host.base, [ax, ay] = s.quad[3], [bx, by] = s.quad[2], WL = Math.hypot(bx - ax, by - ay) || 1e-9;
      const gs = splitStrip(s, (x, y) => Math.min(HB, nbrTopAt(host, x + nx * 0.3, y + ny * 0.3, az))); // 一部の高さを変えた所は、その高さまで
      gs.forEach((g, gi) => {
        const H = g.H, pq = pt.filter((q) => { if (q.edge !== s.edge) return false; const t = (((q.quad[0][0] + q.quad[1][0]) / 2 - ax) * (bx - ax) + ((q.quad[0][1] + q.quad[1][1]) / 2 - ay) * (by - ay)) / WL; return t > g.s0 + (gi ? 0.15 : 0) && t <= g.s1 - (gi < gs.length - 1 ? 0.15 : 0); });
        for (let f = 0; f < n; f++) {
          const z = flAt(host, f); if (z + 1.8 > H) break;
          add(g.quad, Math.max(0, z - T), z);
          if (a.rail > 0) for (const r of [g.front, ...g.ends.filter((e) => z + 1 > e.over).map((e) => e.quad)]) add(r, z, Math.min(H - T, z + a.rail));
          const zc = Math.min(H, f + 1 < n ? flAt(host, f + 1) : H) - T; // 上の階のバルコニーの床の下まで
          for (const q of pq) add(q.quad, z, Math.min(zc, z + (a.uh ?? 2)));
        }
        add(g.quad, H - T, H);
      });
    }
    if (!parts.length) return null;
    const xy = st[0].quad, b0 = Math.min(...parts.map((p) => p.base)), t0 = Math.max(...parts.map((p) => p.top));
    const nb = mkBuilding(`${host.id}#${a.id}#0`, { g: [ringLL(xy)], b: b0, t: t0, h: t0 - b0, s: null, u: 'attach' }, { kind: 'attach', host: host.id, item: a, ground: host.base });
    nb.xy = xy; nb.H = t0 - b0; nb.top = t0; nb.lod1H = nb.H; nb.estimated = false; nb.deleted = false; nb.state = 'attach'; nb.parts = parts;
    nb.bbox = [Math.min(...parts.map((p) => p.bbox[0])), Math.min(...parts.map((p) => p.bbox[1])), Math.max(...parts.map((p) => p.bbox[2])), Math.max(...parts.map((p) => p.bbox[3]))];
    return nb;
  }
  // ---------- 分譲時の図面から作ったマンションの形（S.attach の kind: 'mmodel'。{ m：データの名前, prev：置き換える前の窓・バルコニー }） ----------
  // データ（media/名前.json）：place（図面の原点の経度・緯度と u の方位）、levels（各階の外周と高さ）、party（戸境壁）、items（床・手すり・仕切り板。階の床からの高さ）、solids（階段・塔屋）、units（住戸タイプ・部屋番号・窓と玄関ドア・poly：住戸の範囲・area：図面集の専有面積㎡。範囲と面積は、将来の電気代の計算に使う）
  // 図面を登録したマンションの一覧（「1 物件」に出す）。b：地図の建物の番号、m：データの名前、at：対象物件にする点 [緯度, 経度]
  const MM_LIST = [{ b: '13119-bldg-7741', m: 'itabashi-hightown', ym: '1980-07', known: {}, name: '板橋ハイタウン', address: '板橋区仲宿62番1（地番）', note: '仲宿・12階建て・住戸130戸', at: [35.752533, 139.709431] },
    { b: '13119-bldg-41934', m: 'sunline-itabashi-honcho', ym: '1998-07', known: {}, name: 'サンライン板橋本町', address: '板橋区本町32番33（地番）', note: '本町・14階建て・住戸94戸', at: [35.758958, 139.706995] },
    { b: '13119-bldg-42817', m: 'glorio-itabashi-honcho', ym: '2006-02', known: { roof: '屋上は外断熱（図面集）' }, name: 'グローリオ板橋本町', address: '板橋区本町41番1・43（地番）', note: '本町・13階建て・住戸100戸', at: [35.757528, 139.707532] },
    // 2棟で1つのマンション：mm が同じものは同じ検討プランで開き、also の建物も図面の形にする（お互いの影が正しく入るように）
    { b: '13119-bldg-42522', m: 'grandalto-kaga', ym: '2003-03', known: { roof: '屋上は外断熱（図面集）' }, mm: 'grandalto-kaga', also: ['13119-bldg-42336'], name: 'グランアルト加賀', address: '板橋区加賀二丁目420番6（地番）', note: '加賀・15階建て・サウス／センター／フォレスト303戸', at: [35.757813, 139.713393] },
    { b: '13119-bldg-42336', m: 'grandalto-kaga-river', ym: '2003-03', known: { roof: '屋上は外断熱（図面集）' }, mm: 'grandalto-kaga', also: ['13119-bldg-42522'], plan: 'グランアルト加賀', name: 'グランアルト加賀 リバー', address: '板橋区加賀二丁目420番6（地番）', note: '加賀・11階建て・リバーレジデンス52戸', at: [35.758183, 139.713413] },
    // フォレスト棟とガーデン棟は、渡り廊下でつながった1つの建物として入れる（部屋番号も通し）
    { b: '13119-bldg-2521625', m: 'parkhomes-shimurasakaue', ym: '2014-04', known: { win: 'loweS', winBy: '当社で確認', roof: '屋上は外断熱（図面集）' }, name: 'パークホームズ志村坂上フォレストヒル', address: '板橋区大原町13番8（地番）', note: '大原町・11階建て・住戸86戸', at: [35.77007, 139.697929] }];
  // ym：築年月（REINSの登録・マイソク。パークホームズは三井不動産レジデンシャルリースの資料の竣工年月）。known：図面集・当社の確認で分かっている断熱の仕様（年代の想定より優先する）
  const mmYm = (x) => { const [y, m] = x.ym.split('-').map(Number), n = new Date(), a = n.getFullYear() - y - (n.getMonth() + 1 < m ? 1 : 0); return `${y}年${m}月築（築${a}年）`; };
  const MANSIONS = Object.fromEntries(MM_LIST.map((x) => [x.b, x.m]));
  const mmData = {}; // 名前 → 読み込んだデータ（読み込み中は null）
  const mmItem = (id) => (S.attach?.[id] || []).find((a) => a.kind === 'mmodel');
  function mmLoad(name) {
    if (name in mmData || !Object.values(MANSIONS).includes(name)) return;
    mmData[name] = null;
    fetch(`./media/${name}.json?v=606`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => { mmData[name] = d; if (S.target) { C.applyHeights(); C.refreshAll(); } }).catch((e) => { delete mmData[name]; console.error(e); toast('マンションの図面のデータを読み込めませんでした。通信の状態を確かめて、読み込み直してください'); });
  }
  /** 図面の座標（u, v）を平面座標にする関数 */
  const mmXY = (d) => { const o = S.proj.toXY(d.place.lng, d.place.lat), t = (d.place.az * Math.PI) / 180, s = Math.sin(t), c = Math.cos(t); return ([u, v]) => [o[0] + u * s + v * c, o[1] + u * c - v * s]; };
  const mmFl = (d, k) => { let z = 0; for (let i = 0; i < k - 1 && i < d.levels.length; i++) z += d.levels[i].h; return k > d.levels.length ? mmFl(d, k - 1) + d.levels[1].h : z; }; // k階の床（地面から。最上階の次は屋上）
  /** 図面の形の建物にする（各階の外周） */
  function mmBuilding(b, d) {
    const P = mmXY(d), lv = d.levels.map((l) => ({ ring: ringLL(l.ring.map(P)), h: l.h })), xy = d.levels[0].ring.map(P);
    const nb = applyLevels({ ...b, r: { ...b.r, g: [lv[0].ring] }, xy, xyHit: b.xy, useLod2: false }, lv, null);
    nb.mmodel = d; nb.recess = null; nb.xyOuter = undefined; nb.estimated = false; return nb;
  }
  /** 図面の床・手すり・仕切り板・階段（階ごとに1つの付属物にまとめる） */
  function mmParts(host, a) {
    const d = host.mmodel; if (!d) return [];
    const P = mmXY(d), by = new Map(), bb = (xy) => { let p = Infinity, q = Infinity, u = -Infinity, t = -Infinity; for (const [x, y] of xy) { p = Math.min(p, x); q = Math.min(q, y); u = Math.max(u, x); t = Math.max(t, y); } return [p, q, u, t]; };
    const add = (k, q, z0, z1) => { const xy = q.map(P); if (!by.has(k)) by.set(k, []); by.get(k).push({ xy, base: host.base + z0, top: host.base + z1, bbox: bb(xy) }); };
    for (const i of d.items) for (let k = i.f[0]; k <= i.f[1]; k++) { const z = mmFl(d, k); add(k, i.q, z + i.a, z + i.b); }
    for (const s of d.solids) add(0, s.q, s.z0, s.z1);
    return [...by].map(([k, parts]) => {
      const xy = parts[0].xy, b0 = Math.min(...parts.map((p) => p.base)), t0 = Math.max(...parts.map((p) => p.top));
      const nb = mkBuilding(`${host.id}#${a.id}#${k}`, { g: [ringLL(xy)], b: b0, t: t0, h: t0 - b0, s: null, u: 'attach' }, { kind: 'attach', host: host.id, item: a, ground: host.base });
      nb.xy = xy; nb.H = t0 - b0; nb.top = t0; nb.lod1H = nb.H; nb.estimated = false; nb.deleted = false; nb.state = 'attach'; nb.parts = parts;
      nb.bbox = [0, 1, 2, 3].map((n) => (n < 2 ? Math.min : Math.max)(...parts.map((p) => p.bbox[n]))); return nb;
    });
  }
  /** 点群・LOD2の屋根を使うか。手で直した建物（高さ・外周・一部の高さ・斜線や屋根の形）は手直しを優先する。shape：'pc'＝手直しと合わせて使う／'box'＝使わない */
  const hasManual = (cuts, sl) => !!(cuts?.length || (sl && (sl.kind || sl.roof || sl.abs)));
  function wantPc(b, ch, cuts, sl) {
    const ed = S.edits?.[b.id], sh = ch?.shape ?? ed?.shape;
    if (!b.pc?.length || b.userItem || sh === 'box' || Number.isFinite(ed?.H) || Number.isFinite(ch?.H) || ch?.ring || S.road?.up?.[b.id] != null) return false;
    return !hasManual(cuts, sl) || (sh === 'pc' && !hasManual(null, sl));
  }
  /** 細い切れ端か（平均の幅が30cm未満）。屋根の外周と建物の外周の数cm〜10cmのずれで、バルコニーの前に壁が残らないように捨てる */
  const thinRing = (xy) => { let p = 0; xy.forEach((q, i) => { const r = xy[(i + 1) % xy.length]; p += Math.hypot(r[0] - q[0], r[1] - q[1]); }); return Math.abs(ringArea(xy)) * 2 < 0.3 * p; };
  /**
   * 点群の屋根を使う印を付ける。flH：階の高さの割り出しに使う高さ（屋上の塔屋などで階の位置が変わらないように、これまでの高さのまま）。
   * ただし、おもな屋根（高い方から面積の1/4が入る高さ）がこれまでの高さと2m以上違う建物は、おもな屋根の高さにする
   */
  function usePcOf(b) {
    const ps = b.pc.map((p) => ({ h: p.h, a: Math.abs(ringArea(p.xy)) })).sort((x, y) => y.h - x.h), A = ps.reduce((t, p) => t + p.a, 0);
    let s = 0, m = ps[0].h; for (const p of ps) { m = p.h; s += p.a; if (s >= A / 4) break; }
    return { usePc: true, flH: Math.abs(m - b.H) >= 2 ? Math.round(m * 100) / 100 : b.H, H: Math.round(ps[0].h * 100) / 100 };
  }
  function composeList(scen) {
    const out = [];
    for (const b0 of (S.baseList || []).concat(extraBuildings())) {
      const b = scen?.changes?.[b0.id] ? b0 : recessed(b0);
      const ch = scen?.changes?.[b.id];
      const cuts0 = b.userItem ? b.userItem.cuts : b.cuts;
      const slope0 = b.userItem ? b.userItem.slope : b.slopeEdit;
      if (b.mmodel) { out.push(b); continue; }
      if (!ch && wantPc(b, null, cuts0, slope0)) { out.push(applyShape({ ...b, ...usePcOf(b) }, cuts0, slope0)); continue; }
      if (!ch) { out.push(cuts0?.length || slope0 || b.useLod2 ? applyShape({ ...b }, cuts0, slope0) : b); continue; }
      const r = ch.ring ? { ...b.r, g: [ch.ring] } : b.r;
      const nb = ch.ring ? mkBuilding(b.id, r, b.userItem ? { userItem: b.userItem, kind: b.kind } : {}) : { ...b };
      nb.H = Number.isFinite(ch.H) ? ch.H : b.H;
      nb.useLod2 = !!b.useLod2 && !Number.isFinite(ch.H) && !ch.ring; // 高さや外周を変えたら、LOD2の形は使わない
      nb.top = nb.base + nb.H; nb.lod1H = b.lod1H; nb.estimated = b.estimated;
      nb.deleted = !!ch.deleted || b.deleted; nb.state = 'scen'; nb.scenChanged = true;
      Object.assign(nb, recessed(nb)); if (nb.mmodel) { out.push(nb); continue; } // 図面から作った形は、高さの変更などより優先する
      // 建て替え（外周の変更）では元の部分の高さ・屋根の斜線は使わない
      // 検討プランで変えた一部の高さ・斜線はそのプランの値を使う（0 は「斜線なし」）。建て替え（外周の変更）では元の部分の高さ・屋根の斜線は使わない
      const cutsE = 'cuts' in ch ? ch.cuts : (ch.ring ? null : cuts0);
      const slopeE = 'slope' in ch ? (ch.slope || null) : (ch.ring ? null : slope0);
      if (!nb.deleted && wantPc(b, ch, cutsE, slopeE)) Object.assign(nb, usePcOf(b));
      out.push(applyShape(nb, cutsE, slopeE));
    }
    for (const a of scen?.added || []) {
      if (a.ex) { // この検討プランだけに入れた地図にない既存建物
        const base = Number.isFinite(a.base) ? a.base : (S.groundZ ?? 0);
        const r = { g: [a.ring], b: base, t: base + a.H, h: a.H, s: a.floors ?? null, u: 'added', y: null, c: a.created?.slice(0, 10) ?? null, ht: null, l2: 0, w: null };
        const nb = mkBuilding(a.id, r, { userItem: a, kind: 'extra' });
        nb.H = a.H; nb.top = base + a.H; nb.lod1H = a.H; nb.estimated = false; nb.deleted = false; nb.state = 'added';
        out.push(a.levels?.length > 1 ? applyLevels(nb, a.levels, a.slope) : applyShape(nb, a.cuts, a.slope));
        continue;
      }
      const base = S.groundZ ?? 0;
      const r = { g: [a.ring], b: base, t: base + a.H, h: a.H, s: a.floors ?? null, u: 'plan', y: null, c: null, ht: null, l2: 0, w: null };
      const nb = mkBuilding(a.id, r, { planned: true, plan: a, userItem: a, kind: 'plan' });
      nb.H = a.H; nb.top = base + a.H; nb.lod1H = a.H; nb.estimated = false; nb.deleted = false; nb.state = 'plan';
      // 計画地に建っている既存建物は、この検討プランでは取り壊したものとする
      nb.demolished = [];
      if (a.demolish !== false) {
        for (let i = 0; i < out.length; i++) {
          const o = out[i];
          if (o.deleted || o.kind === 'plan') continue;
          // 既存建物の半分以上が計画建物に入る、または計画建物の4分の1以上が既存建物の中にある（後退して小さく建てる場合）
          if (overlapRatio(o.xy, o.bbox, nb.xy, nb.bbox) < 0.5 && overlapRatio(nb.xy, nb.bbox, o.xy, o.bbox) < 0.25) continue;
          out[i] = { ...o, deleted: true, state: 'scen', demolishedBy: a.name };
          nb.demolished.push(o.id);
        }
      }
      out.push(Array.isArray(a.levels) && a.levels.length > 1 ? applyLevels(nb, a.levels, a.slope) : applyShape(nb, a.cuts, a.slope));
    }
    const hide = new Set(out.flatMap((b) => (b.deleted ? [] : b.mmodel?.hide || []))); // 図面の形に含まれている所が、地図では別の建物になっているとき
    if (hide.size) out.forEach((b, i) => { if (hide.has(b.id)) out[i] = { ...b, deleted: true, state: 'scen' }; });
    return out.concat(attachBuildings(out), railBuildings(out));
  }
  /** ルーフバルコニーの手すり壁：陸屋根の屋上の外周と、上の階が乗っていない下の階の屋上の外周に、厚さ12cmの壁を立てる */
  function railBuildings(list) {
    const out = [];
    for (const host of list) {
      const rl = host.slope?.rail;
      if (!rl || rl.wall === false || !(rl.h > 0) || host.deleted || host.kind === 'attach') continue;
      const lv = (host.levelParts || [{ xy: host.xy, base: host.base, top: host.top }]).slice().sort((p, q) => p.base - q.base);
      const flat = host.slope?.roof?.type === 'flat';
      let k = 0;
      lv.forEach((p, i) => {
        const up = lv[i + 1] && Math.abs(lv[i + 1].base - p.top) < 0.2 ? lv[i + 1] : null;
        if (!up && !(flat && i === lv.length - 1)) return; // 最上階は陸屋根のときだけ
        if (up && p.shedK) return; // はみ出した部分を下屋（片流れ）にした階には手すり壁を立てない
        const xy = p.xy; let ar = 0; for (let j = 0; j < xy.length; j++) { const a = xy[j], c = xy[(j + 1) % xy.length]; ar += a[0] * c[1] - c[0] * a[1]; }
        const sg = ar > 0 ? 1 : -1;
        for (let j = 0; j < xy.length; j++) {
          const a = xy[j], c = xy[(j + 1) % xy.length], ex = c[0] - a[0], ey = c[1] - a[1], L = Math.hypot(ex, ey); if (L < 0.2) continue;
          const nx = (sg * ey) / L, ny = (-sg * ex) / L; // 外向き
          // 上の階が乗っている部分を除いた区間に立てる（25cmごとに調べる）
          const n = Math.max(1, Math.ceil(L / 0.25)); let s0 = null;
          const flush = (t0, t1) => {
            if ((t1 - t0) * L < 0.2) return;
            const p0 = [a[0] + ex * t0, a[1] + ey * t0], p1 = [a[0] + ex * t1, a[1] + ey * t1], T = 0.12;
            const ring = [p0, p1, [p1[0] - nx * T, p1[1] - ny * T], [p0[0] - nx * T, p0[1] - ny * T]];
            const b0 = p.top, t0z = p.top + rl.h;
            const nb = mkBuilding(`${host.id}#rail#${k++}`, { g: [ringLL(ring)], b: b0, t: t0z, h: rl.h, s: null, u: 'attach' }, { kind: 'attach', host: host.id, ground: host.base });
            nb.xy = ring; nb.H = rl.h; nb.top = t0z; nb.lod1H = rl.h; nb.estimated = false; nb.deleted = false; nb.state = 'attach';
            out.push(nb);
          };
          const cov = (tm) => (up ? pointInRing(a[0] + ex * tm - nx * 0.3, a[1] + ey * tm - ny * 0.3, up.xy) : false); // 辺の少し内側が上の階の中か
          // 上の階の壁との境目を、前後の調べた点のあいだで詰めて求める（手すり壁を上の階の壁まで届かせる）
          const edgeT = (t0, t1) => { const c0 = cov(t0); for (let it = 0; it < 24; it++) { const tm = (t0 + t1) / 2; if (cov(tm) === c0) t0 = tm; else t1 = tm; } return (t0 + t1) / 2; };
          for (let q = 0; q < n; q++) {
            const tm = (q + 0.5) / n, covered = cov(tm);
            const tb = q === 0 ? 0 : edgeT((q - 0.5) / n, tm);
            if (!covered && s0 == null) s0 = tb;
            if (covered && s0 != null) { flush(s0, tb); s0 = null; }
          }
          if (s0 != null) flush(s0, 1);
        }
      });
    }
    return out;
  }

  /** バルコニー・庇の付く壁（外周が変わって辺の番号が合わなくなったら、向きの近い壁） */
  function attachEdge(b, a) {
    const ring = ringAt(b, a.z);
    if (Number.isInteger(a.edge) && a.edge >= 0 && a.edge < ring.length) return a.edge;
    return placeWindow(ring, a.az ?? 180, 0.5, null)?.edge ?? -1;
  }
  /**
   * 床の高さを決める前に付けたバルコニー・庇を1回だけ付け直す：バルコニーは付いている階の床と同じ高さ（床から0m）、
   * 庇は前の初期値（地面から2.7・5.7・8.7m）のものだけその階の床から2.2m。自分で入れ直したもの・新しいものは zfix で印を付けてそのまま
   */
  function fixAttachZ(host, items) {
    let ch = false;
    for (const a of items) {
      if (a.zfix) continue;
      a.zfix = 1; ch = true;
      if (a.kind === 'balcony') a.z = Math.round(flAt(host, flIdx(lvOf(host), a.z + 0.3)) * 1000) / 1000;
      else if (a.kind === 'eave' && [2.7, 5.7, 8.7].some((v) => Math.abs(a.z - v) < 0.01)) a.z = Math.round((flAt(host, flIdx(lvOf(host), a.z - 2.2 + 0.3)) + 2.2) * 1000) / 1000;
    }
    if (ch && !S.viewOnly) autoSave(['att'], saveAtt);
  }
  /**
   * 下屋・パラペット（建物の低い部分の上に載せる）：囲んだ範囲 a.ring の中心の下にある建物の部分の上端に載せる。
   * 下屋：水下 a.dir（真北から時計回りの度）へ勾配 a.sun 寸で下がる片流れの屋根（軒は上端から a.ofs m）。
   * パラペット：範囲の外周に、上端から高さ a.h の厚さ15cmの壁
   * 返り値：計算用の建物の配列
   */
  /**
   * 階ごとに描いた建物の、屋根のない部分（下の階のうち上の階が乗っていない部分）の一覧。
   * [{ lv: 階の番号（0＝1階）, xy, top: その階の上端の標高, dir: 上の階の壁から外へ向かう向き（8方位の度）, area }]
   */
  function exposedPieces(host) {
    const lp = host.levelParts; if (!lp || lp.length < 2) return [];
    const out = [];
    for (let i = 0; i < lp.length - 1; i++) {
      const p = lp[i], up = lp[i + 1];
      if (Math.abs(up.base - p.top) > 0.2) continue;
      const ucx = up.xy.reduce((t, q) => t + q[0], 0) / up.xy.length, ucy = up.xy.reduce((t, q) => t + q[1], 0) / up.xy.length;
      for (const pc of shedPieces(p.xy, up.xy, 0, 0.1, pcDiff).pieces) {
        let area = 0; for (let j = 0; j < pc.xy.length; j++) { const u = pc.xy[j], v = pc.xy[(j + 1) % pc.xy.length]; area += u[0] * v[1] - v[0] * u[1]; } area = Math.abs(area) / 2; if (area < 0.3) continue;
        // 上の階の壁と接している長さがいちばん長い壁の外向き。接していなければ（角の部分）上の階の中心から見た向き
        let best = null, bestL = 0.1;
        for (const w of wallList(up.xy)) {
          const a0 = up.xy[w.i], a1 = up.xy[(w.i + 1) % up.xy.length], ex = a1[0] - a0[0], ey = a1[1] - a0[1], L = Math.hypot(ex, ey);
          let len = 0;
          for (let j = 0; j < pc.xy.length; j++) {
            const u = pc.xy[j], v = pc.xy[(j + 1) % pc.xy.length];
            const du = Math.abs(((u[0] - a0[0]) * ey - (u[1] - a0[1]) * ex) / L), dv = Math.abs(((v[0] - a0[0]) * ey - (v[1] - a0[1]) * ex) / L);
            if (du > 0.05 || dv > 0.05) continue;
            const tu = ((u[0] - a0[0]) * ex + (u[1] - a0[1]) * ey) / L, tv = ((v[0] - a0[0]) * ex + (v[1] - a0[1]) * ey) / L;
            len += Math.max(0, Math.min(L, Math.max(tu, tv)) - Math.max(0, Math.min(tu, tv)));
          }
          if (len > bestL) { bestL = len; best = w; }
        }
        const pcx = pc.xy.reduce((t, q) => t + q[0], 0) / pc.xy.length, pcy = pc.xy.reduce((t, q) => t + q[1], 0) / pc.xy.length;
        const az = best ? best.az : ((Math.atan2(pcx - ucx, pcy - ucy) * 180) / Math.PI + 360) % 360;
        const pos = ((Math.atan2(pcx - ucx, pcy - ucy) * 180) / Math.PI + 360) % 360; // 上の階の中心から見た位置（呼び名用）
        out.push({ lv: i, xy: pc.xy, top: p.top, dir: (Math.round(az / 45) % 8) * 45, pos: (Math.round(pos / 45) % 8) * 45, area, c: [pcx, pcy] });
      }
    }
    return out;
  }
  /** 一覧の部分に付けた下屋・パラペット（a.auto）に当たる、いまの部分（階の形を直しても中心が入っている部分に合わせる） */
  function pieceOf(host, a) {
    if (!a.auto) return null;
    const [x, y] = S.proj.toXY(a.auto.c[0], a.auto.c[1]);
    return exposedPieces(host).find((pc) => pc.lv === a.auto.lv && pointInRing(x, y, pc.xy)) || null;
  }
  /** 建物のいちばん上の勾配屋根（面は建物の下端からの高さ） */
  function topRoof(host) {
    const rps = (host?.roofPieces || []).filter((r) => r.planes?.length);
    if (!rps.length) return null;
    return rps.slice().sort((p, q) => ((q.base ?? host.base) + q.h) - ((p.base ?? host.base) + p.h))[0];
  }
  /** 屋根の板：屋根の面 planes（cap で頭打ち）から厚さ T だけ下までを、日影の計算用の薄い層と3D用の形にする。b0：高さの基準（標高） */
  const ROOF_T = 0.3; // 厚さの初期値（m）
  const roofT = (a) => (Number.isFinite(a.th) && a.th >= 0.05 && a.th <= 1 ? a.th : ROOF_T);
  function roofSlab(nb, xy, cap, planes, b0, bbox, T = ROOF_T) {
    const parts = [], st = 0.1;
    for (const f of roofFacets(xy, cap, planes)) {
      if (!f.pl) { parts.push({ xy: f.xy, base: b0 + cap - T, top: b0 + cap, bbox: bbox(f.xy) }); continue; }
      const zs = f.xy.map(([x, y]) => planeZ(f.pl, x, y)), z0 = Math.min(...zs), z1 = Math.max(...zs), n = Math.max(1, Math.ceil((z1 - z0) / st));
      for (let i = 0; i < n; i++) { // 高さ10cmごとの帯に分ける
        const lo = z0 + ((z1 - z0) * i) / n, hi = z0 + ((z1 - z0) * (i + 1)) / n, m = (lo + hi) / 2; let r = n === 1 ? f.xy : clipLinear(f.xy, (x, y) => planeZ(f.pl, x, y) - lo + 1e-9); if (r && n > 1) r = clipLinear(r, (x, y) => hi - planeZ(f.pl, x, y) + 1e-9);
        if (r?.length >= 3) parts.push({ xy: r, base: b0 + m - T, top: b0 + m, bbox: bbox(r) });
      }
    }
    nb.parts = parts; nb.roofPieces = [{ xy, h: cap, planes, base: b0, th: T }]; nb.openUnder = true;
  }
  function lroofBuildings(host, a) {
    let xy, b0;
    if (a.auto) { const pc = pieceOf(host, a); if (!pc) return []; xy = pc.xy; b0 = pc.top; }
    else {
      if (!Array.isArray(a.ring) || a.ring.length < 3) return [];
      xy = a.ring.map(([lng, lat]) => S.proj.toXY(lng, lat));
      const cx = xy.reduce((t, p) => t + p[0], 0) / xy.length, cy = xy.reduce((t, p) => t + p[1], 0) / xy.length;
      const under = (host.levelParts || host.parts || [host]).filter((p) => pointInRing(cx, cy, p.xy || host.xy));
      b0 = under.length ? Math.max(...under.map((p) => p.top)) : host.top; // 載せる高さ（標高）
      const tb = a.follow ? topRoof(host)?.base : null; if (Number.isFinite(tb) && host.levelParts?.length > 1) b0 = tb; // 母屋の屋根を延ばす：範囲の真ん中が母屋の上にかかっていても、いちばん上の階の床の高さから上に作る
      if (a.open) for (const p of (host.levelParts || []).filter((q) => q.top > b0 + 0.3 && q.base <= b0 + 0.3)) xy = balSnapWalls(xy, p.xy); // 屋根だけ・母屋の屋根を延ばす：上の階の壁から30cm以内の角は壁の線に合わせる（今の屋根とすき間ができないように）
    }
    const bbox = (r) => { let p = Infinity, q = Infinity, u = -Infinity, t = -Infinity; for (const [x, y] of r) { p = Math.min(p, x); q = Math.min(q, y); u = Math.max(u, x); t = Math.max(t, y); } return [p, q, u, t]; };
    const mk = (k, ring, H) => {
      const nb = mkBuilding(`${host.id}#${a.id}#${k}`, { g: [ringLL(ring)], b: b0, t: b0 + H, h: H, s: null, u: 'attach' }, { kind: 'attach', host: host.id, item: a, ground: host.base });
      nb.xy = ring; nb.H = H; nb.top = b0 + H; nb.lod1H = H; nb.estimated = false; nb.deleted = false; nb.state = 'attach'; nb.bbox = bbox(ring);
      return nb;
    };
    if (a.type === 'parapet') {
      const h = a.h > 0 ? a.h : 0.6, T = 0.15;
      let ar = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; ar += p[0] * q[1] - q[0] * p[1]; }
      const sg = ar > 0 ? 1 : -1, out = [];
      // 上の階の壁に沿った辺には立ち上がりの壁を付けない（屋上から上へ立ち上がる、この建物の部分の外周から15cm以内）
      const ups = (host.levelParts || []).filter((p) => p.top > b0 + 0.3 && p.base <= b0 + 0.3).map((p) => p.xy);
      const dSeg = (c, a0, a1) => { const fx = a1[0] - a0[0], fy = a1[1] - a0[1], L2 = fx * fx + fy * fy || 1, t = Math.max(0, Math.min(1, ((c[0] - a0[0]) * fx + (c[1] - a0[1]) * fy) / L2)); return Math.hypot(a0[0] + fx * t - c[0], a0[1] + fy * t - c[1]); };
      const onUp = (c) => ups.some((r) => r.some((u, k) => dSeg(c, u, r[(k + 1) % r.length]) < 0.15));
      if (!a.auto) for (const r of ups) xy = balSnapWalls(xy, r); // 範囲を描いたパラペット：上の階の壁から30cm以内の角は壁の線に合わせる
      xy.forEach((p, i) => {
        const q = xy[(i + 1) % xy.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.2) return;
        if (onUp(p) && onUp(q) && onUp([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])) return;
        const nx = (sg * ey) / L, ny = (-sg * ex) / L; // 外向き（壁は内側に厚さ15cm）
        out.push(mk(i, [p, q, [q[0] - nx * T, q[1] - ny * T], [p[0] - nx * T, p[1] - ny * T]], h));
      });
      return out;
    }
    if (a.follow) { // 母屋の屋根を延ばす：建物のいちばん上の屋根の面を、描いた範囲の上に続ける（下は軒の高さまで開けておく）
      const tp = topRoof(host); if (!tp) return [];
      const dz = host.base - b0, planes = tp.planes.map((pl) => ({ ...pl, a: pl.a + dz })), cap = tp.h + dz;
      // 今の屋根に重なる分は除く（同じ面が2枚重ならないように）。図形の部品を読み込む前は、描いた範囲のまま（読み込むと作り直される）
      const cut = host.levelParts?.length > 1 && tp.xy ? pcDiff(xy, tp.xy)?.outside : null;
      return (cut || [xy]).filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0.1).flatMap((r, n) => {
        const zs = r.map(([x, y]) => roofZ(planes, x, y, cap)), zLo = Math.min(...zs);
        if (!(cap > 0.3) || !(zLo > 0.3)) return [];
        const nb = mk(n, r, cap), T = roofT(a);
        if (a.tri) { // 三角（下が水平）：いちばん低い軒の所の厚さが T。棟に近いほど厚い
          const bU = b0 + Math.max(0, zLo - T); nb.parts = slopeLayers(r, cap, planes, 0.15).map((l) => ({ xy: l.xy, base: bU, top: b0 + l.h, bbox: bbox(l.xy) })).filter((l) => l.top > bU + 0.01);
          nb.roofPieces = [{ xy: r, h: cap, planes, base: bU }]; nb.openUnder = true;
        } else roofSlab(nb, r, cap, planes, b0, bbox, T);
        nb.lroof = { b0, eave: b0 + zLo, hi: b0 + Math.max(...zs), D: 0, follow: true };
        return [nb];
      });
    }
    // 下屋：水下の向き d へ下がる。いちばん奥（向きの反対側）が水上
    const k = (a.sun > 0 ? a.sun : 3) / 10, ofs = Number.isFinite(a.ofs) ? Math.max(0, a.ofs) : 0;
    const dx = Math.sin(((a.dir ?? 180) * Math.PI) / 180), dy = Math.cos(((a.dir ?? 180) * Math.PI) / 180);
    const ds = xy.map(([x, y]) => dx * x + dy * y), dMin = Math.min(...ds), dMax = Math.max(...ds);
    const hi = ofs + k * (dMax - dMin) + 0.05; // 屋根の板の厚さ5cmを足す（軒でも薄い板が見えるように）
    const planes = [{ a: ofs + 0.05 + k * dMax, bx: -k * dx, by: -k * dy }];
    const nb = mk(0, xy, hi);
    if (a.open) { roofSlab(nb, xy, hi, planes, b0, bbox, 0.17); nb.lroof = { b0, eave: b0 + ofs, hi: b0 + hi - 0.05, D: dMax - dMin }; return [nb]; } // 屋根だけ：軒の高さより下は開けておく（軒裏は軒の高さの12cm下）
    const bU = b0;
    nb.parts = slopeLayers(xy, hi, planes, 0.15).map((l) => ({ xy: l.xy, base: bU, top: b0 + l.h, bbox: bbox(l.xy) }));
    nb.roofPieces = [{ xy, h: hi, planes, base: bU }];
    nb.lroof = { b0, eave: b0 + ofs, hi: b0 + hi - 0.05, D: dMax - dMin };
    return [nb];
  }
  /**
   * 下屋（壁に付ける片流れの屋根）：壁の位置（水上）の高さ a.z（地面から）から、出幅 a.d 先の軒へ勾配 a.sun 寸で下がる、厚さ12cmの屋根。
   * 計算用には、軒の下端から屋根の面までの部分にする
   */
  function shedRoofBuilding(host, a) {
    const e = attachEdge(host, a); if (e < 0) return null;
    const g = annexRect(ringAt(host, a.z), e, (a.pos ?? 50) / 100, a.w, a.d); if (!g) return null;
    const k = (a.sun > 0 ? a.sun : 3) / 10, T = 0.12, rise = k * a.d;
    const b0 = host.base + a.z - rise - T, H = rise + T; // 軒の下端から水上の上面まで
    const nb = mkBuilding(`${host.id}#${a.id}#0`, { g: [ringLL(g.xy)], b: b0, t: b0 + H, h: H, s: null, u: 'attach' }, { kind: 'attach', host: host.id, item: a, ground: host.base });
    nb.xy = g.xy; nb.H = H; nb.top = b0 + H; nb.lod1H = H; nb.estimated = false; nb.deleted = false; nb.state = 'attach';
    const planes = rise > 0.01 ? roofPlanes(g.xy, { type: 'shed', p: g.p, q: g.q, eave: T, ridge: H }) : [];
    const bb = (xy) => { let p = Infinity, q = Infinity, r = -Infinity, t = -Infinity; for (const [x, y] of xy) { p = Math.min(p, x); q = Math.min(q, y); r = Math.max(r, x); t = Math.max(t, y); } return [p, q, r, t]; };
    nb.parts = slopeLayers(g.xy, H, planes, 0.1).map((l) => ({ xy: l.xy, base: b0, top: b0 + l.h, bbox: bb(l.xy) }));
    nb.roofPieces = [{ xy: g.xy, h: H, planes, base: b0 }];
    return nb;
  }
  /** 点で形を描いたバルコニーの形（経度・緯度。なければ null） */
  const balRing = (a) => (a?.kind === 'balcony' && Array.isArray(a.ring) && a.ring.length >= 3 ? a.ring : null);
  const polyArea = (xy) => { let t = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; t += p[0] * q[1] - q[0] * p[1]; } return t / 2; };
  /** バルコニーの床の面積（㎡）。点で描いた形はその面積、四角は幅×出幅 */
  const balAreaOf = (a) => { const r = balRing(a); return r ? Math.abs(polyArea(r.map((q) => S.proj.toXY(...q)))) : a.w * a.d; };
  /**
   * 点で形を描いたバルコニー：床板（厚さ15cm）と、建物の壁に接していない辺の手すり（厚さ10cm、内側）。
   * 返り値は attachPieces と同じ [{ xy, z0, z1 }]（z は地面から）
   */
  /**
   * 点で描いたバルコニーの角を、近く（30cm以内）にある建物の壁の線に合わせる（方眼に合わせて描くと、壁から半マスずれることがあるため）。
   * 壁の線が2本近ければ（へこみの角）その交点、1本ならその線の上へ動かす。xy・wall は平面座標
   */
  function balSnapWalls(xy, wall, tol = 0.3) {
    const lines = wall.map((p, i) => { const q = wall[(i + 1) % wall.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); return L > 0.2 ? { p, ux: ex / L, uy: ey / L, L } : null; }).filter(Boolean);
    return xy.map((v) => {
      const near = [];
      for (const ln of lines) { const t = (v[0] - ln.p[0]) * ln.ux + (v[1] - ln.p[1]) * ln.uy, d = (v[0] - ln.p[0]) * -ln.uy + (v[1] - ln.p[1]) * ln.ux; if (t > -0.5 && t < ln.L + 0.5 && Math.abs(d) <= tol) near.push({ ln, d: Math.abs(d), sd: d }); }
      near.sort((u, w) => u.d - w.d); if (!near.length) return v;
      const a1 = near[0], a2 = near.find((x) => Math.abs(x.ln.ux * a1.ln.uy - x.ln.uy * a1.ln.ux) > 0.5); // 向きの違う（ほぼ直角の）2本目
      if (a2) { const p1 = a1.ln.p, d1 = [a1.ln.ux, a1.ln.uy], p2 = a2.ln.p, d2 = [a2.ln.ux, a2.ln.uy], den = d1[0] * d2[1] - d1[1] * d2[0], s1 = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den, c = [p1[0] + d1[0] * s1, p1[1] + d1[1] * s1]; if (Math.hypot(c[0] - v[0], c[1] - v[1]) <= tol * 1.5) return c; }
      return [v[0] + a1.ln.uy * a1.sd, v[1] - a1.ln.ux * a1.sd];
    });
  }
  function balPolyPieces(host, a) {
    const wall0 = ringAt(host, a.z + 0.3) || host.xy || [];
    const xy = balSnapWalls(balRing(a).map((q) => S.proj.toXY(...q)), wall0), n = xy.length, z = a.z, rail = a.rail ?? 1.1;
    const out = [{ xy, z0: z - 0.15, z1: z }];
    if (!(rail > 0)) return out;
    const wall = wall0, sg = polyArea(xy) > 0 ? 1 : -1, th = 0.1;
    const dSeg = (pt, a0, a1) => { const ex = a1[0] - a0[0], ey = a1[1] - a0[1], L2 = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((pt[0] - a0[0]) * ex + (pt[1] - a0[1]) * ey) / L2)); return Math.hypot(a0[0] + ex * t - pt[0], a0[1] + ey * t - pt[1]); };
    const onWall = (pt) => { for (let i = 0; i < wall.length; i++) if (dSeg(pt, wall[i], wall[(i + 1) % wall.length]) < 0.08) return true; return false; };
    for (let i = 0; i < n; i++) {
      const p = xy[i], q = xy[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.05) continue;
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (onWall(p) && onWall(q) && onWall(m)) continue; // 建物の壁に沿った辺には手すりを付けない
      const ix = (-sg * ey) / L, iy = (sg * ex) / L; // 形の内側へ向く向き
      out.push({ xy: [p, q, [q[0] + ix * th, q[1] + iy * th], [p[0] + ix * th, p[1] + iy * th]], z0: z, z1: z + rail });
    }
    return out;
  }
  /** バルコニーをいまの形（点で描いた形、または四角）の経度・緯度で。形が作れなければ null */
  function balShapeLL(host, a) {
    const r = balRing(a); if (r) return r.map((q) => q.slice());
    const e = attachEdge(host, a); if (e < 0) return null;
    const pc = attachPieces(ringAt(host, a.z), e, (a.pos ?? 50) / 100, a.w, a.d, 'balcony', a.z, 0, null)[0];
    return pc ? ringLL(pc.xy) : null;
  }
  /** 建物に付けたバルコニー・庇を、計算用の宙に浮いた部分（下端・上端の標高つき）にする */
  let roadMemo = null;
  /** 首都高の高架：対象地点から約900m以内の区間。路面の板・側壁は地面から浮いた部分として持つので、下を抜ける光も計算に入る */
  function roadBuildings() {
    if (!S.road || !S.proj) return [];
    if (roadMemo?.p === S.proj && roadMemo.r === S.road) return roadMemo.out;
    const out = [], bb = (xy) => { let p = Infinity, q = Infinity, u = -Infinity, t = -Infinity; for (const [x, y] of xy) { p = Math.min(p, x); q = Math.min(q, y); u = Math.max(u, x); t = Math.max(t, y); } return [p, q, u, t]; };
    for (const r of S.road.r) {
      const [fx, fy] = S.proj.toXY(...r.p[0][0][0]); if (Math.hypot(fx, fy) > 1000) continue;
      const parts = r.p.map(([g, b, t]) => { const xy = g.map(([lng, lat]) => S.proj.toXY(lng, lat)); return { xy, base: b, top: t, bbox: bb(xy) }; });
      const box = [0, 1, 2, 3].map((n) => (n < 2 ? Math.min : Math.max)(...parts.map((p) => p.bbox[n]))), top = Math.max(...parts.map((p) => p.top));
      const nb = mkBuilding(r.i, { g: [r.p[0][0]], b: r.b, t: top, h: top - r.b, s: null, u: 'attach' }, { kind: 'attach', road: true, host: null, ground: r.b });
      nb.xy = parts[0].xy; nb.parts = parts; nb.bbox = box; nb.cx = (box[0] + box[2]) / 2; nb.cy = (box[1] + box[3]) / 2; nb.base = Math.min(...parts.map((p) => p.base)); nb.top = top; nb.H = r.p[0][2] - r.b; nb.lod1H = nb.H; nb.estimated = false; nb.deleted = false; nb.state = 'road';
      out.push(nb);
    }
    roadMemo = { p: S.proj, r: S.road, out }; return out;
  }
  function attachBuildings(list) {
    const out = roadBuildings().slice();
    for (const host of list) {
      const items = S.attach?.[host.id];
      if (!items?.length || host.deleted || host.kind === 'attach') continue;
      fixAttachZ(host, items);
      for (const a of items) {
        if (a.kind === 'lroof') { out.push(...lroofBuildings(host, a)); continue; }
        if (a.kind === 'mmodel') { out.push(...mmParts(host, a)); continue; }
        if (a.kind === 'recess') { const nb = recessBuilding(host, a); if (nb) out.push(nb); continue; } // 既存マンションのバルコニー
        if (a.kind === 'shedroof') { const nb = shedRoofBuilding(host, a); if (nb) out.push(nb); continue; }
        if (!['balcony', 'eave', 'wing', 'parapet'].includes(a.kind)) continue; // 以前の形式（壁から出す下屋など）は使わない
        (balRing(a) ? balPolyPieces(host, a) : attachPieces(ringAt(host, a.z), attachEdge(host, a), (a.pos ?? 50) / 100, a.w, a.d, a.kind, a.z, a.kind === 'balcony' ? (a.rail ?? 1.1) : a.kind === 'parapet' ? (a.h ?? 0.6) : 0, a.kind === 'wing' ? { h: a.h } : a.kind === 'balcony' ? a.wing || null : null)).forEach((pc, k) => {
          const b0 = host.base + pc.z0, t0 = host.base + pc.z1;
          const nb = mkBuilding(`${host.id}#${a.id}#${k}`, { g: [ringLL(pc.xy)], b: b0, t: t0, h: pc.z1 - pc.z0, s: null, u: 'attach' }, { kind: 'attach', host: host.id, item: a, ground: host.base });
          nb.xy = pc.xy; // 平面座標はそのまま使う（経度緯度との往復による誤差を避ける）
          nb.H = pc.z1 - pc.z0; nb.top = t0; nb.lod1H = nb.H; nb.estimated = false; nb.deleted = false; nb.state = 'attach';
          out.push(nb);
        });
      }
    }
    return out;
  }

  function compose() {
    S.buildings = composeList(S.scenario);
    S.byId = new Map(S.buildings.map((b) => [b.id, b]));
    S.baseBuildings = S.compare && S.scenario ? composeList(null) : null;
    S.targetBldg = S.buildings.find((b) => !b.deleted && b.kind !== 'attach' && b.bbox[0] <= 0 && b.bbox[2] >= 0 && b.bbox[1] <= 0 && b.bbox[3] >= 0 && pointInRing(0, 0, b.xyHit || b.xyOuter || b.xy)) || null;
    if (S.selected) S.selected = S.byId.get(S.selected.id) || null;
  }

  // ---------- 建物の種類（一戸建て・マンション）：検討プランごと。現況は場所ごと ----------
  const KIND_KEY = 'fujiya-sunlight-now-mansion', kindLoc = () => (S.target ? `${S.target.lat.toFixed(4)},${S.target.lng.toFixed(4)}` : '');
  const nowKind = load(KIND_KEY, {}) || {}; let viewMansion = false;
  /** マンション用の画面か（間取り・断熱・電気代などを出さず、計算もしない） */
  const isMansion = () => (S.viewOnly ? viewMansion : S.scenario ? !!S.scenario.mansion : !!nowKind[kindLoc()]);
  function showKind() {
    const m = isMansion(); document.body.classList.toggle('mansion', m);
    $('kindHouse').setAttribute('aria-pressed', String(!m)); $('kindMansion').setAttribute('aria-pressed', String(m)); $('kindNote').hidden = !m;
    document.dispatchEvent(new CustomEvent('fs-kind'));
  }
  let kindFlip = null; // いま「一戸建て」から「マンション」に変えた検討プラン
  function setKind(m) {
    if (isMansion() === m) return;
    if (!S.scenario && !S.target) { if (m) nowKind[''] = 1; else delete nowKind['']; showKind(); return; } // 対象物件を指定する前：一覧を出すだけで、保存はしない
    if (S.scenario) { kindFlip = m ? S.scenario.id : null; S.scenario.mansion = m; saveScen(); } else { if (m) nowKind[kindLoc()] = 1; else delete nowKind[kindLoc()]; delete nowKind['']; save(KIND_KEY, nowKind); }
    showKind(); C.refreshAll(); toast(m ? 'マンション用の画面にしました' : '一戸建て用の画面にしました');
  }
  $('kindHouse').addEventListener('click', () => setKind(false)); $('kindMansion').addEventListener('click', () => setKind(true));

  // ---------- 検討プラン ----------
  const scenSelect = $('scenSelect');
  let perfReady = false; // 断熱の選択欄の準備ができたか（WIN_U などの定義より前に呼ばれることがあるため）
  function renderScenList() {
    scenSelect.replaceChildren(el('option', null, '現況（PLATEAUのデータ）'));
    scenSelect.firstChild.value = '';
    for (const sc of S.scenarios) {
      const o = el('option', null, sc.name + (sc.target?.name ? `（${sc.target.name}）` : '')); o.value = sc.id; scenSelect.append(o);
    }
    scenSelect.value = S.scenario?.id || '';
    const on = !!S.scenario;
    $('scenTools').hidden = !on;
    if (perfReady) showCurPerf();
    $('scenMode').textContent = on ? `編集先：検討プラン「${S.scenario.name}」` : '編集先：現況のデータ修正';
    $('scenMode').className = on ? 'mode scen' : 'mode';
    $('scenCompare').checked = S.compare;
    renderPlanList(); undoPlanChanged?.(); showKind();
  }
  function setScenario(id) {
    $('renameBox').hidden = true;
    S.scenario = S.scenarios.find((s) => s.id === id) || null;
    if (!S.scenario) S.compare = false;
    C.applyHeights(); C.refreshAll(); renderScenList();
  }
  /** 検討プランで変えた建物・追加した建物が全部入るように地図を寄せる。該当する建物がなければ false */
  function focusScenario(sc) {
    if (!sc) return false;
    const pts = [];
    // 計画建物があれば計画建物だけに寄せる（離れた既存建物の変更まで入れると遠くなる）。なければ変えた建物に寄せる
    for (const a of sc.added || []) if (!a.ex) for (const p of a.ring || []) pts.push(p);
    if (!pts.length) {
      for (const id of Object.keys(sc.changes || {})) {
        const b = S.byId.get(id); if (!b) continue;
        for (const [x, y] of b.xy) pts.push(S.proj.toLL(x, y));
      }
      for (const a of sc.added || []) for (const p of a.ring || []) pts.push(p);
    }
    if (!pts.length) return false;
    let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
    for (const [lng, lat] of pts) { w = Math.min(w, lng); e = Math.max(e, lng); so = Math.min(so, lat); n = Math.max(n, lat); }
    const pad = C.mapPadding();
    const m = 30; // 建物の周りの余白（画面のピクセル）
    map.fitBounds([[w, so], [e, n]], { padding: { top: pad.top + m, left: pad.left + m, right: pad.right + m, bottom: pad.bottom + m }, maxZoom: 20.5, duration: 700 });
    return true;
  }
  // 検討プランを選んだら、そのプランで変えた建物・追加した建物を地図の中心に寄せる。
  // ほかの物件のプランなら、先にその物件の場所へ移動する。変更がまだないプランは対象物件を中心にする
  scenSelect.addEventListener('change', async () => {
    if (LK) lookEnd(false, '検討プランを切り替えた'); // 眺めている途中でプランを変えたら、眺めるのを終える
    const sc = S.scenarios.find((x) => x.id === scenSelect.value);
    // 検討プランを選んだら、その年の冬至の12時で表示する
    if (sc) { S.ymd = seasonalPoints(new Date().getFullYear()).winter.ymd; S.minutes = 720; }
    const t = sc?.target;
    const far = t && Number.isFinite(t.lat) && Number.isFinite(t.lng) && (!S.target
      || Math.hypot((t.lat - S.target.lat) * 111000, (t.lng - S.target.lng) * 111000 * Math.cos((t.lat * Math.PI) / 180)) > 1);
    if (!far) {
      setScenario(scenSelect.value);
      if (sc && !focusScenario(sc) && S.target) map.easeTo({ center: [S.target.lng, S.target.lat], duration: 600, padding: C.mapPadding() });
      selPlan(sc);
      return;
    }
    S.scenario = sc; renderScenList();
    toast(`検討プラン「${sc.name}」の物件（${t.name || '対象物件'}）へ移動します`);
    await C.setTarget(t.lat, t.lng, { name: t.name, address: t.address });
    renderScenList();
    if (S.scenario === sc) { focusScenario(sc); selPlan(sc); }
  });
  /** 検討プランを選んだら、対象物件の建物を選ぶ（青枠・窓の一覧・冷暖房負荷がその建物になる）。対象地点に建物がなければ計画建物（1棟目） */
  function selPlan(sc) {
    if (!sc) return;
    if (S.targetBldg && S.byId.get(S.targetBldg.id) && !S.targetBldg.deleted) { C.selectBuilding(S.targetBldg.id); return; }
    const a = sc.added?.find((x) => !x.ex) || sc.added?.[0];
    if (a && S.byId.get(a.id)) C.selectBuilding(a.id);
  }
  // 新規作成するプランの断熱性能の選択欄（初期値：等級5・窓 Low-E複層 2.33・ドア ジエスタ2 k4）
  /** 選択欄の窓のU値（「手入力」なら入力欄の数字） */
  const planDoorU = (pre) => ($(pre + 'Door').value === 'man' ? Number($(pre + 'DoorU').value) : DOOR_U[$(pre + 'Door').value]?.u ?? DOOR_U.k4.u);
  const planWinU = (pre) => ($(pre + 'Win').value === 'man' ? Number($(pre + 'WinU').value) : WIN_U[$(pre + 'Win').value]?.u ?? U_DEF);
  /** 窓の種類・等級を変えたとき、窓ガラスの欄を合わせる（dbl：一般複層のサッシ。遮熱型・断熱型の選択は、Low-Eのサッシどうしならそのまま） */
  const glFit = (dbl) => { if (dbl) $('curGl').value = 'd'; else if ($('curGl').value === 'd') $('curGl').value = 's'; };
  const fillPerfSel = () => {
    const opt = (sel, items, cur) => { for (const [k, t] of items) { const o = el('option', null, t); o.value = k; sel.append(o); } sel.value = cur; };
    for (const [g, w, d] of [['scenGrade', 'scenWin', 'scenDoor'], ['curGrade', 'curWin', 'curDoor']]) {
      opt($(g), [['g3', '等級4未満'], ['g4', '等級4（UA 0.87）'], ['g5', '等級5（UA 0.60）'], ['g6', '等級6（UA 0.46）']], 'g5');
      opt($(w), [...Object.entries(WIN_U).map(([k, v]) => [k, `${v.name}（U ${v.u.toFixed(2)}）`]), ['man', '手入力']], 'std');
      $(w).addEventListener('change', () => { $(w + 'URow').hidden = $(w).value !== 'man'; });
      if (g === 'curGrade') { // 窓ガラス（日射熱の入りやすさ）。窓を一般複層のサッシにしたら一般複層、Low-Eのサッシに戻したら遮熱型にする
        opt($('curGl'), Object.entries(GLASS_T).map(([k, v]) => [k, v.name]), 's');
        $(w).addEventListener('change', () => { glFit($(w).value === 'al2'); });
      }
      opt($(d), [...Object.entries(DOOR_U).map(([k, v]) => [k, `${v.name}（U ${v.u.toFixed(2)}）`]), ['man', '手入力']], 'k4');
      $(d).addEventListener('change', () => { $(d + 'URow').hidden = $(d).value !== 'man'; });
      $(g).addEventListener('change', () => { // 等級6は窓・ドアも高断熱のものに。等級4・5は今までの初期値に戻す
        const gv = $(g).value; // 等級4未満はアルミ＋一般複層・アルミ製ドア、等級4はアルミ＋一般複層（仕様基準の窓 U4.7相当）
        $(w).value = gv === 'g6' ? 'tw2' : gv === 'g3' || gv === 'g4' ? 'al2' : 'std'; $(d).value = gv === 'g6' ? 'st1' : gv === 'g3' ? 'al' : 'k4'; $(w + 'URow').hidden = true; $(d + 'URow').hidden = true;
        if (g === 'curGrade') glFit(gv === 'g3' || gv === 'g4');
      });
    }
    // 選んでいる検討プランの断熱（既存のプランもここで変えられる）
    const applyCur = (ev) => {
      const sc = S.scenario; if (!sc) return;
      const grade = $('curGrade').value, old = sc.perf?.grade || 'g5', oldWinU = sc.perf?.winU ?? U_DEF, oldGt = glassT(sc.perf?.gl);
      if ($('curWin').value === 'man' && !(Number($('curWinU').value) >= 0.3 && Number($('curWinU').value) <= 7)) { toast('窓のU値は0.3〜7で入力してください'); return; }
      if ($('curDoor').value === 'man' && !(Number($('curDoorU').value) >= 0.3 && Number($('curDoorU').value) <= 7)) { toast('玄関ドアのU値は0.3〜7で入力してください'); return; }
      sc.perf = { grade, winU: planWinU('cur'), doorU: planDoorU('cur'), win: $('curWin').value, door: $('curDoor').value, gl: glassKey($('curGl').value, $('curWin').value) };
      saveScen();
      if (grade !== old) { // このプランの建物の冷暖房負荷の断熱仕様も、等級に合わせる（手入力にしている建物はそのまま）
        const G = GRADE_SPEC[grade];
        const ids = [...(sc.added || []).map((a) => a.id), S.targetBldg?.id].filter(Boolean); // 追加した建物と対象物件の建物
        for (const id of ids) { const c = loadStore[id]; if (c && c.spec) { c.spec = grade; c.uW = G.wall; c.uC = G.ceil; c.uR = G.ceil; c.uF = G.floor; c.pg = grade; } }
        save(LOAD_KEY, loadStore);
      }
      // 窓のU値が変わったら、手で入れた窓も含めてすべての窓（玄関ドアを除く）をその値にそろえる
      if (Math.abs(sc.perf.winU - oldWinU) > 1e-9) {
        const man = Object.values(S.windows || {}).flat().filter((x) => !isDoor(x) && Number.isFinite(x.uv));
        if (man.length && confirm(`窓ごとにU値を手で入れた窓が${man.length}か所あります。これらも ${sc.perf.winU.toFixed(2)} にそろえますか？\n（キャンセルすると、その窓は手で入れた値のままです）`)) { for (const x of man) delete x.uv; saveWin(); }
      }
      // 窓ガラスを変えたら、窓ごとにガラスを選んだ窓もそろえるか聞く
      if (glassT(sc.perf.gl) !== oldGt) {
        const man = Object.values(S.windows || {}).flat().filter((x) => !isDoor(x) && (GLASS[x.gl] || Number.isFinite(x.eta)));
        if (man.length && confirm(`窓ごとにガラス（η値）を選んだ窓が${man.length}か所あります。これらも「${GLASS_T[glassT(sc.perf.gl)].name}」にそろえますか？\n（キャンセルすると、その窓は選んだガラスのままです）`)) { for (const x of man) { delete x.gl; delete x.eta; } saveWin(); }
      }
      renderWindows(); C.scheduleDraw(); showCurPerf();
      if (ev?.isTrusted !== false) toast(`検討プラン「${sc.name}」の断熱を変更しました`); // 仕様に合わせて自動でそろえたときは出さない
    };
    for (const id of ['curGrade', 'curWin', 'curGl', 'curDoor', 'curWinU', 'curDoorU']) $(id).addEventListener('change', (e) => setTimeout(() => (e.auto ? autoSave(['scen', 'load', 'win'], () => applyCur(e)) : applyCur(e)), 0)); // 等級を変えたときの窓・ドアの切り替えのあとで
  };
  /** 選んでいる検討プランの断熱の欄を出す（記録のない既存のプランは等級5・窓2.33・ドア2.04） */
  const showCurPerf = () => {
    const sc = S.scenario; $('scenPerfEdit').hidden = $('scenPerfInfo').hidden = !sc || !!S.viewOnly; if (!sc) return;
    const p = sc.perf || {};
    if ($('scenPerfNow')) setTimeout(() => { const t = (id) => $(id).selectedOptions[0]?.textContent || ''; $('scenPerfNow').textContent = `${t('curGrade')}・窓 ${$('curWin').value === 'man' ? `U ${$('curWinU').value}` : t('curWin')}・ガラス ${t('curGl')}・玄関ドア ${$('curDoor').value === 'man' ? `U ${$('curDoorU').value}` : t('curDoor')}`; }, 0);
    $('curGrade').value = p.grade || 'g5';
    $('curWin').value = p.win || Object.keys(WIN_U).find((k) => Math.abs(WIN_U[k].u - (p.winU ?? U_DEF)) < 1e-6) || 'man';
    $('curWinU').value = String(p.winU ?? U_DEF); $('curWinURow').hidden = $('curWin').value !== 'man';
    $('curGl').value = glassT(p.gl);
    $('curDoor').value = p.door || Object.keys(DOOR_U).find((k) => Math.abs(DOOR_U[k].u - (p.doorU ?? 2.04)) < 1e-6) || 'man';
    $('curDoorU').value = String(p.doorU ?? 2.04); $('curDoorURow').hidden = $('curDoor').value !== 'man';
  };
  $('scenNew').addEventListener('click', () => {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    if (!(planWinU('scen') >= 0.3 && planWinU('scen') <= 7)) { toast('窓のU値は0.3〜7で入力してください'); return; }
    if (!(planDoorU('scen') >= 0.3 && planDoorU('scen') <= 7)) { toast('玄関ドアのU値は0.3〜7で入力してください'); return; }
    const name = ($('scenName').value || '').trim().slice(0, 40) || `建て替え想定${S.scenarios.length + 1}`;
    const perf = { grade: $('scenGrade').value, winU: planWinU('scen'), doorU: planDoorU('scen'), win: $('scenWin').value, door: $('scenDoor').value, ...(['g3', 'g4'].includes($('scenGrade').value) ? { gl: 'double' } : {}) }; // 等級4未満・等級4はガラスの日射熱も一般複層
    const sc = { id: uid('sc'), name, created: new Date().toISOString(), target: { lat: S.target.lat, lng: S.target.lng, name: S.target.name, address: S.target.address || '' }, changes: {}, added: [], perf, ...(isMansion() ? { mansion: true } : {}) };
    S.scenarios.push(sc); saveScen(); $('scenName').value = '';
    setScenario(sc.id); toast(`検討プラン「${name}」を作成しました`);
  });
  $('scenCopy').addEventListener('click', () => {
    if (!S.scenario) return;
    const sc = JSON.parse(JSON.stringify(S.scenario)); sc.id = uid('sc'); sc.name = `${S.scenario.name}のコピー`; sc.created = new Date().toISOString();
    const idMap = {};
    sc.added.forEach((a) => { const old = a.id; a.id = uid(old.startsWith('ex-') ? 'ex' : 'plan'); idMap[old] = a.id; });
    // 窓・バルコニー・庇も、コピーした検討プランへ写す（建物IDは付け替え）
    const copyScope = (cur) => { const o = {}; for (const [id, list] of Object.entries(cur || {})) o[idMap[id] || id] = JSON.parse(JSON.stringify(list)); return o; };
    WS.all().scopes[sc.id] = copyScope(S.windows); AS.all().scopes[sc.id] = copyScope(S.attach);
    if (nbrStore[S.scenario.id]?.length) { nbrStore[sc.id] = JSON.parse(JSON.stringify(nbrStore[S.scenario.id])).map((v) => ({ ...v, id: uid('nv') })); saveNbr(); } // 周辺の家の窓の位置も写す
    { const a3 = a3Get(); if (a3) { const all = a3All(); all[`${a3Loc()}|${sc.id}`] = JSON.parse(JSON.stringify(a3)); save('fujiya-sunlight-a3', all); } } // A3資料の入力（修繕費・住まいのお金）も写す
    // 冷暖房の設定（エアコンの台数・能力・時間、断熱等級・C値・換気・電気代の単価など）と、階の床の高さも写す。写さないと初期値が入り、同じ家でも電気代・室温が変わってしまう
    { let l = false, f = false; for (const [o, n] of Object.entries(idMap)) { if (loadStore[o]) { loadStore[n] = JSON.parse(JSON.stringify(loadStore[o])); l = true; } if (FLS.b[o]) { FLS.b[n] = FLS.b[o].slice(); f = true; } if (FLS.last?.[o]) { FLS.last[n] = FLS.last[o].slice(); f = true; } } if (l) save(LOAD_KEY, loadStore); if (f) save(FLV_KEY, FLS); }
    S.scenarios.push(sc); saveScen(); saveWin(); saveAtt(); setScenario(sc.id);
  });
  // 名前の変更：今の名前が入った入力欄を開いて書き換える
  $('scenRename').addEventListener('click', () => {
    if (!S.scenario) return;
    $('renameBox').hidden = false;
    const inp = $('renameInput'); inp.value = S.scenario.name; inp.focus(); inp.select();
  });
  const closeRename = () => { $('renameBox').hidden = true; };
  const saveRename = () => {
    if (!S.scenario) { closeRename(); return; }
    const name = ($('renameInput').value || '').trim().slice(0, 40);
    if (!name) { toast('新しい名前を入力してください'); return; }
    S.scenario.name = name; saveScen(); closeRename(); renderScenList(); C.refreshAll();
    toast(`名前を「${name}」に変更しました`);
  };
  $('renameSave').addEventListener('click', saveRename);
  $('renameCancel').addEventListener('click', closeRename);
  $('renameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveRename(); } else if (e.key === 'Escape') closeRename(); });
  $('scenDelete').addEventListener('click', () => {
    if (!S.scenario) return;
    if ($('scenDelete').dataset.confirm !== '1') { $('scenDelete').dataset.confirm = '1'; $('scenDelete').textContent = 'もう一度押すと削除'; setTimeout(() => { $('scenDelete').dataset.confirm = ''; $('scenDelete').textContent = '検討プランを削除'; }, 3000); return; }
    S.scenarios = S.scenarios.filter((s) => s !== S.scenario); saveScen();
    if (nbrStore[S.scenario.id]) { delete nbrStore[S.scenario.id]; saveNbr(); } // 周辺の家の窓の位置（1つ戻すで戻せる）
    $('scenDelete').dataset.confirm = ''; $('scenDelete').textContent = '検討プランを削除';
    setScenario('');
  });
  $('scenCompare').addEventListener('change', (e) => { S.compare = e.target.checked && !!S.scenario; C.applyHeights(); C.refreshAll(); });

  /** 選択中の建物への変更（検討プラン中なら検討プランへ、現況ならデータ修正へ） */
  function editBuilding(b, patch) {
    if (b.userItem) { // 手で追加した建物（計画建物・地図にない既存建物）は、その建物自体を書き換える
      const ui = b.userItem;
      if (patch.ring && ui.levels) { delete ui.levels; } // 外周を全部描き直したら、階ごとの形はやめて1つの形に戻す
      if (Number.isFinite(patch.H)) {
        if (ui.levels?.length > 1) { const f = patch.H / ui.H, h0 = ui.H; ui.levels.forEach((l) => { l.h = Math.round(l.h * f * 100) / 100; }); syncLevelItem(ui); shiftRoof(ui, ui.H - h0); } // 階ごとの建物：各階の高さを同じ割合で変える
        else { ui.H = patch.H; ui.floors = Math.max(1, Math.round(patch.H / 3)); }
      }
      if (patch.ring) { ui.ring = patch.ring; delete ui.rect; }
      if ('slope' in patch) { if (patch.slope) b.userItem.slope = patch.slope; else delete b.userItem.slope; }
      if ('demolish' in patch) b.userItem.demolish = patch.demolish;
      persist(b); C.applyHeights(); C.refreshAll();
      return true;
    }
    if (!S.scenario) return false; // 現況のデータ修正は app.js 側で処理
    {
      const cur = S.scenario.changes[b.id] || {};
      const next = { ...cur, ...patch };
      for (const k of Object.keys(next)) if (next[k] == null || next[k] === false) delete next[k];
      if (next.slope === 0 && !S.edits[b.id]?.slope) delete next.slope; // 現況にも斜線がなければ「斜線なし」の記録は不要
      if (Object.keys(next).length) S.scenario.changes[b.id] = next; else delete S.scenario.changes[b.id];
    }
    saveScen(); C.applyHeights(); C.refreshAll();
    return true;
  }
  function resetBuilding(b) {
    if (b.userItem) return true;
    if (!S.scenario) return false;
    delete S.scenario.changes[b.id]; saveScen(); C.applyHeights(); C.refreshAll();
    return true;
  }

  // 形状の操作（移動・回転）：平面座標の外周を変形して検討プランに保存
  // pt：平面座標の1点を移す関数、deg：回した角度（時計回り。移動だけなら0）
  function transformSelected(pt, deg = 0) {
    const b = S.selected; if (!b) return;
    if (!S.scenario && !b.userItem) { toast('既存建物の形や位置の変更は、検討プランを作成してから行ってください'); return; }
    const it = b.userItem;
    if (!it) { editBuilding(b, { ring: ringLL(b.xy.map(([x, y]) => pt(x, y))) }); return; }
    // 手で追加した建物：外周だけでなく、階ごとの形・一部の高さ・ガレージ・屋根の棟の線・下屋・窓・バルコニーも一緒に動かす
    const LL = (ll) => { const [x, y] = S.proj.toXY(ll[0], ll[1]); return S.proj.toLL(...pt(x, y)); };
    const ringT = (r) => r.map(LL);
    const turn = (az) => Math.round(((((az + deg) % 360) + 360) % 360) * 10) / 10;
    if (it.rect) {
      [it.rect.cx, it.rect.cy] = pt(it.rect.cx, it.rect.cy); it.rect.rot = (it.rect.rot + deg + 360) % 360;
      it.ring = ringLL(rectRing(it.rect.cx, it.rect.cy, it.rect.w, it.rect.d, it.rect.rot));
    } else if (it.levels?.length) { it.levels.forEach((l) => { l.ring = ringT(l.ring); }); syncLevelItem(it); }
    else it.ring = ringT(it.ring);
    for (const c of it.cuts || []) if (Array.isArray(c.ring)) c.ring = ringT(c.ring);
    for (const g of it.garages || []) if (Array.isArray(g.ring)) g.ring = ringT(g.ring);
    for (const v of (it.voids || []).concat(it.deads || [])) if (Array.isArray(v?.ring)) v.ring = ringT(v.ring); // 吹き抜け・デッドスペース
    for (const q of it.parts || []) { if (Array.isArray(q.a)) q.a = LL(q.a); if (Array.isArray(q.b)) q.b = LL(q.b); } // 間仕切り
    for (const q of it.mdoors || []) { if (Array.isArray(q.a)) q.a = LL(q.a); if (Array.isArray(q.b)) q.b = LL(q.b); } // 手で描いたドア
    for (const q of [...(it.doors || []), ...(it.rooms || [])]) if (Array.isArray(q.at)) q.at = LL(q.at); // ドアの種類・部屋の名前の位置
    const sl = it.slope;
    if (sl?.roof && Array.isArray(sl.roof.p) && Array.isArray(sl.roof.q)) sl.roof = { ...sl.roof, p: LL(sl.roof.p), q: LL(sl.roof.q) };
    if (deg && Array.isArray(sl?.roadAz)) sl.roadAz = sl.roadAz.map(turn);
    if (roofLine?.bid === b.id) roofLine = null; // 屋根の欄は、動かしたあとの棟の線を読み直す
    for (const a of S.attach?.[b.id] || []) {
      if (Array.isArray(a.ring)) a.ring = ringT(a.ring);
      if (Array.isArray(a.auto?.c)) a.auto.c = LL(a.auto.c);
      if (deg && Number.isFinite(a.dir)) a.dir = turn(a.dir);
      if (deg && Number.isFinite(a.az)) a.az = turn(a.az);
    }
    if (deg) for (const w of S.windows?.[b.id] || []) if (Number.isFinite(w.az)) w.az = turn(w.az);
    saveAtt(); if (deg) saveWin();
    persist(b); C.applyHeights(); C.refreshAll();
  }
  const move = (dx, dy) => transformSelected((x, y) => [x + dx, y + dy]);
  const rotate = (deg) => {
    const xy = S.selected?.xy; if (!xy?.length || !Number.isFinite(deg)) return;
    const cx = xy.reduce((t, p) => t + p[0], 0) / xy.length, cy = xy.reduce((t, p) => t + p[1], 0) / xy.length;
    const r = (-deg * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
    transformSelected((x, y) => [cx + (x - cx) * c - (y - cy) * sn, cy + (x - cx) * sn + (y - cy) * c], deg);
  };
  document.querySelectorAll('[data-move]').forEach((btn) => btn.addEventListener('click', () => {
    const [dx, dy] = btn.dataset.move.split(',').map(Number); const step = Number($('moveStep').value);
    if (!(step > 0 && step <= 100)) { toast('移動量は0.01〜100mで入力してください'); return; }
    move(dx * step, dy * step);
  }));
  $('moveXY').addEventListener('click', () => {
    const e = Number($('moveE').value || 0), n = Number($('moveN').value || 0);
    if (!Number.isFinite(e) || !Number.isFinite(n) || Math.abs(e) > 100 || Math.abs(n) > 100) { toast('移動距離は-100〜100mで入力してください'); return; }
    if (e === 0 && n === 0) { toast('東へ・北へのどちらかに距離を入力してください'); return; }
    move(e, n);
    const dir = (v, p, m) => (v ? `${v > 0 ? p : m}へ${Math.abs(v)}m` : '');
    toast(`${[dir(e, '東', '西'), dir(n, '北', '南')].filter(Boolean).join('・')}移動しました`);
  });
  $('rotL').addEventListener('click', () => rotate(-Number($('rotStep').value)));
  $('rotR').addEventListener('click', () => rotate(Number($('rotStep').value)));
  // 長方形で建て替える：今の外周を囲む最小の長方形を初期値にし、寸法・高さを変えて置き換える
  $('rbApply').addEventListener('click', () => {
    const b = S.selected; if (!b || b.userItem) return;
    if (!S.scenario) { toast('建て替えは、検討プランを作成してから行ってください'); return; }
    const w = Number($('rbW').value), d = Number($('rbD').value), rot = Number($('rbRot').value) || 0, H = Number($('rbH').value);
    if (!(w > 0 && w <= 200 && d > 0 && d <= 200)) { toast('間口・奥行は0〜200mで入力してください'); return; }
    if (!(H > 0 && H <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    const base = S.selected.rb || minRect(b.xy);
    editBuilding(b, { ring: ringLL(rectRing(base.cx, base.cy, w, d, rot)), H });
    toast('長方形で建て替えました（検討プランに保存）');
  });
  // 形を直す：今の外周を読み込んで、辺・角を引っぱる／長方形を足し引きする
  $('shapeEdit').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    if (!S.scenario && !b.userItem) { toast('既存建物の形の変更は、検討プランを作成してから行ってください'); return; }
    const a = b.userItem;
    const nF = a?.levels?.length > 1 ? a.levels.length : Math.round(a?.floors || (a ? a.H / 3 : 0));
    if (a && nF >= 2) { floorPick(b, nF); return; } // 2階建て以上の計画建物・地図にない建物：全体か、1つの階だけかを選ぶ
    shapeWhole(b);
  });
  function shapeWhole(b) {
    const ring = b.userItem ? b.userItem.ring.map((q) => q.slice()) : ringLL(b.xy);
    loadPC();
    startDraw('reshape', b.id, null, { pieces: [{ op: 'add', ring }], acc: ring, editShape: true });
  }
  /** 「形を直す」で、建物全体か〇階だけかを選ぶボタンを出す */
  function floorPick(b, nF) {
    $('shapeFloorPick')?.remove();
    const a = b.userItem, split = a.levels?.length > 1;
    const box = el('div', 'floor-pick'); box.id = 'shapeFloorPick';
    box.append(el('span', null, 'どこの形を直しますか？ '));
    const btn = (t, fn) => { const x = el('button', 'mini', t); x.type = 'button'; x.addEventListener('click', () => { box.remove(); fn(); }); box.append(x); };
    if (!split) btn('建物全体', () => shapeWhole(b));
    for (let i = 0; i < nF; i++) btn(`${i + 1}階だけ`, () => {
      if (!split && !splitLevels(b, nF)) return;
      levelFix(S.byId.get(b.id) || b, i);
    });
    btn('やめる', () => {});
    $('shapeEdit').closest('.row').after(box);
  }
  /** 同じ外周・同じ高さの階に分ける（総2階・総3階で入れた計画建物） */
  function splitLevels(b, k) {
    const a = b.userItem;
    const fh = Math.round((a.H / k) * 100) / 100;
    if (!(fh >= 2 && fh <= 10)) { toast(`1階あたり${fh}mになります。階数を変えてください（1階あたり2〜10m）`); return false; }
    if (a.cuts?.length && !confirm('「一部の高さを変える（ポーチ・下屋など）」の設定は、階ごとに分けると外れます。分けますか？')) return false;
    const ring = a.ring.map((q) => q.slice());
    a.levels = Array.from({ length: k }, (_, i) => ({ ring: ring.map((q) => q.slice()), h: i === k - 1 ? Math.round((a.H - fh * (k - 1)) * 100) / 100 : fh }));
    delete a.cuts;
    syncLevelItem(a); persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
    return true;
  }
  /** i階だけ形を直す */
  function levelFix(b, i) {
    const a = b.userItem, lv = a.levels[i];
    const ring = lv.ring.map((q) => q.slice());
    loadPC();
    startDraw('relevel', b.id, null, { li: i, ref: a.levels.filter((_, k) => k !== i).map((x) => x.ring), pieces: [{ op: 'add', ring }], acc: ring, editShape: true });
  }
  $('reshape').addEventListener('click', () => {
    if (!S.selected) return;
    if (!S.scenario && !S.selected.userItem) { toast('既存建物の外周の描き直しは、検討プランを作成してから行ってください'); return; }
    startDraw('reshape', S.selected.id);
  });

  // ---------- 新築建物の配置 ----------
  function ensureScenario(defaultName) {
    if (S.scenario) return S.scenario;
    const sc = { id: uid('sc'), name: defaultName, created: new Date().toISOString(), target: { lat: S.target.lat, lng: S.target.lng, name: S.target.name, address: S.target.address || '' }, changes: {}, added: [] };
    S.scenarios.push(sc); saveScen(); S.scenario = sc;
    toast(`検討プラン「${defaultName}」を作成し、そこに追加します`);
    return sc;
  }
  // 地図にない既存建物を、選んでいる検討プランだけに追加する（ほかの検討プランには入らない）
  async function addExtra(ring, rect, H) {
    const sc = ensureScenario(`検討プラン${S.scenarios.length + 1}`);
    const n = sc.added.filter((a) => a.ex).length + 1;
    const it = { id: uid('ex'), ex: true, name: `地図にない建物${n}`, ring, rect: rect || undefined, H, floors: Math.max(1, Math.round(H / 3)), created: new Date().toISOString() };
    sc.added.push(it); saveScen();
    C.applyHeights(); C.refreshAll(); renderScenList(); C.selectBuilding(it.id);
    toast(`地図にない既存建物を検討プラン「${sc.name}」に追加しました`);
    // その場所の地盤の高さ（国土地理院の標高）を取得して反映する
    const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
    try {
      const r = await (await fetch(`https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${c[0]}&lat=${c[1]}&outtype=JSON`)).json();
      if (Number.isFinite(Number(r.elevation))) { it.base = Number(r.elevation); saveScen(); C.applyHeights(); C.refreshAll(); }
    } catch { /* 取得できなければ対象地点の地盤を使う */ }
  }
  const addKind = () => $('addKind').value;
  $('addKind').addEventListener('change', () => { $('demolishNewRow').hidden = addKind() === 'extra'; });
  function addPlan(ring, rect, H, levels, fl1) {
    if (addKind() === 'extra') { addExtra(ring, rect, H); return; }
    const sc = ensureScenario('新築計画');
    const a = { id: uid('plan'), name: `計画建物${sc.added.length + 1}`, ring, rect: rect || undefined, H, floors: levels?.length || Math.max(1, Math.round(H / 3)), demolish: $('demolishNew').checked };
    if (levels?.length > 1) { a.levels = levels; if (Number.isFinite(fl1)) a.fl1 = fl1; }
    sc.added.push(a); saveScen();
    C.applyHeights(); C.refreshAll(); renderScenList();
    C.selectBuilding(a.id);
    const n = S.byId.get(a.id)?.demolished?.length || 0;
    if (n) toast(`計画地の既存建物${n}棟を、この検討プランでは取り壊した扱いにしました`);
  }
  // ---------- 敷地（検討プランごと。建物を入れる前に、地図で敷地を囲んで登録する） ----------
  // 保存形式：検討プランの site = { ring: [[経度, 緯度], …] }。日影の計算には使わない（面積・辺の長さの確認と、建物を置くときの目安）
  const siteOf = (sc = S.scenario) => (Array.isArray(sc?.site?.ring) && sc.site.ring.length >= 3 ? sc.site.ring : null);
  const TSUBO = 0.3025;
  /** 敷地の面積（㎡）と、各辺の長さ・外側の向き */
  function siteStats(ring) {
    const xy = ring.map((q) => S.proj.toXY(...q)), n = xy.length; let ar = 0;
    for (let i = 0; i < n; i++) { const a = xy[i], b = xy[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; }
    const sg = ar >= 0 ? 1 : -1;
    const sides = xy.map((a, i) => { const b = xy[(i + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1]; return { len: Math.hypot(ex, ey), az: ((Math.atan2(sg * ey, -sg * ex) * 180) / Math.PI + 360) % 360, a: ring[i], b: ring[(i + 1) % n] }; });
    return { area: Math.abs(ar) / 2, sides, xy };
  }
  const areaTxt = (a) => `${a.toFixed(2)}㎡（${(a * TSUBO).toFixed(2)}坪）`;
  const siteMarks = [];
  let siteTool = null, siteDraft = null, siteLenOn = load('fujiya-sunlight-sitelen', true) !== false; // siteDraft：入力途中の辺の長さ・面積（欄を作り直しても消えないように）
  const sideNo = (i) => (i < 20 ? String.fromCharCode(0x2460 + i) : `(${i + 1})`);
  /** 地図に敷地の線を出す層（2Dでは建物の上、3Dでは立体の下に置いて、建物に隠れるようにする） */
  function siteLayers() {
    try {
      if (!map.getSource('site')) {
        if (!map.getSource('draft')) return false; // 地図の準備がまだ
        map.addSource('site', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'site-case', type: 'line', source: 'site', layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.9 } });
        map.addLayer({ id: 'site-line', type: 'line', source: 'site', layout: { 'line-join': 'round' }, paint: { 'line-color': '#0a7d3c', 'line-width': 3 } });
      }
      const before = S.view3d && map.getLayer('three3d') ? 'three3d' : undefined;
      map.moveLayer('site-case', before); map.moveLayer('site-line', before);
      if (!before) for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id); // 描いている線は敷地の線より手前
      return true;
    } catch (e) { console.warn(e); return false; }
  }
  /** 敷地の線・辺の長さ・面積の欄を、いまの検討プランに合わせて出し直す */
  function renderSite() {
    const box = $('siteInfo'); if (!box) return;
    const ring = S.viewOnly || !S.target ? null : siteOf();
    for (const m of siteMarks.splice(0)) m.remove();
    if (siteLayers()) map.getSource('site').setData({ type: 'FeatureCollection', features: ring && !siteTool ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...ring, ring[0]] } }] : [] });
    $('siteDraw').textContent = ring ? '敷地を直す' : '敷地を囲む'; $('siteDel').hidden = !ring; $('siteMove').hidden = !ring;
    $('siteTo').textContent = S.scenario ? `登録先：検討プラン「${S.scenario.name}」` : '検討プランを選んでいないときは、新しい検討プラン「新築計画」を作って登録します';
    box.replaceChildren();
    if (!ring) return;
    const st = siteStats(ring);
    box.append(el('p', 'site-area', `敷地面積 ${areaTxt(st.area)}`));
    // チラシ・測量図の数字に合わせる：分かっている辺の長さと土地面積を入れる（空欄の辺は成り行き）
    const sc = S.scenario, n = ring.length;
    if (!siteDraft || siteDraft.id !== sc.id || siteDraft.n !== n) { const f = sc.site.flyer; siteDraft = { id: sc.id, n, lens: Array.from({ length: n }, (_, i) => (Array.isArray(f?.lens) && f.lens.length === n ? String(f.lens[i] ?? '') : '')), area: f?.area ? String(f.area) : '' }; }
    const hl = (i) => { if (S.drawMode || roadPick) return; fpDraft(i == null ? [] : [{ type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: [st.sides[i].a, st.sides[i].b] } }]); };
    const form = el('div', 'site-form'); form.append(el('b', null, 'チラシ・測量図の数字に合わせる'));
    const grid = el('div', 'site-grid');
    st.sides.forEach((sd, i) => {
      const inp = el('input'); inp.type = 'number'; inp.step = '0.01'; inp.min = '0.3'; inp.max = '500'; inp.inputMode = 'decimal'; inp.placeholder = sd.len.toFixed(2); inp.value = siteDraft.lens[i]; inp.setAttribute('aria-label', `${sideNo(i)}${dirName(sd.az)}側の辺の長さ（m）`);
      inp.addEventListener('input', () => { siteDraft.lens[i] = inp.value; }); inp.addEventListener('focus', () => hl(i)); inp.addEventListener('blur', () => hl(null));
      const l = el('label', 'inline', `${sideNo(i)} ${dirName(sd.az)}側 `); l.append(inp, el('span', 'heat-unit', `m（いま ${sd.len.toFixed(2)}）`)); grid.append(l);
    });
    const ai = el('input'); ai.type = 'number'; ai.step = '0.01'; ai.min = '1'; ai.max = '100000'; ai.inputMode = 'decimal'; ai.placeholder = st.area.toFixed(2); ai.value = siteDraft.area; ai.addEventListener('input', () => { siteDraft.area = ai.value; });
    const al = el('label', 'inline', '土地面積 '); al.append(ai, el('span', 'heat-unit', `㎡（いま ${st.area.toFixed(2)}）`)); grid.append(al);
    const go = el('button', 'primary', 'この寸法・面積に合わせる'); go.type = 'button'; go.addEventListener('click', siteFit);
    form.append(grid, go, el('p', 'hint', 'チラシや測量図に書いてある辺の長さ・土地面積を入れて押すと、囲んだ位置と向きはなるべくそのままに、敷地の形をその数字に直します。分かっている数字だけ入れてください（空欄の辺は成り行きです）。欄を選ぶと、その辺を地図に青く示します。'));
    box.append(form);
    const cb = el('input'), lb = el('label', 'check'); cb.type = 'checkbox'; cb.checked = siteLenOn; lb.append(cb, ' 地図に辺の長さを出す（2D表示のとき）');
    cb.addEventListener('change', () => { siteLenOn = cb.checked; try { localStorage.setItem('fujiya-sunlight-sitelen', JSON.stringify(siteLenOn)); } catch { /* 保存できない環境 */ } renderSite(); });
    box.append(lb, el('p', 'hint', '面積と辺の長さは、地図（航空写真）の上で囲んだ形から計算した数字です。チラシや測量図の数字と違うときは、上の欄に数字を入れて合わせるか、「敷地を直す」で角を動かしてください。'));
    if (siteLenOn && !siteTool && !S.looking && !S.view3d) for (const sd of st.sides) {
      if (sd.len < 0.3) continue;
      siteMarks.push(new maplibregl.Marker({ element: el('div', 'len-label site', `${sideNo(st.sides.indexOf(sd))} ${sd.len.toFixed(2)}m`) }).setLngLat([(sd.a[0] + sd.b[0]) / 2, (sd.a[1] + sd.b[1]) / 2]).addTo(map));
    }
  }
  /** 入力した辺の長さ・土地面積に、敷地の形を合わせる（位置と向きはなるべくそのまま） */
  function siteFit() {
    const sc = S.scenario, ring = siteOf(sc); if (!ring || !siteDraft || siteDraft.id !== sc.id || siteDraft.n !== ring.length) return;
    const num = (v) => (String(v).trim() === '' ? null : Number(v)), lens = siteDraft.lens.map(num), area = num(siteDraft.area);
    if (lens.every((v) => v == null) && area == null) { toast('辺の長さか土地面積を、1つ以上入れてください'); return; }
    const badL = lens.findIndex((v) => v != null && !(v >= 0.3 && v <= 500));
    if (badL >= 0) { toast(`${sideNo(badL)}の辺の長さは、0.3〜500mの数字で入れてください`); return; }
    if (area != null && !(area >= 1 && area <= 100000)) { toast('土地面積は、1〜100,000㎡の数字で入れてください'); return; }
    const xy0 = ring.map((q) => S.proj.toXY(...q)); let r;
    try { r = fitSite(xy0, lens, area); } catch (e) { console.warn(e); r = null; }
    if (!r || !r.xy.every((p) => p.every(Number.isFinite)) || selfCross(r.xy) || r.xy.some((p, i) => Math.hypot(p[0] - xy0[i][0], p[1] - xy0[i][1]) > 60)) { toast('この数字では敷地の形を作れませんでした。数字を確かめるか、「敷地を直す」で角の位置を近づけてから、もう一度押してください'); return; }
    const off = [...lens.map((v, i) => (v != null && Math.abs(r.lens[i] - v) > 0.015 ? `${sideNo(i)} ${r.lens[i].toFixed(2)}m（入力 ${v.toFixed(2)}m）` : null)), area != null && Math.abs(r.area - area) > 0.05 ? `面積 ${r.area.toFixed(2)}㎡（入力 ${area.toFixed(2)}㎡）` : null].filter(Boolean);
    const big = lens.some((v, i) => v != null && Math.abs(r.lens[i] - v) > Math.max(0.05, v * 0.02)) || (area != null && Math.abs(r.area - area) > area * 0.02);
    if (big) { toast(`入れた数字どうしが合わないため、形を変えませんでした（いちばん近い形でも ${off.join('・')}）。辺の番号と数字を確かめてください。分からない辺は空欄にできます`); return; } // 差が大きい（2%超）ときは、どの数字にも合わない形になるので変えない
    sc.site = { ring: r.xy.map((p) => S.proj.toLL(...p).map((v) => Math.round(v * 1e8) / 1e8)), flyer: { lens: lens.map((v) => v ?? ''), area: area ?? '' } }; saveScen(); fpDraft(); renderSite();
    toast(off.length ? `入れた数字どうしが少し合わないため、いちばん近い形にしました：${off.join('・')}` : `敷地を入力した数字に合わせました（${areaTxt(r.area)}）`);
  }
  /** 地図で押した点（経度・緯度）が、登録した敷地の角に画面の上で px 以内なら、その角に合わせる（合わなければそのまま） */
  function siteSnap(ll, px = 16) {
    const ring = siteOf(); if (!ring) return ll;
    const p = map.project(ll); let best = null, bd = px;
    for (const q of ring) { const s = map.project(q), d = Math.hypot(s.x - p.x, s.y - p.y); if (d <= bd) { bd = d; best = q; } }
    return best ? best.slice() : ll;
  }
  /** 敷地を囲む・直す：角を順にクリック。角の□は引っぱって動かせる。線の上をクリックすると角を足す */
  function siteStart() {
    if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; }
    if (roadPick || S.drawMode || siteTool) { toast('いまの操作を終えてから押してください'); return; }
    if (S.looking) { toast('眺めるのを終えてから押してください'); return; }
    const sc0 = S.scenario, init = siteOf(), fixed = !!init, pts = init ? init.map((q) => q.slice()) : [], hs = [];
    let sel = -1, skip = false;
    C.setDrawView(true); map.setMaxZoom(23); document.body.classList.add('drawing');
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id);
    const bar = el('div', 'fp-bar'), msg = el('b'), mk = (t, fn, c) => { const b = el('button', c || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const end = () => { roadPick = null; siteTool = null; bar.remove(); for (const m of hs.splice(0)) m.remove(); fpDraft(); showLenLabels([]); map.off('moveend', onMove); document.body.classList.remove('drawing'); C.setDrawView(false); map.setMaxZoom(S.view3d ? 22 : 20); C.openSheet?.(true); renderSite(); };
    const done = mk('完了（敷地を登録）', () => {
      if (pts.length < 3) { toast('角を3点以上クリックしてください'); return; }
      const xy = pts.map((q) => S.proj.toXY(...q)); if (selfCross(xy)) { toast('敷地の線が交差しています。角を引っぱって直してください'); return; }
      if (S.scenario !== sc0) { end(); toast('検討プランが変わったため、登録をやめました'); return; }
      const sc = ensureScenario('新築計画'); sc.site = { ring: pts.map((q) => [Math.round(q[0] * 1e8) / 1e8, Math.round(q[1] * 1e8) / 1e8]) }; saveScen();
      end(); renderScenList(); renderSite();
      toast(`敷地を登録しました（${areaTxt(siteStats(sc.site.ring).area)}）。続けて、下の「建物の追加」で建物を入れます`);
    }, 'primary');
    const back = mk('1点戻す', () => { pts.pop(); sel = -1; for (const m of hs.splice(pts.length)) m.remove(); paint(); }), del = mk('選んだ角を消す', () => { if (sel >= 0 && pts.length > 3) { pts.splice(sel, 1); sel = -1; paint(); } });
    const onMove = () => paint();
    function paint(hover) {
      const closed = pts.length >= 3, fs = [];
      if (closed) fs.push({ type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });
      if (pts.length >= 2) fs.push({ type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: closed ? [...pts, pts[0]] : pts } });
      const segs = []; for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]); if (closed) segs.push([pts[pts.length - 1], pts[0], fixed ? '' : 'close']);
      if (hover && !fixed && pts.length) { fs.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [pts[pts.length - 1], hover] } }); segs.push([pts[pts.length - 1], hover, 'hover']); }
      fpDraft(fs); showLenLabels(segs, null, closed ? pts : null);
      if (hover) return; // マウスを動かしている間は線だけ
      while (hs.length > pts.length) hs.pop().remove();
      pts.forEach((q, i) => {
        let m = hs[i];
        if (!m) {
          m = new maplibregl.Marker({ element: el('div', 'rect-handle'), draggable: true }).setLngLat(q).addTo(map); hs[i] = m;
          m.getElement().addEventListener('click', (ev) => { ev.stopPropagation(); if (m._moved) { m._moved = false; return; } const k = hs.indexOf(m); sel = sel === k ? -1 : k; paint(); });
          m.on('dragstart', () => { m._moved = true; });
          m.on('drag', () => { const k = hs.indexOf(m), ll = m.getLngLat(); if (k >= 0) { pts[k] = [ll.lng, ll.lat]; m._drag = true; paint(); m._drag = false; } });
          m.on('dragend', () => { setTimeout(() => { m._moved = false; }, 50); skip = true; setTimeout(() => { skip = false; }, 80); });
        }
        m.getElement().classList.toggle('base', i === sel);
        if (!m._drag) m.setLngLat(q);
      });
      back.hidden = fixed || !pts.length; del.hidden = !(sel >= 0 && pts.length > 3);
      const a = closed ? siteStats(pts).area : 0;
      msg.textContent = closed ? `敷地面積 約${areaTxt(a)}・${pts.length}辺。${fixed ? '角の□を引っぱると動かせます。線の上をクリックすると角を足せます。' : '続けて角をクリックするか、角の□を引っぱって直します。'}よければ「完了」` : pts.length ? `敷地の角を順にクリックしてください（${pts.length}点）。3点以上で面積が出ます` : '敷地の角を、ひと回り順にクリックしてください（航空写真を大きく拡大できます。地図はドラッグで動かせます）';
    }
    roadPick = { move: (ll) => { if (!fixed && pts.length && !skip) paint(ll); }, click: (ll) => {
      if (skip) return;
      const p = map.project(ll);
      if (pts.length >= 3) { // 線の上（画面の上で10px以内）を押したら、そこに角を足す
        let best = null;
        for (let i = 0; i < pts.length; i++) { const A = map.project(pts[i]), B = map.project(pts[(i + 1) % pts.length]), ex = B.x - A.x, ey = B.y - A.y, t = Math.max(0, Math.min(1, ((p.x - A.x) * ex + (p.y - A.y) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(A.x + ex * t - p.x, A.y + ey * t - p.y); if (d <= 10 && t > 0.03 && t < 0.97 && (!best || d < best.d)) best = { d, i, t }; }
        if (best) { const a = pts[best.i], b = pts[(best.i + 1) % pts.length]; pts.splice(best.i + 1, 0, [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t]); for (const m of hs.splice(0)) m.remove(); sel = best.i + 1; paint(); return; }
      }
      if (fixed) { toast('角の□を引っぱって動かすか、線の上をクリックして角を足してください'); return; }
      if (pts.length && Math.hypot(...((q) => [q.x - p.x, q.y - p.y])(map.project(pts[pts.length - 1]))) < 4) return; // 同じ所の2度押し
      pts.push(ll); paint();
    } };
    siteTool = { end };
    bar.append(msg, done, back, del, mk('やめる', end)); document.body.append(bar);
    map.on('moveend', onMove);
    renderSite(); paint();
    if (fixed) { let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity; for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); } try { map.fitBounds([[w, so], [e, n]], { padding: { top: Math.min(250, Math.round(map.getContainer().clientHeight * 0.35)), bottom: 60, left: 60, right: 60 }, maxZoom: 20.5, pitch: 0, bearing: 0, duration: 500 }); } catch { /* 画面が小さいとき */ } }
    else map.easeTo({ center: [S.target.lng, S.target.lat], zoom: Math.max(map.getZoom(), 19.5), pitch: 0, bearing: 0, duration: 400 });
    C.openSheet?.(false);
  }
  $('siteDraw').addEventListener('click', siteStart);
  const siteBusy = () => { if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return true; } if (roadPick || S.drawMode || siteTool) { toast('いまの操作を終えてから押してください'); return true; } if (S.looking) { toast('眺めるのを終えてから押してください'); return true; } return false; };
  // ---------- 道路の幅・敷地の2点間を測る（当社用・2D表示のときだけ。保存はしない） ----------
  /** 道路の片側の線を2点でなぞり、反対側の線をクリックすると、直角に測った幅を出す。two：敷地を測る（2点の間の距離をそのまま出す）。□は引っぱって直せる */
  function measureStart(two) {
    const N = two ? 2 : 3; // 押す点の数
    if (S.viewOnly || S.view3d || siteBusy()) return;
    const pts = [], hs = []; let skip = false, lab = null;
    C.setDrawView(true); map.setMaxZoom(23); document.body.classList.add('drawing');
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id);
    const bar = el('div', 'fp-bar'), msg = el('b'), mk = (t, fn, c) => { const b = el('button', c || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const line = (a, b, p = {}) => ({ type: 'Feature', properties: p, geometry: { type: 'LineString', coordinates: [a, b] } }), xy = (q) => S.proj.toXY(...q);
    const cut = (n) => { pts.length = Math.min(pts.length, n); for (const m of hs.splice(pts.length)) m.remove(); paint(); };
    const back = mk('1点戻す', () => cut(pts.length - 1)), again = mk(two ? '測り直す' : '別の道路を測る', () => cut(0));
    const end = () => { $('view3d').removeEventListener('click', end); roadPick = null; bar.remove(); lab?.remove(); for (const m of hs.splice(0)) m.remove(); fpDraft(); document.body.classList.remove('drawing'); C.setDrawView(false); map.setMaxZoom(S.view3d ? 22 : 20); C.openSheet?.(true); };
    $('view3d').addEventListener('click', end); // 測っている間に3D表示へ切り替えたら終わる
    function paint(hover) {
      const q = hover && pts.length < N ? [...pts, hover] : pts, fs = []; lab?.remove(); lab = null;
      let r = null;
      if (two && q.length === 2) {
        const A = xy(q[0]), B = xy(q[1]); r = { w: Math.hypot(B[0] - A[0], B[1] - A[1]) }; fs.push(line(q[0], q[1]));
        lab = new maplibregl.Marker({ element: el('div', 'len-label hover', `約${r.w.toFixed(1)}m`) }).setLngLat([(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]).addTo(map);
      } else if (q.length >= 2) fs.push(line(q[0], q[1], q.length > 2 || !hover ? { acc: 1 } : {}));
      if (q.length === 3 && (r = roadWidth(...q.map(xy)))) {
        const f = S.proj.toLL(...r.foot); fs.push(line(f, q[2]));
        lab = new maplibregl.Marker({ element: el('div', 'len-label hover', `約${r.w.toFixed(1)}m`) }).setLngLat([(f[0] + q[2][0]) / 2, (f[1] + q[2][1]) / 2]).addTo(map);
      }
      fpDraft(fs);
      if (hover) return; // マウスを動かしている間は線と数字だけ
      pts.forEach((p, i) => {
        if (hs[i]) { if (!hs[i]._drag) hs[i].setLngLat(p); return; }
        const m = hs[i] = new maplibregl.Marker({ element: el('div', 'rect-handle'), draggable: true }).setLngLat(p).addTo(map);
        m.getElement().addEventListener('click', (ev) => ev.stopPropagation());
        m.on('drag', () => { const ll = m.getLngLat(), o = pts[i]; pts[i] = [ll.lng, ll.lat]; if (!two && i < 2 && pts.length > 1 && !roadWidth(xy(pts[0]), xy(pts[1]), xy(pts[0]))) pts[i] = o; m._drag = true; paint(); m._drag = false; });
        m.on('dragend', () => { m.setLngLat(pts[i]); skip = true; setTimeout(() => { skip = false; }, 80); });
      });
      back.hidden = !pts.length; again.hidden = pts.length < N;
      msg.textContent = two ? (!pts.length ? '① 測りたい線の端をクリックしてください（大きく拡大すると合わせやすくなります）' : pts.length === 1 ? '② もう一方の端をクリックしてください' : `距離 約${r.w.toFixed(1)}m（地図上の目安）。□を引っぱると直せます。続けてほかの線の端をクリックすると、次の線を測れます`) : !pts.length ? '① 道路の片側の線の上を、1か所クリックしてください（大きく拡大すると合わせやすくなります）' : pts.length === 1 ? '② 同じ側の線の上で、少し離れた所をもう1か所クリックしてください。長くなぞるほど正確です'
        : pts.length === 2 ? '③ 反対側の線をクリックしてください。なぞった線から直角に幅を測ります' : `道路の幅 約${r ? r.w.toFixed(1) : '—'}m（地図上の目安）。□を引っぱると直せます。ほかの所をクリックすると、同じ線からそこまでの幅を測ります`;
    }
    roadPick = { move: (ll) => { if (pts.length && pts.length < N && !skip) paint(siteSnap(ll)); }, click: (ll0) => {
      if (skip) return; const ll = siteSnap(ll0);
      if (two && pts.length === 2) cut(0); // 次の線を測り始める
      if (two && pts.length && segLen(pts[0], ll) < 0.1) return; // 同じ所の2度押し
      if (!two && pts.length === 1 && !roadWidth(xy(pts[0]), xy(ll), xy(ll))) { toast('1点目から50cm以上離れた所をクリックしてください'); return; }
      if (pts.length === 3) pts[2] = ll; else pts.push(ll);
      paint();
    } };
    bar.append(msg, el('span', 'hint', two ? '地図・航空写真には誤差があります。正確な寸法は、測量図と現地で確認してください。' : '地図・航空写真には誤差があり、認定幅員ではありません。4m以上あるかどうかなどは、役所の道路台帳と現地で確認してください。'), back, again, mk('終わる', end, 'primary')); document.body.append(bar);
    paint();
    map.easeTo({ center: [S.target.lng, S.target.lat], zoom: Math.max(map.getZoom(), 19.5), pitch: 0, bearing: 0, duration: 400 });
    C.openSheet?.(false);
  }
  $('roadMeasure').addEventListener('click', () => measureStart(false));
  $('siteMeasure').addEventListener('click', () => measureStart(true));
  // ---------- 敷地を動かす・回す（あとから配置を変える。計画建物も一緒に動かせる） ----------
  function siteMoveStart() {
    if (siteBusy()) return; const sc = S.scenario, ring = siteOf(sc); if (!ring) return;
    const xy0 = ring.map((q) => S.proj.toXY(...q)), c = [xy0.reduce((t, q) => t + q[0], 0) / xy0.length, xy0.reduce((t, q) => t + q[1], 0) / xy0.length];
    let dx = 0, dy = 0, deg = 0; // deg：時計回り（右回り）が正
    const T = (x, y) => { const r = (-deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r); return [c[0] + (x - c[0]) * cs - (y - c[1]) * sn + dx, c[1] + (x - c[0]) * sn + (y - c[1]) * cs + dy]; };
    const plans = (sc.added || []).filter((a) => !a.ex);
    C.setDrawView(true); map.setMaxZoom(23); document.body.classList.add('drawing');
    const bar = el('div', 'fp-bar site-move'), msg = el('b'), mk = (t, fn, cl, title) => { const b = el('button', cl || null, t); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', fn); return b; };
    const sel = (list, def, unit) => { const e = el('select'); for (const v of list) { const o = el('option', null, `${v}${unit}`); o.value = v; e.append(o); } e.value = def; return e; };
    const stepS = sel([0.01, 0.05, 0.1, 0.5, 1, 5], 0.1, 'm'), angS = sel([0.1, 0.5, 1, 5, 90], 1, '°');
    const tg = el('input'), tl = el('label', 'check'); tg.type = 'checkbox'; tg.checked = plans.length > 0; tl.append(tg, ` 計画建物（${plans.length}棟）も一緒に動かす`); tl.hidden = !plans.length;
    const h = new maplibregl.Marker({ element: el('div', 'rect-handle site-grab'), draggable: true }).setLngLat(S.proj.toLL(...c)).addTo(map); h.getElement().title = '引っぱると敷地が動きます';
    function paint(keep) {
      const r = ringLL(xy0.map((q) => T(...q))), fs = [{ type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } }, { type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } }];
      if (tg.checked) for (const a of plans) { const b = S.byId.get(a.id); if (b?.xy) { const br = ringLL(b.xy.map((q) => T(...q))); fs.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...br, br[0]] } }); } }
      fpDraft(fs); if (!keep) h.setLngLat(S.proj.toLL(c[0] + dx, c[1] + dy));
      const mv = [Math.abs(dx) >= 0.005 && `${dx > 0 ? '東' : '西'}へ${Math.abs(dx).toFixed(2)}m`, Math.abs(dy) >= 0.005 && `${dy > 0 ? '北' : '南'}へ${Math.abs(dy).toFixed(2)}m`, Math.abs(deg) >= 0.05 && `${deg > 0 ? '右' : '左'}回りに${Math.abs(deg).toFixed(1)}°`].filter(Boolean);
      msg.textContent = mv.length ? `敷地を動かしています：${mv.join('・')}。よければ「完了」` : '敷地を動かす・回す：矢印と回転のボタンで少しずつ動かすか、真ん中の□を引っぱって動かします（緑が動かしたあとの敷地）';
    }
    const end = () => { roadPick = null; siteTool = null; bar.remove(); h.remove(); fpDraft(); document.body.classList.remove('drawing'); C.setDrawView(false); map.setMaxZoom(S.view3d ? 22 : 20); C.openSheet?.(true); renderSite(); };
    const nud = (ax, ay) => () => { const st = Number(stepS.value); dx = Math.round((dx + ax * st) * 1000) / 1000; dy = Math.round((dy + ay * st) * 1000) / 1000; paint(); };
    const rot = (k) => () => { deg = Math.round((deg + k * Number(angS.value)) * 10) / 10; paint(); };
    h.on('drag', () => { const ll = h.getLngLat(), p = S.proj.toXY(ll.lng, ll.lat); dx = p[0] - c[0]; dy = p[1] - c[1]; paint(true); });
    tg.addEventListener('change', () => paint());
    const done = mk('完了', () => {
      if (S.scenario !== sc || !siteOf(sc)) { end(); toast('検討プランが変わったため、動かすのをやめました'); return; }
      const moved = Math.abs(dx) >= 0.005 || Math.abs(dy) >= 0.005 || Math.abs(deg) >= 0.05, withB = tg.checked && plans.length > 0, selId = S.selected?.id || null;
      end(); if (!moved) return;
      sc.site = { ...sc.site, ring: xy0.map((q) => S.proj.toLL(...T(...q)).map((v) => Math.round(v * 1e8) / 1e8)) }; saveScen();
      let nb = 0;
      if (withB) for (const a of plans) { const b = S.byId.get(a.id); if (!b) continue; S.selected = b; transformSelected(T, deg); nb++; } // 窓・バルコニー・屋根なども一緒に動く
      if (nb) C.selectBuilding(selId && S.byId.get(selId) ? selId : plans[0].id);
      renderSite(); toast(`敷地${nb ? `と計画建物${nb}棟` : ''}を動かしました（「1つ戻す」で戻せます）`);
    }, 'primary');
    const g1 = el('span', 'site-mv-g'), g2 = el('span', 'site-mv-g');
    g1.append(el('span', 'heat-sub', '移動'), mk('←', nud(-1, 0), 'mini', '西へ'), mk('↑', nud(0, 1), 'mini', '北へ'), mk('↓', nud(0, -1), 'mini', '南へ'), mk('→', nud(1, 0), 'mini', '東へ'), stepS);
    g2.append(el('span', 'heat-sub', '回転'), mk('↺', rot(-1), 'mini', '左回り'), mk('↻', rot(1), 'mini', '右回り'), angS);
    roadPick = { move: () => {}, click: () => {} }; siteTool = { end };
    bar.append(msg, g1, g2, tl, done, mk('元に戻す', () => { dx = dy = deg = 0; paint(); }), mk('やめる', end)); document.body.append(bar);
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id);
    renderSite(); paint();
    { let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity; for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); } try { map.fitBounds([[w, so], [e, n]], { padding: { top: Math.min(250, Math.round(map.getContainer().clientHeight * 0.35)), bottom: 60, left: 60, right: 60 }, maxZoom: 20.5, pitch: 0, bearing: 0, duration: 500 }); } catch { /* 画面が小さいとき */ } }
    C.openSheet?.(false);
  }
  $('siteMove').addEventListener('click', siteMoveStart);
  // ---------- チラシの敷地図から敷地を取り込む（敷地図で角を順にクリック → 寸法か面積で大きさを決める → 地図で道路側の2点を合わせて置く） ----------
  $('siteFlyer').addEventListener('click', () => { if (!siteBusy()) $('siteFile').click(); });
  $('siteFile').addEventListener('change', async (e) => {
    const fs = [...(e.target.files || [])]; e.target.value = ''; if (!fs.length) return;
    toast('チラシを開いています…');
    try { siteFlyerStart(await fprPages(fs)); } catch (err) { console.error(err); toast('チラシを開けませんでした（PDF・JPEG・PNGを選んでください）'); }
  });
  function siteFlyerStart(pages) {
    const ov = el('div', 'fpr'), left = el('div', 'fpr-view'), side = el('div', 'fpr-side'), cv = el('canvas'), cx = cv.getContext('2d'); left.append(cv); ov.append(left, side); document.body.append(ov);
    let pg = 0, page = null, zoom = 1, pts = [], spg = 0, lens = [], area = '', mode = 'site', bpts = []; // mode：'site' 敷地の角を選ぶ／'bldg' 建物の角を選ぶ。bpts：敷地図に描いてある建物の角
    const cache = new Map(), close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
    const back = () => { if (mode === 'bldg') { if (bpts.length) { bpts.pop(); panel(); draw(); } return; } if (pts.length) { pts.pop(); lens.length = Math.min(lens.length, pts.length); if (pts.length < 3) { bpts = []; mode = 'site'; } panel(); draw(); } };
    const onKey = (e) => { if (ov.hidden) return; const t = e.target; if (t && ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName)) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopImmediatePropagation(); back(); } }; document.addEventListener('keydown', onKey, true);
    async function goPage(i) {
      pg = Math.max(0, Math.min(pages.length - 1, i)); const want = pg; page = cache.get(want) || null; zoom = 1; panel(); draw(); if (page) return;
      try { const c = await pages[want].get(); cache.set(want, c); for (const k of [...cache.keys()]) if (cache.size > 2 && k !== want && k !== pg) cache.delete(k); if (pg === want) { page = c; panel(); draw(); } } catch (err) { console.error(err); toast('このページを開けませんでした'); }
    }
    const num = (v) => (String(v ?? '').trim() === '' ? null : Number(v));
    /** いまの入力から、敷地の形（m。1点目が原点、北が上ではなく図面の上が y の正）を作る。{ xy, note } か { err } */
    function shape() {
      const n = pts.length; if (n < 3) return { err: '敷地の角を3点以上クリックしてください' };
      const L = Array.from({ length: n }, (_, i) => num(lens[i])), A = num(area);
      const bad = L.findIndex((v) => v != null && !(v >= 0.3 && v <= 500)); if (bad >= 0) return { err: `${sideNo(bad)}の辺の長さは、0.3〜500mの数字で入れてください` };
      if (A != null && !(A >= 1 && A <= 100000)) return { err: '土地面積は、1〜100,000㎡の数字で入れてください' };
      const px = pts.map((p, i) => { const q = pts[(i + 1) % n]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }); let apx = 0; for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; apx += p[0] * q[1] - q[0] * p[1]; } apx = Math.abs(apx) / 2;
      const gl = L.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
      if (!gl.length && A == null) return { err: '大きさを決めるために、辺の長さか土地面積を1つ以上入れてください' };
      if (!(apx > 100)) return { err: '敷地の角が近すぎます。敷地図を拡大して、角をクリックし直してください' };
      const k = gl.length ? gl.reduce((t, i) => t + L[i], 0) / gl.reduce((t, i) => t + px[i], 0) : Math.sqrt(A / apx); // 1ピクセルあたりの長さ（m）
      const toM = (p) => [(p[0] - pts[0][0]) * k, -(p[1] - pts[0][1]) * k], xy = pts.map(toM); if (selfCross(xy)) return { err: '敷地の線が交差しています。角を、ひと回りの順にクリックし直してください' };
      let bxy = null;
      if (bpts.length) { if (bpts.length < 3) return { err: '建物の角は3点以上クリックしてください（入れないときは「建物の角を消す」）' }; bxy = bpts.map(toM); if (selfCross(bxy)) return { err: '建物の線が交差しています。建物の角を、ひと回りの順にクリックし直してください' }; }
      let r = null; try { r = fitSite(xy, L, A); } catch (e) { console.warn(e); }
      const okFit = r && r.xy.every((p) => p.every(Number.isFinite)) && !selfCross(r.xy) && !L.some((v, i) => v != null && Math.abs(r.lens[i] - v) > Math.max(0.05, v * 0.02)) && !(A != null && Math.abs(r.area - A) > A * 0.02);
      return { bxy, xy: okFit ? r.xy : xy, note: okFit ? '' : '入れた数字どうしが合わないため、囲んだ形のまま大きさだけ合わせました。登録のあと「敷地」の欄で数字を確かめてください', flyer: { lens: L.map((v) => v ?? ''), area: A ?? '' } };
    }
    const fit = () => { const k = Math.min((left.clientWidth - 24) / page.width, (left.clientHeight - 24) / page.height) * zoom; cv.width = Math.round(page.width * k); cv.height = Math.round(page.height * k); return k; };
    function draw() {
      if (!page) { cv.width = 520; cv.height = 120; cx.fillStyle = '#fff'; cx.fillRect(0, 0, 520, 120); cx.fillStyle = '#555'; cx.font = '16px sans-serif'; cx.fillText('ページを開いています…', 20, 64); return; }
      const k = fit(); cx.imageSmoothingQuality = 'high'; cx.drawImage(page, 0, 0, cv.width, cv.height);
      if (spg !== pg || !pts.length) return;
      const P = (p) => [p[0] * k, p[1] * k], text = (t, p, c) => { cx.font = 'bold 15px sans-serif'; cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.strokeText(t, ...p); cx.fillStyle = c; cx.fillText(t, ...p); };
      cx.beginPath(); pts.forEach((p, i) => (i ? cx.lineTo(...P(p)) : cx.moveTo(...P(p)))); if (pts.length >= 3) { cx.closePath(); cx.fillStyle = 'rgba(10,125,60,.14)'; cx.fill(); } cx.strokeStyle = '#0a7d3c'; cx.lineWidth = 3; cx.stroke();
      if (pts.length >= 2) { cx.beginPath(); cx.moveTo(...P(pts[0])); cx.lineTo(...P(pts[1])); cx.strokeStyle = '#1e7bd6'; cx.lineWidth = 6; cx.stroke(); } // 最初の辺（地図で合わせる辺）
      pts.forEach((p, i) => { const [x, y] = P(p); cx.beginPath(); cx.arc(x, y, 6, 0, 7); cx.fillStyle = i < 2 ? '#1e7bd6' : '#0a7d3c'; cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.stroke(); if (i < 2) text(`角${i + 1}`, [x + 9, y - 9], '#1e7bd6'); });
      if (pts.length >= 3) pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; text(sideNo(i), [((p[0] + q[0]) / 2) * k - 7, ((p[1] + q[1]) / 2) * k + 5], '#075c2c'); });
      if (bpts.length) { // 建物（赤）
        cx.beginPath(); bpts.forEach((p, i) => (i ? cx.lineTo(...P(p)) : cx.moveTo(...P(p)))); if (bpts.length >= 3) { cx.closePath(); cx.fillStyle = 'rgba(200,16,46,.14)'; cx.fill(); } cx.strokeStyle = '#c8102e'; cx.lineWidth = 3; cx.stroke();
        bpts.forEach((p) => { const [x, y] = P(p); cx.beginPath(); cx.arc(x, y, 5, 0, 7); cx.fillStyle = '#c8102e'; cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.stroke(); });
        text('建物', [P(bpts[0])[0] + 8, P(bpts[0])[1] - 8], '#c8102e');
      }
    }
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); if (!page) return; const r = cv.getBoundingClientRect(), p = [((e.clientX - r.left) / r.width) * page.width, ((e.clientY - r.top) / r.height) * page.height];
      if (pts.length && spg !== pg) { toast('敷地の角は、同じページの敷地図の中で選んでください（選び直すときは「全部消す」）'); return; }
      if (pts.length >= 20) { toast('角は20点までです'); return; }
      if (mode === 'bldg') { if (bpts.length >= 30) { toast('建物の角は30点までです'); return; } if (bpts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 5)) return; bpts.push(p); panel(); draw(); return; }
      if (pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 8)) return; // 同じ所の2度押し
      spg = pg; pts.push(p); panel(); draw();
    });
    function panel() {
      side.replaceChildren(); const bt = (t, fn, cls) => { const b = el('button', cls || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; }, row = (...x) => { const r = el('div', 'row wrap'); r.append(...x); side.append(r); return r; }, hint = (t, c = 'hint') => side.append(el('p', c, t));
      side.append(el('b', 'fpr-h', 'チラシから敷地を取り込む'));
      if (pages.length > 1) row(el('span', 'heat-sub', 'ページ'), ...pages.map((x, i) => { const b = bt(`${i + 1}${pts.length && spg === i ? ' ✓' : ''}`, () => goPage(i), `mini${pg === i ? ' on' : ''}`); b.title = x.name; return b; }));
      { const u = bt('↶ 1点戻す', back); u.disabled = !pts.length; const cl = bt('全部消す', () => { pts = []; lens = []; bpts = []; mode = 'site'; panel(); draw(); }, 'mini'); cl.disabled = !pts.length; row(u, cl); }
      row(bt('拡大', () => { zoom = Math.min(5, zoom * 1.4); draw(); }, 'mini'), bt('縮小', () => { zoom = Math.max(1, zoom / 1.4); draw(); }, 'mini'));
      hint(mode === 'bldg' ? (bpts.length < 3 ? `敷地図に描いてある建物の角を、ひと回りの順にクリックしてください（${bpts.length}点）。` : `建物の角 ${bpts.length}点。角がまだあれば続けてクリックします。そろったら「次へ」を押します。`) : pts.length === 0 ? '① 敷地図（配置図・区画図）で、敷地の角を順にクリックしてください。最初の2点は、地図でも場所が分かる角（道路側の2つの角）にします。' : pts.length === 1 ? '角2（道路側のもう一方の角）をクリックしてください。' : pts.length === 2 ? '続けて、残りの角をひと回りの順にクリックしてください。' : `敷地の角 ${pts.length}点。角がまだあれば続けてクリックします。そろったら、下に大きさの数字を入れます。`, 'fpr-do');
      if (pts.length >= 3) {
        side.append(el('b', null, '② 大きさ（チラシの数字）'));
        const grid = el('div', 'site-grid');
        pts.forEach((_, i) => { const inp = el('input'); inp.type = 'number'; inp.step = '0.01'; inp.min = '0.3'; inp.max = '500'; inp.inputMode = 'decimal'; inp.value = lens[i] ?? ''; inp.addEventListener('input', () => { lens[i] = inp.value; chk(); }); const l = el('label', 'inline', `${sideNo(i)}${i === 0 ? '（角1→角2）' : ''} `); l.append(inp, el('span', 'heat-unit', 'm')); grid.append(l); });
        const ai = el('input'); ai.type = 'number'; ai.step = '0.01'; ai.min = '1'; ai.max = '100000'; ai.inputMode = 'decimal'; ai.value = area; ai.addEventListener('input', () => { area = ai.value; chk(); }); const al = el('label', 'inline', '土地面積 '); al.append(ai, el('span', 'heat-unit', '㎡')); grid.append(al);
        side.append(grid); hint('チラシに書いてある辺の長さ・土地面積を、分かっているものだけ入れてください（1つ以上）。土地面積だけでも大きさが決まります。');
        side.append(el('b', null, `③ 建物の配置（入れなくてもかまいません）${bpts.length >= 3 ? ' ✓' : ''}`));
        { const r = row(bt(mode === 'bldg' ? '敷地の角を選ぶのに戻る' : bpts.length ? '建物の角を続けて入れる' : '建物の配置も入れる', () => { mode = mode === 'bldg' ? 'site' : 'bldg'; panel(); draw(); }, mode === 'bldg' ? 'on' : '')); if (bpts.length) r.append(bt('建物の角を消す', () => { bpts = []; panel(); draw(); }, 'mini')); }
        { const sc = S.scenario, has = (sc?.added || []).some((a) => !a.ex); hint(has ? `敷地図に描いてある建物の角を順にクリックすると、検討プラン「${sc.name}」の計画建物を、敷地図どおりの位置と向きへ移します（建物の形・窓・バルコニーはそのまま）。` : '敷地図に描いてある建物の角を順にクリックすると、その形の計画建物を敷地の中に新しく作ります（角は直角にそろえ、階数と高さは「建物の追加」の欄の設定を使います）。'); }
      }
      side.append(el('hr'));
      const st = el('p', 'fpr-ng'), go = bt('次へ（地図に置く）', () => { const sh = shape(); if (sh.err) { toast(sh.err); return; } ov.hidden = true; sitePlace(sh, { show: () => { ov.hidden = false; panel(); draw(); }, end: close }); }, 'primary');
      const chk = () => { const sh = shape(); go.disabled = !!sh.err; st.textContent = sh.err && pts.length >= 3 ? sh.err : ''; st.hidden = !st.textContent; }; chk();
      side.append(st); row(go, bt('やめる', close));
    }
    addEventListener('resize', function rs() { if (!ov.isConnected) removeEventListener('resize', rs); else if (!ov.hidden) draw(); });
    goPage(0);
  }
  /** チラシから作った敷地の形（sh.xy：m、1点目が原点・図面の上が y の正）を、地図で角1・角2の場所を押して置く */
  function sitePlace(sh, from) {
    const sc0 = S.scenario, pts = []; let flip = false, out = null;
    C.setDrawView(true); map.setMaxZoom(23); document.body.classList.add('drawing');
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id);
    const bar = el('div', 'fp-bar'), msg = el('b'), mk = (t, fn, c) => { const b = el('button', c || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const end = () => { roadPick = null; siteTool = null; bar.remove(); fpDraft(); document.body.classList.remove('drawing'); C.setDrawView(false); map.setMaxZoom(S.view3d ? 22 : 20); C.openSheet?.(true); renderSite(); };
    const p0 = sh.xy[0], p1 = sh.xy[1], dPlan = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const calc = (b2) => { // 角1・角2の真ん中どうしを合わせ、向きは 角1→角2 に合わせる
      const a = S.proj.toXY(...pts[0]), b = S.proj.toXY(...b2), th = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) + (flip ? Math.PI : 0), cs = Math.cos(th), sn = Math.sin(th);
      const R = (q) => [q[0] * cs - q[1] * sn, q[0] * sn + q[1] * cs], m = R([(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]), ox = (a[0] + b[0]) / 2 - m[0], oy = (a[1] + b[1]) / 2 - m[1];
      const put = (q) => { const r = R(q); return [r[0] + ox, r[1] + oy]; };
      return { xy: sh.xy.map(put), bxy: sh.bxy ? sh.bxy.map(put) : null, dMap: Math.hypot(b[0] - a[0], b[1] - a[1]) };
    };
    const ok = mk('ここに登録する', () => {
      if (S.scenario !== sc0) { end(); from.end(); toast('検討プランが変わったため、登録をやめました'); return; }
      const sc = ensureScenario('新築計画'); sc.site = { ring: out.xy.map((q) => S.proj.toLL(...q).map((v) => Math.round(v * 1e8) / 1e8)), flyer: sh.flyer }; saveScen(); siteDraft = null;
      const bxy = out.bxy; end(); from.end(); C.applyHeights(); C.refreshAll(); renderScenList(); renderSite();
      let bMsg = '';
      if (bxy) try { // 建物の配置：計画建物があればその位置へ移し、なければ敷地図の形で新しく作る
        const plans = (sc.added || []).filter((a) => !a.ex);
        if (plans.length) {
          const cur = S.selected?.userItem && plans.includes(S.selected.userItem) ? S.byId.get(S.selected.id) : S.byId.get(plans[0].id);
          if (cur?.xy) {
            const me = minRect(cur.xy), mf = minRect(bxy), per = Math.abs(me.w - me.d) < 0.3 ? 90 : 180; // 長い辺の向きをそろえる（正方形に近い建物は、近いほうの辺の向き）
            const d = Math.round(((((mf.rot - me.rot + per / 2) % per) + per) % per - per / 2) * 10) / 10, r = (-d * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
            S.selected = cur; transformSelected((x, y) => [mf.cx + (x - me.cx) * cs - (y - me.cy) * sn, mf.cy + (x - me.cx) * sn + (y - me.cy) * cs], d); C.selectBuilding(cur.id);
            bMsg = `計画建物「${cur.userItem.name}」を敷地図の位置へ移しました（約${Math.hypot(mf.cx - me.cx, mf.cy - me.cy).toFixed(1)}m${Math.abs(d) >= 0.1 ? `・${d > 0 ? '右' : '左'}回りに${Math.abs(d).toFixed(1)}°` : ''}）`;
          }
        } else {
          let xy = orthoXY(bxy, longestAngle(bxy)); if (!xy || xy.length < 3 || selfCross(xy) || !xy.every((q) => q.every(Number.isFinite))) xy = bxy;
          const fsp = planFloorSpec() || { n: 2, f1: 0.45, fh: 2.7, h1: 3.15 }, ring = ringLL(xy), H = Math.round((fsp.h1 + fsp.fh * (fsp.n - 1)) * 1000) / 1000;
          const a = { id: uid('plan'), name: '計画建物1', ring, H, floors: fsp.n, demolish: $('demolishNew').checked };
          if (fsp.n > 1) { a.levels = Array.from({ length: fsp.n }, (_, i) => ({ ring: ring.map((q) => q.slice()), h: i === 0 ? fsp.h1 : fsp.fh })); a.fl1 = fsp.f1; }
          sc.added.push(a); saveScen(); C.applyHeights(); C.refreshAll(); renderScenList(); C.selectBuilding(a.id);
          bMsg = `敷地図の形で計画建物を作りました（${fsp.n}階建て・高さ${H.toFixed(2)}m）`;
        }
      } catch (e) { console.error(e); bMsg = '建物の配置は入れられませんでした'; }
      toast(`${sh.note || `チラシの敷地を登録しました（${areaTxt(siteStats(sc.site.ring).area)}）`}。${bMsg ? `${bMsg}。` : ''}${sh.note ? '' : '位置や向きは「敷地を動かす・回す」で直せます'}`);
    }, 'primary'), rev = mk('反対側に向ける', () => { flip = !flip; upd(); }), backB = mk('1点戻す', () => { pts.pop(); flip = false; upd(); });
    function upd(hover) {
      out = pts.length === 2 ? calc(pts[1]) : pts.length === 1 && hover ? calc(hover) : null;
      const fs = pts.map((q) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: q } }));
      if (out) { const r = ringLL(out.xy); fs.push({ type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } }, { type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } }, { type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: [r[0], r[1]] } }); if (out.bxy) { const br = ringLL(out.bxy); fs.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...br, br[0]] } }); } }
      fpDraft(fs); if (hover) return;
      if (pts.length < 2) out = null;
      ok.hidden = rev.hidden = pts.length < 2; backB.disabled = !pts.length;
      msg.textContent = pts.length === 0 ? '① チラシで選んだ「角1」（道路側の角）の場所を、地図でクリックしてください。地図はドラッグで動かせ、大きく拡大できます。' : pts.length === 1 ? '② 「角2」（道路側のもう一方の角）の場所をクリックしてください。' : `緑の形の所に敷地を登録します（青い線が角1→角2の辺）。この辺の長さ：チラシ ${dPlan.toFixed(2)}m／地図 ${out.dMap.toFixed(2)}m${Math.abs(dPlan - out.dMap) > Math.max(0.6, dPlan * 0.08) ? '（差が大きいです。押した場所を確かめてください）' : ''}。よければ「ここに登録する」、敷地が道路の反対側に出たら「反対側に向ける」`;
    }
    roadPick = { move: (ll) => { if (pts.length === 1) upd(ll); }, click: (ll) => {
      if (pts.length >= 2) { toast('直すときは「1点戻す」を押してください'); return; }
      if (pts.length === 1) { const [a, b] = [pts[0], ll].map((q) => S.proj.toXY(...q)); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5) { toast('角1から離れた所をクリックしてください'); return; } }
      pts.push(ll); upd();
    } };
    siteTool = { end };
    bar.append(msg, ok, rev, backB, mk('チラシに戻る', () => { end(); from.show(); }), mk('やめる', () => { end(); from.end(); })); document.body.append(bar); upd();
    map.easeTo({ center: [S.target.lng, S.target.lat], zoom: Math.max(map.getZoom(), 19.5), pitch: 0, bearing: 0, duration: 400 }); C.openSheet?.(false);
  }
  $('view3d').addEventListener('click', () => setTimeout(renderSite, 0)); // 2Dと3Dで、敷地の線の重ね順を変える
  $('siteDel').addEventListener('click', () => {
    const sc = S.scenario; if (!siteOf(sc)) return;
    if ($('siteDel').dataset.arm !== '1') { $('siteDel').dataset.arm = '1'; $('siteDel').textContent = 'もう一度押すと消します'; setTimeout(() => { $('siteDel').dataset.arm = ''; $('siteDel').textContent = '敷地を消す'; }, 4000); return; }
    $('siteDel').dataset.arm = ''; $('siteDel').textContent = '敷地を消す';
    delete sc.site; saveScen(); renderSite(); toast('敷地を消しました（「1つ戻す」で戻せます）');
  });
  // ---------- 間取りデータの読み込み（チラシの間取り図から拾った外周・窓） ----------
  $('fpOpen').addEventListener('click', () => { if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; } $('fpFile').click(); });
  $('fpFile').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    let d; try { d = JSON.parse(await f.text()); } catch { toast('ファイルを読み取れませんでした'); return; }
    const p = parsePlan(d); if (p.error) { toast(p.error); return; }
    fpForm(p);
  });

  // ---------- チラシの間取り図の読み取り（PDF・画像。すべてブラウザの中で処理し、外へは送らない） ----------
  $('fprOpen').addEventListener('click', () => { if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; } $('fprFile').click(); });
  $('fprFile').addEventListener('change', async (e) => {
    const fs = [...(e.target.files || [])]; e.target.value = ''; if (!fs.length) return;
    toast('図面を開いています…');
    try { fprStart(await fprPages(fs), fs[0].name.replace(/\.[^.]+$/, '')); } catch (err) { console.error(err); toast('図面を開けませんでした（PDF・JPEG・PNGを選んでください）'); }
  });
  /**
   * チラシ・図面のページの一覧（PDFは全ページ。1つのPDFで30ページまで。複数のファイルは続けて並べる）。
   * 各ページは、見るときに長い辺4,200px程度の画像にする：[{ name, get() }]
   */
  /** PDFの文字のかたまりを行ごとにつなぎ、部屋の名前になるものだけを返す：[{ x, y（中心 px）, t（部屋の名前） }] */
  function pdfLabels(items) {
    const its = items.slice().sort((p, q) => p.y - q.y || p.x - q.x), lines = [];
    for (const it of its) {
      const ln = lines.find((l) => Math.abs(l.y - it.y) < it.fs * 0.6 && it.x - l.x1 < it.fs * 1.2 && it.x - l.x1 > -it.fs * 0.5);
      if (ln) { ln.s += it.s; ln.x1 = it.x + it.w; ln.parts.push(it); } else lines.push({ y: it.y, x0: it.x, x1: it.x + it.w, s: it.s, parts: [it] });
    }
    const out = [];
    for (const l of lines) {
      let t = nameFromLabel(l.s.replace(/[0-9.,０-９．]+\s*(帖|畳|J|㎡)?/g, ''));
      if (!t) { for (const it of l.parts) { const u = nameFromLabel(it.s); if (u) out.push({ x: it.x + it.w / 2, y: it.y, t: u }); } continue; }
      out.push({ x: (l.x0 + l.x1) / 2, y: l.y, t });
    }
    return out;
  }
  async function fprPages(files) {
    const out = [], mk = () => { const cv = document.createElement('canvas'); return [cv, cv.getContext('2d', { willReadFrequently: true })]; };
    for (const file of files) {
      const base = file.name.replace(/\.[^.]+$/, '');
      if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
        const V = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/', L = await import(`${V}build/pdf.min.mjs`); L.GlobalWorkerOptions.workerSrc = `${V}build/pdf.worker.min.mjs`;
        const doc = await L.getDocument({ data: await file.arrayBuffer(), cMapUrl: `${V}cmaps/`, cMapPacked: true, standardFontDataUrl: `${V}standard_fonts/`, isEvalSupported: false }).promise, n = Math.min(doc.numPages, 30);
        for (let i = 1; i <= n; i++) out.push({ name: n > 1 ? `${base}（${i}ページ）` : base, get: async () => {
          const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 4200 / Math.max(v1.width, v1.height) }), [cv, cx] = mk();
          cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); await pg.render({ canvasContext: cx, viewport: vp }).promise; return cv;
        }, text: async () => { // 部屋名：PDFに入っている文字（ページの画像と同じ座標 px）。スキャンした画像のPDFには文字がないので空
          const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 4200 / Math.max(v1.width, v1.height) }), tc = await pg.getTextContent();
          return pdfLabels(tc.items.filter((it) => it.str?.trim()).map((it) => { const m = L.Util.transform(vp.transform, it.transform), fs = Math.hypot(m[2], m[3]) || 10; return { x: m[4], y: m[5] - fs / 2, w: (it.width || 0) * vp.scale, fs, s: it.str }; }));
        } });
      } else out.push({ name: base, get: async () => {
        const im = await createImageBitmap(file), k = Math.min(6, 4200 / Math.max(im.width, im.height)), [cv, cx] = mk(); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.imageSmoothingQuality = 'high'; cx.drawImage(im, 0, 0, cv.width, cv.height); return cv;
      } });
    }
    if (!out.length) throw new Error('no page');
    return out;
  }
  function fprStart(pages, title) {
    const ov = el('div', 'fpr'), left = el('div', 'fpr-view'), side = el('div', 'fpr-side'), cv = el('canvas'), cx = cv.getContext('2d'); left.append(cv); ov.append(left, side); document.body.append(ov);
    const F = [], hist = [], memo = {}; let cur = -1, tool = 'crop', drag = null, up = null, upPts = [], upPg = 0, road = null, pin = null, pin2 = null, sp = null, pg = 0, page = null, zoom = 1, parH = 0.6, wngH = ''; // cur：見ている階（-1 はチラシ・図面全体）。pg：見ているページ、page：その画像（読み込み中は null）。sp：別の配置図で選んだ点 { pg, a, b（敷地の角）, c1, c2（建物の角）, k1, k2（1階の間取り図の同じ建物の角） }
    const M = 910, fl = () => F[cur], close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (ov.hidden) return; if (e.key === 'Escape' && drag) { drag = null; draw(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopImmediatePropagation(); undo(); } }; document.addEventListener('keydown', onKey, true);
    /** 変える前の状態を覚える（「1つ戻す」用。画像はそのまま使い回す） */
    const mark = () => { hist.push({ F: F.map((f) => ({ ...f, st: f.st.map((p) => ({ ...p })), walls: f.walls.slice(), ops: f.ops.slice(), add: f.add.slice(), del: f.del.slice(), gar: f.gar.slice(), bal: f.bal.slice(), par: f.par.slice(), wng: f.wng.slice(), car: f.car.slice(), pad: f.pad.slice(), pdel: f.pdel.slice(), man: f.man ? f.man.slice() : null, mdr: (f.mdr || []).slice() })), cur, tool, up, upPts: upPts.slice(), upPg, road: road && { ...road }, pin, pin2, sp: sp && { ...sp }, pg }); if (hist.length > 200) hist.shift(); };
    const undo = () => { const h = hist.pop(); if (!h) return; F.splice(0, F.length, ...h.F); const pg0 = pg; ({ cur, tool, up, upPts, upPg, road, pin, pin2, sp, pg } = h); drag = null; if (pg !== pg0) goPage(pg); else { panel(); draw(); } };
    const img = () => (cur < 0 ? page : fl().cv);
    /** ページを切り替える（画像は見るときに作り、直前の2ページ分だけ残す） */
    const pgCache = new Map();
    async function goPage(i) {
      pg = Math.max(0, Math.min(pages.length - 1, i)); const want = pg; page = pgCache.get(want) || null; zoom = 1; panel(); draw();
      if (page) return;
      try { const c = await pages[want].get(); pgCache.set(want, c); for (const k of [...pgCache.keys()]) if (pgCache.size > 2 && k !== want && k !== pg) pgCache.delete(k); if (pg === want) { page = c; panel(); draw(); } }
      catch (err) { console.error(err); toast('このページを開けませんでした'); }
    }
    const spDone = () => !!(sp && sp.a && sp.b && sp.c1 && sp.c2 && sp.k1 && sp.k2);
    /** 図面を追加する（2階・3階が別のファイルのとき） */
    const moreIn = el('input'); moreIn.type = 'file'; moreIn.multiple = true; moreIn.accept = '.pdf,application/pdf,image/png,image/jpeg'; moreIn.hidden = true; ov.append(moreIn);
    moreIn.addEventListener('change', async () => { const fs = [...(moreIn.files || [])]; moreIn.value = ''; if (!fs.length) return; try { const add = await fprPages(fs), n0 = pages.length; pages.push(...add); cur = -1; tool = 'crop'; goPage(n0); toast(`図面を${add.length}ページ追加しました`); } catch (err) { console.error(err); toast('図面を開けませんでした（PDF・JPEG・PNGを選んでください）'); } });
    /** 囲んだ範囲を1つの階として切り出す */
    function addFloor(a, b) {
      const x = Math.max(0, Math.round(Math.min(a[0], b[0]))), y = Math.max(0, Math.round(Math.min(a[1], b[1]))), w = Math.min(page.width - x, Math.round(Math.abs(a[0] - b[0]))), h = Math.min(page.height - y, Math.round(Math.abs(a[1] - b[1])));
      if (w < 80 || h < 80) return;
      mark();
      const c = el('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(page, x, y, w, h, 0, 0, w, h);
      const px = g.getImageData(0, 0, w, h).data, d = new Uint8Array(w * h); for (let i = 0; i < d.length; i++) d[i] = (px[4 * i] * 299 + px[4 * i + 1] * 587 + px[4 * i + 2] * 114) / 1000;
      F.push({ pg, box: [x, y, w, h], cv: c, g: { w, h, d }, st: [], n: 1, ref: null, k: 1, snap: true, area: '', walls: [], ops: [], add: [], del: [], gar: [], bal: [], par: [], wng: [], car: [], pad: [], pdel: [], res: null });
      { const f = F[F.length - 1]; pages[pg]?.text?.().then((ls) => { f.lab = ls.filter((q) => q.x >= x && q.y >= y && q.x <= x + w && q.y <= y + h).map((q) => ({ x: q.x - x, y: q.y - y, t: q.t })); if (f.lab.length) toast(`部屋の名前をチラシの文字から${f.lab.length}か所読み取りました（建物を作ったあと「3 間取り」で直せます）`); }).catch((e) => console.warn(e)); } // 部屋名（PDFの文字）
    }
    /** ガレージの四角の辺（0 上・1 右・2 下・3 左。図面の向き）の両端 */
    const gSide = (r, k) => { const x0 = Math.min(r[0][0], r[1][0]), x1 = Math.max(r[0][0], r[1][0]), y0 = Math.min(r[0][1], r[1][1]), y1 = Math.max(r[0][1], r[1][1]); return [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]][k] || null; };
    const snapR = (f) => Math.max(8, Math.min(36, Math.round(f.g.w / 45)));
    const masuPx = (f) => (f.st.length === 2 ? (Math.hypot(f.st[0].x - f.st[1].x, f.st[0].y - f.st[1].y) / f.n) * f.k : 0);
    const toM = (f, p) => { const m = masuPx(f); return [(p[0] - f.ref.x) / m, (p[1] - f.ref.y) / m]; }, toP = (f, p) => { const m = masuPx(f); return [f.ref.x + p[0] * m, f.ref.y + p[1] * m]; };
    /** 今の入力から、外周と窓を読み取り直す */
    function read(f) {
      f.res = null; const m = masuPx(f); if (!f.ref || !(m > 8)) return;
      const gray = Math.max(...f.st.map((p) => p.gray ?? 0), 30), go = () => readOutline(f.g, { masu: masuPx(f), ref: [f.ref.x, f.ref.y], gray, walls: f.walls });
      let o = go(); if (f.k === 1 && f.snap && o.ring) { const k = fitScale(o.ring); if (Math.abs(k - 1) > 0.0015) { f.k = k; o = go(); } } // クリックの小さなずれを直す
      f.raw = o.ring; f.part = !!o.part && !f.ops.length; f.joined = !!o.joined;
      const q = (p) => (f.snap ? p.map((v) => Math.round(v * 4) / 4) : p);
      let ring = o.ring && (f.snap ? snapMasu(o.ring) : o.ring);
      if (f.man?.length >= 3) { ring = manRing(f.man.map((p) => q(toM(f, p)))); f.part = false; f.joined = false; } // 壁芯の角を手で囲んだ外周：自動の読み取りより優先
      ring = editRing(ring, f.ops.map((x) => ({ add: x.add, a: q(toM(f, x.a)), b: q(toM(f, x.b)) })));
      if (!ring || ring.length < 4) { f.res = { ring: null, wins: [] }; return; }
      f.far = 0;
      let wins = readOpenings(o, ring).filter((w) => !f.del.some((p) => { const t = toM(f, p); return Math.hypot(t[0] - w.x, t[1] - w.y) < 0.3; }));
      for (const x of f.add) { const a = toM(f, x[0]), b = toM(f, x[1]), g = wallAt(ring, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), p = ring[g.edge], r = ring[(g.edge + 1) % ring.length], hz = p[1] === r[1], w = Math.abs(hz ? a[0] - b[0] : a[1] - b[1]); if (g.dist > 0.6) { f.far++; continue; } const mc = hz ? (a[0] + b[0]) / 2 : (a[1] + b[1]) / 2; if (w >= 0.2) wins = wins.filter((q) => q.edge !== g.edge || Math.abs((hz ? q.x : q.y) - mc) >= (w + q.w / M) / 2); /* 手で足した窓と重なる窓は外す */ if (w >= 0.2) wins.push({ x: hz ? (a[0] + b[0]) / 2 : p[0], y: hz ? p[1] : (a[1] + b[1]) / 2, w: Math.round(w * 91) * 10, edge: g.edge }); }
      // 間仕切り：内側の太い線を読み、消した線（pdel：画像の点）を除いて、足した線（pad：画像の2点。縦か横にそろえる）を加える
      const q4 = (v) => (f.snap ? Math.round(v * 4) / 4 : Math.round(v * 100) / 100);
      let parts = []; try { parts = readPartitions(o, ring, f.snap); } catch (e) { console.warn(e); }
      parts = parts.filter((v) => !f.pdel.some((p) => segPtDist(v, toM(f, p)) < 0.3));
      for (const [pa, pb] of f.pad) { const A = toM(f, pa), B = toM(f, pb), hz = Math.abs(B[0] - A[0]) >= Math.abs(B[1] - A[1]); const v = hz ? [q4(A[0]), q4((A[1] + B[1]) / 2), q4(B[0]), q4((A[1] + B[1]) / 2)] : [q4((A[0] + B[0]) / 2), q4(A[1]), q4((A[0] + B[0]) / 2), q4(B[1])]; if (Math.hypot(v[2] - v[0], v[3] - v[1]) >= 0.2) { v.pad = true; parts.push(v); } }
      f.res = { ring, wins, parts };
    }
    /** 手で囲んだ角（マス）を、縦・横の辺だけの外周にする（閉じる辺が斜めなら角を1つ足す。同じ点・一直線の点は外す） */
    function manRing(pts) {
      let r = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-6);
      if (r.length >= 2 && Math.hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) < 1e-6) r.pop();
      if (r.length < 3) return null;
      const F0 = r[0], L = r.at(-1);
      if (Math.abs(F0[0] - L[0]) > 1e-6 && Math.abs(F0[1] - L[1]) > 1e-6) {
        const ar = (x) => Math.abs(x.reduce((t, p, i) => { const q2 = x[(i + 1) % x.length]; return t + p[0] * q2[1] - q2[0] * p[1]; }, 0));
        const c = [[...r, [L[0], F0[1]]], [...r, [F0[0], L[1]]]].filter((x) => !selfCross(x)).sort((u, v) => ar(v) - ar(u));
        r = c[0] || [...r, [L[0], F0[1]]];
      }
      for (let k = 0; k < 2; k++) for (let i = r.length - 1; i >= 0 && r.length > 3; i--) { const a = r[(i - 1 + r.length) % r.length], b = r[i], c2 = r[(i + 1) % r.length]; if ((Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(b[0] - c2[0]) < 1e-6) || (Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(b[1] - c2[1]) < 1e-6)) r.splice(i, 1); }
      return r.length >= 4 && !selfCross(r) ? r : null;
    }
    /** 線 v（[x0,y0,x1,y1]）と点 t の距離 */
    function segPtDist(v, t) { const ex = v[2] - v[0], ey = v[3] - v[1], L2 = ex * ex + ey * ey || 1, u = Math.max(0, Math.min(1, ((t[0] - v[0]) * ex + (t[1] - v[1]) * ey) / L2)); return Math.hypot(v[0] + ex * u - t[0], v[1] + ey * u - t[1]); }
    const fit = () => { const i = img(), k = Math.min((left.clientWidth - 24) / i.width, (left.clientHeight - 24) / i.height) * zoom; cv.width = Math.round(i.width * k); cv.height = Math.round(i.height * k); return k; };
    function draw() {
      if (!img()) { cv.width = 520; cv.height = 120; cx.fillStyle = '#fff'; cx.fillRect(0, 0, 520, 120); cx.fillStyle = '#555'; cx.font = '16px sans-serif'; cx.fillText('ページを開いています…', 20, 64); return; }
      const k = fit(), i = img(); cx.imageSmoothingQuality = 'high'; cx.drawImage(i, 0, 0, cv.width, cv.height);
      const P = (p) => [p[0] * k, p[1] * k], line = (a, b, c, w) => { cx.strokeStyle = c; cx.lineWidth = w; cx.beginPath(); cx.moveTo(...P(a)); cx.lineTo(...P(b)); cx.stroke(); }, dot = (p, c) => { cx.fillStyle = c; cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.beginPath(); cx.arc(...P(p), 6, 0, 7); cx.fill(); cx.stroke(); }, text = (t, p, c) => { cx.font = 'bold 14px sans-serif'; cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.strokeText(t, ...p); cx.fillStyle = c; cx.fillText(t, ...p); };
      if (cur < 0) { const p1 = (F[0]?.pg ?? 0) === pg; F.forEach((f, n) => { if ((f.pg ?? 0) !== pg) return; const [x, y, w, h] = f.box; cx.strokeStyle = '#1e7bd6'; cx.lineWidth = 3; cx.strokeRect(x * k, y * k, w * k, h * k); text(`${n + 1}階`, [x * k + 6, y * k + 18], '#1e7bd6'); }); if (upPg === pg) { if (upPts.length === 2) { line(upPts[0], upPts[1], '#c8102e', 4); dot(upPts[1], '#c8102e'); } else if (upPts.length) dot(upPts[0], '#c8102e'); } if (road && (road.pg ?? 0) === pg) { line(road.a, road.b, '#7a4fa0', 5); if (road.side) { dot(road.side, '#7a4fa0'); text('建物の側', [road.side[0] * k + 10, road.side[1] * k + 5], '#7a4fa0'); } } if (p1 && pin && pin2) line(pin, pin2, '#c8102e', 2); if (sp && sp.pg === pg) { if (sp.a && sp.b) line(sp.a, sp.b, '#0a7d3c', 3); if (sp.c1 && sp.c2) line(sp.c1, sp.c2, '#c8102e', 2); } if (p1 && sp?.k1 && sp?.k2) line(sp.k1, sp.k2, '#c8102e', 2); [[p1 && pin, '目印1'], [p1 && pin2, '目印2'], [sp?.pg === pg && sp.a, '敷地の角1', '#0a7d3c'], [sp?.pg === pg && sp.b, '敷地の角2', '#0a7d3c'], [sp?.pg === pg && sp.c1, '建物の角1'], [sp?.pg === pg && sp.c2, '建物の角2'], [p1 && sp?.k1, '同じ建物の角1'], [p1 && sp?.k2, '同じ建物の角2']].forEach(([q, t, col = '#c8102e']) => { if (!q) return; const [x, y] = P(q); cx.strokeStyle = '#fff'; cx.lineWidth = 7; const cr = () => { cx.beginPath(); cx.moveTo(x - 12, y); cx.lineTo(x + 12, y); cx.moveTo(x, y - 12); cx.lineTo(x, y + 12); cx.stroke(); }; cr(); cx.strokeStyle = col; cx.lineWidth = 3; cr(); text(t, [x + 12, y - 8], col); }); }
      else {
        const f = fl();
        if (f.res?.ring) {
          cx.beginPath(); f.res.ring.forEach((p, n) => (n ? cx.lineTo(...P(toP(f, p))) : cx.moveTo(...P(toP(f, p))))); cx.closePath(); cx.fillStyle = 'rgba(30,123,214,.13)'; cx.fill(); cx.strokeStyle = '#1e7bd6'; cx.lineWidth = 3; cx.stroke();
          const m = masuPx(f); for (const w of f.res.wins) { const p = f.res.ring[w.edge], q = f.res.ring[(w.edge + 1) % f.res.ring.length], hz = p[1] === q[1], h = w.w / M / 2, c = toP(f, [w.x, w.y]); line(hz ? [c[0] - h * m, c[1]] : [c[0], c[1] - h * m], hz ? [c[0] + h * m, c[1]] : [c[0], c[1] + h * m], '#e08a00', 9); text(String(w.w), [c[0] * k + (hz ? -14 : 8), c[1] * k + (hz ? -8 : 5)], '#b45f00'); }
        }
        for (const [list, col, name] of [[f.gar, '#5f6b7a', 'ガレージ'], [f.bal, '#1f8a5b', 'バルコニー'], [f.par, '#9a5b13', 'パラペット']]) for (const r of list) { const a = P(r[0]), b = P(r[1]); cx.fillStyle = col + '33'; cx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); cx.strokeStyle = col; cx.lineWidth = 3; cx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); text(name + (list === f.par && r[2] ? ` ${r[2]}m` : ''), [Math.min(a[0], b[0]) + 5, Math.min(a[1], b[1]) + 17], col); if (list === f.gar && r[2] != null) { const s = gSide(r, r[2]); if (s) { line(s[0], s[1], '#e8590c', 7); text('入口', [(P(s[0])[0] + P(s[1])[0]) / 2 - 14, (P(s[0])[1] + P(s[1])[1]) / 2 - 8], '#e8590c'); } else text('（入口なし）', [Math.min(a[0], b[0]) + 5, Math.min(a[1], b[1]) + 35], col); } }
        for (const r of f.car) { const a = P(r[0]), b = P(r[1]); cx.setLineDash([8, 5]); cx.strokeStyle = '#5f6b7a'; cx.lineWidth = 3; cx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); cx.setLineDash([]); cx.fillStyle = '#5f6b7a22'; cx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); text('車庫（面積の確認用）', [Math.min(a[0], b[0]) + 5, Math.min(a[1], b[1]) + 17], '#5f6b7a'); }
        for (const w of f.wng) { line(w[0], w[1], '#b0306a', 6); text(`袖壁${w[2] ? ` ${w[2]}m` : ''}`, [P(w[1])[0] + 6, P(w[1])[1] - 6], '#b0306a'); }
        for (const v of f.res?.parts || []) line(toP(f, [v[0], v[1]]), toP(f, [v[2], v[3]]), '#a347d1', 5); // 間仕切り（紫）
        for (const w of f.walls) line(w[0], w[1], '#7a4fa0', 4);
        if (f.mdr?.length) { for (let i = 1; i < f.mdr.length; i++) line(f.mdr[i - 1], f.mdr[i], '#e8590c', 3); f.mdr.forEach((p, i) => dot(p, i === 0 ? '#c8102e' : '#e8590c')); }
        if (f.st.length === 2) line([f.st[0].x, f.st[0].y], [f.st[1].x, f.st[1].y], '#2f9e44', 4); for (const p of f.st) dot([p.x, p.y], '#2f9e44');
        if (f.ref) { const [x, y] = P([f.ref.x, f.ref.y]); cx.strokeStyle = '#c8102e'; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(x - 11, y); cx.lineTo(x + 11, y); cx.moveTo(x, y - 11); cx.lineTo(x, y + 11); cx.stroke(); }
      }
      if (drag) { if (['crop', 'plus', 'minus', 'gar', 'bal', 'par'].includes(tool)) { const a = P(drag.a), b = P(drag.b); cx.strokeStyle = tool === 'minus' ? '#c0392b' : tool === 'gar' ? '#5f6b7a' : tool === 'bal' ? '#1f8a5b' : tool === 'par' ? '#9a5b13' : '#1e7bd6'; cx.setLineDash([6, 4]); cx.lineWidth = 2; cx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); cx.setLineDash([]); } else line(drag.a, drag.b, '#7a4fa0', 4); }
    }
    const at = (e) => { const r = cv.getBoundingClientRect(), i = img() || { width: 1, height: 1 }; return [((e.clientX - r.left) / r.width) * i.width, ((e.clientY - r.top) / r.height) * i.height]; };
    cv.addEventListener('pointerdown', (e) => {
      const p = at(e); e.preventDefault(); if (!img()) return;
      if (['sa', 'sb', 's1', 's2'].includes(tool)) { // 別の配置図：敷地の角2点・建物の角2点（同じページの中で）
        if (tool !== 'sa' && sp?.pg !== pg) { toast('敷地の角1と同じページの配置図で選んでください'); return; }
        const key = { sa: 'a', sb: 'b', s1: 'c1', s2: 'c2' }[tool], pair = { sb: sp?.a, s2: sp?.c1 }[tool];
        if (pair && Math.hypot(pair[0] - p[0], pair[1] - p[1]) < 25) { toast('もう1つの点から離れた点を選んでください（離れているほど正確です）'); return; }
        mark(); sp = tool === 'sa' ? { pg, a: p } : { ...sp, [key]: p }; pin = pin2 = null; road = null;
        tool = { sa: 'sb', sb: 's1', s1: 's2', s2: 'k1' }[tool];
        if (tool === 'k1' && F[0] && (F[0].pg ?? 0) !== pg) { goPage(F[0].pg ?? 0); return; }
        panel(); draw(); return;
      }
      if (tool === 'k1' || tool === 'k2') { // 別の配置図：1階の間取り図で、同じ建物の角2点
        const b = F[0]?.box; if (!b || (F[0].pg ?? 0) !== pg) { toast('1階の間取り図があるページで選んでください'); return; }
        const mg = 0.35 * Math.max(b[2], b[3]); if (p[0] < b[0] - mg || p[0] > b[0] + b[2] + mg || p[1] < b[1] - mg || p[1] > b[1] + b[3] + mg) { toast('1階の間取り図の建物の角を選んでください'); return; }
        if (tool === 'k2' && Math.hypot(sp.k1[0] - p[0], sp.k1[1] - p[1]) < 25) { toast('建物の角1から離れた角を選んでください'); return; }
        mark(); sp = { ...sp, [tool]: p }; tool = tool === 'k1' ? 'k2' : 'crop'; panel(); draw(); return;
      }
      if (tool === 'side') { if ((road?.pg ?? 0) !== pg) { toast('道路の線をなぞったページでクリックしてください'); return; } mark(); road = { ...road, side: p }; tool = pin ? 'crop' : 'pin'; if (roadBearing(...[road.a, road.b, road.side].map(([x, y]) => [x, -y])) == null) { road.side = null; tool = 'side'; } panel(); draw(); return; }
      if (tool === 'pin' || tool === 'pin2') {
        const b = F[0]?.box; if (!b) { toast('先に、1階の間取り図を囲んでください'); tool = 'crop'; panel(); return; }
        if ((F[0].pg ?? 0) !== pg) { toast('目印は、1階の間取り図があるページで選んでください（配置図が別のページのときは「配置図から決める」を使います）'); return; }
        const mg = 0.35 * Math.max(b[2], b[3]); if (p[0] < b[0] - mg || p[0] > b[0] + b[2] + mg || p[1] < b[1] - mg || p[1] > b[1] + b[3] + mg) { toast('1階の間取り図から離れすぎています。1階の間取り図と同じ図の中の点（敷地の角、または建物の角）を選んでください'); return; }
        const o = tool === 'pin' ? pin2 : pin; if (o && Math.hypot(o[0] - p[0], o[1] - p[1]) < 25) { toast('もう1つの目印から離れた点を選んでください（離れているほど向きが正確です）'); return; }
        mark(); if (tool === 'pin') { pin = p; tool = pin2 ? 'crop' : 'pin2'; } else { pin2 = p; tool = pin ? 'crop' : 'pin'; } road = null; sp = null; panel(); draw(); return;
      }
      if (tool === 'north') { mark(); if (upPts.length === 2 || upPg !== pg) upPts = []; upPg = pg; upPts.push(p); if (upPts.length === 2) { const a = (Math.atan2(upPts[1][0] - upPts[0][0], upPts[0][1] - upPts[1][1]) * 180) / Math.PI; up = Math.round((360 - a) % 360); road = null; tool = 'crop'; } panel(); draw(); return; }
      if (['gar', 'bal', 'par', 'wng', 'pad'].includes(tool) && !fl()?.res?.ring) return;
      if (['crop', 'plus', 'minus', 'wall', 'win', 'road', 'gar', 'bal', 'par', 'wng', 'pad'].includes(tool)) { drag = { a: p, b: p }; cv.setPointerCapture(e.pointerId); return; }
      const f = fl(); if (!f) return; if (tool === 'stair' || tool === 'ref') mark(); if (tool !== 'man' && f.mdr?.length) f.mdr = []; // 囲みかけの角は、ほかの道具に替えたら消す
      if (tool === 'stair') { const s = snapWall(f.g, p[0], p[1], snapR(f)); if (f.st.length === 2) { f.st = []; f.k = 1; } f.st.push(s); if (f.st.length === 2) { const [a, b] = f.st; if (Math.abs(a.x - b.x) > Math.abs(a.y - b.y)) b.y = a.y; else b.x = a.x; tool = f.ref ? 'view' : 'ref'; if (f.ref) read(f); } }
      else if (tool === 'ref') { const s = snapWall(f.g, p[0], p[1], snapR(f)); f.ref = { x: s.x, y: s.y }; tool = 'view'; read(f); }
      else if (tool === 'man') {
        const d = f.mdr || (f.mdr = []), r = cv.getBoundingClientRect(), px = (img().width / r.width) * 12; // 画面の上で12px
        if (d.length >= 3 && Math.hypot(p[0] - d[0][0], p[1] - d[0][1]) < px) { mark(); f.man = d.slice(); f.mdr = []; tool = 'view'; read(f); if (!f.res?.ring) toast('この角では外周を作れませんでした。辺が交差していないか確かめてください'); }
        else { let q2 = p; if (d.length && !e.shiftKey) { const l = d.at(-1); q2 = Math.abs(p[0] - l[0]) >= Math.abs(p[1] - l[1]) ? [p[0], l[1]] : [l[0], p[1]]; } mark(); d.push(q2); }
      }
      else if (tool === 'del' && f.res?.wins.length) { const t = toM(f, p), w = f.res.wins.reduce((a, b) => (Math.hypot(a.x - t[0], a.y - t[1]) < Math.hypot(b.x - t[0], b.y - t[1]) ? a : b)); if (Math.hypot(w.x - t[0], w.y - t[1]) < 1.2) { mark(); const c = toP(f, [w.x, w.y]); const n = f.add.length; f.add = f.add.filter((x) => Math.hypot((x[0][0] + x[1][0]) / 2 - c[0], (x[0][1] + x[1][1]) / 2 - c[1]) > masuPx(f) * 0.4); if (f.add.length === n) f.del.push(c); read(f); } }
      else if (tool === 'pdel' && f.res?.parts?.length) { // いちばん近い間仕切りを消す（足した線ならその線を、読み取った線なら消した印を残す）
        const t = toM(f, p), v = f.res.parts.reduce((x, y) => (segPtDist(x, t) <= segPtDist(y, t) ? x : y));
        if (segPtDist(v, t) < 0.6) { mark(); if (v.pad) { const c = [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2]; let bi = -1, bd = Infinity; f.pad.forEach(([pa, pb], i) => { const m = toM(f, [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]), d = Math.hypot(m[0] - c[0], m[1] - c[1]); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0) f.pad.splice(bi, 1); } else f.pdel.push(toP(f, [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2])); read(f); }
      }
      else if (tool === 'gopen') { // いちばん近いガレージの辺を入口にする（同じ辺をもう一度押すと「入口なし」）
        let best = null; f.gar.forEach((r, gi) => { for (let k = 0; k < 4; k++) { const [a, b] = gSide(r, k), L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)), d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t); if (!best || d < best.d) best = { d, gi, k }; } });
        if (best && best.d < masuPx(f) * 1.2) { mark(); const r = f.gar[best.gi]; f.gar = f.gar.map((x, j) => (j === best.gi ? [r[0], r[1], r[2] === best.k ? -1 : best.k] : x)); }
      }
      else if (tool === 'xdel') { const inR = (r) => p[0] >= Math.min(r[0][0], r[1][0]) && p[0] <= Math.max(r[0][0], r[1][0]) && p[1] >= Math.min(r[0][1], r[1][1]) && p[1] <= Math.max(r[0][1], r[1][1]); const wi = f.wng.findIndex((w) => { const L2 = (w[1][0] - w[0][0]) ** 2 + (w[1][1] - w[0][1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - w[0][0]) * (w[1][0] - w[0][0]) + (p[1] - w[0][1]) * (w[1][1] - w[0][1])) / L2)); return Math.hypot(p[0] - w[0][0] - (w[1][0] - w[0][0]) * t, p[1] - w[0][1] - (w[1][1] - w[0][1]) * t) < masuPx(f) * 0.4; }); if (wi >= 0) { mark(); f.wng = f.wng.filter((_, j) => j !== wi); } else for (const k of ['par', 'bal', 'gar', 'car']) { const i = f[k].findIndex(inR); if (i >= 0) { mark(); f[k] = f[k].filter((_, j) => j !== i); break; } } }
      panel(); draw();
    });
    cv.addEventListener('pointermove', (e) => { if (drag) { drag.b = at(e); draw(); } });
    cv.addEventListener('pointerup', (e) => {
      if (!drag) return; const { a } = drag, b = at(e), f = fl(); drag = null;
      if (tool === 'crop') { if (cur < 0 && F.length < 5) addFloor(a, b); }
      else if (tool === 'road') { if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 40) { mark(); road = { a, b, side: null, pg }; tool = 'side'; } }
      else if (f && tool === 'wng') { if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 6 && f.res?.ring) { if (!lineOnWall(f.res.ring, toM(f, a), toM(f, b))) toast('青い線（外周）の壁から外へ向けて、線を引いてください'); else { mark(); f.wng.push([a, b, wngH === '' ? null : Number(wngH)]); } } }
      else if (f && tool === 'pad') { if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 6) { mark(); f.pad.push([a, b]); read(f); } }
      else if (f && ['gar', 'bal', 'par'].includes(tool)) {
        if (Math.abs(a[0] - b[0]) > 6 && Math.abs(a[1] - b[1]) > 6 && f.res?.ring) {
          if (tool === 'gar') { if (!pointInRing(...toM(f, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), f.res.ring)) { mark(); f.car.push([a, b]); toast('青い線（外周）の外の車庫として入れました。チラシの面積との照合だけに使い、冷暖房負荷では部屋の外のまま計算します'); } else { mark(); f.gar.push([a, b]); } }
          else if (!boxOnWall(f.res.ring, toM(f, a), toM(f, b))) toast('青い線（外周）の壁に接するように、壁の外側を四角で囲んでください');
          else { mark(); f[tool].push(tool === 'par' ? [a, b, parH] : [a, b]); }
        }
      }
      else if (f && Math.hypot(a[0] - b[0], a[1] - b[1]) > 4) { mark(); if (tool === 'plus' || tool === 'minus') f.ops.push({ add: tool === 'plus', a, b }); if (tool === 'wall') f.walls.push([a, b]); if (tool === 'win') f.add.push([a, b]); const n0 = f.far || 0; read(f); if (tool === 'win' && f.far > n0) toast('青い線（外周）から離れているため、窓を付けられません。先に外周を直してください。直すと、この窓も付きます'); }
      panel(); draw();
    });
    const setCur = (i) => { cur = i; zoom = 1; const f = fl(); tool = !f ? 'crop' : f.st.length < 2 ? 'stair' : !f.ref ? 'ref' : 'view'; panel(); draw(); };
    function panel() {
      side.replaceChildren(); const f = fl(), bt = (t, fn, cls) => { const b = el('button', cls || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; }, row = (...x) => { const r = el('div', 'row wrap'); r.append(...x); side.append(r); return r; }, hint = (t, c = 'hint') => side.append(el('p', c, t));
      side.append(el('b', 'fpr-h', 'チラシ・図面の間取り図から作る'));
      { // ページ（複数ページのPDF・複数のファイル）
        const r = row(el('span', 'heat-sub', 'ページ'), ...pages.map((x, i) => { const b = bt(`${i + 1}${F.some((f) => (f.pg ?? 0) === i) ? ' ✓' : ''}`, () => { if (cur >= 0) tool = 'crop'; cur = -1; goPage(i); }, `mini${cur < 0 && pg === i ? ' on' : ''}`); b.title = x.name; return b; }), bt('＋図面を追加', () => moreIn.click(), 'mini'));
        if (pages.length < 2) r.firstChild.hidden = true, r.children[1].hidden = true;
      }
      row(bt(pages.length > 1 ? `全体（${pg + 1}ページ目）` : 'チラシ全体', () => setCur(-1), cur < 0 ? 'on' : ''), ...F.map((x, i) => bt(`${i + 1}階${x.res?.ring ? ' ✓' : ''}`, () => setCur(i), cur === i ? 'on' : '')));
      { const b = bt(`↶ 1つ戻す${hist.length ? `（${hist.length}）` : ''}`, undo); b.disabled = !hist.length; row(b, el('span', 'heat-sub', 'Ctrl＋Z でも戻せます')); }
      row(bt('拡大', () => { zoom = Math.min(4, zoom * 1.4); draw(); }, 'mini'), bt('縮小', () => { zoom = Math.max(1, zoom / 1.4); draw(); }, 'mini'));
      if (!f) {
        hint({ north: upPts.length === 1 ? '次に、Nの先をクリックしてください。' : '方位記号の根元をクリックしてください。', road: '配置図の道路の線（敷地と道路の境の線）を、端から端までドラッグしてなぞってください。長くなぞるほど正確です。', side: 'なぞった線の、建物がある側をクリックしてください。', pin: '目印1をクリックしてください。地図でも場所が分かる点を選びます（例：道路側の敷地の角）。配置図が1階の間取り図と別に描かれているチラシでは、1階の間取り図の建物の角を選んでください。', pin2: '目印2をクリックしてください。目印1から離れた、地図でも場所が分かる点です（例：道路側の敷地の、もう一方の角）。', sa: '配置図（敷地と建物の位置が描いてある図）で、敷地の角を1つクリックしてください。地図で登録した敷地の角と同じ角を選びます（例：道路側の角）。配置図が別のページにあるときは、上の「ページ」で切り替えます。', sb: '同じ配置図で、敷地のもう1つの角をクリックしてください（敷地の角1から離れた角。例：道路側のもう一方の角）。', s1: '同じ配置図で、建物の角を1つクリックしてください（1階の間取り図でも分かる角）。', s2: '同じ配置図で、建物のもう1つの角をクリックしてください（建物の角1から離れた角）。', k1: '1階の間取り図で、配置図で選んだ「建物の角1」と同じ角をクリックしてください。', k2: '1階の間取り図で、配置図で選んだ「建物の角2」と同じ角をクリックしてください。' }[tool] || (F.length < 5 ? (F.length ? `${F.length + 1}階があれば、その間取り図をドラッグして四角で囲んでください。全部の階を囲んだら、上の${F.length > 1 ? `「1階」〜「${F.length}階」` : '「1階」'}のボタンを押して、階ごとに縮尺と重ねる目印を入れます（✓が付けば完了）。そのあと下の「地図に置くための目印」を入れます。` : `1階の間取り図を、ドラッグして四角で囲んでください（1階から順に。まわりに少し余白を入れます）。${pages.length > 1 ? '階ごとにページが分かれている図面は、上の「ページ」で切り替えて囲みます。' : ''}`) : '5階まで囲みました。'), 'fpr-do');
        side.append(el('b', null, '地図に置くための目印'));
        row(bt(`① 目印1${pin ? ' ✓' : ''}`, () => { tool = 'pin'; panel(); draw(); }, tool === 'pin' ? 'on' : ''), bt(`② 目印2${pin2 ? ' ✓' : ''}`, () => { tool = 'pin2'; panel(); draw(); }, tool === 'pin2' ? 'on' : ''));
        hint('このあと地図でも同じ2点（目印1→目印2）をクリックすると、建物の位置と向きが合います。2点は離れているほど正確です。細かい所は「拡大」を押すと合わせやすくなります。先に敷地を登録してあれば、地図では敷地の角にぴったり合います。');
        side.append(el('b', null, '配置図が間取り図と別の図のとき'));
        row(bt(`配置図から決める（6点）${spDone() ? ' ✓' : ''}`, () => { if (!F[0]?.res?.ring) { toast('先に、1階の間取り図を囲んで外周を読み取ってください'); return; } tool = 'sa'; panel(); draw(); }, ['sa', 'sb', 's1', 's2', 'k1', 'k2'].includes(tool) ? 'on' : ''));
        hint(sp && !spDone() ? `選んだ点：${[sp.a && '敷地の角1', sp.b && '敷地の角2', sp.c1 && '建物の角1', sp.c2 && '建物の角2', sp.k1 && '同じ建物の角1'].filter(Boolean).join('・')}（6点そろうと使えます）` : '配置図で「敷地の角2点」と「建物の角2点」を選び、続けて1階の間取り図で同じ「建物の角2点」を選びます。敷地の境界から建物までの離れを、配置図のとおりに再現して地図に置けます（地図では敷地の角2点をクリックします）。');
        if (up != null && !(pin && pin2)) hint(`向き：図面の上が${dirName(up)}（${up}°・方位記号から）`);
        row(bt('方位記号から決める（おおよそ）', () => { tool = 'north'; upPts = []; panel(); draw(); }, `mini${tool === 'north' ? ' on' : ''}`));
      } else {
        const todo = { stair: f.st.length === 1 ? '階段の幅の、もう片方の壁（寸法線なら、もう一方の端）をクリックしてください。' : '① 縮尺を決めます。階段の片方の壁をクリックしてください。寸法の入った図面は、寸法線の片方の端をクリックして、右の欄で「寸法を入力」を選びます。', ref: '② 階を重ねる目印の角をクリックしてください（全部の階で同じ位置にある、階段の角など）。', view: '青い線が外周、オレンジが窓・ドア（横幅mm）、紫が間仕切りです。違うところは下のボタンで直します。', pad: '間仕切りを足す所を、壁の端から端までドラッグしてください（縦か横にそろえます）。ドアの所は線を切って描きます。', pdel: '消す間仕切り（紫の線）をクリックしてください。', plus: '外周に足す範囲を、ドラッグして四角で囲んでください。', minus: '外周から引く範囲を、ドラッグして四角で囲んでください。', wall: '途切れている外壁の上を、端から端までドラッグしてください。', man: (fl()?.mdr?.length || 0) >= 3 ? '続けて角をクリックします。最初の点（赤）をクリックすると閉じて外周になります（下の「この形で外周にする」でも閉じます）。' : '壁芯（壁の真ん中の線）の角を、ひと回り順にクリックしてください。縦・横にそろいます（Shift＋クリックで自由）。', win: '窓を足す所を、窓の幅だけ壁に沿ってドラッグしてください。', del: '消す窓・ドアをクリックしてください。', gar: '車庫の範囲を、ドラッグして四角で囲んでください。青い線の内側ならビルトインガレージ（部屋から外します）、外側なら面積の確認用の車庫になります。L字の車庫は、四角を2つ並べて囲みます。', bal: 'バルコニーを、ドラッグして四角で囲んでください（青い線の外側で、壁に接するように）。', par: 'パラペット（屋上の立ち上がりの壁）で囲む範囲を、ドラッグして四角で囲んでください（この階の青い線の外側で、壁に接するように）。', xdel: '消すガレージ・バルコニー・パラペットの四角、または袖壁の線をクリックしてください。', wng: '袖壁を付ける所で、青い線（外周）の壁から外へ、袖壁の長さだけドラッグして線を引いてください（車庫の横の壁など）。', gopen: 'ガレージの入口（車が出入りする側）の辺をクリックしてください。同じ辺をもう一度クリックすると「入口なし」になります。' }[tool]; hint(todo, 'fpr-do');
        const nm = el('select'); for (const v of [0.5, 1, 1.5, 2, 2.5, 3]) { const o = el('option', null, `${v}マス（${v * M}mm）`); o.value = v; nm.append(o); } { const o = el('option', null, '寸法を入力（mm）'); o.value = 'mm'; nm.append(o); } nm.value = f.mm ? 'mm' : f.n; nm.addEventListener('change', () => { mark(); if (nm.value === 'mm') { f.mm = f.mm || 910; f.n = f.mm / M; } else { f.mm = null; f.n = Number(nm.value); } f.k = 1; read(f); panel(); draw(); });
        const tb = (t, k) => bt(t, () => { tool = k; panel(); draw(); }, `mini${tool === k ? ' on' : ''}`), l = el('label', 'inline', 'クリックした幅 '); l.append(nm);
        row(tb('① 階段の幅・寸法', 'stair'), l); if (f.mm) { const mi = el('input'); mi.type = 'number'; mi.min = '200'; mi.max = '50000'; mi.step = '1'; mi.style.width = '7em'; mi.value = f.mm; mi.addEventListener('change', () => { const v = Number(mi.value); if (!(v >= 200 && v <= 50000)) { mi.value = f.mm; return; } mark(); f.mm = v; f.n = v / M; f.k = 1; read(f); panel(); draw(); }); const lm = el('label', 'inline', 'クリックした2点の寸法 '); lm.append(mi, 'mm'); row(lm); hint('図面に書いてある寸法（通り芯の間の寸法など）を入れます。長い寸法ほど正確です。'); } row(tb('② 重ねる目印', 'ref'));
        if (f.ref && f.st.length === 2) {
          if (f.res?.ring) {
            const A0 = masuArea(f.res.ring), cA = fprCarA(f), A = A0 + cA, ar = el('input'); ar.type = 'number'; ar.step = '0.01'; ar.style.width = '6em'; ar.value = f.area; const la = el('label', 'inline', 'チラシの床面積 '); la.append(ar, '㎡'); const d = Number(f.area) > 0 ? (A / Number(f.area) - 1) * 100 : null;
            side.append(el('b', null, cA > 0 ? `計算した面積 ${A.toFixed(2)}㎡（外周 ${A0.toFixed(2)}㎡＋車庫 ${cA.toFixed(2)}㎡）` : `計算した面積 ${A.toFixed(2)}㎡`)); row(la); ar.addEventListener('change', () => { mark(); f.area = ar.value; panel(); });
            if (d != null) { side.append(el('p', Math.abs(d) <= 1 ? 'fpr-ok' : 'fpr-ng', Math.abs(d) <= 1 ? 'チラシの面積と合っています' : `チラシより${Math.abs(d).toFixed(1)}%${d > 0 ? '大きい' : '小さい'}です。${Math.abs(d) > 22 ? '縮尺ではなく、外周の形が違う可能性があります。車庫・ポーチ・吹き抜けなどを面積に含めているか確かめてください。' : (d < -5 && cur === 0 && !f.car.length ? 'チラシの面積が車庫を含む面積なら、先に下の「ガレージ」で車庫を囲んでください（縮尺は直しません）。' : '') + '外周の形（車庫・ポーチなど）が合っていれば、縮尺を直してください。'}`)); if (Math.abs(d) > 1 && Math.abs(d) <= 22) row(bt('面積に合わせて縮尺を直す', () => { mark(); const tot = () => (f.res?.ring ? masuArea(f.res.ring) + fprCarA(f) : 0); f.k *= f.snap && f.raw && !f.ops.length && !f.car.length ? fitScale(f.raw, Number(f.area)) : Math.sqrt(tot() / Number(f.area)); read(f); const off = () => Math.abs(tot() / Number(f.area) - 1) > 0.01; if (f.snap && off()) { f.snap = false; read(f); f.k *= Math.sqrt(tot() / Number(f.area)); read(f); toast('1/4マスでは面積が合わない図面なので、そろえずに縮尺を直しました'); } panel(); draw(); }, 'mini')); }
          } else hint('外周を読み取れませんでした。「壁を描き足す」で途切れた外壁をつなぐか、「足す」で四角を囲んで形を作ってください。', 'fpr-ng');
          const sn = el('input'); sn.type = 'checkbox'; sn.checked = f.snap; const ls = el('label', 'check'); ls.append(sn, ' 寸法を1/4マス（227.5mm）にそろえる'); sn.addEventListener('change', () => { mark(); f.snap = sn.checked; read(f); panel(); draw(); }); side.append(ls);
          if (f.part) hint('外周の一部しか読み取れていません。下の「外周を直す」の「足す」で、建物全体を四角で囲んでください（バルコニーは入れません）。', 'fpr-ng');
          else if (f.joined && !f.ops.length) hint('文字などで隠れた外壁の角を、自動でつなぎました。青い線が外壁と合っているか確かめてください。', 'fpr-ng');
          if (f.far) hint(`外周から離れているため付けていない窓が${f.far}か所あります。外周を直すと付きます。`, 'fpr-ng');
          side.append(el('b', null, '外周を直す')); row(tb('足す', 'plus'), tb('引く', 'minus'), tb('壁を描き足す', 'wall'));
          { const r2 = row(tb(f.man ? '壁芯の角で囲み直す' : '壁芯の角で囲む', 'man')); if (tool === 'man' && (f.mdr?.length || 0) >= 3) r2.append(bt('この形で外周にする', () => { mark(); f.man = f.mdr.slice(); f.mdr = []; tool = 'view'; read(f); panel(); draw(); }, 'mini')); if (f.man) r2.append(bt('自動の読み取りに戻す', () => { mark(); f.man = null; read(f); panel(); draw(); }, 'mini')); hint(f.man ? `外周は、手で囲んだ壁芯の角（${f.res?.ring?.length || 0}角）を使っています。` : '寸法の入った図面は、壁が二重線で描かれていて外周が外壁の外側の線で読まれることがあります。そのときは「壁芯の角で囲む」で壁芯の角を順にクリックすると、その形をそのまま外周にします（窓は今までどおり壁から読み取ります）。'); }
          side.append(el('b', null, `窓・ドア（${f.res?.wins.length || 0}か所）`)); row(tb('足す', 'win'), tb('消す', 'del'));
          if (f.res?.ring) { side.append(el('b', null, `間仕切り（${f.res.parts?.length || 0}本）`)); row(tb('足す', 'pad'), tb('消す', 'pdel')); if (tool === 'view' || tool === 'pad' || tool === 'pdel') hint('部屋を分ける壁を紫の線で読み取っています。ドアの所は壁の切れ目なので、扉なしの開口になります。窓から眺めるときの室内と日差しに使います。'); }
          if (f.res?.ring) {
            side.append(el('b', null, `${cur === 0 ? 'ガレージ・' : ''}バルコニー・パラペット・袖壁（${f.gar.length + f.car.length + f.bal.length + f.par.length + f.wng.length}か所）`));
            row(...(cur === 0 ? [tb('ガレージ', 'gar')] : []), tb('バルコニー', 'bal'), tb('パラペット', 'par'), tb('袖壁', 'wng'), tb('消す', 'xdel'));
            if (tool === 'wng') { const wh = el('input'); wh.type = 'number'; wh.step = '0.05'; wh.min = '0.3'; wh.max = '10'; wh.style.width = '5em'; wh.value = wngH; wh.placeholder = '自動'; wh.addEventListener('change', () => { const v = Number(wh.value); if (wh.value === '' || (v >= 0.3 && v <= 10)) wngH = wh.value; else wh.value = wngH; }); const lw = el('label', 'inline', '袖壁の高さ '); lw.append(wh, 'm'); row(lw); hint(`空欄なら、その階の高さいっぱい（${cur === 0 ? '地面から2階の床まで' : 'その階の床から上の階の床まで'}）にします。厚さは15cmです。`); }
            if (cur === 0 && f.gar.length) { row(tb('ガレージの入口を決める', 'gopen')); hint('入口を決めないときは、外に面したいちばん長い壁を入口にします。ガレージと部屋の間の壁と、ガレージの上の床（天井）は、外皮として計算します。'); }
            if (tool === 'par') { const ph = el('input'); ph.type = 'number'; ph.step = '0.05'; ph.min = '0.1'; ph.max = '3'; ph.style.width = '5em'; ph.value = parH; ph.addEventListener('change', () => { const v = Number(ph.value); if (v >= 0.1 && v <= 3) parH = v; else ph.value = parH; }); const lp = el('label', 'inline', 'パラペットの高さ '); lp.append(ph, 'm'); row(lp); }
            if (cur === 0 && !f.gar.length && !f.car.length) hint('車庫があるときは「ガレージ」で範囲を囲んでください。青い線（外周）の中なら、冷暖房負荷の計算で部屋から外します。青い線の外なら、チラシの面積（車庫を含む面積）との照合だけに使います。');
          }
          if (f.ops.length + f.walls.length + f.add.length + f.del.length + f.pad.length + f.pdel.length) row(bt('この階の直しをすべて取り消す', () => { mark(); f.ops = []; f.walls = []; f.add = []; f.del = []; f.pad = []; f.pdel = []; read(f); panel(); draw(); }, 'mini'));
        }
      }
      const dirOk = up != null || (!!pin && !!pin2) || spDone(), ok = F.length && F.every((x) => x.res?.ring) && dirOk; side.append(el('hr'));
      if (!ok) hint(`残り：${[!F.length && '階を囲む', ...F.map((x, i) => !x.res?.ring && `${i + 1}階の外周`), !dirOk && `${pin ? '' : '目印1・'}${pin2 ? '' : '目印2'}（チラシ全体の画面で）`.replace('・（', '（')].filter(Boolean).join('・')}`);
      const go = bt('次へ（窓の高さを入れる）', () => { const d = fprData(F, up, road, title, pin, pin2, spDone() ? sp : null); ov.hidden = true; fpForm(parsePlan(d), { memo, show: () => { ov.hidden = false; panel(); draw(); }, end: close }); }, 'primary'), sv = bt('データを保存', () => { const d = fprData(F, up, road, title, pin, pin2, spDone() ? sp : null), a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })); a.download = `間取りデータ_${title.replace(/[\\/:*?"<>|\s]/g, '').slice(0, 40)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }); go.disabled = sv.disabled = !ok;
      row(go, sv, bt('やめる', close));
    }
    addEventListener('resize', function rs() { if (!ov.isConnected) removeEventListener('resize', rs); else if (!ov.hidden) draw(); });
    goPage(0); toast(pages.length > 1 ? `${pages.length}ページを読み込みました。1階から順に、間取り図を囲んでください` : '1階から順に、間取り図を囲んでください');
  }
  /** 読み取った階を、間取りデータの形にする */
  /** チラシの画面で囲んだ四角（階の画像の座標 a・b）を、マスの座標の [x0, y0, x1, y1] にする。1/4マスにそろえ、外周の角の近く（0.3マス以内）は外周に合わせる */
  function fprRect(f, a, b) {
    const m = (Math.hypot(f.st[0].x - f.st[1].x, f.st[0].y - f.st[1].y) / f.n) * f.k, fM = (p) => [(p[0] - f.ref.x) / m, (p[1] - f.ref.y) / m], r = f.res.ring, A = fM(a), B = fM(b);
    const sn = (v, k) => { const c = r.map((p) => p[k]).reduce((u, w) => (Math.abs(w - v) < Math.abs(u - v) ? w : u)); return Math.abs(c - v) <= 0.3 ? c : Math.round(v * 4) / 4; };
    return [sn(Math.min(A[0], B[0]), 0), sn(Math.min(A[1], B[1]), 1), sn(Math.max(A[0], B[0]), 0), sn(Math.max(A[1], B[1]), 1)];
  }
  /** 外周の外にある車庫（面積の確認用）の面積の合計（㎡） */
  const fprCarA = (f) => (f.res?.ring ? (f.car || []).reduce((t, [a, b]) => { const [x0, y0, x1, y1] = fprRect(f, a, b); return t + (x1 - x0) * (y1 - y0) * 0.91 * 0.91; }, 0) : 0);
  function fprData(F, up, road, title, pin = null, pin2 = null, sp = null) {
    const mm = (v) => Math.round(v * 9100) / 10, cnt = {};
    const toPlan = (q) => { // 目印を1階の座標（マス）に直す。建物の角のすぐ近くなら、角に合わせる
      if (!q) return null;
      const f = F[0], m = (Math.hypot(f.st[0].x - f.st[1].x, f.st[0].y - f.st[1].y) / f.n) * f.k, v = [(q[0] - f.box[0] - f.ref.x) / m, (q[1] - f.box[1] - f.ref.y) / m];
      const c = f.res.ring.reduce((a, b) => (Math.hypot(a[0] - v[0], a[1] - v[1]) <= Math.hypot(b[0] - v[0], b[1] - v[1]) ? a : b)); return Math.hypot(c[0] - v[0], c[1] - v[1]) < 0.3 ? c : v;
    };
    let pn = toPlan(pin), pn2 = pn && toPlan(pin2);
    if (sp) { // 別の配置図：建物の角2点（配置図 c1・c2 → 1階の間取り図 k1・k2）で配置図を1階の座標に重ね、敷地の角2点を目印にする
      const k1 = toPlan(sp.k1), k2 = toPlan(sp.k2), ux = sp.c2[0] - sp.c1[0], uy = sp.c2[1] - sp.c1[1], vx = k2[0] - k1[0], vy = k2[1] - k1[1], d = ux * ux + uy * uy || 1;
      const A = (ux * vx + uy * vy) / d, B = (ux * vy - uy * vx) / d, T = (q) => { const x = q[0] - sp.c1[0], y = q[1] - sp.c1[1]; return [k1[0] + A * x - B * y, k1[1] + B * x + A * y]; };
      pn = T(sp.a); pn2 = T(sp.b);
    }
    const fM = (f, p) => { const m = (Math.hypot(f.st[0].x - f.st[1].x, f.st[0].y - f.st[1].y) / f.n) * f.k; return [(p[0] - f.ref.x) / m, (p[1] - f.ref.y) / m]; };
    return { app: 'fujiya-sunlight-plan', format: 1, name: title.slice(0, 30), ...(road?.side ? { road: Math.round(roadBearing(...[road.a, road.b, road.side].map(([x, y]) => [x, -y])) * 100) / 100 } : { up }), ...(pn ? { pin: pn.map(mm) } : {}), ...(pn && pn2 ? { pin2: pn2.map(mm) } : {}), ...(sp ? { siteplan: true } : {}), floors: F.map((f) => ({ ring: f.res.ring.map((p) => p.map(mm)), ...(Number(f.area) > 0 ? { area: Number(f.area) } : {}), ...(fprCarA(f) > 0 ? { car: Math.round(fprCarA(f) * 100) / 100 } : {}), ...(f.res.parts?.length ? { parts: f.res.parts.map((v) => v.map(mm)) } : {}), ...(f.lab?.length ? { labels: f.lab.map((l) => ({ q: fM(f, [l.x, l.y]), t: l.t })).filter((l) => pointInRing(l.q[0], l.q[1], f.res.ring)).map((l) => ({ x: mm(l.q[0]), y: mm(l.q[1]), t: l.t })) } : {}) })),
      garages: (F[0].gar || []).map(([a, b, op]) => {
        const [x0, y0, x1, y1] = fprRect(F[0], a, b);
        return { ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => p.map(mm)), ...(op != null ? { open: op } : {}) };
      }).filter((g) => Math.abs((g.ring[1][0] - g.ring[0][0]) * (g.ring[2][1] - g.ring[1][1])) > 250000),
      ...Object.fromEntries([['balconies', 'bal'], ['parapets', 'par']].map(([key, k]) => [key, F.flatMap((f, i) => (f[k] || []).map((r) => { const o = boxOnWall(f.res.ring, fM(f, r[0]), fM(f, r[1])); return o && { f: i, x: mm(o.x), y: mm(o.y), w: Math.round(o.w * 91) * 10, d: Math.round(o.d * 91) * 10, ...(k === 'par' ? { h: r[2] || 0.6 } : {}) }; }).filter(Boolean))])),
      wings: F.flatMap((f, i) => (f.wng || []).map((w) => { const o = lineOnWall(f.res.ring, fM(f, w[0]), fM(f, w[1])); return o && { f: i, x: mm(o.x), y: mm(o.y), d: Math.round(o.d * 91) * 10, ...(w[2] ? { h: w[2] } : {}) }; }).filter(Boolean)),
      windows: F.flatMap((f, i) => f.res.wins.map((w) => { const r = f.res.ring, p = r[w.edge], q = r[(w.edge + 1) % r.length], ar = r.reduce((t, a, k) => { const b = r[(k + 1) % r.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0), sg = ar > 0 ? 1 : -1, ex = q[0] - p[0], ey = q[1] - p[1], dn = ['上', '右', '下', '左'][Math.round((((Math.atan2(sg * ey, sg * ex) * 180) / Math.PI) + 360) % 360 / 90) % 4], key = `${i}${dn}`; cnt[key] = (cnt[key] || 0) + 1; return { f: i, x: mm(w.x), y: mm(w.y), w: w.w, t: w.w >= 1500 ? 'haki' : w.w >= 600 ? 'koshi' : 'tate', name: `図面の${dn}側の窓${cnt[key]}`, auto: true }; })) };
  }
  /** 読み込んだ間取りの確認と、窓の高さの入力欄 */
  let roadPick = null; // 地図で道路の線をなぞっている間の状態 { pts, hover, done }
  const fpDraft = (features = []) => map.getSource('draft')?.setData({ type: 'FeatureCollection', features });
  /** 間取りを置く向きと中心。spot：地図で決めた { up, c }、old：位置を合わせる計画建物 */
  function fpPlace(P, spot, old) {
    if (spot) return spot;
    if (!old) return { up: P.up, c: [0, 0] };
    const r = minRect((old.levels?.[0]?.ring || old.ring).map((q) => S.proj.toXY(...q))); return { up: alignUp(P.up, r.rot), c: [r.cx, r.cy] };
  }
  /** 地図に、置いたときの1階の外周と、基準点・道路の線を見せる */
  function fpPreview(P, pl, pts = [], line = []) {
    const fs = [];
    if (pl) { const r = ringLL(P.floors[0].ring.map(planToXY(P, pl.up, ...pl.c))); fs.push({ type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } }, { type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } }); }
    if (line.length > 1) fs.push({ type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: line } });
    for (const p of pts) fs.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } });
    fpDraft(fs);
  }
  /** 地図で基準点（と道路の線）を入れて、間取りの位置と向きを決める。done({ up, c, pin（経度・緯度） } または null) */
  function fpSpotPick(P, done) {
    const was3d = S.view3d; if (was3d) $('view3d').click();
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id); // 建物の下に隠れないように手前に出す
    const bar = el('div', 'fp-bar'), msg = el('b'), mk = (t, fn, c) => { const b = el('button', c || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const two = !!P.pin2, need = two ? 2 : P.road != null ? 3 : 1, what = P.pin ? '基準点（チラシで選んだ点）' : '建物の真ん中を置く場所', pts = []; let pl = null, flip = false;
    const end = (v) => { roadPick = null; bar.remove(); fpDraft(); map.setMaxZoom(S.view3d ? 22 : 20); if (was3d && !S.view3d) $('view3d').click(); C.openSheet?.(true); done(v); };
    const ok = mk('ここに配置する', () => end({ ...pl, pin: pts[0], cLL: S.proj.toLL(...pl.c) }), 'primary'), back = mk('1点戻す', () => { pts.pop(); flip = false; upd(); }), rev = mk('反対側に向ける', () => { flip = !flip; upd(); });
    const calc = () => {
      pl = null; if (pts.length < need) return;
      if (two) { pl = pinPlace(P, S.proj.toXY(...pts[0]), S.proj.toXY(...pts[1]), flip); return; }
      const p = S.proj.toXY(...pts[0]); let up = P.up;
      if (P.road != null) { // 建物のある側：基準点が道路の線から離れていればその側、線の近くなら対象物件の地点の側（違えば「反対側に向ける」）
        const [a, b] = [pts[1], pts[2]].map((q) => S.proj.toXY(...q)), L = Math.hypot(b[0] - a[0], b[1] - a[1]), off = (q) => Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / L;
        const az = roadBearing(a, b, off(p) > 1.5 ? p : off([0, 0]) > 1 ? [0, 0] : [a[0] + (b[1] - a[1]), a[1] - (b[0] - a[0])]); up = (((az - P.road + (flip ? 180 : 0)) % 360) + 360) % 360;
      }
      pl = { up, c: pinCenter(P, up, p) };
    };
    const upd = (hover) => {
      if (!hover) { calc(); ok.hidden = !pl; rev.hidden = !pl || (P.road == null && !two); back.disabled = !pts.length; msg.textContent = pl && two ? `緑の形の所に配置します（図面の上は${dirName(pl.up)}）。2点の間：チラシ ${pl.dPlan.toFixed(2)}m／地図 ${pl.dMap.toFixed(2)}m${Math.abs(pl.dPlan - pl.dMap) > Math.max(0.6, pl.dPlan * 0.08) ? '（差が大きいです。目印の位置を確かめてください）' : ''}。よければ「ここに配置する」、目印1と2が逆なら「反対側に向ける」` : !pl && two ? ['① 目印1（チラシで選んだ点）をクリックしてください。地図はドラッグで動かせ、大きく拡大できます。', '② 目印2をクリックしてください。'][pts.length] : pl ? `緑の形の所に配置します（図面の上は${dirName(pl.up)}）。よければ「ここに配置する」${P.road != null ? '、建物が道路の反対側に出たら「反対側に向ける」' : ''}` : [`① ${what}をクリックしてください。地図はドラッグで動かせます。`, '② チラシでなぞったのと同じ道路の線の、片方の端をクリックしてください。', '③ その道路の線の、もう片方の端をクリックしてください。'][pts.length]; }
      const ln = two ? pts.slice() : pts.slice(1); if (hover && pts.length === (two ? 1 : 2)) ln.push(hover); fpPreview(P, pl, pts, ln);
    };
    roadPick = { move: (p) => { if ((pts.length === 2 && need === 3) || (two && pts.length === 1)) upd(p); }, click: (p0) => {
      const p = P.pin ? siteSnap(p0) : p0, onSite = p !== p0; // 登録した敷地の角の近くを押したら、その角に合わせる
      if (pts.length >= need) { if (need === 1) pts.length = 0; else { toast('直すときは「1点戻す」を押してください'); return; } }
      if (two && pts.length === 1) { const [a, b] = [pts[0], p].map((q) => S.proj.toXY(...q)); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) { toast('目印1から離れた所をクリックしてください'); return; } }
      if (!two && pts.length === 2) { const [a, b] = [pts[1], p].map((q) => S.proj.toXY(...q)); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 2) { toast('もう少し離れた所をクリックしてください'); return; } }
      pts.push(p); upd(); if (onSite) toast('敷地の角に合わせました');
    } };
    bar.append(msg, ok, rev, back, mk('やめる', () => end(null))); document.body.append(bar); upd();
    map.setMaxZoom(23); // 目印を合わせやすいように、大きく拡大できる
    map.easeTo({ center: [S.target.lng, S.target.lat], zoom: Math.max(map.getZoom(), 19), pitch: 0, bearing: 0, duration: 400 }); C.openSheet?.(false);
  }
  /** 検討プランの対象物件の地点（日影の計算の中心）を移し、A3資料の入力も新しい地点に合わせる */
  async function moveTarget(sc, ll) {
    const all = a3All(), v = all[`${a3Loc()}|${sc.id}`], t = { name: S.target.name, address: S.target.address, keepView: true };
    sc.target = { ...(sc.target || {}), lat: ll[1], lng: ll[0] }; saveScen();
    await C.setTarget(ll[1], ll[0], t); if (v) { all[`${a3Loc()}|${sc.id}`] = JSON.parse(JSON.stringify(v)); save('fujiya-sunlight-a3', all); }
  }
  /** 選んでいる建物を、地図でクリックした場所へ移す（建物の真ん中がクリックした所に来る。向きは変えない） */
  function placePick() {
    const b = S.selected; if (!b?.userItem || !S.scenario || roadPick) { if (!roadPick) toast('先に、検討プランの計画建物を選んでください'); return; }
    const id = b.id, sc = S.scenario, photo = !S.drawView; if (photo) C.setDrawView(true); // 選んでいる間は航空写真にする（外周を描くときと同じ。3D表示はいったん2Dに戻り、終えたら元に戻る）
    const tint = (on) => { try { map.setPaintProperty('draft-fill', 'fill-color', on ? '#5dff8f' : '#2f5d50'); map.setPaintProperty('draft-fill', 'fill-opacity', on ? 0.35 : 0.25); map.setPaintProperty('draft-acc', 'line-color', on ? '#5dff8f' : '#2f5d50'); map.setPaintProperty('draft-acc', 'line-opacity', on ? 1 : 0.85); } catch (e) { console.warn(e); } }; // 置く場所の形：写真の上でも見えるように明るい緑
    if (photo) tint(S.drawBase === 'photo'); // 地図の背景（淡色・標準）では、ふだんの濃い緑
    for (const l of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(l)) map.moveLayer(l);
    const xy = b.xy.map((p) => p.slice()), m = minRect(xy), c0 = [m.cx, m.cy]; let to = null;
    const bar = el('div', 'fp-bar'), msg = el('b', null, '建物を置きたい場所の真ん中をクリックしてください。地図はドラッグで動かせます。'), mk = (t, fn, c) => { const x = el('button', c || null, t); x.type = 'button'; x.addEventListener('click', fn); return x; };
    const tg = el('input'), tl = el('label', 'check'); tg.type = 'checkbox'; tg.checked = true; tl.append(tg, ' 対象物件の地点（赤い印）も一緒に移す'); tl.hidden = true;
    const show = (ll) => { const p = S.proj.toXY(...ll), r = ringLL(xy.map(([x, y]) => [x + p[0] - c0[0], y + p[1] - c0[1]])); fpDraft([{ type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } }, { type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } }]); };
    const end = () => { roadPick = null; bar.remove(); fpDraft(); if (photo) { tint(false); C.setDrawView(false); } C.openSheet?.(true); };
    const ok = mk('ここに置く', async () => {
      if (S.scenario !== sc || !S.byId.get(id)) { end(); toast('検討プランが変わったため、移動をやめました'); return; }
      const p = S.proj.toXY(...to), dx = p[0] - c0[0], dy = p[1] - c0[1], mv = !tl.hidden && tg.checked; ok.disabled = true;
      S.selected = S.byId.get(id); transformSelected((x, y) => [x + dx, y + dy]);
      if (mv) { // 対象物件の地点（日影の計算の中心・住所の地点）とA3資料の入力も、新しい地点に合わせる
        await moveTarget(sc, to);
      }
      end(); C.selectBuilding(id);
      toast(`建物を移しました（約${Math.hypot(dx, dy).toFixed(1)}m）${mv ? '。住所が違うときは「対象物件」の「名前を変える」「所在地を変える」で直してください' : ''}`);
    }, 'primary');
    ok.hidden = true;
    roadPick = { move: (ll) => { if (!to) show(ll); }, click: (ll) => { to = ll; show(ll); ok.hidden = false; const p = S.proj.toXY(...ll); tl.hidden = Math.hypot(p[0], p[1]) <= 10; msg.textContent = '緑の形の所でよければ「ここに置く」。違うときは、もう一度地図をクリックしてください。'; } };
    bar.append(msg, tl, ok, mk('やめる', end)); document.body.append(bar);
    const o = S.proj.toLL(...c0); map.easeTo({ center: o, zoom: Math.min(Math.max(map.getZoom(), 17.5), 19), pitch: 0, bearing: 0, duration: 400 }); C.openSheet?.(false);
  }
  $('placePick').addEventListener('click', placePick);
  // ---------- チラシを地図に重ねて、建物の形を直す（チラシで建物の角2点 → 地図で同じ角2点。位置・向き・縮尺を合わせて半透明で重ねる） ----------
  let flyerOv = null; // { url, ll: [左上, 右上, 右下, 左下]（経度・緯度）, op }
  /** 重ねたチラシは、形を描く・直す間（航空写真などに切り替わっている間）だけ出す（3D表示で建物に重なって見えにくくならないように） */
  const flyerOvVis = () => { const on = !!flyerOv && !!S.drawView; $('flyerOvBox').hidden = !on; try { if (map.getLayer('flyer-ov')) map.setLayoutProperty('flyer-ov', 'visibility', on ? 'visible' : 'none'); } catch { /* 準備前 */ } };
  { const sdv = C.setDrawView; C.setDrawView = (on) => { sdv(on); flyerOvVis(); }; }
  function flyerOvShow() {
    try {
      if (map.getLayer('flyer-ov')) map.removeLayer('flyer-ov'); if (map.getSource('flyer-ov')) map.removeSource('flyer-ov');
      $('flyerOvBox').hidden = !flyerOv; if (!flyerOv) return;
      map.addSource('flyer-ov', { type: 'image', url: flyerOv.url, coordinates: flyerOv.ll });
      map.addLayer({ id: 'flyer-ov', type: 'raster', source: 'flyer-ov', paint: { 'raster-opacity': flyerOv.op, 'raster-fade-duration': 0 } }, map.getLayer('bldg-fill') ? 'bldg-fill' : undefined); // 背景の地図・写真の上、建物の線の下
      $('flyerOvOp').value = String(flyerOv.op); flyerOvVis();
    } catch (e) { console.warn(e); toast('チラシを地図に重ねられませんでした'); }
  }
  $('flyerOvOp').addEventListener('input', (e) => { if (!flyerOv) return; flyerOv.op = Number(e.target.value); try { map.setPaintProperty('flyer-ov', 'raster-opacity', flyerOv.op); } catch { /* 準備前 */ } });
  $('flyerOvOff').addEventListener('click', () => { flyerOv = null; flyerOvShow(); });
  $('flyerOvBtn').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    if (!S.scenario && !b.userItem) { toast('既存建物の形の変更は、検討プランを作成してから行ってください'); return; }
    if (roadPick || S.drawMode || siteTool) { toast('いまの操作を終えてから押してください'); return; }
    $('flyerOvFile').click();
  });
  $('flyerOvFile').addEventListener('change', async (e) => {
    const fs = [...(e.target.files || [])]; e.target.value = ''; if (!fs.length || !S.selected) return;
    toast('チラシを開いています…');
    try { flyerOvStart(await fprPages(fs), S.selected.id); } catch (err) { console.error(err); toast('チラシを開けませんでした（PDF・JPEG・PNGを選んでください）'); }
  });
  function flyerOvStart(pages, bid) {
    const ov = el('div', 'fpr'), left = el('div', 'fpr-view'), side = el('div', 'fpr-side'), cv = el('canvas'), cx = cv.getContext('2d'); left.append(cv); ov.append(left, side); document.body.append(ov);
    let pg = 0, page = null, zoom = 1, pts = [], spg = 0;
    const cache = new Map(), close = () => ov.remove();
    async function goPage(i) {
      pg = Math.max(0, Math.min(pages.length - 1, i)); const want = pg; page = cache.get(want) || null; zoom = 1; panel(); draw(); if (page) return;
      try { const c = await pages[want].get(); cache.set(want, c); for (const k of [...cache.keys()]) if (cache.size > 2 && k !== want && k !== pg) cache.delete(k); if (pg === want) { page = c; panel(); draw(); } } catch (err) { console.error(err); toast('このページを開けませんでした'); }
    }
    function draw() {
      if (!page) { cv.width = 520; cv.height = 120; cx.fillStyle = '#fff'; cx.fillRect(0, 0, 520, 120); cx.fillStyle = '#555'; cx.font = '16px sans-serif'; cx.fillText('ページを開いています…', 20, 64); return; }
      const k = Math.min((left.clientWidth - 24) / page.width, (left.clientHeight - 24) / page.height) * zoom; cv.width = Math.round(page.width * k); cv.height = Math.round(page.height * k);
      cx.imageSmoothingQuality = 'high'; cx.drawImage(page, 0, 0, cv.width, cv.height);
      if (spg !== pg) return;
      if (pts.length === 2) { cx.beginPath(); cx.moveTo(pts[0][0] * k, pts[0][1] * k); cx.lineTo(pts[1][0] * k, pts[1][1] * k); cx.strokeStyle = '#c8102e'; cx.lineWidth = 2; cx.stroke(); }
      pts.forEach((p, i) => { const x = p[0] * k, y = p[1] * k; const cr = () => { cx.beginPath(); cx.moveTo(x - 12, y); cx.lineTo(x + 12, y); cx.moveTo(x, y - 12); cx.lineTo(x, y + 12); cx.stroke(); }; cx.strokeStyle = '#fff'; cx.lineWidth = 7; cr(); cx.strokeStyle = '#c8102e'; cx.lineWidth = 3; cr(); cx.font = 'bold 15px sans-serif'; cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.strokeText(`建物の角${i + 1}`, x + 12, y - 8); cx.fillStyle = '#c8102e'; cx.fillText(`建物の角${i + 1}`, x + 12, y - 8); });
    }
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); if (!page) return; const r = cv.getBoundingClientRect(), p = [((e.clientX - r.left) / r.width) * page.width, ((e.clientY - r.top) / r.height) * page.height];
      if (pts.length >= 2) pts = []; if (pts.length && spg !== pg) pts = [];
      if (pts.length === 1 && Math.hypot(pts[0][0] - p[0], pts[0][1] - p[1]) < 25) { toast('建物の角1から離れた角を選んでください（離れているほど正確です）'); return; }
      spg = pg; pts.push(p); panel(); draw();
    });
    function panel() {
      side.replaceChildren(); const bt = (t, fn, cls) => { const b = el('button', cls || null, t); b.type = 'button'; b.addEventListener('click', fn); return b; }, row = (...x) => { const r = el('div', 'row wrap'); r.append(...x); side.append(r); return r; };
      side.append(el('b', 'fpr-h', 'チラシを重ねて形を直す'));
      if (pages.length > 1) row(el('span', 'heat-sub', 'ページ'), ...pages.map((x, i) => { const b = bt(`${i + 1}`, () => goPage(i), `mini${pg === i ? ' on' : ''}`); b.title = x.name; return b; }));
      row(bt('拡大', () => { zoom = Math.min(5, zoom * 1.4); draw(); }, 'mini'), bt('縮小', () => { zoom = Math.max(1, zoom / 1.4); draw(); }, 'mini'));
      side.append(el('p', 'fpr-do', pts.length === 0 ? '直したい階の間取り図で、建物の角を1つクリックしてください（地図でも分かる外壁の角）。' : pts.length === 1 ? '建物の角2をクリックしてください（角1から離れた外壁の角。対角の角がいちばん正確です）。' : '2つの角を選びました。「次へ」を押して、地図で今の建物の同じ角をクリックします。選び直すときは、もう一度チラシをクリックします。'));
      side.append(el('p', 'hint', 'チラシの上で選んだ2つの角と、地図の建物の同じ2つの角が重なるように、チラシの位置・向き・大きさを合わせて地図に重ねます。'));
      side.append(el('hr'));
      const go = bt('次へ（地図で同じ角を押す）', () => { ov.hidden = true; flyerOvPlace(page, pts.map((p) => p.slice()), bid, { show: () => { ov.hidden = false; panel(); draw(); }, end: close }); }, 'primary'); go.disabled = pts.length < 2;
      row(go, bt('やめる', close));
    }
    addEventListener('resize', function rs() { if (!ov.isConnected) removeEventListener('resize', rs); else if (!ov.hidden) draw(); });
    goPage(0);
  }
  /** 地図で建物の角2点を押して、チラシ（page の画像、pts：チラシで選んだ2点の画素）を重ねる。終わったら「形を直す」を始める */
  function flyerOvPlace(page, pts, bid, from) {
    const b0 = S.byId.get(bid); if (!b0) { from.end(); return; }
    const corners = () => { const b = S.byId.get(bid); const rs = b?.levelParts?.length ? b.levelParts.map((p) => p.xy) : b?.xy ? [b.xy] : []; return rs.flat().map((q) => S.proj.toLL(...q)); };
    const snap = (ll) => { const p = map.project(ll); let best = null, bd = 16; for (const q of corners()) { const s2 = map.project(q), d = Math.hypot(s2.x - p.x, s2.y - p.y); if (d <= bd) { bd = d; best = q; } } return best || ll; };
    // 画像を軽くする（長い辺2,400px）
    const k0 = Math.min(1, 2400 / Math.max(page.width, page.height)), sm = document.createElement('canvas'); sm.width = Math.round(page.width * k0); sm.height = Math.round(page.height * k0); sm.getContext('2d').drawImage(page, 0, 0, sm.width, sm.height);
    const url = sm.toDataURL('image/jpeg', 0.85), W = page.width, H = page.height;
    const mp = [], photo = !S.drawView; if (photo) C.setDrawView(true);
    for (const id of ['draft-fill', 'draft-acc', 'draft-sel', 'draft-line', 'draft-pt']) if (map.getLayer(id)) map.moveLayer(id);
    const bar = el('div', 'fp-bar'), msg = el('b'), mk = (t, fn, c) => { const x = el('button', c || null, t); x.type = 'button'; x.addEventListener('click', fn); return x; };
    /** チラシの画素 → 地図（平面座標）。図面は下向きが y の正なので、上下を反転してから回転・拡大・移動する */
    const calc = (m1, m2) => {
      const A = S.proj.toXY(...m1), B = S.proj.toXY(...m2), f = (p) => [p[0], -p[1]], P = f(pts[0]), Q = f(pts[1]);
      const dx = Q[0] - P[0], dy = Q[1] - P[1], ex = B[0] - A[0], ey = B[1] - A[1], d2 = dx * dx + dy * dy || 1;
      const ar = (ex * dx + ey * dy) / d2, ai = (ey * dx - ex * dy) / d2, T = (p) => { const z = f(p), x = z[0] - P[0], y = z[1] - P[1]; return [A[0] + ar * x - ai * y, A[1] + ai * x + ar * y]; };
      return { ll: [[0, 0], [W, 0], [W, H], [0, H]].map((p) => S.proj.toLL(...T(p))), scale: Math.hypot(ar, ai) * W / Math.max(1, sm.width) };
    };
    const end = () => { roadPick = null; bar.remove(); fpDraft(); if (photo) C.setDrawView(false); C.openSheet?.(true); };
    const ok = mk('重ねて形を直す', () => {
      const r = calc(mp[0], mp[1]); flyerOv = { url, ll: r.ll, op: flyerOv?.op ?? 0.6 }; end(); from.end(); flyerOvShow();
      const b = S.byId.get(bid); if (b) { C.selectBuilding(b.id); setTimeout(() => { if (!S.drawMode) $('shapeEdit').click(); }, 50); }
      toast(`チラシを地図に重ねました。${S.byId.get(bid)?.userItem?.levels?.length > 1 || (S.byId.get(bid)?.userItem?.floors || 1) > 1 ? '直す階を選ぶと形を直す画面になります。' : ''}チラシの線に合わせて角や辺を動かしてください（濃さは地図の左下で変えられます。重ねたチラシは、形を描く・直す間だけ出ます）`);
    }, 'primary'), backB = mk('1点戻す', () => { mp.pop(); upd(); });
    function upd() {
      const fs = mp.map((q) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: q } })); fpDraft(fs);
      if (mp.length === 2) { const r = calc(mp[0], mp[1]); flyerOv = { url, ll: r.ll, op: flyerOv?.op ?? 0.6 }; flyerOvShow(); } // 確認用に重ねて見せる
      ok.hidden = mp.length < 2; backB.disabled = !mp.length;
      msg.textContent = mp.length === 0 ? '① チラシで選んだ「建物の角1」にあたる、今の建物の角を地図でクリックしてください（角の近くを押すと角に合います）。' : mp.length === 1 ? '② 「建物の角2」にあたる角をクリックしてください。' : 'チラシを重ねました。チラシの建物と地図の建物が重なっていれば「重ねて形を直す」。ずれているときは「1点戻す」で押し直します。';
    }
    roadPick = { move: () => {}, click: (ll) => {
      if (mp.length >= 2) { toast('直すときは「1点戻す」を押してください'); return; }
      const p = snap(ll); if (mp.length === 1) { const [a, c] = [mp[0], p].map((q) => S.proj.toXY(...q)); if (Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.5) { toast('角1から離れた角をクリックしてください'); return; } }
      mp.push(p); upd();
    } };
    bar.append(msg, ok, backB, mk('チラシに戻る', () => { end(); from.show(); }), mk('やめる', () => { end(); from.end(); })); document.body.append(bar); upd();
    { const xy = b0.xy; let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity; for (const q of xy) { const [x, y] = S.proj.toLL(...q); w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); } try { map.fitBounds([[w, so], [e, n]], { padding: { top: Math.min(250, Math.round(map.getContainer().clientHeight * 0.35)), bottom: 60, left: 60, right: 60 }, maxZoom: 21, pitch: 0, bearing: 0, duration: 500 }); } catch { /* 画面が小さいとき */ } }
    C.openSheet?.(false);
  }
  map.on('mousemove', (e) => roadPick?.move([e.lngLat.lng, e.lngLat.lat]));
  function fpForm(P, from = null) {
    const mm = from?.memo || {}, quit = () => { fpDraft(); box.hidden = true; box.replaceChildren(); };
    const box = $('fpBox'); box.hidden = false; box.replaceChildren();
    const src = S.scenario, old = src?.added?.find((a) => !a.ex) || null; // いま選んでいる検討プランの計画建物（位置と向きを合わせる相手）
    const inp = (v, st, w, o = {}) => { const i = el('input'); i.type = o.text ? 'text' : 'number'; if (!o.text) { i.step = st; i.min = '0'; } i.value = v; i.style.width = w; return i; };
    const lab = (t, x, u) => { const l = el('label', 'inline', t); l.append(x); if (u) l.append(el('span', 'heat-unit', u)); return l; };
    const row = (...x) => { const r = el('div', 'row wrap heat-row'); r.append(...x); box.append(r); return r; };
    box.append(el('b', null, `間取りデータ：${P.name}（${P.floors.length}階建て）`));
    P.floors.forEach((f, i) => box.append(el('div', 'heat-sub', `${i + 1}階：外周から計算した面積 ${planArea(f.ring).toFixed(2)}㎡${f.car ? `＋車庫 ${f.car.toFixed(2)}㎡＝${(planArea(f.ring) + f.car).toFixed(2)}㎡` : ''}${f.area ? `／チラシの表示 ${f.area.toFixed(2)}㎡` : ''}`)));
    { const np = P.floors.reduce((t, f) => t + (f.parts?.length || 0), 0); if (np) box.append(el('div', 'heat-sub', `間仕切り：${np}本（窓から眺めるときの室内と日差しに使います）`)); }
    const nm = inp(mm.name ?? `${P.name}（間取り図）`.slice(0, 40), null, '16em', { text: true }); nm.maxLength = 40; row(lab('新しい検討プランの名前 ', nm));
    // 階の高さ：今の計画建物が階ごとの形なら、その高さを初期値にする
    const of1 = Number.isFinite(old?.fl1) ? old.fl1 : Number($('planFl1').value) || 0.45, oh = old?.levels?.length > 1 ? old.levels[1].h : null, ch0 = Number($('planCeil').value) || 2.3;
    const f1 = inp(mm.f1 ?? of1, '0.01', '4.5em'), ch = inp(mm.ch ?? ch0, '0.01', '4.5em'), fk = inp(mm.fk ?? (oh && oh - ch0 >= 0 && oh - ch0 <= 2 ? Math.round((oh - ch0) * 1000) / 1000 : Number($('planFuk').value) || 0.4), '0.01', '4.5em');
    row(lab('1階の床（地面から） ', f1, 'm'), lab(' 天井高 ', ch, 'm'), lab(' ふところ ', fk, 'm'));
    const at = el('select'), opt = (v, t) => { const o = el('option', null, t); o.value = v; at.append(o); };
    opt('spot', P.pin2 ? '地図で目印の2点を入れて置く' : P.road != null ? '地図で基準点と道路の線を入れて置く' : '地図で場所をクリックして置く');
    if (P.up != null) { if (old) opt('old', `「${src.name}」の計画建物の位置・向きに合わせる`); opt('target', '対象物件の地点に、チラシの方位で置く'); }
    if (mm.at && [...at.options].some((o) => o.value === mm.at)) at.value = mm.at;
    row(lab('置く場所 ', at));
    const same = JSON.stringify([P.road, P.pin, P.pin2, P.floors[0].ring]); let spot = mm.same === same ? mm.spot || null : null; // チラシの画面で目印や1階の形を直したら、地図で入れ直す
    const upT = el('b'), pick = el('button', 'primary', '地図に目印を入れて配置する'), place = () => (at.value === 'spot' ? spot && { up: spot.up, c: spot.cLL ? S.proj.toXY(...spot.cLL) : pinCenter(P, spot.up, S.proj.toXY(...spot.pin)) } : fpPlace(P, null, at.value === 'old' ? old : null));
    const far = () => { const p = place(); return p ? Math.hypot(...p.c) : 0; };
    const showUp = () => { const p = place(); pick.hidden = at.value !== 'spot'; pick.textContent = spot ? '場所を入れ直す' : P.pin2 ? '地図で目印の2点を入れる' : P.road != null ? '地図で基準点と道路の線を入れる' : '地図で場所をクリックする'; upT.textContent = p ? `場所：決まりました（図面の上が${dirName(p.up)}）` : '場所：まだ決まっていません'; if (cpS && p && !cpS.touched) cpS.checked = far() <= 30; tgL.hidden = !(p && far() > 10); fpPreview(P, p); };
    pick.type = 'button'; pick.addEventListener('click', () => fpSpotPick(P, (v) => { if (v) spot = { up: v.up, pin: v.pin, ...(P.pin2 ? { cLL: v.cLL } : {}) }; showUp(); box.scrollIntoView({ block: 'start' }); }));
    const tg = el('input'), tgL = el('label', 'check'); tg.type = 'checkbox'; tg.checked = true; tgL.append(tg, ' 対象物件の地点（赤い印）も建物の場所に移す');
    let cpS = null; if (src) { cpS = el('input'); cpS.type = 'checkbox'; cpS.checked = true; cpS.addEventListener('change', () => { cpS.touched = true; }); }
    at.addEventListener('change', showUp); row(upT, pick); box.append(tgL);
    const bal = el('input'); bal.type = 'checkbox'; bal.checked = true; if (P.balconies.length + P.parapets.length + P.wings.length) { const l = el('label', 'check'); l.append(bal, ` ${[P.balconies.length && `バルコニー（${P.balconies.length}か所・手すり1.1m）`, P.parapets.length && `パラペット（${P.parapets.length}か所）`, P.wings.length && `袖壁（${P.wings.length}か所）`].filter(Boolean).join('・')}も入れる`); box.append(l); }
    if (P.garages.length) box.append(el('div', 'heat-sub', `ビルトインガレージ：${P.garages.length}か所（冷暖房負荷の計算で、部屋から外します。シャッターの向きなどは、配置のあと「選択した建物」の「ビルトインガレージ・ポーチ」で直せます）`));
    if (src) { const l = el('label', 'check'); l.append(cpS, ` 「${src.name}」の設定を写す（周りの建物の修正・断熱・A3資料の入力）。別の物件ならチェックを外します`); box.append(l, el('div', 'heat-sub', `「${src.name}」はそのまま残ります。`)); }
    showUp();
    // 窓の一覧：横幅は図面から、高さは手入力
    box.append(el('div', 'heat-sub', `窓・ドア ${P.windows.length}か所：横幅は図面から拾った値です。高さを入力してください。外す窓はチェックを外します。`));
    const rows = P.windows.map((w) => {
      const on = el('input'); on.type = 'checkbox'; on.checked = true;
      const t = el('select'); for (const [k, v] of Object.entries(WIN_TYPES)) { const o = el('option', null, v.name); o.value = k; t.append(o); } t.value = w.t;
      const m0 = mm.win?.find((q) => q.f === w.f && Math.hypot(q.x - w.x, q.y - w.y) < 300), ww = inp(m0 && m0.w === w.w ? m0.ww : (w.w / 1000).toFixed(2), '0.01', '4.5em'), wh = inp(m0?.wh ?? '', '0.01', '4.5em'), top = inp(m0?.top ?? '2.0', '0.01', '4.5em'); if (m0) { on.checked = m0.on; if (m0.t in WIN_TYPES) t.value = m0.t; }
      const r = el('div', 'fp-win'), l = el('label', 'check'); l.append(on, ` ${w.f + 1}階 ${w.name}`);
      const tl = lab('窓上 床から ', top, 'm'), dr = () => !!WIN_TYPES[t.value]?.door, sy = () => { tl.hidden = dr(); }; t.addEventListener('change', sy); sy(); r.append(l, t, lab('幅 ', ww, 'm'), lab('高さ ', wh, 'm'), tl);
      on.addEventListener('change', () => r.classList.toggle('off', !on.checked)); r.classList.toggle('off', !on.checked);
      return { w, on, t, ww, wh, top, r, dr };
    });
    const allH = inp('', '0.01', '4.5em'), fill = el('button', 'mini', '空欄の窓に入れる'); fill.type = 'button';
    fill.addEventListener('click', () => { const v = Number(allH.value); if (!okDim(v)) { toast('高さは0.2〜10mで入力してください'); return; } for (const x of rows) if (x.on.checked && !x.dr() && x.wh.value === '') x.wh.value = String(v); });
    row(lab('同じ高さをまとめて ', allH, 'm'), fill);
    for (const x of rows) box.append(x.r);
    const go = el('button', 'primary', 'この内容で配置する'), now = el('button', null, '窓の高さはあとで直し、今すぐ配置する'), no = el('button', null, 'やめる'); go.type = now.type = no.type = 'button';
    now.title = '空欄の高さに、窓の種類ごとの仮の値（掃き出し窓2.0m・腰窓と縦すべり出し窓1.1m・ドア2.0m）を入れます';
    now.addEventListener('click', () => { if (!place()) { go.click(); return; } let n = 0; for (const x of rows) if (x.on.checked && x.wh.value === '') { x.wh.value = String(x.dr() ? 2.0 : Math.min(x.t.value === 'haki' ? 2.0 : 1.1, Number(x.top.value) || 2)); n++; } go.click(); if (n) toast(`配置しました。${n}か所の窓の高さは仮の値です。「窓・面ごとの日照」の窓の一覧で直してください`); });
    no.addEventListener('click', () => { from?.end(); quit(); });
    /** 入れた内容を覚えて、チラシの画面に戻る（窓の高さは、同じ位置の窓に入れ直す） */
    const keep = () => Object.assign(mm, { name: nm.value, f1: f1.value, ch: ch.value, fk: fk.value, at: at.value, same, spot, win: rows.map((x) => ({ f: x.w.f, x: x.w.x, y: x.w.y, w: x.w.w, on: x.on.checked, t: x.t.value, ww: x.ww.value, wh: x.wh.value, top: x.top.value })) });
    const bk = () => { const b = el('button', null, '← チラシの画面に戻って直す'); b.type = 'button'; b.addEventListener('click', () => { if (rows.length && rows[0].r.isConnected) keep(); quit(); from.show(); }); return b; };
    if (from) box.insertBefore(bk(), box.children[1] || null);
    go.addEventListener('click', () => {
      const pl = place(); if (!pl) { toast(`先に「${pick.textContent}」で、置く場所を決めてください`); pick.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      const a1 = Number(f1.value), h = Math.round((Number(ch.value) + Number(fk.value)) * 1000) / 1000;
      if (!(a1 >= 0 && a1 <= 2) || !(h >= 1.8 && h <= 7)) { toast('1階の床・天井高・ふところを確認してください'); return; }
      const use = rows.filter((x) => x.on.checked);
      for (const x of rows) x.r.classList.remove('bad');
      const bad = use.filter((x) => !okDim(Number(x.ww.value)) || x.wh.value === '' || !okDim(Number(x.wh.value)) || (!x.dr() && !(Number(x.top.value) >= Number(x.wh.value) - 1e-6 && Number(x.top.value) <= 6)));
      if (bad.length) { for (const x of bad) x.r.classList.add('bad'); bad[0].r.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(`${bad.length}か所の窓の高さを確認してください（空欄、または高さが窓上の高さを超えています）`); return; }
      if (from) keep();
      fpBuild(P, { pl, copy: !!cpS?.checked, target: !tgL.hidden && tg.checked, name: nm.value.trim().slice(0, 40) || P.name, a1, h, bal: bal.checked, wins: use.map((x) => ({ ...x.w, t: x.t.value, ww: Number(x.ww.value), wh: Number(x.wh.value), top: x.dr() ? Number(x.wh.value) : Number(x.top.value) })) });
      quit();
      if (from) { box.hidden = false; box.append(el('div', 'heat-sub', `「${P.name}」から検討プランを作りました。違っていたら、入れた内容を残したままチラシの画面に戻れます（もう一度作ると、別の検討プランになります）。`)); const mv = el('button', 'primary', '建物の場所を地図で移す'); mv.type = 'button'; mv.addEventListener('click', placePick); box.append(mv, bk()); const e2 = el('button', 'mini', '閉じる'); e2.type = 'button'; e2.addEventListener('click', () => { from.end(); quit(); }); box.append(e2); }
    });
    row(go); row(now); row(no); if (from) row(bk());
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  /** 間取りデータから新しい検討プランを作る（今の検討プランは変えない） */
  function fpBuild(P, o) {
    const src = o.copy ? S.scenario : null, cp = (v) => JSON.parse(JSON.stringify(v)), h1 = Math.round((o.a1 + o.h) * 1000) / 1000;
    const { up, c } = o.pl, cnt = {};
    const T = planToXY(P, up, c[0], c[1]), rings = P.floors.map((f) => f.ring.map(T)), LLs = rings.map((r) => ringLL(r)), n = rings.length;
    const a = { id: uid('plan'), name: '計画建物1', ring: LLs[0], H: Math.round((h1 + o.h * (n - 1)) * 1000) / 1000, floors: n, demolish: true, fl1: o.a1 };
    if (n > 1) a.levels = LLs.map((ring, i) => ({ ring, h: i === 0 ? h1 : o.h }));
    { const ps = P.floors.flatMap((f, i) => (f.parts || []).map((v) => ({ fl: i, a: S.proj.toLL(...T([v[0], v[1]])), b: S.proj.toLL(...T([v[2], v[3]])) }))); if (ps.length) a.parts = ps.slice(0, PART_MAX); } // 間仕切り
    { const ls = P.floors.flatMap((f, i) => (f.labels || []).map((l) => ({ fl: i, at: llOf(...T([l.x, l.y])), name: l.t, label: 1 }))); if (ls.length) a.rooms = ls.slice(0, 60); } // 部屋名（チラシの文字）
    if (P.garages.length) a.garages = P.garages.map((g) => ({ ring: ringLL(g.ring.map(T)), h: Math.max(1.8, Math.min(3, Math.round((h1 - 0.3) * 100) / 100)), ...(g.open != null ? { open: g.open } : {}) }));
    const sc = { id: uid('sc'), name: o.name, created: new Date().toISOString(), target: { lat: S.target.lat, lng: S.target.lng, name: S.target.name, address: S.target.address || '' }, changes: src ? cp(src.changes || {}) : {}, added: [a], ...(src?.perf ? { perf: cp(src.perf) } : {}) };
    { // いまの検討プランに登録してある敷地：置いた建物がその敷地の所（中心どうしが30m以内）なら、新しい検討プランにも写す
      const st = siteOf(S.scenario);
      if (st) { const sx = st.map((q) => S.proj.toXY(...q)), m = (k) => sx.reduce((t, q) => t + q[k], 0) / sx.length; if (Math.hypot(m(0) - c[0], m(1) - c[1]) <= 30) sc.site = cp(S.scenario.site); }
    }
    // 周りの建物：地図にない建物と、計画建物以外に付けた窓・バルコニーなども写す
    const plans = new Set((src?.added || []).filter((x) => !x.ex).map((x) => x.id)), idMap = {};
    for (const x of src?.added || []) if (x.ex) { const y = cp(x); y.id = uid('ex'); idMap[x.id] = y.id; sc.added.push(y); }
    const scope = (cur) => { const r = {}; if (src) for (const [id, list] of Object.entries(cur || {})) if (!plans.has(id)) r[idMap[id] || id] = cp(list); return r; };
    const ws = scope(S.windows), as = scope(S.attach);
    ws[a.id] = o.wins.map((w) => { const g = wallAt(rings[w.f], T([w.x, w.y])); const dn = dirName(g.az), ck = `${w.f}${dn}`; if (w.auto) cnt[ck] = (cnt[ck] || 0) + 1; return { id: uid('w'), name: w.auto ? `${dn}の窓${cnt[ck]}` : w.name, t: w.t, h: Math.round((o.a1 + o.h * w.f + w.top - w.wh / 2) * 1000) / 1000, az: Math.round(g.az), pos: g.pos, edge: g.edge, ww: w.ww, wh: w.wh, flv: 2 }; });
    if (o.bal && P.balconies.length + P.parapets.length + P.wings.length) as[a.id] = [...P.balconies.map((b) => ({ ...b, kind: 'balcony' })), ...P.parapets.map((b) => ({ ...b, kind: 'parapet' })), ...P.wings.map((b) => ({ ...b, kind: 'wing' }))].map((b) => { const g = wallAt(rings[b.f], T([b.x, b.y])), z = Math.round((o.a1 + o.h * b.f) * 1000) / 1000; return b.kind === 'wing' ? { id: uid('at'), kind: 'wing', az: Math.round(g.az), edge: g.edge, pos: g.pos, w: 0.15, d: b.d / 1000, z: b.f === 0 ? 0 : z, zfix: 1, h: b.h ?? (b.f === 0 ? h1 : o.h) } : { id: uid('at'), kind: b.kind, az: Math.round(g.az), edge: g.edge, pos: g.pos, w: b.w / 1000, d: b.d / 1000, z, zfix: 1, ...(b.kind === 'balcony' ? { rail: 1.1 } : { h: b.h }) }; });
    WS.all().scopes[sc.id] = ws; AS.all().scopes[sc.id] = as;
    if (src && nbrStore[src.id]?.length) { nbrStore[sc.id] = cp(nbrStore[src.id]).map((v) => ({ ...v, id: uid('nv') })); saveNbr(); } // 周辺の家の窓の位置も写す
    if (src) { const a3 = a3Get(); if (a3) { const all = a3All(); all[`${a3Loc()}|${sc.id}`] = cp(a3); save('fujiya-sunlight-a3', all); } }
    { const pb = (src?.added || []).find((q) => !q.ex), lc = pb && loadStore[pb.id]; if (lc) { loadStore[a.id] = cp(lc); save(LOAD_KEY, loadStore); } } // 冷暖房負荷の設定（建売仕様・断熱等級・C値など）も今の計画建物から写す（写さないと仕様の初期値が入り、A3資料の長期優良住宅などの設定まで戻ってしまう）
    if (n > 1) { (FLS.last ||= {})[a.id] = [o.a1, ...Array.from({ length: n }, (_, i) => Math.round((h1 + o.h * i) * 1000) / 1000)]; save(FLV_KEY, FLS); } // 窓を付けたときの床の高さ（あとで階の高さを変えたら、窓も一緒に動く）
    S.scenarios.push(sc); saveScen(); saveWin(); saveAtt();
    setScenario(sc.id); focusScenario(sc); C.selectBuilding(a.id);
    toast(`検討プラン「${sc.name}」を作りました（窓・ドア${o.wins.length}か所）。位置と向きは「選択した建物」の移動・回転で直せます`);
    if (o.target) { const ll = S.proj.toLL(...c); moveTarget(sc, ll).then(() => C.selectBuilding(a.id)); }
  }
  const levelMode = () => $('planLevels').checked && addKind() === 'plan';
  // 計画建物の高さは、階数・1階の床・天井高・ふところから出す（高さの入力欄は地図にない既存建物だけ）
  const syncLevelUi = () => { const plan = addKind() === 'plan'; $('planLevelRow').hidden = !plan; $('planHRow').hidden = plan; $('planLevels').closest('label').hidden = !plan; };
  /** 階数・1階の床・天井高・ふところの入力（範囲外なら null） */
  function planFloorSpec() {
    const n = Number($('planLevelN').value), f1 = Number($('planFl1').value), ch = Number($('planCeil').value), fk = Number($('planFuk').value);
    if (!(f1 >= 0 && f1 <= 2)) { toast('1階の床の高さは0〜2mで入力してください'); return null; }
    if (!(ch >= 1.8 && ch <= 5)) { toast('天井高は1.8〜5mで入力してください'); return null; }
    if (!(fk >= 0 && fk <= 2)) { toast('ふところは0〜2mで入力してください'); return null; }
    const fh = Math.round((ch + fk) * 1000) / 1000;
    return { n, f1, fh, h1: Math.round((f1 + fh) * 1000) / 1000 };
  }
  $('planLevels').addEventListener('change', syncLevelUi);
  $('addKind').addEventListener('change', syncLevelUi);
  syncLevelUi();
  $('planDraw').addEventListener('click', () => {
    if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; }
    if (addKind() === 'plan') {
      const fs = planFloorSpec(); if (!fs) return;
      if (levelMode() && fs.n > 1) { startDraw('level', null, null, { levels: [], ...fs, ref: [] }); return; }
      startDraw('plan', null, null, { fs }); // 同じ外周で、階数分の階を作る
      return;
    }
    startDraw('plan');
  });
  // ---------- 階ごとの形（階ごとに描いた計画建物） ----------
  function renderLevels(b) {
    $('shapeFloorPick')?.remove();
    renderVoids(b); renderDeads(b);
    renderParts(b);
    const a = b.userItem, box = $('levelBox');
    box.hidden = !(a && b.kind === 'plan');
    if (box.hidden) return;
    const ul = $('levelList'); ul.replaceChildren();
    const multi = Array.isArray(a.levels) && a.levels.length > 1;
    $('levelAdd').hidden = !multi;
    if (!multi) {
      // 総2階・総3階で入れた建物を、同じ外周・同じ高さの階に分けて、階ごとに直せるようにする
      const li = el('li');
      const n = el('input'); n.type = 'number'; n.min = '2'; n.max = '10'; n.step = '1';
      n.value = String(Math.min(10, Math.max(2, Math.round(a.floors || a.H / 3) || 2))); n.title = '分ける階数';
      const go = el('button', 'mini', '階ごとに分ける'); go.type = 'button';
      go.addEventListener('click', () => {
        const k = Math.round(Number(n.value));
        if (!(k >= 2 && k <= 10)) { toast('階数は2〜10で入力してください'); return; }
        if (!splitLevels(b, k)) return;
        toast(`${k}階に分けました。各階の「形を直す」で、その階だけ形を変えられます`);
      });
      li.append(el('span', null, '総2階・総3階などで入れた建物を、階ごとに直せるようにします　'), n, '階に ', go);
      ul.append(li);
      return;
    }
    a.levels.forEach((lv, i) => {
      const p = b.levelParts?.[i];
      const li = el('li');
      li.append(el('b', null, `${i + 1}階`));
      const h = el('input'); h.type = 'number'; h.min = '2'; h.max = '10'; h.step = '0.001'; const f0 = i === 0 ? flAt(b, 0) : 0, r3 = (v) => Math.round(v * 1000) / 1000; h.value = String(r3(lv.h - f0)); h.title = 'この階の床から、上の階の床までの高さ（m）'; h.setAttribute('aria-label', `${i + 1}階の高さ（床から上の階の床まで m）`); // 保存（lv.h）は、1階だけ地面から2階の床まで
      h.addEventListener('change', () => {
        const v = Number(h.value);
        if (!(v >= 2 && v <= 10)) { toast('階の高さは2〜10mで入力してください'); h.value = String(r3(lv.h - f0)); return; }
        const h0 = a.H; lv.h = r3(v + f0); syncLevelItem(a); shiftRoof(a, a.H - h0); persist(b); C.applyHeights(); C.refreshAll();
      });
      const redraw = el('button', 'mini', '外周を描き直す'); redraw.type = 'button';
      redraw.addEventListener('click', () => { startDraw('relevel', b.id, null, { li: i, ref: a.levels.filter((_, k) => k !== i).map((x) => x.ring) }); });
      const fix = el('button', 'mini', '形を直す'); fix.type = 'button';
      fix.addEventListener('click', () => levelFix(b, i));
      if (i === 0) { // 1階の床（地面から）。窓は migrateWinFloors が、床からの高さを保って付き直す（1つ戻すのときも）
        const f = el('input'); f.type = 'number'; f.min = '0'; f.max = '2'; f.step = '0.01'; f.value = String(flAt(b, 0)); f.title = '1階の床の高さ（m・地面から）'; f.setAttribute('aria-label', '1階の床の高さ（地面から m）');
        f.addEventListener('change', () => {
          const v = Number(f.value), v0 = flAt(b, 0);
          if (f.value === '' || !(v >= 0 && v <= 2)) { toast('1階の床は0〜2mで入力してください'); f.value = String(v0); return; }
          (FLS.last ||= {})[b.id] ||= lvOf(b).slice(); delete FLS.b[b.id]; save(FLV_KEY, FLS);
          { const h0 = a.H; lv.h = r3(lv.h + v - v0); a.fl1 = v; syncLevelItem(a); shiftRoof(a, a.H - h0); } // 1階の高さ（床から床）を保って、上の階と屋根も一緒に動かす
          persist(b); C.applyHeights(); C.refreshAll(); toast(`1階の床を地面から${v}mにしました（窓・上の階・屋根も一緒に動きます）`);
        });
        li.append(' 床', f, 'm ');
      }
      li.append(' 高さ', h, 'm ');
      { // 天井高（床から）。空欄なら自動（上の階の床から0.4m下）。いちばん上の階で屋根があれば、勾配天井も選べる
        const last = i === a.levels.length - 1, done = (t) => { persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); partsRecalc(); toast(t); };
        const c = el('input'); c.type = 'number'; c.min = '1.8'; c.max = '6'; c.step = '0.01'; c.value = Number.isFinite(lv.ceil) ? String(lv.ceil) : ''; c.placeholder = `自動${(flAt(b, i + 1) - flAt(b, i) - CEIL_GAP).toFixed(2)}`; c.title = 'この階の床から天井まで（m）。空欄なら、上の階の床から0.4m下'; c.setAttribute('aria-label', `${i + 1}階の天井高（m）`); c.style.width = '6.4em';
        c.addEventListener('change', () => {
          if (c.value === '') { delete lv.ceil; done(`${i + 1}階の天井高を自動に戻しました`); return; }
          const v = Number(c.value), mx = last ? 6 : flAt(b, i + 1) - flAt(b, i) - 0.05;
          if (!(v >= 1.8 && v <= mx)) { toast(last ? '天井高は1.8〜6mで入力してください' : `${i + 1}階の高さ（床から上の階の床まで）が${(mx + 0.05).toFixed(2)}mのため、天井高は${mx.toFixed(2)}mまでです。もっと高くするときは、先に${i + 1}階の「高さ」を直してください`); c.value = Number.isFinite(lv.ceil) ? String(lv.ceil) : ''; return; }
          lv.ceil = v; done(`${i + 1}階の天井高を${v}mにしました`);
        });
        li.append(' 天井高', c, 'm ');
        if (last && b.roof) {
          const on = Number.isFinite(lv.cs), cb = el('input'); cb.type = 'checkbox'; cb.checked = on; const lb = el('label', 'check'); lb.append(cb, ' 勾配天井');
          cb.addEventListener('change', () => { if (cb.checked) lv.cs = 0.3; else delete lv.cs; done(cb.checked ? '屋根に沿った勾配天井にしました' : '勾配天井をやめました'); });
          li.append(lb);
          if (on) { const d = el('input'); d.type = 'number'; d.min = '0.05'; d.max = '1.5'; d.step = '0.01'; d.value = String(lv.cs); d.title = '屋根の上の面から天井まで（屋根の厚み・断熱など）'; d.setAttribute('aria-label', '屋根の面から天井まで（m）'); d.addEventListener('change', () => { const v = Number(d.value); if (!(v >= 0.05 && v <= 1.5)) { toast('屋根の面から天井までは0.05〜1.5mで入力してください'); d.value = String(lv.cs); return; } lv.cs = v; done(`勾配天井を、屋根の面から${v}m下にしました`); }); li.append('（屋根の面から', d, 'm下） '); }
        }
      }
      li.append(fix, redraw);
      if (a.levels.length > 2 || i > 0) {
        const del = el('button', 'mini', 'この階を削除'); del.type = 'button';
        del.addEventListener('click', () => {
          a.levels.splice(i, 1);
          if (a.levels.length === 1) { a.H = a.levels[0].h; a.ring = a.levels[0].ring; delete a.levels; a.floors = 1; } else { const h0 = a.H; syncLevelItem(a); shiftRoof(a, a.H - h0); }
          persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
        });
        li.append(del);
      }
      if (p) {
        const mr = minRect(p.xy);
        let ar = 0; for (let k = 0; k < p.xy.length; k++) { const q = p.xy[k], r = p.xy[(k + 1) % p.xy.length]; ar += q[0] * r[1] - r[0] * q[1]; }
        li.append(el('span', 'lv-info', `地面から ${(p.base - b.base).toFixed(2)}m〜${(p.top - b.base).toFixed(2)}m（${i + 1}階の床 ${flAt(b, i).toFixed(2)}m・${i + 1 < a.levels.length ? '上の階の床まで' : '上端まで'} ${(p.top - b.base - flAt(b, i)).toFixed(2)}m）・外形 約${mr.w.toFixed(1)}m×${mr.d.toFixed(1)}m・面積 約${(Math.abs(ar) / 2).toFixed(1)}㎡`));
      }
      const up = b.levelParts?.[i + 1];
      ul.append(li);
    });
  }
  // ---------- ビルトインガレージ ----------
  const outline1F = (b) => (b.levelParts ? [...b.levelParts].sort((p, q) => p.base - q.base)[0].xy : b.xy);
  const segDist = (px, py, a, c) => { const ex = c[0] - a[0], ey = c[1] - a[1], L2 = ex * ex + ey * ey || 1; const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (py - a[1]) * ey) / L2)); const x = a[0] + ex * t, y = a[1] + ey * t; return { d: Math.hypot(px - x, py - y), x, y }; };
  const outlineDist = (ring, x, y) => { let best = { d: Infinity }; for (let i = 0; i < ring.length; i++) { const r = segDist(x, y, ring[i], ring[(i + 1) % ring.length]); if (r.d < best.d) best = r; } return best; };
  /** 描いた角が建物の外周の50cm以内なら外周に合わせる（角の近くは角に） */
  function snapToOutline(b, ringLL) {
    const ol = outline1F(b);
    return ringLL.map(([lng, lat]) => {
      const [x, y] = S.proj.toXY(lng, lat);
      const v = ol.find((q) => Math.hypot(q[0] - x, q[1] - y) < 0.5);
      if (v) return S.proj.toLL(v[0], v[1]);
      const r = outlineDist(ol, x, y);
      return r.d < 0.5 ? S.proj.toLL(r.x, r.y) : [lng, lat];
    });
  }
  /** ガレージの形（その場の座標）と辺（外側の壁か、室内との間の壁か）・シャッター側の辺 */
  function garagesOf(b) {
    const gs = b.userItem?.garages || []; if (!gs.length || !S.proj) return [];
    const ol = outline1F(b), DIR8 = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
    return gs.map((gr, gi) => {
      const xy = gr.ring.map(([lng, lat]) => S.proj.toXY(lng, lat));
      let ar = 0; for (let i = 0; i < xy.length; i++) { const a = xy[i], c = xy[(i + 1) % xy.length]; ar += a[0] * c[1] - c[0] * a[1]; }
      const sg = ar > 0 ? 1 : -1;
      const edges = [];
      for (let i = 0; i < xy.length; i++) {
        const p = xy[i], q = xy[(i + 1) % xy.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.05) continue;
        const outer = [p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]].every(([x, y]) => outlineDist(ol, x, y).d < 0.35);
        const az = ((Math.atan2(sg * ey, -sg * ex) * 180) / Math.PI + 360) % 360;
        edges.push({ i, p, q, L, outer, az, dir: DIR8[Math.round(az / 45) % 8] });
      }
      const outs = edges.filter((e) => e.outer);
      const open = outs.find((e) => e.i === gr.open) || outs.slice().sort((e1, e2) => e2.L - e1.L)[0] || null;
      return { gi, gr, xy, h: gr.h, area: Math.abs(ar) / 2, edges, open };
    });
  }
  const isPorch = (gr) => gr?.kind === 'porch';
  /** 「ガレージ2」「ポーチ1」のように、種類ごとに番号を付けた名前 */
  function garLabel(b, gi) {
    const gs = b.userItem?.garages || [], gr = gs[gi]; if (!gr) return '';
    const k = isPorch(gr), n = gs.slice(0, gi + 1).filter((x) => isPorch(x) === k).length;
    return `${k ? 'ポーチ' : 'ガレージ'}${n}`;
  }
  /** 建物にあるガレージ・ポーチの呼び名（表示用） */
  function garKinds(b) {
    const gs = b?.userItem?.garages || [], g = gs.some((x) => !isPorch(x)), p = gs.some(isPorch);
    return g && p ? 'ガレージ・ポーチ' : p ? 'ポーチ' : 'ガレージ';
  }
  /** ポーチの奥・横の壁（室内との間の壁）：窓・ドアを付けられる壁の一覧 */
  function porchWalls(b, h) {
    const out = [];
    for (const G of garagesOf(b)) {
      if (!isPorch(G.gr) || !(h == null || h < G.h)) continue;
      for (const e of G.edges) if (!e.outer && e.L >= 0.5) {
        const az = (e.az + 180) % 360; // 室内からポーチへ向く向き
        out.push({ v: `g${G.gi}:${e.i}`, gi: G.gi, ei: e.i, az, e, G, label: `${garLabel(b, G.gi)}の${dirName(az)}向きの壁（${az.toFixed(0)}°・長さ${e.L.toFixed(1)}m）` });
      }
    }
    return out;
  }
  /** 壁のプルダウンの値（"3" または ポーチの壁 "g0:2"）を窓に入れる */
  function setWinWall(w, v) {
    const m = /^g(\d+):(\d+)$/.exec(v || '');
    if (m) { w.gar = { gi: Number(m[1]), ei: Number(m[2]) }; w.edge = null; } else { delete w.gar; w.edge = v === '' || v == null ? null : Number(v); }
  }
  /** ポーチの壁に付けた窓の位置（壁から30cmポーチ側） */
  function porchGeom(b, w) {
    const pw = porchWalls(b, null).find((x) => x.gi === w.gar.gi && x.ei === w.gar.ei); if (!pw) return null;
    const { p, q } = pw.e, a = (pw.az * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const right = ex * -ny + ey * nx > 0; // 壁に向かって見たとき、辺の向きが右向きか
    const t = right ? (w.pos ?? 50) / 100 : 1 - (w.pos ?? 50) / 100;
    return { x: p[0] + ex * t + nx * 0.3, y: p[1] + ey * t + ny * 0.3, normalAz: pw.az, edge: null, length: pw.e.L, gar: true };
  }
  /** 窓・ドアがガレージの壁（外側の壁）にあるか */
  function inGarage(b, g) {
    for (const G of garagesOf(b)) for (const e of G.edges) if (e.outer && segDist(g.x, g.y, e.p, e.q).d < 0.35 && g.z - b.base < G.h) return true;
    return false;
  }
  function renderGarages(b) {
    const lab = (t, x, u) => { const l = el('label', 'inline', t); l.append(x); if (u) l.append(el('span', 'heat-unit', u)); return l; };
    const box = $('garageBox'), a = b.userItem; box.hidden = !a; if (!a) return;
    const ul = $('garageList'); ul.replaceChildren();
    $('garageH').value = String(Math.min(3, (a.levels?.[0]?.h ?? 3) - 0.3).toFixed(1));
    for (const G of garagesOf(b)) {
      const li = el('li');
      const porch = isPorch(G.gr);
      li.append(el('b', null, garLabel(b, G.gi)), el('span', 'lv-info', ` 面積 約${G.area.toFixed(1)}㎡`));
      const hin = el('input'); hin.type = 'number'; hin.min = '1.8'; hin.max = '6'; hin.step = '0.1'; hin.value = String(G.h); hin.className = 'heat-eta';
      hin.addEventListener('change', () => { const v = Number(hin.value); if (v >= 1.8 && v <= 6) { G.gr.h = v; persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); } else toast('天井高は1.8〜6mで入力してください'); });
      const osel = el('select');
      for (const e of G.edges.filter((x) => x.outer)) { const o = el('option', null, `${e.dir} ${e.L.toFixed(2)}m`); o.value = String(e.i); osel.append(o); }
      { const o = el('option', null, porch ? 'なし' : 'なし（閉じたガレージ）'); o.value = '-1'; osel.append(o); }
      osel.value = G.gr.open === -1 ? '-1' : G.open ? String(G.open.i) : '-1';
      osel.addEventListener('change', () => { G.gr.open = Number(osel.value); persist(b); C.scheduleDraw(); });
      const fix = el('button', 'mini', '形を直す'); fix.type = 'button';
      fix.addEventListener('click', () => { const ring = G.gr.ring.map((q) => q.slice()); loadPC(); startDraw('garage', b.id, G.h, { gi: G.gi, porch, label: garLabel(b, G.gi), ref: [outline1F(b).map(([x, y]) => S.proj.toLL(x, y))], pieces: [{ op: 'add', ring }], acc: ring, editShape: true }); });
      const del = el('button', 'mini', '削除'); del.type = 'button';
      del.addEventListener('click', () => {
        a.garages.splice(G.gi, 1); if (!a.garages.length) delete a.garages;
        // ポーチの壁に付けた窓：消したポーチの窓は外周の壁へ、うしろのポーチの番号は1つ詰める
        for (const w of S.windows[b.id] || []) if (w.gar) { if (w.gar.gi === G.gi) delete w.gar; else if (w.gar.gi > G.gi) w.gar.gi--; }
        saveWin(); persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); });
      const inner = G.edges.filter((e) => !e.outer).reduce((t, e) => t + e.L, 0), outer = G.edges.filter((e) => e.outer).reduce((t, e) => t + e.L, 0);
      const row = el('div', 'row wrap heat-row'); row.append(lab('天井高 ', hin, 'm'), lab(porch ? ' 開口 ' : ' シャッター（開口） ', osel), fix, del);
      li.append(row, el('div', 'heat-sub', `${porch ? '袖壁など外側の壁' : '外側の壁'}（柱と外壁材のみ）${outer.toFixed(1)}m・室内との間の壁 ${inner.toFixed(1)}m${porch ? '（窓・玄関ドアは「窓を追加」の「壁」でポーチの壁を選んで付けます）' : ''}`));
      ul.append(li);
    }
    if (!a.garages?.length) ul.append(el('li', 'hint', 'ガレージ・ポーチはありません'));
  }
  for (const [id, porch] of [['garageDraw', false], ['porchDraw', true]]) $(id).addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem) return;
    const h = Number($('garageH').value); if (!(h >= 1.8 && h <= 6)) { toast('天井高は1.8〜6mで入力してください'); return; }
    startDraw('garage', b.id, h, { porch, ref: [outline1F(b).map(([x, y]) => S.proj.toLL(x, y))] }); // 新しく追加
  });
  /** 階ごとの値から、建物全体の外周（1階）・高さ・階数をそろえる */
  /** 階の高さを変えて建物の高さが dH 変わったら、屋根の軒・棟の高さ（地盤面から）も同じだけ上下させる */
  function shiftRoof(a, dH) {
    const rf = a.slope?.roof;
    if (!rf || rf.type === 'flat' || !Number.isFinite(dH) || Math.abs(dH) < 0.005) return;
    if (Number.isFinite(rf.eave)) rf.eave = Math.round((rf.eave + dH) * 100) / 100;
    if (Number.isFinite(rf.ridge)) rf.ridge = Math.round((rf.ridge + dH) * 100) / 100;
  }
  function syncLevelItem(a) { a.ring = a.levels[0].ring; a.H = Math.round(a.levels.reduce((t, l) => t + l.h, 0) * 100) / 100; a.floors = a.levels.length; delete a.rect; }
  $('levelAdd').addEventListener('click', () => {
    const b = S.selected; const a = b?.userItem; if (!a?.levels) return;
    startDraw('level-add', b.id, null, { ref: a.levels.map((x) => x.ring) });
  });
  function renderPlanList() {
    const ul = $('planList'); ul.replaceChildren();
    for (const a of S.scenario?.added || []) {
      const li = el('li'); const btn = el('button', null, `${a.name}（高さ${a.H}m）`); btn.type = 'button';
      btn.addEventListener('click', () => { C.selectBuilding(a.id); });
      const mv = el('button', 'mini', '地図で場所を移す'); mv.type = 'button'; mv.addEventListener('click', () => { C.selectBuilding(a.id); placePick(); });
      li.append(btn, mv); ul.append(li);
    }
    if (!S.scenario?.added?.length) ul.append(el('li', 'hint', '追加した建物はまだありません'));
  }

  // 地図上で外周を描く（角を順にクリック、または「長方形（3点）」：1辺の両端＋奥行き）
  S.drawRect = false;
  function drawGuide() {
    const dm = S.drawMode; if (!dm) return '';
    if (dm.kind === 'garage') return drawGuide0(dm);
    return drawGuide0(dm);
  }
  function drawGuide0(dm) {
    const what = dm.kind === 'balring' ? 'バルコニーの形（床の範囲）' : dm.kind === 'part' ? `高さを${dm.h}mにする範囲` : dm.kind === 'void' && dm.dead ? `デッドスペースの範囲（${dm.li + 1}階）` : dm.kind === 'void' ? `吹き抜けの範囲（${dm.li + 1}階の床をなくす部分）` : dm.kind === 'lroof' ? '下屋・パラペットを載せる範囲' : dm.kind === 'reshape' ? '建物の新しい外周'
      : dm.kind === 'level' ? `計画建物の${(dm.levels?.length ?? 0) + 1}階の外周（${(dm.levels?.length ?? 0) + 1}/${dm.n ?? '?'}）`
      : dm.kind === 'relevel' ? `${(dm.li ?? 0) + 1}階の新しい外周`
      : dm.kind === 'level-add' ? `追加する${(dm.ref?.length || 0) + 1}階の外周`
      : dm.kind === 'garage' ? (dm.porch ? 'ポーチ部分' : 'ガレージ部分')
      : dm.kind === 'roofline' ? (dm.h === 'shed' ? '片流れの高い側の辺' : '切妻の棟の線')
      : addKind() === 'extra' ? '地図にない建物' : '計画建物';
    if (dm.kind === 'roofline') return `${what}の両端を、地図で2回タップして「完了」を押してください（2点目は軒の辺と平行にそろいます。Shift＋クリックで自由な向き）`;
    if (dm.kind === 'pline' && dm.door) return `${(dm.li ?? 0) + 1}階のドアの両端（ドアの幅）を、地図で2回タップしてください。壁の切れ目なら端から端まで、続いている壁の途中なら壁の上に描きます（縦・横にそろい、外壁・間仕切りに合います。Shift＋クリックで自由な向き）。続けて次のドアを描けます。終わったら「完了」`;
    if (dm.kind === 'pline' && dm.selMode) return `${(dm.li ?? 0) + 1}階の間仕切りを選んでいます。消したい赤い線を押して「選んだ線を削除」。描くのに戻るときは「線を描くに戻す」`;
    if (dm.kind === 'pline') return `${(dm.li ?? 0) + 1}階の間仕切りの両端を、地図で2回タップしてください（縦・横にそろい、外壁・方眼・ほかの間仕切りに合います。Shift＋クリックで自由な向き）。続けて次の間仕切りを描けます。終わったら「完了」`;
    if (dm.editShape && dm.pts.length === 0) return (dm.kind === 'relevel' ? `${(dm.li ?? 0) + 1}階だけ` : '') + '形を直す：緑の外周の辺（丸）や角（四角）を引っぱるか、長方形を描いて「＋この形を足す」「－この形を引く」。' + (canDimEdit(dm) ? '4つ角の形は「寸法で直す（R）」で横・縦を数字で入れて長方形にそろえられます（角の□を押すとその角が基準）。' : '') + '終わったら「完了」';
    const dimTip = dm.pts.length <= 1 ? '。1点置いて「寸法で入力（R）」を押すと、横・縦の長さを数字で入れられます' : '';
    if (!S.drawRect) return (dm.kind === 'part' ? `${what}の角を順にクリックしてください（建物からはみ出してもかまいません）` : `${what}の角を順にクリックしてください`) + dimTip;
    const n = dm.pts.length;
    return (n === 0 ? `${what}：角から対角の角まで引っぱってください（または1辺の端の角をクリック）${dimTip}` : n === 1 ? `同じ辺のもう一方の角をクリックしてください（長方形）${dimTip}` : n === 2 ? '奥行きの位置をクリックしてください（長方形）' : '長方形ができました。角・辺のつまみを引っぱると直せます。よければ「完了」か「＋この形を足す」「－この形を引く」');
  }
  /** 長方形：A→B を1辺とし、C までの垂直な距離を奥行きにした4つの角（経度・緯度）と寸法 */
  function rectFrom3(a, b, c) {
    const [ax, ay] = S.proj.toXY(...a), [bx, by] = S.proj.toXY(...b), [cx, cy] = S.proj.toXY(...c);
    const ux = bx - ax, uy = by - ay, L = Math.hypot(ux, uy);
    if (L < 0.3) return null;
    const nx = -uy / L, ny = ux / L, d = (cx - ax) * nx + (cy - ay) * ny;
    if (Math.abs(d) < 0.3) return null;
    const pts = [[ax, ay], [bx, by], [bx + nx * d, by + ny * d], [ax + nx * d, ay + ny * d]].map(([x, y]) => S.proj.toLL(x, y));
    return { pts, w: L, d: Math.abs(d) };
  }
  // ---------- 長方形：ドラッグで描く・つまみで直す ----------
  S.rectAlign = 'auto'; // 長方形の向き：auto（形・下の階・建物にそろえる）／north（真北）
  $('drawAlign').addEventListener('click', () => {
    S.rectAlign = S.rectAlign === 'auto' ? 'north' : 'auto';
    $('drawAlign').textContent = S.rectAlign === 'auto' ? '向き：自動' : '向き：真北';
  });
  /** 外周のいちばん長い辺の向き（XY、ラジアン） */
  function longestAngle(ringXY) {
    let best = 0, th = 0;
    for (let i = 0; i < ringXY.length; i++) { const p = ringXY[i], q = ringXY[(i + 1) % ringXY.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > best) { best = L; th = Math.atan2(q[1] - p[1], q[0] - p[0]); } }
    return th;
  }
  /** 長方形の向き：合体の1つ目の形 → 下の階 → 描き直す建物 → 押した位置の建物・対象建物。なければ真北（0） */
  function rectAngle(dm, startXY) {
    if (S.rectAlign === 'north') return 0;
    const ll = dm.pieces?.[0]?.ring || snapRingsBase(dm).slice(-1)[0];
    if (ll) return longestAngle(ll.map((p) => S.proj.toXY(...p)));
    const st = !dm.bid && (dm.kind === 'plan' || dm.kind === 'level') ? siteOf() : null;
    if (st) { // 新しく描く建物：敷地の中（か近く）なら、いちばん近い敷地の辺の向きにそろえる
      const xy = st.map((q) => S.proj.toXY(...q)); let best = null;
      for (let i = 0; i < xy.length; i++) { const a = xy[i], b2 = xy[(i + 1) % xy.length], ex = b2[0] - a[0], ey = b2[1] - a[1], L2 = ex * ex + ey * ey; if (L2 < 0.25) continue; const t = Math.max(0, Math.min(1, ((startXY[0] - a[0]) * ex + (startXY[1] - a[1]) * ey) / L2)), d = Math.hypot(a[0] + ex * t - startXY[0], a[1] + ey * t - startXY[1]); if (!best || d < best.d) best = { d, th: Math.atan2(ey, ex) }; }
      if (best && (best.d < 15 || pointInRing(startXY[0], startXY[1], xy))) return best.th;
    }
    const b = (dm.bid && S.byId.get(dm.bid)) || S.buildings.find((x) => !x.deleted && x.xy && pointInRing(startXY[0], startXY[1], x.xy)) || S.targetBldg;
    return b?.xy ? longestAngle(b.xy) : 0;
  }
  /** 始点 a（XY）・向き th で、対角 b（XY）までの長方形（4点、経度・緯度）と寸法 */
  function rectByDrag(a, b, th) {
    const ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux;
    const s = (b[0] - a[0]) * ux + (b[1] - a[1]) * uy, t = (b[0] - a[0]) * nx + (b[1] - a[1]) * ny;
    const pts = [[a[0], a[1]], [a[0] + ux * s, a[1] + uy * s], [a[0] + ux * s + nx * t, a[1] + uy * s + ny * t], [a[0] + nx * t, a[1] + ny * t]].map(([x, y]) => S.proj.toLL(x, y));
    return { pts, w: Math.abs(s), d: Math.abs(t) };
  }
  // ---------- 45.5cmの方眼（外周の形が1つできてから、完了・取消まで） ----------
  const GRID = 0.455;
  /** 方眼の基準：原点・向き・範囲と、外周の辺の位置（向きにそろえた座標）。まだ形がなければ null */
  function gridInfo(dm) {
    if (!dm || dm.kind === 'roofline' || dm.kind === 'part' || dm.kind === 'lroof') return null; // 吹き抜けも、方眼と各階の壁の線に合わせる
    if (dm.gridFreeze) return dm.gridFreeze; // 辺・角を引っぱっている間は、引っぱる前の形で合わせる
    let rings = (dm.pieces || []).map((x) => x.ring);
    if (dm.acc) rings.push(dm.acc);
    if (!rings.length && S.drawRect && dm.pts.length === 4) rings = [dm.pts];
    if (!rings.length) { const lv = snapRingsBase(dm); if (lv.length) rings = lv; }
    if (!rings.length) return null;
    const r0 = rings[0].map((q) => S.proj.toXY(...q));
    const th = longestAngle(r0), ux = Math.cos(th), uy = Math.sin(th), o = r0[0];
    const loc = ([x, y]) => [(x - o[0]) * ux + (y - o[1]) * uy, -(x - o[0]) * uy + (y - o[1]) * ux];
    const cs = [], ct = []; let smin = Infinity, smax = -Infinity, tmin = Infinity, tmax = -Infinity;
    for (const r of rings) for (const q of r) { const [s, t] = loc(S.proj.toXY(...q)); cs.push(s); ct.push(t); smin = Math.min(smin, s); smax = Math.max(smax, s); tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); }
    for (const r of snapRingsBase(dm)) for (const q of r) { const [s, t] = loc(S.proj.toXY(...q)); cs.push(s); ct.push(t); } // ほかの階の壁の線にも合わせる
    return { o, ux, uy, loc, cs, ct, smin, smax, tmin, tmax };
  }
  /** 方眼の線か外周の辺の線のうち、近いほうに合わせる（縦・横それぞれ） */
  function gridSnap(dm, p) {
    const g = gridInfo(dm); if (!g) return p;
    const [s, t] = g.loc(S.proj.toXY(...p));
    // 外周の辺の線が20cm以内にあれば、方眼より外周の辺を優先する（細い壁が残らないように）
    const near = (v, list) => { let e = null; for (const c of list) if (Math.abs(c - v) <= 0.2 && (e == null || Math.abs(c - v) < Math.abs(e - v))) e = c; return e ?? Math.round(v / GRID) * GRID; };
    const s2 = near(s, g.cs), t2 = near(t, g.ct);
    return S.proj.toLL(g.o[0] + g.ux * s2 - g.uy * t2, g.o[1] + g.uy * s2 + g.ux * t2);
  }
  /** 方眼の点線（地図に出す線） */
  function gridFeatures(dm) {
    const g = gridInfo(dm); if (!g) return [];
    const m = 3, s0 = Math.floor((g.smin - m) / GRID) * GRID, s1 = g.smax + m, t0 = Math.floor((g.tmin - m) / GRID) * GRID, t1 = g.tmax + m;
    if ((s1 - s0) / GRID > 300 || (t1 - t0) / GRID > 300) return []; // 大きすぎる形には出さない
    const P = (s, t) => S.proj.toLL(g.o[0] + g.ux * s - g.uy * t, g.o[1] + g.uy * s + g.ux * t);
    const out = [];
    for (let s = s0; s <= s1 + 1e-6; s += GRID) out.push({ type: 'Feature', properties: { grid: 1 }, geometry: { type: 'LineString', coordinates: [P(s, t0), P(s, t1)] } });
    for (let t = t0; t <= t1 + 1e-6; t += GRID) out.push({ type: 'Feature', properties: { grid: 1 }, geometry: { type: 'LineString', coordinates: [P(s0, t), P(s1, t)] } });
    return out;
  }
  const plainClick = (oe) => !(oe?.shiftKey || oe?.ctrlKey || oe?.metaKey);
  let rectDrag = null, skipClick = false;
  const canRectDrag = () => S.drawMode && !S.drawMode.preview && S.drawRect && S.drawMode.kind !== 'roofline' && S.drawMode.pts.length === 0;
  function dragStart(e) {
    if (!canRectDrag()) return;
    if (e.originalEvent?.target?.closest?.('.maplibregl-marker')) return; // つまみやラベルの上では長方形を描かない
    if (e.originalEvent?.touches && e.originalEvent.touches.length !== 1) return;
    e.preventDefault(); // 地図が一緒に動かないようにする
    let p0 = snapPoint(S.drawMode, e, [e.lngLat.lng, e.lngLat.lat]);
    if (plainClick(e.originalEvent)) p0 = gridSnap(S.drawMode, p0);
    const a = S.proj.toXY(...p0);
    rectDrag = { a, th: rectAngle(S.drawMode, a), px: e.point, moved: false };
  }
  function dragMove(e) {
    if (!rectDrag || !S.drawMode) return;
    if (!rectDrag.moved && Math.hypot(e.point.x - rectDrag.px.x, e.point.y - rectDrag.px.y) < 6) return;
    rectDrag.moved = true;
    let p = snapPoint(S.drawMode, e, [e.lngLat.lng, e.lngLat.lat]);
    if (plainClick(e.originalEvent)) p = gridSnap(S.drawMode, p);
    const r = rectByDrag(rectDrag.a, S.proj.toXY(...p), rectDrag.th);
    S.drawMode.pts = r.pts; S.drawMode.dragging = true;
    updateDraft();
  }
  function dragEnd() {
    if (!rectDrag) return;
    const moved = rectDrag.moved; rectDrag = null;
    if (!S.drawMode) return;
    S.drawMode.dragging = false;
    if (!moved) return; // 動かさなかったときは、ふつうのクリック（3回クリックの1点目）として扱う
    skipClick = true; setTimeout(() => { skipClick = false; }, 50);
    const [a, b, c] = S.drawMode.pts.map((ll) => S.proj.toXY(...ll));
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3 || Math.hypot(c[0] - b[0], c[1] - b[1]) < 0.3) { S.drawMode.pts = []; toast('もう少し大きく引っぱってください'); }
    updateDraft();
  }
  map.on('mousedown', dragStart); map.on('touchstart', dragStart);
  map.on('mousemove', dragMove); map.on('touchmove', dragMove);
  map.on('mouseup', dragEnd); map.on('touchend', dragEnd); window.addEventListener('mouseup', dragEnd);

  // つまみ：長方形ができたら角4つと辺の真ん中4つに出し、引っぱって大きさを直す
  const handles = [];
  let handleDrag = null;
  /** 長方形の4点から、原点・向き・間口・奥行（XY） */
  function rectParams(pts) {
    const [o, b, , d] = pts.map((ll) => S.proj.toXY(...ll));
    const w = Math.hypot(b[0] - o[0], b[1] - o[1]), h = Math.hypot(d[0] - o[0], d[1] - o[1]);
    return { o, u: [(b[0] - o[0]) / w, (b[1] - o[1]) / w], n: [(d[0] - o[0]) / h, (d[1] - o[1]) / h], w, h };
  }
  const rectPts = (r) => [[0, 0], [r.w, 0], [r.w, r.h], [0, r.h]].map(([s, t]) => S.proj.toLL(r.o[0] + r.u[0] * s + r.n[0] * t, r.o[1] + r.u[1] * s + r.n[1] * t));
  // つまみの位置（s,t を 0〜1 で）と、動かす辺：L＝左（s=0）、R＝右（s=w）、B＝下（t=0）、T＝上（t=h）
  const HANDLE_DEF = [[0, 0, 'LB'], [1, 0, 'RB'], [1, 1, 'RT'], [0, 1, 'LT'], [0.5, 0, 'B'], [1, 0.5, 'R'], [0.5, 1, 'T'], [0, 0.5, 'L']];
  function refreshHandles() {
    const dm = S.drawMode;
    const show = dm && !dm.preview && S.drawRect && dm.pts.length === 4 && !dm.dragging;
    if (!show) { for (const m of handles.splice(0)) m.remove(); handleDrag = null; return; } // 出さないときは必ず全部消す
    const r = rectParams(dm.pts);
    HANDLE_DEF.forEach(([fs, ft, sides], i) => {
      const ll = S.proj.toLL(r.o[0] + r.u[0] * fs * r.w + r.n[0] * ft * r.h, r.o[1] + r.u[1] * fs * r.w + r.n[1] * ft * r.h);
      if (!handles[i]) {
        const elx = el('div', `rect-handle${sides.length === 1 ? ' edge' : ''}`);
        const m = new maplibregl.Marker({ element: elx, draggable: true }).setLngLat(ll).addTo(map);
        m.on('dragstart', () => { handleDrag = { i, r0: rectParams(S.drawMode.pts) }; });
        m.on('drag', () => {
          if (!handleDrag || !S.drawMode) return;
          const r0 = handleDrag.r0, sd = HANDLE_DEF[handleDrag.i][2], ml = m.getLngLat();
          const sp = S.drawMode.pieces?.length || snapRingsBase(S.drawMode).length ? gridSnap(S.drawMode, [ml.lng, ml.lat]) : [ml.lng, ml.lat]; // 方眼・外周の辺に合わせる
          const [x, y] = S.proj.toXY(...sp);
          const s = (x - r0.o[0]) * r0.u[0] + (y - r0.o[1]) * r0.u[1], t = (x - r0.o[0]) * r0.n[0] + (y - r0.o[1]) * r0.n[1];
          let s0 = 0, s1 = r0.w, t0 = 0, t1 = r0.h;
          if (sd.includes('L')) s0 = Math.min(s, s1 - 0.3);
          if (sd.includes('R')) s1 = Math.max(s, s0 + 0.3);
          if (sd.includes('B')) t0 = Math.min(t, t1 - 0.3);
          if (sd.includes('T')) t1 = Math.max(t, t0 + 0.3);
          const o = [r0.o[0] + r0.u[0] * s0 + r0.n[0] * t0, r0.o[1] + r0.u[1] * s0 + r0.n[1] * t0];
          S.drawMode.pts = rectPts({ o, u: r0.u, n: r0.n, w: s1 - s0, h: t1 - t0 });
          updateDraft();
        });
        m.on('dragend', () => { handleDrag = null; updateDraft(); });
        handles[i] = m;
      } else if (!handleDrag || handleDrag.i !== i) handles[i].setLngLat(ll);
    });
  }
  // ---------- 合わせた外周（緑の線）の辺・角を引っぱって直す ----------
  let shiftDown = false;
  window.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftDown = true; });
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftDown = false; });
  // Ctrl（⌘）を押しながら角・辺を引っぱる：直下の階の角・線にぴったり合わせる
  let ctrlDown = false;
  window.addEventListener('keydown', (e) => { if (e.key === 'Control' || e.key === 'Meta') ctrlDown = true; });
  window.addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') ctrlDown = false; });
  window.addEventListener('blur', () => { ctrlDown = false; });
  /** 引っぱって合わせる相手の外周（XY）：階の形を直すときは直下の階（1階はすぐ上の階）。ほかは、クリックで合わせるときと同じ */
  function dragSnapRings(dm) {
    let rs = snapRingsBase(dm);
    if (dm.kind === 'relevel') { const lv = S.byId.get(dm.bid)?.userItem?.levels || [], o = lv[dm.li > 0 ? dm.li - 1 : 1]; if (o?.ring) rs = [o.ring]; }
    return rs.map((r) => r.map((q) => S.proj.toXY(...q)));
  }
  /** 引っぱっている角・辺（def）を、相手の外周の角（優先）・線に合わせた外周（XY）。画面の上で20px以内に相手がなければ null。ml：つまみの位置 */
  function dragSnap(dm, def, xy0, ml) {
    const rings = dragSnapRings(dm); if (!rings.length) return null;
    const P = S.proj.toXY(ml.lng, ml.lat), sp = map.project(ml), q = map.unproject([sp.x + 20, sp.y]), Q = S.proj.toXY(q.lng, q.lat), tol = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    const N = xy0.length, out = xy0.map((p) => p.slice());
    const onLine = (p, a, b, clamp) => { const ux = b[0] - a[0], uy = b[1] - a[1], L2 = ux * ux + uy * uy; if (L2 < 1e-6) return null; let t = ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / L2; if (clamp) t = Math.max(0, Math.min(1, t)); return [a[0] + ux * t, a[1] + uy * t]; };
    if (def.k === 'v') { // 角：相手の角へ。なければ相手の線の上へ
      let best = null, bd = tol;
      for (const r of rings) for (const v of r) { const d = Math.hypot(v[0] - P[0], v[1] - P[1]); if (d <= bd) { bd = d; best = v; } }
      if (!best) { bd = tol; for (const r of rings) for (let i = 0; i < r.length; i++) { const c = onLine(P, r[i], r[(i + 1) % r.length], true); if (!c) continue; const d = Math.hypot(c[0] - P[0], c[1] - P[1]); if (d <= bd) { bd = d; best = c; } } }
      if (!best) return null;
      out[def.i] = best.slice(); return { xy: out, what: '直下の階の角・線に合わせています' };
    }
    // 辺：向きが近い相手の線のうち、いちばん近いものの上へ、両端を移す
    const j = (def.i + 1) % N, a = xy0[def.i], b = xy0[j], el = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let best = null, bd = tol;
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const c = r[i], e = r[(i + 1) % r.length], L = Math.hypot(e[0] - c[0], e[1] - c[1]); if (L < 0.05) continue;
      if (Math.abs(((b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1])) / (el * L)) < 0.94) continue; // 向きが20°以上違う線は相手にしない
      const f = onLine(P, c, e, true), d = Math.hypot(f[0] - P[0], f[1] - P[1]); if (d <= bd) { bd = d; best = [c, e]; }
    }
    if (!best) return null;
    out[def.i] = onLine(a, best[0], best[1], false); out[j] = onLine(b, best[0], best[1], false);
    return { xy: out, what: '直下の階の線に合わせています' };
  }
  const polyHandles = [];
  let polyDrag = null;
  /** 外周（XY）の辺 i の外向き・内向きを問わない単位法線 */
  const edgeNormal = (xy, i) => { const a = xy[i], b = xy[(i + 1) % xy.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
  /** edgeNormal の向きを外向きにするための係数（外周の回り方で決まる） */
  const outFactor = (xy) => { let a = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; a += p[0] * q[1] - q[0] * p[1]; } return a > 0 ? -1 : 1; };
  // 数字で辺を動かす
  $('edgeMoveGo').addEventListener('click', () => {
    const dm = S.drawMode; if (!dm?.acc || !Number.isInteger(dm.edgeSel)) return;
    const v = Number($('edgeMoveVal').value);
    if (!Number.isFinite(v) || Math.abs(v) > 50) { toast('動かす量は -50〜50m で入力してください'); return; }
    const xy = dm.acc.map((q) => S.proj.toXY(...q)), n = xy.length;
    const moved = moveEdge(xy, dm.edgeSel, v * outFactor(xy));
    const r = combinePieces([{ op: 'add', ring: moved.map((p) => S.proj.toLL(...p)) }]);
    if (r.err) { toast(r.err); return; }
    dm.acc = r.ring; dm.pieces = [{ op: 'add', ring: r.ring.map((q) => q.slice()) }];
    if (r.ring.length !== n) dm.edgeSel = null; // 形が整理されて辺の数が変わったら選び直し
    toast(`辺を ${Math.abs(v)}m ${v >= 0 ? '外' : '内'}へ動かしました`);
    updateDraft();
  });
  $('edgeMoveVal').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('edgeMoveGo').click(); });
  $('edgeMoveClose').addEventListener('click', () => { if (S.drawMode) { S.drawMode.edgeSel = null; updateDraft(); } });
  /** 辺 i を法線方向に d だけ平行に動かした外周（XY） */
  function moveEdge(xy, i, d) {
    const n = edgeNormal(xy, i), out = xy.map((p) => p.slice()), j = (i + 1) % xy.length;
    out[i][0] += n[0] * d; out[i][1] += n[1] * d; out[j][0] += n[0] * d; out[j][1] += n[1] * d;
    return out;
  }
  function refreshPolyHandles() {
    const dm = S.drawMode;
    const show = dm && !dm.preview && dm.acc && dm.pts.length === 0 && !rectDrag;
    if (!show) { for (const m of polyHandles.splice(0)) m.remove(); polyDrag = null; return; }
    const xy = dm.acc.map((q) => S.proj.toXY(...q)), n = xy.length;
    const defs = [];
    for (let i = 0; i < n; i++) defs.push({ k: 'v', i, at: xy[i] });
    for (let i = 0; i < n; i++) { const a = xy[i], b = xy[(i + 1) % n]; defs.push({ k: 'e', i, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }); }
    while (polyHandles.length > defs.length) polyHandles.pop().remove();
    defs.forEach((d, idx) => {
      const ll = S.proj.toLL(...d.at);
      let m = polyHandles[idx];
      if (!m) {
        m = new maplibregl.Marker({ element: el('div', 'rect-handle'), draggable: true }).setLngLat(ll).addTo(map);
        m.getElement().addEventListener('click', (ev) => { // 辺の丸をクリック（引っぱらない）：数字で動かす
          ev.stopPropagation();
          if (m._moved) { m._moved = false; return; }
          if (m._def?.k === 'v' && S.drawMode) { // 角の□を押す：寸法で直すときに動かさない角にする（もう一度押すと外す）
            const dm = S.drawMode; dm.baseCorner = dm.baseCorner === m._def.i ? null : m._def.i; updateDraft();
            if (!$('dimBox').hidden) openDim();
            toast(Number.isInteger(dm.baseCorner) ? 'この角を基準にします（「寸法で直す」でこの角を動かしません）' : '基準の角を外しました（中心を基準にします）');
            return;
          }
          if (m._def?.k !== 'e' || !S.drawMode) return;
          S.drawMode.edgeSel = m._def.i; updateDraft(); $('edgeMoveVal').focus(); $('edgeMoveVal').select();
        });
        m.on('dragstart', () => {
          m._moved = true;
          const def = m._def; const xy0 = S.drawMode.acc.map((q) => S.proj.toXY(...q));
          polyDrag = { idx: polyHandles.indexOf(m), def, xy0 };
          S.drawMode.gridFreeze = gridInfo(S.drawMode);
        });
        m.on('drag', () => {
          if (!polyDrag || !S.drawMode) return;
          const { def, xy0 } = polyDrag, ml = m.getLngLat();
          const sn = ctrlDown ? dragSnap(S.drawMode, def, xy0, ml) : null;
          polyDrag.snapped = !!sn;
          if (sn) { S.drawMode.acc = sn.xy.map((p) => S.proj.toLL(...p)); updateDraft(); $('drawCount').textContent = sn.what; return; }
          const pp = shiftDown ? [ml.lng, ml.lat] : gridSnap(S.drawMode, [ml.lng, ml.lat]);
          const P = S.proj.toXY(...pp), N = xy0.length;
          let xy;
          if (def.k === 'e') { const nrm = edgeNormal(xy0, def.i), a = xy0[def.i], b = xy0[(def.i + 1) % N], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; xy = moveEdge(xy0, def.i, (P[0] - mid[0]) * nrm[0] + (P[1] - mid[1]) * nrm[1]); }
          else { // 角：その角につながる2辺を、それぞれの法線方向に動かす
            const k = def.i, e1 = (k - 1 + N) % N, v = xy0[k], n1 = edgeNormal(xy0, e1), n2 = edgeNormal(xy0, k);
            const dot = n1[0] * n2[0] + n1[1] * n2[1];
            if (Math.abs(dot) > 0.2) { xy = xy0.map((p) => p.slice()); xy[k] = P; } // 直角でない角は、その点だけ動かす
            else xy = moveEdge(moveEdge(xy0, e1, (P[0] - v[0]) * n1[0] + (P[1] - v[1]) * n1[1]), k, (P[0] - v[0]) * n2[0] + (P[1] - v[1]) * n2[1]);
          }
          S.drawMode.acc = xy.map((p) => S.proj.toLL(...p));
          updateDraft();
          // 動かした量を描くバーに大きく出す
          const of = outFactor(xy0);
          if (def.k === 'e') {
            const nrm = edgeNormal(xy0, def.i), a = xy0[def.i], b = xy0[(def.i + 1) % N], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const dd = ((P[0] - mid[0]) * nrm[0] + (P[1] - mid[1]) * nrm[1]) * of;
            $('drawCount').textContent = `この辺を ${Math.abs(dd).toFixed(2)}m ${dd >= 0 ? '外' : '内'}へ`;
          } else {
            const v = xy0[def.i];
            $('drawCount').textContent = `角を ${Math.hypot(P[0] - v[0], P[1] - v[1]).toFixed(2)}m 動かしています`;
          }
        });
        m.on('dragend', () => {
          setTimeout(() => { m._moved = false; }, 50);
          skipClick = true; setTimeout(() => { skipClick = false; }, 80); // 少しだけ引っぱったあと、指を離した所に点が置かれないように
          const dm2 = S.drawMode, snapped = polyDrag?.snapped; polyDrag = null;
          if (!dm2) return;
          dm2.gridFreeze = null;
          const r = snapped ? {} : combinePieces([{ op: 'add', ring: dm2.acc.map((q) => q.slice()) }]); // 細い壁・ひげを整理（直下の階に合わせたときは、合わせた位置がずれないようにそのまま）
          if (r.ring) dm2.acc = r.ring;
          dm2.pieces = [{ op: 'add', ring: dm2.acc.map((q) => q.slice()) }]; // 直した形を新しい1つ目の形にする
          if (dm2.acc.length !== 4) dm2.baseCorner = null;
          updateDraft();
        });
        polyHandles[idx] = m;
      }
      m._def = d;
      m.getElement().classList.toggle('edge', d.k === 'e');
      m.getElement().classList.toggle('base', d.k === 'v' && dm.baseCorner === d.i); // 寸法で直すときの基準の角 // classNameを書き換えると地図の部品の設定まで消えて位置がずれるので、classListで切り替える
      if (!polyDrag || polyDrag.idx !== idx) m.setLngLat(ll);
    });
  }
  function startDraw(kind, bid, h, extra = {}) {
    closePlanEd(); $('roofBar')?.remove();
    S.drawMode = { kind, bid, pts: [], h, ...extra }; // extra：階ごとに描くときの情報（描いた階・階数など）
    if (kind === 'pline') { if (S.drawMode.rectWas == null) S.drawMode.rectWas = S.drawRect; S.drawRect = false; } // 間仕切りは2点の線（長方形にしない）
    document.body.classList.add('drawing'); // 描いている間は、地図上の窓の▲を押せないようにする（点を打てるように）
    $('drawBar').hidden = false;
    { // いま何を描いているか（ガレージの追加・修正は青い枠と見出しで分かるように）
      const gar = kind === 'garage';
      $('drawBar').classList.toggle('garage', gar);
      const md = $('drawMode'); md.hidden = !gar;
      if (gar) md.textContent = extra.gi != null ? `${extra.label}を修正中（天井高 ${h}m）` : `${extra.porch ? 'ポーチ' : 'ビルトインガレージ'}を追加中（天井高 ${h}m）`;
    }
    $('drawRect').setAttribute('aria-pressed', String(S.drawRect));
    $('drawRect').classList.toggle('on', S.drawRect);
    $('drawAlign').hidden = !S.drawRect || kind === 'roofline';
    $('drawMsg').textContent = drawGuide();
    C.setDrawView(true);
    map.setMaxZoom(23); // 描いている間は大きく拡大できる（細かい位置を合わせるため）
    map.boxZoom.disable(); // Shift＋クリックを直角の点に使うため、描いている間は範囲ズームを止める
    updateDraft(); C.openSheet(false);
    if (extra.editShape && extra.acc) setTimeout(() => { if (S.drawMode?.editShape) fitDrawRing(S.drawMode.acc); }, 650); // 2Dに戻す動きが終わってから
  }
  function endDraw() { if (S.drawMode?.kind === 'pline') { $('drawPartSel').hidden = true; $('drawPartDel').hidden = true; } if (S.drawMode?.rectWas != null) S.drawRect = S.drawMode.rectWas; S.drawMode = null; for (const m of doorTags.splice(0)) m.remove(); document.body.classList.remove('drawing'); rectDrag = null; $('drawBar').hidden = true; C.setDrawView(false); map.setMaxZoom(S.view3d ? 22 : 20); map.boxZoom.enable(); updateDraft(); }
  // MacのCtrl＋クリックは右クリック扱いになるため、描いている間は（線・角に合わせる）点として受け付ける
  map.on('contextmenu', (e) => { if (S.drawMode && e.originalEvent?.ctrlKey) { e.preventDefault(); onMapClick(e); } });
  // 描いている辺の長さのラベル（地図上、各辺の真ん中）
  const lenMarkers = [];
  const segLen = (a, b) => { const [ax, ay] = S.proj.toXY(...a), [bx, by] = S.proj.toXY(...b); return Math.hypot(bx - ax, by - ay); };
  // ドアを描いている間：この階のドアの番号の札（地図の上）。いま描いたドアは緑で塗り、幅も出す。番号は「部屋とドア」の一覧と同じ
  const doorTags = [];
  function showDoorTags() {
    for (const m of doorTags.splice(0)) m.remove();
    const dm = S.drawMode; if (!(dm?.kind === 'pline' && dm.door)) return;
    const b = S.byId.get(dm.bid); let R = null; try { R = roomsOf(b); } catch (e) { console.warn(e); } if (!R) return;
    for (const d of R.allDoors.filter((q) => q.k === dm.li)) {
      const nw = isNewDoor(b, R, d), A = S.proj.toLL(...R.fromR(...d.a)), B = S.proj.toLL(...R.fromR(...d.b)), pa = map.project(A), pb = map.project(B), L = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      const t = el('div', `door-tag${nw ? ' new' : d.man ? ' man' : ''}`, nw ? `ドア${d.n}　${d.w.toFixed(2)}m` : String(d.n));
      let nx = -(pb.y - pa.y) / L, ny = (pb.x - pa.x) / L; if (nx < -0.01 || (Math.abs(nx) <= 0.01 && ny > 0)) { nx = -nx; ny = -ny; } // 右か上に出す
      const off = nw ? 14 + Math.abs(nx) * 46 : 16;
      doorTags.push(new maplibregl.Marker({ element: t, offset: [nx * off, ny * off] }).setLngLat([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]).addTo(map));
    }
  }
  function showLenLabels(segs, center, ring) {
    for (const m of lenMarkers.splice(0)) m.remove();
    const c = center ? map.project(center) : null;
    const rs = ring?.length >= 3 ? ring.map((q) => { const p = map.project(q); return [p.x, p.y]; }) : null; // 外周（画面の座標）：外側の向きを決める
    for (const [a, b, cls] of segs) {
      const L = segLen(a, b); if (L < 0.05) continue;
      if (L < 0.5 && cls !== 'hover') continue; // 短い辺は数字を出さない（重なって読めなくなるため）
      const txt = `${L.toFixed(2)}m`;
      const pa = map.project(a), pb = map.project(b), dx = pb.x - pa.x, dy = pb.y - pa.y, px = Math.hypot(dx, dy);
      if (px < txt.length * 7 + 6 && cls !== 'hover') continue; // 画面の上で辺が短く、数字が入りきらないときは出さない
      const d = el('div', `len-label${cls ? ` ${cls}` : ''}`, txt);
      // 図面の寸法のように、辺と平行に傾けて辺のすぐ外側に置く
      let ang = (Math.atan2(dy, dx) * 180) / Math.PI; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
      let nx = -dy / (px || 1), ny = dx / (px || 1);
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
      if (rs) { if (pointInRing(mx + nx * 3, my + ny * 3, rs)) { nx = -nx; ny = -ny; } }
      else if (c && (mx - c.x) * nx + (my - c.y) * ny < 0) { nx = -nx; ny = -ny; }
      const off = c || rs ? 13 : 0;
      lenMarkers.push(new maplibregl.Marker({ element: d, offset: [nx * off, ny * off], rotation: ang, rotationAlignment: 'viewport' }).setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).addTo(map));
    }
  }
  // 地図を動かしたら、数字の位置・向きを置き直す
  map.on('moveend', () => { if (S.drawMode && !S.drawMode.preview) updateDraft(); });
  /** 「形を直す」を始めたとき、その形が画面いっぱいに入るように拡大する */
  function fitDrawRing(ring) {
    if (!ring?.length) return;
    let a = Infinity, b = Infinity, c2 = -Infinity, d = -Infinity;
    for (const [x, y] of ring) { a = Math.min(a, x); b = Math.min(b, y); c2 = Math.max(c2, x); d = Math.max(d, y); }
    const mc = map.getContainer().getBoundingClientRect(), bar = $('drawBar').getBoundingClientRect();
    const overlap = bar.height && bar.bottom > mc.top && bar.top < mc.top + mc.height / 2 && bar.left < mc.right && bar.right > mc.left;
    const top = overlap ? Math.min(mc.height * 0.6, bar.bottom - mc.top + 40) : 60;
    const pad = { top, bottom: 50, left: 50, right: 50 };
    if (mc.height - top - 50 < 80) { pad.top = 40; }
    try { map.fitBounds([[a, b], [c2, d]], { padding: pad, maxZoom: 22.5, duration: 500 }); } catch { /* 画面が小さすぎるときはそのまま */ }
  }
  function updateDraft(hover) {
    const src = map.getSource('draft'); if (!src) return;
    if (S.drawMode?.preview) { // 確認：完了したときの形だけを塗って見せる（数字・つまみ・点線は隠す）
      if (hover) return;
      const r = S.drawMode.preview;
      showLenLabels([]); refreshHandles(); refreshPolyHandles();
      src.setData({ type: 'FeatureCollection', features: [
        { type: 'Feature', properties: { prev: 1 }, geometry: { type: 'Polygon', coordinates: [[...r, r[0]]] } },
        { type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } }] });
      const xy = r.map((q) => S.proj.toXY(...q)), mr = minRect(xy);
      let ar = 0; for (let i = 0; i < xy.length; i++) { const a = xy[i], b = xy[(i + 1) % xy.length]; ar += a[0] * b[1] - b[0] * a[1]; }
      $('drawMsg').textContent = `確認：${xy.length}辺・外形 約${mr.w.toFixed(1)}m×${mr.d.toFixed(1)}m・面積 約${(Math.abs(ar) / 2).toFixed(1)}㎡。よければ「完了」、直すときは「戻って直す」`;
      $('drawCount').textContent = '確認中';
      $('drawCheck').textContent = '戻って直す';
      for (const id of ['drawRect', 'drawAlign', 'drawAddPiece', 'drawSubPiece', 'drawUndo', 'drawSame', 'drawKeys']) $(id).hidden = true;
      return;
    }
    $('drawCheck').textContent = '確認';
    $('drawRect').hidden = S.drawMode?.kind === 'pline'; $('drawUndo').hidden = false;
    { const pl = S.drawMode?.kind === 'pline' && !S.drawMode.door; $('drawPartSel').hidden = !pl; $('drawPartDel').hidden = !(pl && partSel?.bid === S.drawMode.bid); if (pl) { $('drawPartSel').classList.toggle('on', !!S.drawMode.selMode); $('drawPartSel').textContent = S.drawMode.selMode ? '線を描くに戻す' : '線を選ぶ'; } }
    if (S.drawRect && S.drawMode && S.drawMode.kind !== 'roofline') $('drawAlign').hidden = false;
    let pts = S.drawMode?.pts || [];
    let size = '';
    // 長方形：2点目のあとはマウスの位置で仮の長方形を出す
    if (S.drawMode && S.drawRect && pts.length === 2 && hover) { const r = rectFrom3(pts[0], pts[1], hover); if (r) { pts = r.pts; size = `間口${r.w.toFixed(1)}m×奥行${r.d.toFixed(1)}m`; } }
    else if (S.drawMode && S.drawRect && pts.length === 4) { const r = rectFrom3(pts[0], pts[1], pts[2]); if (r) size = `間口${r.w.toFixed(1)}m×奥行${r.d.toFixed(1)}m`; }
    else if (S.drawMode && S.drawRect && pts.length === 2) { const [ax, ay] = S.proj.toXY(...pts[0]), [bx, by] = S.proj.toXY(...pts[1]); size = `間口${Math.hypot(bx - ax, by - ay).toFixed(1)}m`; }
    if (S.drawMode && !hover && orthKind(S.drawMode) && pts.length >= 3) pts = closeOrth(S.drawMode, pts); // 直角に閉じる角も先に見せる
    const feats = pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
    // 45.5cmの方眼：足した形・下の階があればいつも。最初の長方形だけのときは、引っぱっている間は出さない（方眼が一緒に動くため）
    if (S.drawMode && (S.drawMode.pieces?.length || snapRingsBase(S.drawMode).length || (!S.drawMode.dragging && !handleDrag))) feats.push(...gridFeatures(S.drawMode));
    // 階ごとに描くときは、ほかの階（下の階）の外周も表示する
    for (const r of S.drawMode?.levels?.length ? S.drawMode.levels : S.drawMode?.ref || []) feats.push({ type: 'Feature', properties: { ref: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } });
    if (pts.length >= 2) feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.length >= 3 ? [...pts, pts[0]] : pts } });
    if (S.drawMode?.kind === 'pline' && S.drawMode.door) for (const v of S.byId.get(S.drawMode.bid)?.userItem?.mdoors || []) if (okPart(v) && v.fl === S.drawMode.li) feats.push({ type: 'Feature', properties: { door: 1 }, geometry: { type: 'LineString', coordinates: [v.a, v.b] } }); // この階の描いたドア（緑の太線）
    if (!hover) showDoorTags();
    if (S.drawMode?.kind === 'pline' && partSel?.bid === S.drawMode.bid) { const v = S.byId.get(partSel.bid)?.userItem?.parts?.[partSel.i]; if (v && okPart(v)) feats.push({ type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: [v.a, v.b] } }); } // 選んだ間仕切り（青い太線）
    // 辺の長さ：描いた辺（3点以上なら閉じる辺も）と、1点ずつ描くときは最後の点からマウスの位置まで
    const segs = [];
    if (S.drawMode && S.drawMode.kind !== 'roofline') {
      for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
      if (pts.length >= 3) segs.push([pts[pts.length - 1], pts[0], 'close']);
      if (hover && (!S.drawRect || pts.length === 1) && pts.length >= 1) { // 1点ずつ描くとき・長方形の2点目を置く前
        const last = pts[pts.length - 1];
        feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [last, hover] } });
        segs.push([last, hover, 'hover']);
      }
    }
    // 合体中の形：合わせた外周（つながっていなければ、足した形それぞれ）を緑の線で出す
    const accRings = S.drawMode?.acc ? [S.drawMode.acc] : (S.drawMode?.pieces || []).filter((x) => x.op === 'add').map((x) => x.ring);
    for (const r of accRings) feats.push({ type: 'Feature', properties: { acc: 1 }, geometry: { type: 'LineString', coordinates: [...r, r[0]] } });
    // 直している外周（緑の線）の辺の長さも出す
    if (S.drawMode?.acc && pts.length === 0) { const r = S.drawMode.acc; for (let i = 0; i < r.length; i++) segs.push([r[i], r[(i + 1) % r.length]]); }
    const cRing = S.drawMode?.acc && pts.length === 0 ? S.drawMode.acc : pts.length >= 3 ? pts : null;
    const center = cRing ? [cRing.reduce((t, q) => t + q[0], 0) / cRing.length, cRing.reduce((t, q) => t + q[1], 0) / cRing.length] : null;
    showLenLabels(segs, center, S.drawMode?.acc && pts.length === 0 ? S.drawMode.acc : pts.length >= 3 && !hover ? pts : null);
    // 数字で動かす辺（選んだ辺を太く）
    const es = S.drawMode?.edgeSel, ar = S.drawMode?.acc;
    $('edgeMoveBox').hidden = !(ar && pts.length === 0 && Number.isInteger(es) && es < ar.length && !S.drawMode.preview);
    if (!$('edgeMoveBox').hidden) feats.push({ type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: [ar[es], ar[(es + 1) % ar.length]] } });
    refreshHandles(); refreshPolyHandles();
    src.setData({ type: 'FeatureCollection', features: feats });
    if (hover) return; // 仮表示の間は地図の線だけを動かす（文字を書き換えるとiPadでタップが効かなくなる）
    if (S.drawMode) {
      const hid = !sameRing() || !!S.drawMode.pieces?.length; if ($('drawSame').hidden !== hid) $('drawSame').hidden = hid;
      const ph = !canPiece(S.drawMode); $('drawAddPiece').hidden = ph; $('drawSubPiece').hidden = ph;
      $('drawCheck').hidden = S.drawMode.kind === 'roofline' || S.drawMode.kind === 'pline';
      $('drawKeys').hidden = ph || !canHover; // キーの使い方は、建物の外周を描くとき（キーボードのある端末）だけ
      const dimOk = S.drawMode.kind !== 'roofline' && S.drawMode.kind !== 'pline' && ((S.drawMode.pts || []).length === 1 || canDimEdit(S.drawMode));
      if (!dimOk) $('dimBox').hidden = true; $('drawDim').hidden = !dimOk || !$('dimBox').hidden;
      $('drawDim').textContent = canDimEdit(S.drawMode) ? '寸法で直す（R）' : '寸法で入力（R）';
    }
    const dp = S.drawMode?.pts || [];
    $('drawCount').textContent = (S.drawMode?.pieces?.length ? `合体${S.drawMode.pieces.length}個・` : '') + (size || (dp.length >= 2 ? `直前の辺 ${segLen(dp[dp.length - 2], dp[dp.length - 1]).toFixed(2)}m・${dp.length}点` : `${dp.length}点`));
    if (S.drawMode?.kind === 'pline' && S.drawMode.door && !hover) { // ドア：点の数でなく、入ったドアの数
      let n = 0; try { const b = S.byId.get(S.drawMode.bid); n = (roomsOf(b)?.allDoors || []).filter((d) => d.k === S.drawMode.li).length; } catch (e) { console.warn(e); }
      $('drawCount').textContent = `この階のドア ${n}か所${S.drawMode.added ? `（今回＋${S.drawMode.added}）` : ''}${pts.length === 1 ? '・あと1点' : ''}`;
    }
    if (S.drawMode) $('drawMsg').textContent = drawGuide();
  }
  // ---------- 寸法で直す：形を直している4つ角の形を、横・縦の長さのゆがみのない長方形にする ----------
  /** 形を直している途中で、4つ角の形があるか */
  const canDimEdit = (dm) => !!(dm && dm.kind !== 'roofline' && !dm.preview && dm.acc && dm.pts.length === 0 && dm.acc.length === 4);
  /** 4つ角の形の向き（いちばん長い辺の向き u と、それに直角で形の内側へ向く n）と、向かい合う辺の平均の長さ */
  function dimFrame(xy) {
    let bi = 0, bl = 0; const L = [];
    for (let i = 0; i < 4; i++) { const a = xy[i], b = xy[(i + 1) % 4]; L.push(Math.hypot(b[0] - a[0], b[1] - a[1])); if (L[i] > bl) { bl = L[i]; bi = i; } }
    const a = xy[bi], b = xy[(bi + 1) % 4], u = [(b[0] - a[0]) / bl, (b[1] - a[1]) / bl];
    const ctr = [xy.reduce((t, p) => t + p[0], 0) / 4, xy.reduce((t, p) => t + p[1], 0) / 4];
    let n = [-u[1], u[0]]; if ((ctr[0] - a[0]) * n[0] + (ctr[1] - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
    return { u, n, ctr, W: (L[bi] + L[(bi + 2) % 4]) / 2, D: (L[(bi + 1) % 4] + L[(bi + 3) % 4]) / 2 };
  }
  function goDimEdit() {
    const dm = S.drawMode; if (!canDimEdit(dm)) return;
    const W = Number($('dimW').value), D = Number($('dimD').value);
    if (!(W >= 0.3 && W <= 300 && D >= 0.3 && D <= 300)) { toast('横・縦は0.3〜300mで入力してください'); return; }
    const xy = dm.acc.map((q) => S.proj.toXY(...q)), { u, n, ctr } = dimFrame(xy);
    let pts;
    if (Number.isInteger(dm.baseCorner) && dm.baseCorner < 4) { // 選んだ角を動かさない。形の内側へ向かって横・縦を取る
      const c = xy[dm.baseCorner], su = (ctr[0] - c[0]) * u[0] + (ctr[1] - c[1]) * u[1] >= 0 ? 1 : -1, sn = (ctr[0] - c[0]) * n[0] + (ctr[1] - c[1]) * n[1] >= 0 ? 1 : -1;
      const U = [u[0] * su * W, u[1] * su * W], N = [n[0] * sn * D, n[1] * sn * D];
      pts = [c, [c[0] + U[0], c[1] + U[1]], [c[0] + U[0] + N[0], c[1] + U[1] + N[1]], [c[0] + N[0], c[1] + N[1]]];
    } else { // 中心を動かさない
      const U = [u[0] * W / 2, u[1] * W / 2], N = [n[0] * D / 2, n[1] * D / 2];
      pts = [[ctr[0] - U[0] - N[0], ctr[1] - U[1] - N[1]], [ctr[0] + U[0] - N[0], ctr[1] + U[1] - N[1]], [ctr[0] + U[0] + N[0], ctr[1] + U[1] + N[1]], [ctr[0] - U[0] + N[0], ctr[1] - U[1] + N[1]]];
    }
    const ring = pts.map((p) => S.proj.toLL(...p));
    const base = Number.isInteger(dm.baseCorner) ? '選んだ角を基準に' : '中心を基準に';
    dm.acc = ring; dm.pieces = [{ op: 'add', ring: ring.map((q) => q.slice()) }]; dm.baseCorner = pts.length && Number.isInteger(dm.baseCorner) ? 0 : null; dm.edgeSel = null;
    $('dimBox').hidden = true; updateDraft();
    toast(`${base}、横${W}m×縦${D}mの長方形にしました`);
  }
  // ---------- 寸法で入力：置いた1点を角にして、横・縦の長さで長方形を描く ----------
  function openDim() {
    const dm0 = S.drawMode;
    if (canDimEdit(dm0)) { // 形を直している途中：今の形の向かい合う辺の平均を入れておく
      const f = dimFrame(dm0.acc.map((q) => S.proj.toXY(...q)));
      $('dimLabW').textContent = '横（長い辺の向き）'; $('dimLabD').textContent = '縦（直角の向き）';
      $('dimW').value = f.W.toFixed(2); $('dimD').value = f.D.toFixed(2);
      $('dimHint').textContent = Number.isInteger(dm0.baseCorner) ? '（選んだ角を動かさずにそろえます）' : '（中心を動かさずにそろえます。角の□を押すと、その角を基準にできます）';
      $('dimGo').textContent = 'この寸法に直す';
      $('dimBox').hidden = false; $('drawDim').hidden = true; $('dimW').focus(); $('dimW').select();
      return;
    }
    $('dimGo').textContent = 'この寸法で描く';
    const dm = S.drawMode; if (!dm || dm.kind === 'roofline' || dm.kind === 'pline' || dm.pts.length !== 1) return;
    const north = S.rectAlign === 'north';
    $('dimLabW').textContent = north ? '横（東＋・西−）' : '横（基準の辺の向き）';
    $('dimLabD').textContent = north ? '縦（北＋・南−）' : '縦（直角の向き）';
    $('dimHint').textContent = '（マイナスで逆向き）';
    $('dimBox').hidden = false; $('drawDim').hidden = true;
    $('dimW').focus(); $('dimW').select();
  }
  function goDim() {
    if (canDimEdit(S.drawMode)) { goDimEdit(); return; }
    const dm = S.drawMode; if (!dm || dm.pts.length !== 1) return;
    const W = Number($('dimW').value), D = Number($('dimD').value);
    if (!(Math.abs(W) >= 0.3 && Math.abs(W) <= 300 && Math.abs(D) >= 0.3 && Math.abs(D) <= 300)) { toast('横・縦は0.3〜300mで入力してください（マイナスで逆向き）'); return; }
    const a = S.proj.toXY(...dm.pts[0]), th = rectAngle(dm, a);
    const ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux;
    const r = rectByDrag(a, [a[0] + ux * W + nx * D, a[1] + uy * W + ny * D], th);
    if (!S.drawRect) { S.drawRect = true; $('drawRect').setAttribute('aria-pressed', 'true'); $('drawRect').classList.add('on'); $('drawAlign').hidden = false; }
    dm.pts = r.pts; $('dimBox').hidden = true;
    updateDraft();
    toast(`横${Math.abs(W)}m×縦${Math.abs(D)}mの長方形を描きました`);
  }
  $('drawDim').addEventListener('click', openDim);
  $('dimGo').addEventListener('click', goDim);
  $('dimClose').addEventListener('click', () => { $('dimBox').hidden = true; updateDraft(); });
  for (const id of ['dimW', 'dimD']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (id === 'dimW') $('dimD').focus(); else goDim(); } else if (e.key === 'Escape') $('dimBox').hidden = true; });
  document.addEventListener('keydown', (e) => { // Rキーで寸法入力を開く
    if (e.key.toLowerCase() !== 'r' || e.ctrlKey || e.metaKey || e.altKey || !S.drawMode) return;
    const t = e.target; if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
    if (S.drawMode.pts.length === 1 || canDimEdit(S.drawMode)) { e.preventDefault(); openDim(); }
  });
  $('drawRect').addEventListener('click', () => {
    S.drawRect = !S.drawRect;
    $('drawAlign').hidden = !S.drawRect;
    $('drawRect').setAttribute('aria-pressed', String(S.drawRect));
    $('drawRect').classList.toggle('on', S.drawRect);
    if (S.drawMode) S.drawMode.pts = []; // 描き方を変えたら最初から
    updateDraft();
  });
  // 長方形の仮表示はマウスのある端末だけ。iPad・スマホは、指で触れたときに画面の文字が変わるとタップを受け付けないため
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  map.on('mousemove', (e) => {
    if (!canHover || !S.drawMode) return;
    let h = [e.lngLat.lng, e.lngLat.lat];
    const oe = e.originalEvent;
    if (S.drawMode.kind === 'roofline') { // 屋根の線：2点目を軒の辺と平行に合わせて仮表示
      if (S.drawMode.pts.length === 1 && !S.drawMode.preview) updateDraft(wantsFree(oe) ? h : roofParallel(S.drawMode, h)); // 2点そろったら仮表示しない（置いた2点を見せる）
      return;
    }
    if (plainClick(oe)) h = gridSnap(S.drawMode, h); // 方眼・外周の辺に合わせた位置で仮表示
    if (orthKind(S.drawMode) && !wantsFree(oe) && !(oe?.ctrlKey || oe?.metaKey)) h = orthPoint(S.drawMode, h); // 直角の位置で仮表示
    if (rectDrag) return; // 長方形を引っぱっている間は、引っぱる処理で描く
    if (S.drawRect ? S.drawMode.pts.length === 1 || S.drawMode.pts.length === 2 : S.drawMode.pts.length >= 1) updateDraft(h);
  });
  $('drawUndo').addEventListener('click', () => {
    const dm = S.drawMode; if (!dm) return;
    if (dm.kind === 'pline' && dm.door && !dm.pts.length) { // ドア：描きかけの点がなければ、いま続けて描いた中の最後のドアを消す
      const b = S.byId.get(dm.bid), a = b?.userItem, i = (a?.mdoors || []).map((v) => v.fl).lastIndexOf(dm.li);
      if (!(dm.added > 0) || i < 0) { toast('前に描いたドアは「部屋とドア」の一覧の「削除」で消せます'); return; }
      dm.added--; newDoors?.list.pop(); a.mdoors.splice(i, 1); if (!a.mdoors.length) delete a.mdoors; persist(b); partsRecalc(); renderParts(b); toast('最後に描いたドアを消しました'); updateDraft(); return;
    }
    if (dm.kind === 'pline' && !dm.pts.length) { // 間仕切り：描きかけの点がなければ、この階で最後に足した線を消す
      const b = S.byId.get(dm.bid), a = b?.userItem, i = (a?.parts || []).map((v) => v.fl).lastIndexOf(dm.li);
      if (i < 0) { toast('この階の間仕切りはありません'); return; }
      a.parts.splice(i, 1); if (!a.parts.length) delete a.parts; persist(b); partsRecalc(); partSel = null; dm.ref = partRefs(b, dm.li); renderParts(b); toast('最後に描いた間仕切りを消しました'); updateDraft(); return;
    }
    if (!dm.pts.length && dm.editShape && dm.pieces?.length === 1) { toast('元の形は消せません。やめるときは「取消」を押してください'); return; }
    if (!dm.pts.length && dm.pieces?.length) { // 描きかけの点がなければ、1つ前に足した・引いた形を取り消す
      dm.pieces.pop();
      const r = dm.pieces.length ? combinePieces(dm.pieces) : {};
      dm.acc = r.ring || null;
      toast('1つ前の形を取り消しました');
    } else if (S.drawRect && dm.pts.length === 4) dm.pts.splice(2); // 長方形は奥行きのクリックを取り消す
    else dm.pts.pop();
    if (dm.axisFromEdge && dm.pts.length < 2) { dm.axis = null; dm.axisFromEdge = false; }
    updateDraft();
  });
  $('drawCancel').addEventListener('click', endDraw);
  $('drawPartSel')?.addEventListener('click', () => { const dm = S.drawMode; if (dm?.kind !== 'pline') return; dm.selMode = !dm.selMode; dm.pts = []; if (!dm.selMode) partSel = null; updateDraft(); if (dm.selMode) toast('消したい間仕切り（赤い線）を押してください'); });
  $('drawPartDel')?.addEventListener('click', () => { const b = partSel && S.byId.get(partSel.bid); if (b) deletePart(b, partSel.i); });

  // ---------- 形の合体（足す・引く） ----------
  // 長方形などをいくつか描いて足したり引いたりし、1つの外周にする。図形の合成は polygon-clipping を使う
  let PC = null;
  const loadPC = async () => (PC ||= (await import('https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/+esm')).default);
  const canPiece = (dm) => dm && !['part', 'roofline', 'garage', 'lroof', 'void', 'pline'].includes(dm.kind); // ガレージは1つの形だけ（足す・引くは使わない）
  /** いま描いている形（長方形は4点そろったとき、1点ずつは3点以上）。なければ null */
  const curShape = (dm) => (S.drawRect ? (dm.pts.length === 4 ? dm.pts : null) : (dm.pts.length >= 3 ? closeOrth(dm, dm.pts) : null));
  /** 足す・引くの形を順に合成し、1つの外周（経度・緯度）にする。{ ring } か { err } */
  function combinePieces(pieces) {
    const toXY = (r) => [r.map((ll) => S.proj.toXY(...ll))];
    let acc = null;
    for (const pc of pieces) {
      const g = toXY(pc.ring);
      if (!acc) { if (pc.op === 'sub') return { err: '最初の形は「足す」にしてください' }; acc = [g]; continue; }
      acc = pc.op === 'sub' ? PC.difference(acc, g) : PC.union(acc, g);
    }
    if (!acc?.length) return { err: '形が残りませんでした（全部引かれています）' };
    if (acc.length > 1) return { err: '離れている部分があります。形どうしを重ねるか、辺をくっつけて描いてください' };
    const o0 = acc[0][0], f = o0[0], l = o0[o0.length - 1];
    let outer = Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6 ? o0.slice(0, -1) : o0.slice(); // 閉じた形（最初＝最後）のときだけ最後の点を除く
    // 細い壁（幅12cm未満のすき間・はみ出し）を消す：縦・横の座標が12cm以内の辺は同じ線にそろえる（1つ目の形の辺を優先）
    outer = desliver(outer, toXY(pieces[0].ring)[0]);
    outer = orthoXY(cleanXY(outer), longestAngle(toXY(pieces[0].ring)[0])); // 少しだけ傾いた辺を、縦・横の向きにそろえる
    const clean = cleanXY(outer);
    if (clean.length < 3) return { err: '形が小さすぎます' };
    return { ring: clean.map(([x, y]) => S.proj.toLL(x, y)), holes: acc[0].length > 1 };
  }
  /**
   * 建物の向き th から15°以内に傾いた辺を、その向きか直角の向きにそろえ、角をつなぎ直す（XY）。辺の真ん中の位置は変えない。
   * 15°より大きく傾いた辺（わざと斜めにした辺）はそのまま
   */
  function orthoXY(xy, th) {
    const n = xy.length; if (n < 4) return xy;
    const TOL = (15 * Math.PI) / 180;
    const lines = xy.map((p, i) => {
      const q = xy[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (L < 1e-6) return { m, d: [1, 0] };
      let a = Math.atan2(dy, dx), d = [dx / L, dy / L];
      const rel = ((a - th) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2), off = Math.min(rel, Math.PI / 2 - rel);
      if (off > 1e-9 && off <= TOL) { a = rel <= Math.PI / 4 ? a - rel : a + (Math.PI / 2 - rel); d = [Math.cos(a), Math.sin(a)]; }
      return { m, d };
    });
    const out = [];
    for (let i = 0; i < n; i++) {
      const A = lines[(i - 1 + n) % n], B = lines[i], den = A.d[0] * B.d[1] - A.d[1] * B.d[0];
      if (Math.abs(den) < 1e-6) { // 平行（ずれた段差）：元の角を、それぞれの線に下ろした2点でつなぐ
        const v = xy[i], pa = ((v[0] - A.m[0]) * A.d[0] + (v[1] - A.m[1]) * A.d[1]), pb = ((v[0] - B.m[0]) * B.d[0] + (v[1] - B.m[1]) * B.d[1]);
        out.push([A.m[0] + A.d[0] * pa, A.m[1] + A.d[1] * pa], [B.m[0] + B.d[0] * pb, B.m[1] + B.d[1] * pb]);
        continue;
      }
      const t = ((B.m[0] - A.m[0]) * B.d[1] - (B.m[1] - A.m[1]) * B.d[0]) / den;
      out.push([A.m[0] + A.d[0] * t, A.m[1] + A.d[1] * t]);
    }
    // つなぎ直して大きく動いた角があれば（形がこわれる）元のまま
    for (let i = 0; i < n; i++) if (out.length === n && Math.hypot(out[i][0] - xy[i][0], out[i][1] - xy[i][1]) > 1.5) return xy;
    return out;
  }
  /** 重なった点・一直線に並んだ点・行って戻る「ひげ」を取り除く（XY） */
  function cleanXY(pts) {
    let cur = pts.slice();
    for (let pass = 0; pass < 4; pass++) {
      const out = [];
      for (let i = 0; i < cur.length; i++) {
        const a = out.length ? out[out.length - 1] : cur[cur.length - 1], b = cur[i], c = cur[(i + 1) % cur.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) continue;
        const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(cross) < 0.005) continue;
        out.push(b);
      }
      if (out.length === cur.length) return out;
      cur = out;
    }
    return cur;
  }
  /** 縦・横（1つ目の形の向き）の座標で、12cm以内に近い値を1つにそろえる */
  function desliver(xy, firstXY) {
    if (xy.length < 4 || !firstXY?.length) return xy;
    const th = longestAngle(firstXY), ux = Math.cos(th), uy = Math.sin(th), o = firstXY[0];
    const loc = ([x, y]) => [(x - o[0]) * ux + (y - o[1]) * uy, -(x - o[0]) * uy + (y - o[1]) * ux];
    const L = xy.map(loc), F = firstXY.map(loc);
    const unify = (vals, pref) => {
      const sorted = [...new Set(vals)].sort((a, b) => a - b), map = new Map();
      let grp = [];
      const flush = () => { if (!grp.length) return; const p = pref.find((v) => v >= grp[0] - 0.12 && v <= grp[grp.length - 1] + 0.12); const rep = p ?? grp[Math.floor(grp.length / 2)]; for (const v of grp) map.set(v, rep); grp = []; };
      for (const v of sorted) { if (grp.length && v - grp[grp.length - 1] > 0.12) flush(); grp.push(v); }
      flush();
      return map;
    };
    const ms = unify(L.map((p) => p[0]), F.map((p) => p[0])), mt = unify(L.map((p) => p[1]), F.map((p) => p[1]));
    const out = L.map(([s, t]) => { const s2 = ms.get(s), t2 = mt.get(t); return [o[0] + ux * s2 - uy * t2, o[1] + uy * s2 + ux * t2]; });
    // そろえた結果、形がくびれて分かれたら、いちばん大きい部分を使う
    if (PC) {
      const u = PC.union([out.concat([out[0]])]);
      if (u.length) {
        let best = u[0], ba = -1;
        for (const poly of u) { const r = poly[0]; let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; if (Math.abs(a) > ba) { ba = Math.abs(a); best = poly; } }
        return best[0].slice(0, -1);
      }
    }
    return out;
  }
  async function addPiece(op) {
    const dm = S.drawMode; if (!canPiece(dm)) return;
    const shape = curShape(dm);
    if (!shape) { toast(S.drawRect ? '長方形を描き終えてから押してください（3回クリック）' : '3点以上クリックしてから押してください'); return; }
    await loadPC();
    const pieces = [...(dm.pieces || []), { op, ring: shape.map((p) => p.slice()) }];
    const r = combinePieces(pieces);
    if (r.err && !(r.err.startsWith('離れている') && op === 'add')) { toast(r.err); return; } // 離れた形を足すのは、あとでつなげられるので許す
    dm.pieces = pieces; dm.acc = r.ring || null; dm.pts = [];
    if (dm.axisFromEdge) dm.axisFromEdge = false; // 次の形も同じ向きにそろえる
    toast(`${op === 'sub' ? '引きました' : '足しました'}（${pieces.length}個目）。続けて次の形を描くか、「完了」を押してください`);
    updateDraft();
  }
  $('drawAddPiece').addEventListener('click', () => addPiece('add'));
  $('drawSubPiece').addEventListener('click', () => addPiece('sub'));
  /** 「下の階と同じ」で使う外周（なければ null） */
  function sameRing() {
    const dm = S.drawMode; if (!dm) return null;
    if (dm.kind === 'level') return dm.levels?.[dm.levels.length - 1] || null;
    if (dm.kind === 'level-add') return dm.ref?.[dm.ref.length - 1] || null;
    if (dm.kind === 'relevel' && dm.li > 0) { const a = S.byId.get(dm.bid)?.userItem; return a?.levels?.[dm.li - 1]?.ring || null; }
    return null;
  }
  $('drawSame').addEventListener('click', () => { const r = sameRing(); if (r) finishRing(r.map((p) => p.slice())); });
  /** 完了したときにできる外周。{ ring } か { err } */
  async function finalRing(dm) {
    if (dm.pieces?.length) { // 合体：描きかけの形があれば足してから、全部を1つの外周にする
      const shape = curShape(dm);
      if (dm.pts.length && !shape) return { err: '描きかけの形を描き終えるか、「1点戻す」で消してから押してください' };
      await loadPC();
      const r = combinePieces(shape ? [...dm.pieces, { op: 'add', ring: shape.map((p) => p.slice()) }] : dm.pieces);
      if (r.holes) toast('中にできた穴（中庭）は、外周だけを使います');
      return r;
    }
    if (S.drawRect && dm.pts.length !== 4) return { err: '長方形を描き終えてから押してください' };
    if (dm.pts.length < 3) return { err: '3点以上クリックしてから押してください' };
    return { ring: (S.drawRect ? dm.pts : closeOrth(dm, dm.pts)).map((p) => p.slice()) };
  }
  $('drawCheck').addEventListener('click', async () => {
    const dm = S.drawMode; if (!dm || dm.kind === 'roofline') return;
    if (dm.preview) { dm.preview = null; updateDraft(); return; } // 戻って直す
    const r = await finalRing(dm);
    if (r.err) { toast(r.err); return; }
    dm.preview = r.ring; updateDraft();
  });
  $('drawDone').addEventListener('click', async () => {
    const dm = S.drawMode; if (!dm) return;
    if (dm.kind === 'roofline') { if (dm.pts.length === 2) finishRing(dm.pts.map((x) => x.slice())); else toast('線の両端を2点置いてください'); return; }
    if (dm.kind === 'pline' && dm.door) { const b = S.byId.get(dm.bid), n = dm.added || 0; endDraw(); if (b) renderParts(b); if (n) setTimeout(() => document.querySelector('#roomBox li.door-new')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100); if (n) toast(`${(dm.li ?? 0) + 1}階にドアを${n}か所足しました。種類と開け閉めは「部屋とドア」の一覧で選べます`); return; }
    if (dm.kind === 'pline') { const b = S.byId.get(dm.bid); endDraw(); if (b) { renderParts(b); toast(`${(dm.li ?? 0) + 1}階の間仕切りは${partsOf(b).filter((q) => q.fl === dm.li).length}本です（窓から眺めると確かめられます）`); } return; }
    if (dm.preview) { finishRing(dm.preview.map((p) => p.slice())); return; }
    const r = await finalRing(dm);
    if (r.err) { toast(r.err); return; }
    finishRing(r.ring);
  });
  /** 外周を変えたら、窓は「壁の番号」でなく向きで付け直す（同じ向きの壁に付く） */
  function reattachWindows(id) {
    const ws = S.windows?.[id]; if (!ws?.length) return;
    for (const w of ws) w.edge = null;
    saveWin();
  }
  /** 形を直す前に、窓・バルコニー・庇が付いている壁の上の位置（平面座標・向き）を覚える */
  function snapPlacements(id) {
    const b = S.byId.get(id); if (!b?.xy?.length) return null;
    const rec = [];
    const one = (o, z, kind) => {
      const ring = ringAt(b, z), e = Number.isInteger(o.edge) && o.edge >= 0 && o.edge < ring.length ? o.edge : null;
      const pw = placeWindow(ring, o.az ?? 180, (o.pos ?? 50) / 100, e); if (!pw) return;
      const t = (pw.normalAz * Math.PI) / 180;
      rec.push({ o, z, kind, x: pw.x - Math.sin(t) * 0.3, y: pw.y - Math.cos(t) * 0.3, az: pw.normalAz });
    };
    for (const w of S.windows?.[id] || []) if (!w.gar) one(w, w.h, 'w');
    for (const a of S.attach?.[id] || []) one(a, a.z, 'a');
    return { id, rec };
  }
  /** 形を直した後：同じ向きの壁のうち、覚えた位置に一番近い壁へ付け直す（壁の上の左右の位置もそのまま）。近くになければ向きで選び直す */
  function restorePlacements(snap) {
    if (!snap?.rec.length) return;
    const b = S.byId.get(snap.id); if (!b?.xy?.length) return;
    for (const r of snap.rec) {
      const ring = ringAt(b, r.z), n = ring.length;
      let ar = 0; for (let i = 0; i < n; i++) { const p = ring[i], q = ring[(i + 1) % n]; ar += p[0] * q[1] - q[0] * p[1]; }
      const sg = ar > 0 ? 1 : -1;
      let best = null;
      for (let i = 0; i < n; i++) {
        const p = ring[i], q = ring[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.5) continue;
        const nx = (sg * ey) / L, ny = (-sg * ex) / L, nAz = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360;
        if (azDiff(nAz, r.az) > 30) continue;
        const t = ((r.x - p[0]) * ex + (r.y - p[1]) * ey) / (L * L), tc = Math.max(0, Math.min(1, t));
        const d = Math.hypot(p[0] + ex * tc - r.x, p[1] + ey * tc - r.y);
        if (!best || d < best.d) best = { d, i, tc, nAz };
      }
      if (best && best.d <= 1.5) {
        r.o.edge = best.i; r.o.az = Math.round(best.nAz * 10) / 10;
        r.o.pos = Math.round((sg > 0 ? best.tc : 1 - best.tc) * 1000) / 10;
      } else r.o.edge = null;
    }
    saveWin(); saveAtt();
  }
  /** 描き終えた外周を、描いていたものに使う */
  function finishRing(ring) {
    const dm = S.drawMode; if (!dm) return;
    endDraw();
    if (dm.kind === 'level') {
      const levels = [...dm.levels, ring];
      if (levels.length < dm.n) { startDraw('level', null, null, { levels, n: dm.n, fh: dm.fh, f1: dm.f1, h1: dm.h1, ref: [] }); return; }
      const lh = levels.map((r, i) => ({ ring: r, h: i === 0 && Number.isFinite(dm.h1) ? dm.h1 : dm.fh })); // 1階部分は地面から2階の床まで
      addPlan(levels[0], null, Math.round(lh.reduce((t, l) => t + l.h, 0) * 1000) / 1000, lh, dm.f1);
      return;
    }
    if (dm.kind === 'roofline') {
      roofLine = { bid: dm.bid, p: ring[0], q: ring[1] };
      C.selectBuilding(dm.bid);
      $('roofType').value = dm.h; $('roofDir').value = 'map';
      applyRoof();
      return;
    }
    if (dm.kind === 'relevel' || dm.kind === 'level-add') {
      const b = S.byId.get(dm.bid); const a = b?.userItem; if (!a?.levels) return;
      const snap = snapPlacements(b.id); // 形を変えていない場所の窓・バルコニーは、同じ壁の同じ位置のまま
      if (dm.kind === 'relevel') a.levels[dm.li].ring = ring;
      else a.levels.push({ ring, h: a.levels[a.levels.length - 1].h });
      { const h0 = a.H; syncLevelItem(a); shiftRoof(a, a.H - h0); } persist(b); C.applyHeights(); C.refreshAll(); restorePlacements(snap); C.refreshAll(); C.selectBuilding(b.id);
      toast(dm.kind === 'relevel' ? `${dm.li + 1}階の外周を描き直しました` : `${a.levels.length}階を追加しました`);
      return;
    }
    if (dm.kind === 'balring') { // バルコニーの形：点で描いた床の範囲
      const b = S.byId.get(dm.bid), a = (S.attach?.[dm.bid] || []).find((x) => x.id === dm.aid); if (!b || !a) return;
      const xy = balSnapWalls(ring.map((q) => S.proj.toXY(...q)), ringAt(b, a.z + 0.3) || b.xy || []), ar = Math.abs(polyArea(xy)); // 壁の近くの角は壁の線に合わせる
      if (ar < 0.2) { toast('形が小さすぎます。もう一度描いてください'); return; }
      ring = ringLL(xy);
      const m = minRect(xy); a.ring = ring.map((q) => q.map((v) => Math.round(v * 1e9) / 1e9)); a.w = Math.max(0.3, Math.min(50, m.w)); a.d = Math.max(0.1, Math.min(5, m.d));
      const g = wallAt(ringAt(b, a.z + 0.3), [m.cx, m.cy]); a.edge = g.edge; a.az = Math.round(g.az); a.pos = g.pos; // 一覧の「〇向きの壁」と、四角に戻したときの位置
      saveAtt(); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
      toast(`${attName(a)}（${attFloor(a)}階）の形を、点で描いた形（${ring.length}角・${ar.toFixed(2)}㎡）にしました`);
      return;
    }
    if (dm.kind === 'void') { // 吹き抜け：描いた範囲だけ、その階の床をなくす
      const b = S.byId.get(dm.bid); const a = b?.userItem; if (!a) return;
      if (dm.dead) {
        const q = { ring, fl: dm.li }; (a.deads ||= []).push(q);
        if (!deadRings(b, dm.li, [q]).length) { a.deads.pop(); if (!a.deads.length) delete a.deads; toast(`${dm.li + 1}階の外周の中に入っていないため、足せませんでした。先に「2 敷地・建物」の「形を直す」で${dm.li + 1}階を広げてください`); return; }
        persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); partsRecalc(); toast(`${dm.li + 1}階にデッドスペースを足しました`); return;
      }
      { const xy = ring.map((q) => S.proj.toXY(q[0], q[1])), fit = fitHoles(b, dm.li, [xy]).reduce((t, r) => t + ringArea(r), 0); // 上の階の形がない所に描いた吹き抜けは効かないので、足さずに理由を出す
        if (fit < ringArea(xy) * 0.3) { toast(`描いた範囲に${dm.li + 1}階の形がないため、吹き抜けにできませんでした。先に「2 敷地・建物」の「形を直す」→「${dm.li + 1}階だけ」で広げてください`); return; } }
      (a.voids ||= []).push({ ring, fl: dm.li });
      persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
      toast(`${dm.li}階から${dm.li + 1}階の吹き抜けを追加しました（窓から眺めると確かめられます）`);
      return;
    }
    if (dm.kind === 'garage') {
      const b = S.byId.get(dm.bid); const a = b?.userItem; if (!a) return;
      const r2 = snapToOutline(b, ring);
      if (dm.gi != null && a.garages?.[dm.gi]) { const gr = a.garages[dm.gi]; if (gr.ring.length !== r2.length) delete gr.open; gr.ring = r2; } // 形を直した（角の数が変わったらシャッターの辺は選び直し）
      else a.garages = [...(a.garages || []), dm.porch ? { ring: r2, h: dm.h, kind: 'porch' } : { ring: r2, h: dm.h }];
      persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
      const nm = dm.porch ? 'ポーチ' : 'ビルトインガレージ';
      toast(dm.gi != null ? `${dm.label}の形を直しました` : `${nm}を追加しました${dm.porch ? '。玄関ドアは「窓を追加」の「壁」でポーチの壁を選んで付けます' : ''}`);
      return;
    }
    if (dm.kind === 'plan' && dm.fs) { // 計画建物：同じ外周で階数分の階を作る（1階部分は地面から2階の床まで）
      const { n, f1, fh, h1 } = dm.fs;
      if (n <= 1) addPlan(ring, null, h1);
      else { const lh = Array.from({ length: n }, (_, i) => ({ ring: ring.map((q) => q.slice()), h: i === 0 ? h1 : fh })); addPlan(ring, null, Math.round(lh.reduce((t, l) => t + l.h, 0) * 1000) / 1000, lh, f1); }
    } else if (dm.kind === 'plan') addPlan(ring, null, Number($('planH').value) || 9);
    else if (dm.kind === 'part') { const b = S.byId.get(dm.bid); if (b) addCut(b, { ring, h: dm.h }); }
    else if (dm.kind === 'lroof') lrFinish(dm, ring);
    else { const b = S.byId.get(dm.bid); if (b) { const snap = snapPlacements(b.id); editBuilding(b, { ring }); restorePlacements(snap); C.refreshAll(); } }
  }
  /** 階ごとに描くときに合わせる、ほかの階（下の階など）の外周 */
  function snapRings(dm) {
    const pcs = (dm.pieces || []).map((x) => x.ring).concat(dm.acc ? [dm.acc] : []); // 合体中の形の角・辺にも合わせる
    const st = ['plan', 'level', 'reshape', 'relevel', 'level-add'].includes(dm.kind) ? siteOf() : null; // 登録した敷地の角・線にも合わせる
    return snapRingsBase(dm).concat(pcs, st ? [st] : []);
  }
  function snapRingsBase(dm) {
    if (dm.kind === 'level') return dm.levels || [];
    if (dm.kind === 'level-add' || dm.kind === 'garage' || dm.kind === 'lroof' || dm.kind === 'void' || dm.kind === 'pline' || dm.kind === 'balring') return dm.ref || [];
    if (dm.kind === 'relevel') { const a = S.byId.get(dm.bid)?.userItem; return (a?.levels || []).filter((_, i) => i !== dm.li).map((l) => l.ring); }
    return [];
  }
  /** Ctrl（⌘）を押しながらクリックした点が、ほかの階・合体中の形の角（優先）や線に画面上で12px以内なら、その位置に合わせる */
  function snapPoint(dm, e, p) {
    const rings = snapRings(dm);
    const oe = e.originalEvent;
    if (!rings.length || !(oe?.ctrlKey || oe?.metaKey)) return p;
    const [x, y] = S.proj.toXY(...p);
    const q = map.unproject([e.point.x + (dm.kind === 'lroof' ? 30 : 12), e.point.y]), [qx, qy] = S.proj.toXY(q.lng, q.lat); // 範囲を描く下屋は、今の屋根に合わせやすいように広め
    const tol = Math.hypot(qx - x, qy - y);
    let best = null, bd = tol;
    for (const r of rings) for (const ll of r) { const [vx, vy] = S.proj.toXY(...ll); const d = Math.hypot(vx - x, vy - y); if (d <= bd) { bd = d; best = ll.slice(); } }
    if (best) return best;
    bd = tol;
    for (const r of rings) {
      const xy = r.map((ll) => S.proj.toXY(...ll));
      for (let i = 0; i < xy.length; i++) {
        const [ax, ay] = xy[i], [bx, by] = xy[(i + 1) % xy.length];
        const ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy; if (L2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / L2));
        const px = ax + ux * t, py = ay + uy * t, d = Math.hypot(px - x, py - y);
        if (d <= bd) { bd = d; best = S.proj.toLL(px, py); }
      }
    }
    return best || p;
  }
  // ---------- 1点ずつ描くときは原則として直角（辺を基準の向きか、その直角の向きにそろえる）。Shift＋クリックで自由 ----------
  const wantsFree = (oe) => !!oe?.shiftKey;
  const orthKind = (dm) => dm && !S.drawRect && dm.kind !== 'roofline';
  /** 基準の向き（ラジアン）。合体の1つ目の形・下の階・描き直す建物。なければ null（最初の辺の向きを使う） */
  function orthAxis(dm) {
    if (dm.axis != null) return dm.axis;
    if (S.rectAlign === 'north') return 0;
    const ll = dm.pieces?.[0]?.ring || snapRingsBase(dm).slice(-1)[0];
    if (ll) return longestAngle(ll.map((q) => S.proj.toXY(...q)));
    const b = dm.bid && S.byId.get(dm.bid);
    return b?.xy ? longestAngle(b.xy) : null;
  }
  /** 直前の点から、基準の向きかその直角の向きのうち近いほうへそろえた位置 */
  function orthPoint(dm, p) {
    if (!dm.pts.length) return p;
    const th = orthAxis(dm); if (th == null) return p; // 最初の辺は自由に引き、その向きを基準にする
    const ux = Math.cos(th), uy = Math.sin(th), [lx, ly] = S.proj.toXY(...dm.pts[dm.pts.length - 1]), [px, py] = S.proj.toXY(...p);
    const s = (px - lx) * ux + (py - ly) * uy, t = (px - lx) * -uy + (py - ly) * ux;
    return Math.abs(s) >= Math.abs(t) ? S.proj.toLL(lx + ux * s, ly + uy * s) : S.proj.toLL(lx - uy * t, ly + ux * t);
  }
  /** 完了・足す・引くの前に：最後の点から最初の点への辺が斜めなら、角を1つ足して直角に閉じる */
  function closeOrth(dm, pts) {
    if (!dm.orth || pts.length < 3) return pts;
    const th = orthAxis(dm); if (th == null) return pts;
    const ux = Math.cos(th), uy = Math.sin(th), loc = (q) => { const [x, y] = S.proj.toXY(...q); return [x * ux + y * uy, -x * uy + y * ux]; };
    const F = loc(pts[0]), L = loc(pts[pts.length - 1]), P = loc(pts[pts.length - 2]);
    const dS = F[0] - L[0], dT = F[1] - L[1];
    if (Math.abs(dS) < 0.01 || Math.abs(dT) < 0.01) return pts;
    // 角の候補は2つ（先に縦へ行くか、横へ行くか）。辺が交差せず、面積が大きいほうを使い、一直線に並んだ点はまとめる
    const toLL = (c) => S.proj.toLL(c[0] * ux - c[1] * uy, c[0] * uy + c[1] * ux);
    let best = null;
    for (const c of [[L[0], F[1]], [F[0], L[1]]]) {
      const ring = cleanCollinear([...pts, toLL(c)]);
      const xy = ring.map((q) => S.proj.toXY(...q));
      if (xy.length < 3 || selfCross(xy)) continue;
      let ar = 0; for (let i = 0; i < xy.length; i++) { const a = xy[i], b = xy[(i + 1) % xy.length]; ar += a[0] * b[1] - b[0] * a[1]; }
      if (!best || Math.abs(ar) > best.ar) best = { ring, ar: Math.abs(ar) };
    }
    return best ? best.ring : pts;
  }
  /** 一直線に並んだ点（間の点）を取り除く */
  function cleanCollinear(pts) {
    const out = pts.slice();
    for (let k = 0; k < 2; k++) for (let i = out.length - 1; i >= 0 && out.length > 3; i--) {
      const a = S.proj.toXY(...out[(i - 1 + out.length) % out.length]), b = S.proj.toXY(...out[i]), c = S.proj.toXY(...out[(i + 1) % out.length]);
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cross) < 0.005 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) out.splice(i, 1);
    }
    return out;
  }
  /** 外周の辺どうしが交差・重なっていないか（隣どうしの辺は除く） */
  function selfCross(xy) {
    const n = xy.length, seg = (i) => [xy[i], xy[(i + 1) % n]];
    const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const onSeg = (a, b, c) => Math.min(a[0], b[0]) - 1e-6 <= c[0] && c[0] <= Math.max(a[0], b[0]) + 1e-6 && Math.min(a[1], b[1]) - 1e-6 <= c[1] && c[1] <= Math.max(a[1], b[1]) + 1e-6;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b] = seg(i), [c, d] = seg(j);
      const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b), e = 1e-6;
      if (((o1 > e && o2 < -e) || (o1 < -e && o2 > e)) && ((o3 > e && o4 < -e) || (o3 < -e && o4 > e))) return true;
      if ((Math.abs(o1) <= e && onSeg(a, b, c)) || (Math.abs(o2) <= e && onSeg(a, b, d)) || (Math.abs(o3) <= e && onSeg(c, d, a)) || (Math.abs(o4) <= e && onSeg(c, d, b))) return true;
    }
    return false;
  }
  /** 屋根の線の2点目：1点目から、建物の最上階の外周の辺のうち向きが一番近い辺と平行な線の上に置く */
  function roofParallel(dm, p) {
    if (dm.pts.length !== 1) return p;
    const b = S.byId.get(dm.bid); if (!b) return p;
    const ring = b.levelParts?.length ? [...b.levelParts].sort((x, y) => x.base - y.base).at(-1).xy : b.xy;
    const a = S.proj.toXY(...dm.pts[0]), q = S.proj.toXY(...p), vx = q[0] - a[0], vy = q[1] - a[1], vl = Math.hypot(vx, vy); if (vl < 0.05) return p;
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const s0 = ring[i], s1 = ring[(i + 1) % ring.length], ex = s1[0] - s0[0], ey = s1[1] - s0[1], L = Math.hypot(ex, ey); if (L < 0.5) continue;
      const c = Math.abs((vx * ex + vy * ey) / (vl * L)); // 向きの近さ（平行で1）
      if (!best || c > best.c + 1e-9 || (Math.abs(c - best.c) < 1e-9 && L > best.L)) best = { c, ux: ex / L, uy: ey / L, L };
    }
    if (!best) return p;
    const t = vx * best.ux + vy * best.uy;
    return S.proj.toLL(a[0] + best.ux * t, a[1] + best.uy * t);
  }
  function onMapClick(e) {
    if (roadPick) { roadPick.click([e.lngLat.lng, e.lngLat.lat]); return true; } // 間取り図の向きを合わせる道路の線
    if (lrPick && !S.drawMode) { lrPickAt(e); return true; } // 下屋・パラペットを付ける屋上を地図で選ぶ
    if (!S.drawMode) return false;
    if (skipClick) return true; // 長方形を引っぱり終えた直後のクリックは無視
    if (S.drawMode.preview) return true; // 確認中は点を置かない
    const dm = S.drawMode;
    let p = snapPoint(dm, e, [e.lngLat.lng, e.lngLat.lat]);
    const oe = e.originalEvent, snapped = oe?.ctrlKey || oe?.metaKey;
    if (plainClick(oe) && dm.kind !== 'roofline') p = gridSnap(dm, p); // 方眼・外周の辺に合わせる
    if (orthKind(dm) && !wantsFree(oe) && !snapped) { p = orthPoint(dm, p); dm.orth = true; } // 原則は直角
    if (dm.kind === 'pline' && dm.selMode) { // 「線を選ぶ」：押した所にいちばん近い、この階の間仕切りを選ぶ（画面の上で14px以内）
      const b = S.byId.get(dm.bid), pt = e.point; let best = null, bd = 14;
      (b?.userItem?.parts || []).forEach((v, i) => { if (!okPart(v) || v.fl !== dm.li) return; const A = map.project(v.a), B = map.project(v.b), ex = B.x - A.x, ey = B.y - A.y, t = Math.max(0, Math.min(1, ((pt.x - A.x) * ex + (pt.y - A.y) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(A.x + ex * t - pt.x, A.y + ey * t - pt.y); if (d < bd) { bd = d; best = i; } });
      selectPart(b, best); if (best == null) toast('近くに間仕切りがありません。赤い線の上を押してください');
      return true;
    }
    if (dm.kind === 'pline' && dm.door) { // 室内ドア：2点（ドアの幅）置くたびに1つ足して、続けて次のドアを描く（終わるのは「完了」「取消」だけ）
      dm.pts.push(p);
      if (dm.pts.length === 2) { const L = segLen(dm.pts[0], dm.pts[1]); if (!(L >= MDOOR_MIN && L <= MDOOR_MAX)) { dm.pts.pop(); toast(`ドアの幅は${MDOOR_MIN}〜${MDOOR_MAX}mで描いてください（いま${L.toFixed(2)}m）`); } else addDoorLine(dm); }
      updateDraft(); return true;
    }
    if (dm.kind === 'pline') { // 間仕切り：2点置くたびに1本足して、続けて次の線を描く
      dm.pts.push(p);
      if (dm.pts.length === 2) { if (segLen(dm.pts[0], dm.pts[1]) < 0.2) { dm.pts.pop(); toast('短すぎます。壁の端から端まで描いてください'); } else addPartLine(dm); }
      updateDraft(); return true;
    }
    if (dm.kind === 'roofline') { // 屋根の線は2点で決まる
      if (dm.pts.length === 2) dm.pts.pop(); // 2点そろった後のクリックは、2点目を置き直す
      if (!wantsFree(oe)) p = roofParallel(dm, p); // 2点目は軒の辺と平行に
      dm.pts.push(p); updateDraft();
      if (dm.pts.length === 2) toast('2点目を置きました。よければ「完了」で屋根に反映します（やり直すときは「1点戻す」）');
      return true;
    }
    if (S.drawRect) {
      if (dm.pts.length >= 4) return true; // 長方形はできあがっている（直すときは「1点戻す」）
      if (dm.pts.length === 2) {
        const r = rectFrom3(dm.pts[0], dm.pts[1], p);
        if (!r) { toast('辺から少し離れた位置をクリックしてください'); return true; }
        dm.pts = r.pts;
      } else dm.pts.push(p);
    } else {
      dm.pts.push(p);
      // 基準の向きがないときは、最初の辺の向きを基準にする
      if (dm.pts.length === 2 && dm.axis == null && orthAxis(dm) == null) { const [ax, ay] = S.proj.toXY(...dm.pts[0]), [bx, by] = S.proj.toXY(...dm.pts[1]); dm.axis = Math.atan2(by - ay, bx - ax); dm.axisFromEdge = true; }
    }
    updateDraft();
    return true;
  }

  /** 建物の場所の高度地区（計画建物・手動追加の建物は、取り壊す建物か近くの建物のデータから） */
  function kodoOf(b) {
    if (b.r.k != null) return b.r.k;
    for (const id of b.demolished || []) { const o = (S.baseList || []).find((x) => x.id === id); if (o?.r.k != null) return o.r.k; }
    let best = null, bd = 40;
    for (const o of S.baseList || []) { if (o.r.k == null) continue; const d = Math.hypot(o.cx - b.cx, o.cy - b.cy); if (d < bd) { bd = d; best = o; } }
    return best ? best.r.k : null;
  }
  // 選択中の建物の追加情報・ツール
  function renderBuildingExtra(b) {
    // 途中で止まっても、窓・バルコニー・日影の原因の欄は必ず作り直す（止まると窓の編集や冷暖房負荷が出なくなるため）
    try { renderBuildingExtra0(b); } catch (e) { console.error(e); toast(`建物の欄の表示でエラー：${e.message}`); }
    finally { for (const f of [renderWindows, renderAttach, renderCauses, renderNbr]) { try { f(); } catch (e) { console.error(e); } } }
  }
  function renderBuildingExtra0(b) {
    $('shapeTools').hidden = false;
    $('planTools').hidden = !b.userItem;
    $('bldgShape').hidden = !pcCan(b); $('bldgShape').textContent = b.usePc ? '点群の屋根をやめて箱の形にする' : '点群で測った屋根の形にする';
    $('bldgDelete').hidden = $('bldgHRow').hidden = !!b.userItem; // 計画建物などの高さは「階ごとの形」か、上の「高さ（m）」で変える
    $('planRemove').textContent = b.kind === 'extra' ? 'この建物を削除' : '計画建物を削除';
    $('planApply').textContent = b.kind === 'extra' ? 'この建物を更新' : '計画建物を更新';
    if (b.userItem) {
      const a = b.userItem;
      $('planName2').value = a.name;
      $('planH2').value = a.H; $('planH2').disabled = !!a.levels; // 階ごとの建物の高さは「階ごとの形」で変える
      // 長方形で置いた建物はその寸法、描いた建物は外形を囲む最小の長方形の寸法
      const mr = a.rect || minRect(b.xy);
      $('planW2').value = mr.w; $('planD2').value = mr.d; $('planRot2').value = mr.rot;
      $('planRectEdit').hidden = !!a.levels; // 階ごとの建物は「階ごとの形」で直す
      $('planAnchorRow').hidden = !!a.rect; $('planRectHint').hidden = !!a.rect || !!a.levels;
    }
    if (!b.userItem) {
      const r = minRect(b.xy); b.rb = r;
      $('rbW').value = r.w; $('rbD').value = r.d; $('rbRot').value = r.rot; $('rbH').value = b.H.toFixed(1);
    }
    $('rebuildBox').hidden = !!b.userItem;
    // 計画建物：計画地の既存建物の取り壊し
    $('planDemoRow').hidden = b.kind !== 'plan'; $('planDemoInfo').hidden = b.kind !== 'plan';
    if (b.kind === 'plan') {
      $('planDemolish').checked = b.userItem.demolish !== false;
      const names = (b.demolished || []).map((id) => S.byId.get(id)).filter(Boolean).map((x) => C.describe(x));
      $('planDemoInfo').textContent = b.userItem.demolish === false ? '既存建物は残したまま計算しています。' : names.length ? `取り壊す既存建物：${names.length}棟（${names.slice(0, 4).join('、')}${names.length > 4 ? ' ほか' : ''}）` : '計画地に重なる既存建物はありません。';
    }
    // 一部の高さの変更
    const nCut = cutsOf(b).length;
    $('partUndo').hidden = !nCut;
    $('partInfo').textContent = nCut ? `高さを変えた部分：${nCut}か所（最も高い部分 ${(b.top - b.base).toFixed(1)}m）` : '';
    // 高度地区の斜線（建物データの種別を初期値にする）
    const sl = [1, 2, 3].includes(b.slope?.kind) ? b.slope : null; // 屋根の形だけのときは斜線なし
    const dk = kodoOf(b);
    renderRoof(b);
    $('slopeKind').value = String(sl?.kind ?? ([1, 2, 3].includes(dk) ? dk : 2));
    $('slopeNorth').value = sl ? sl.north : 0.5;
    // 北を向いた壁ごとに「道路に面する（斜線なし）」のチェック
    const rb = $('slopeRoadBox'); rb.replaceChildren();
    const nws = b.xy?.length >= 3 ? northWalls(b.xy) : [];
    if (nws.length) {
      rb.append(el('div', 'sub-h', '道路に面する北向きの壁（その壁からは斜線をかけない）'));
      const DIRN = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
      for (const w of nws) {
        const lab = el('label', 'check'), cb = el('input'); cb.type = 'checkbox'; cb.dataset.az = String(Math.round(w.az));
        cb.checked = sl?.road === true || (sl?.roadAz || []).some((r) => azDiff(r, w.az) < 12);
        lab.append(cb, ` ${DIRN[Math.round(w.az / 45) % 8]}向きの壁（${Math.round(w.az)}°・長さ${w.len.toFixed(1)}m）は道路に面する`);
        rb.append(lab);
      }
    }
    $('slopeAbs').value = sl?.abs ? String(sl.abs) : '';
    $('slopeClear').hidden = !sl;
    const DIR8 = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
    const wallTxt = (b.slopeWalls || []).map((w) => `${DIR8[Math.round(w.az / 45) % 8]}向きの壁（真北から${w.deg.toFixed(0)}°）軒の高さ ${w.eave.toFixed(2)}m`).join('、');
    $('slopeNote').textContent = sl ? `反映中：${wallTxt || (b.slopeCut ? '上の階の一部を斜線で切っています' : '斜線は効いていません')}。最も高い部分 ${(b.top - b.base).toFixed(1)}m（入力した高さ ${b.H.toFixed(1)}m）` : ([1, 2, 3].includes(dk) ? `この場所は建物データでは第${dk}種高度地区です。` : dk === 4 ? 'この場所は建物データでは斜線のない高度地区（最高限度・最低限度の指定のみ）です。' : '');
    if (sl && b.levelParts && b.slopeCut) { // 斜線で切った部分に残っている窓
      const hit = (S.windows?.[b.id] || []).filter((w) => {
        const g = windowGeom(b, w); if (!g) return false;
        const a = (g.normalAz * Math.PI) / 180, x = g.x - Math.sin(a) * 0.5, y = g.y - Math.cos(a) * 0.5;
        const zt = Math.max(0, ...b.parts.filter((p) => pointInRing(x, y, p.xy)).map((p) => p.top - b.base));
        return w.h + winDims(w).h / 2 > zt + 0.35;
      });
      if (hit.length) $('slopeNote').textContent += `。斜線で切った部分にかかる窓が${hit.length}か所あります（${hit.slice(0, 4).map((w) => w.name).join('、')}${hit.length > 4 ? ' ほか' : ''}）。境界線までの距離や道路に面する壁の設定を確かめ、合っていれば窓の高さを下げるか削除してください`;
    }
    $('editTarget').textContent = b.kind === 'plan' ? `計画建物（検討プラン「${S.scenario?.name}」）` : b.kind === 'extra' ? (b.userItem.ex ? `地図にない既存建物（検討プラン「${S.scenario?.name}」だけ）` : '地図にない既存建物（現況に追加、すべての検討プランに反映）') : S.scenario ? `検討プラン「${S.scenario.name}」だけに保存（ほかの検討プランには反映しません）` : '現況のデータ修正（すべての検討プランに反映されます）';
    renderLevels(b);
    renderGarages(b);
    renderAnnex(b);
  }
  // ---------- 下屋・パラペット（建物の低い部分の上に、範囲を描いて載せる） ----------
  const lrList = (b) => (S.attach?.[b.id] || []).filter((x) => x.kind === 'lroof');
  const DIR_OPTS = () => DIRS.map(([n, az]) => [String(az), n]);
  function lrSync() { const sh = $('lrType').value === 'shed' || $('lrType').value === 'canopy'; if ($('lrType').value === 'follow') { for (const id of ['lrDir', 'lrPitch', 'lrOfs', 'lrH']) $(id).closest('label').hidden = true; return; } for (const id of ['lrDir', 'lrPitch', 'lrOfs']) $(id).closest('label').hidden = !sh; $('lrH').closest('label').hidden = sh; }
  $('lrType').addEventListener('change', lrSync);
  const LR_NAME = { shed: '下屋', parapet: 'パラペット', canopy: '屋根だけ', follow: '母屋の屋根を延ばした部分' };
  let lrHit = null; // 3Dでダブルクリックした下屋・屋根のid（一覧の行を青く囲む）
  let lrPick = false, lrSel = null; // 地図で部分を選ぶ待ち・選んだ部分（"階:中心"）
  const pieceKey = (pc) => `${pc.lv}:${pc.c[0].toFixed(2)},${pc.c[1].toFixed(2)}`;
  function renderAnnex(b) {
    const box = $('annexBox');
    box.hidden = !b || b.kind === 'attach' || !b.xy?.length;
    if (box.hidden) return;
    lrSync();
    const ul = $('annexList'); ul.replaceChildren();
    const num = (v, min, max, step) => { const x = el('input'); x.type = 'number'; x.min = String(min); x.max = String(max); x.step = String(step); x.value = String(v); x.className = 'heat-eta'; return x; };
    const lab = (t, ...c) => { const l = el('label', 'inline', t); l.append(...c); return l; };
    const save = () => { saveAtt(); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); };
    const g0 = b.base;
    const list = lrList(b);
    /** 下屋の設定欄（水上の向き・勾配・軒）、パラペットの高さ欄 */
    const controls = (a, row) => {
      if (a.type !== 'parapet') {
        const dir = el('select'); // 水上の向き（保存は水下の向き a.dir）
        for (const [v, t] of DIR_OPTS()) { const o = el('option', null, `${t}側が水上（${DIRS.find((d) => d[1] === (Number(v) + 180) % 360)[0]}へ下がる）`); o.value = String((Number(v) + 180) % 360); dir.append(o); }
        dir.value = String(a.dir ?? 180);
        const sun = num(a.sun ?? 3, 0.5, 20, 0.1), ofs = num(a.ofs ?? 0, 0, 3, 0.01);
        dir.addEventListener('change', () => { a.dir = Number(dir.value); save(); });
        sun.addEventListener('change', () => { const v = Number(sun.value); if (v >= 0.5 && v <= 20) { a.sun = v; save(); } else toast('勾配は0.5〜20寸で入力してください'); });
        ofs.addEventListener('change', () => { const v = Number(ofs.value); if (v >= 0 && v <= 3) { a.ofs = v; save(); } else toast('軒の高さは屋上から0〜3mで入力してください'); });
        row.append(lab('', dir), lab(' 勾配', sun, '寸'), lab(' 軒（屋上から）', ofs, 'm'));
      } else {
        const h = num(a.h ?? 0.6, 0.1, 3, 0.05);
        h.addEventListener('change', () => { const v = Number(h.value); if (v >= 0.1 && v <= 3) { a.h = v; save(); } else toast('パラペットの高さは0.1〜3mで入力してください'); });
        row.append(lab('高さ', h, 'm'));
      }
    };
    const info = (a) => {
      const nb = S.byId.get(`${b.id}#${a.id}#0`);
      if (a.follow && nb?.lroof) { const L = nb.lroof; return `母屋の屋根を延ばす（下は開いたまま）・軒 ${(L.eave - g0).toFixed(2)}m・いちばん高い所 ${(L.hi - g0).toFixed(2)}m（地面から）`; }
      if (a.type !== 'parapet' && nb?.lroof) { const L = nb.lroof; return `${a.open ? '屋根だけ（下は開いたまま）・' : ''}軒 ${(L.eave - g0).toFixed(2)}m・水上 ${(L.hi - g0).toFixed(2)}m（地面から）・水上から軒まで ${L.D.toFixed(2)}m・勾配 ${sunTxt((a.sun || 3) / 10)}`; }
      return nb ? `屋上の高さ（地面から）${(nb.base - g0).toFixed(2)}m` : '';
    };
    // 屋根のない部分（階ごとの形から自動）：部分ごとに「平らな屋上のまま／下屋／パラペット」を選ぶ
    const pcs = []; // 屋上の自動の一覧はやめた（外周のわずかなずれで細い部分が出るため）。壁に付ける下屋・パラペットは「バルコニー・庇・袖壁・下屋・パラペット」で付ける
    const used = new Set();
    pcs.forEach((pc) => {
      const [lng, lat] = S.proj.toLL(pc.c[0], pc.c[1]);
      const a = list.find((x) => x.auto && x.auto.lv === pc.lv && !used.has(x) && pointInRing(...S.proj.toXY(x.auto.c[0], x.auto.c[1]), pc.xy));
      if (a) used.add(a);
      const key = pieceKey(pc);
      const li = el('li', lrSel === key ? 'sel' : null); li.dataset.piece = key;
      li.append(el('b', null, `${pc.lv + 1}階の屋上・${dirName(pc.pos)}側`), el('span', 'lv-info', ` 約${pc.area.toFixed(1)}㎡・地面から${(pc.top - g0).toFixed(2)}m`));
      const row = el('div', 'row wrap heat-row');
      const kind = el('select');
      for (const [v, t] of [['', '平らな屋上のまま'], ['shed', '下屋'], ['parapet', 'パラペット']]) { const o = el('option', null, t); o.value = v; kind.append(o); }
      kind.value = a ? (a.type === 'parapet' ? 'parapet' : 'shed') : '';
      kind.addEventListener('change', () => {
        const lst = (S.attach[b.id] ||= []);
        const rest = lst.filter((x) => x !== a);
        if (kind.value) rest.push(kind.value === 'shed'
          ? { id: a?.id || uid('lr'), kind: 'lroof', type: 'shed', auto: { lv: pc.lv, c: [lng, lat] }, ring: pc.xy.map(([x, y]) => S.proj.toLL(x, y)), dir: pc.dir, sun: Number($('lrPitch').value) || 3, ofs: 0, w: 0, d: 0, z: 0, zfix: 1 }
          : { id: a?.id || uid('lr'), kind: 'lroof', type: 'parapet', auto: { lv: pc.lv, c: [lng, lat] }, ring: pc.xy.map(([x, y]) => S.proj.toLL(x, y)), h: Number($('lrH').value) || 0.6, w: 0, d: 0, z: 0, zfix: 1 });
        S.attach[b.id] = rest; if (!rest.length) delete S.attach[b.id];
        lrSel = key; save();
      });
      row.append(kind);
      if (a) controls(a, row);
      li.append(row);
      if (a) { const t = info(a); if (t) li.append(el('div', 'heat-sub', t)); }
      ul.append(li);
    });
    // 範囲を描いて付けたもの（階ごとでない建物など）
    let n = 0;
    for (const a of list.filter((x) => !x.auto || !used.has(x))) {
      if (a.auto) continue; // 部分がなくなった自動の分は出さない（階の形を直すと戻ることがある）
      const li = el('li', S.sel3d?.aid === a.id || lrHit === a.id ? 'sel' : null); li.dataset.aid = a.id;
      li.append(el('b', null, `${LR_NAME[a.follow ? 'follow' : a.type] || '下屋'}（範囲を描いたもの${++n}）`));
      const row = el('div', 'row wrap heat-row');
      if (!a.follow) controls(a, row); else row.append(...followCtl(a, save)); // 延ばした屋根は、向き・勾配・高さとも母屋に合わせる。形と厚さだけ選ぶ
      const redraw = el('button', 'mini', '範囲を描き直す'); redraw.type = 'button';
      redraw.addEventListener('click', () => lrDraw(b, a));
      const del = el('button', 'mini', '削除'); del.type = 'button';
      del.addEventListener('click', () => lrDelete(b, a));
      row.append(' ', redraw, ' ', del);
      li.append(row);
      const t = info(a) || (a.follow ? '屋根が出ていません。範囲が今の屋根の外にかかっていないか、母屋の屋根が低すぎます。「範囲を描き直す」で、屋根のない所を囲んでください' : ''); if (t) li.append(el('div', S.byId.get(`${b.id}#${a.id}#0`) ? 'heat-sub' : 'door-over', t));
      ul.append(li);
    }
    if (!ul.children.length) ul.append(el('li', 'hint', 'この建物にはまだありません'));
    $('lrPick').hidden = !pcs.length;
    if (lrSel) requestAnimationFrame(() => ul.querySelector('li.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  $('lrPick').addEventListener('click', () => { lrPick = true; toast('下屋・パラペットを付ける屋上（上の階が乗っていない部分）を地図でタップしてください'); });
  /** 地図で屋上の部分を選ぶ（選んでいる建物の、上の階が乗っていない部分） */
  function lrPickAt(e) {
    lrPick = false;
    const b = S.selected; if (!b) return;
    const [x, y] = S.proj.toXY(e.lngLat.lng, e.lngLat.lat);
    const pcs = exposedPieces(b);
    const pc = pcs.find((q) => pointInRing(x, y, q.xy)) || pcs.slice().sort((p, q) => Math.hypot(p.c[0] - x, p.c[1] - y) - Math.hypot(q.c[0] - x, q.c[1] - y)).find((q) => Math.hypot(q.c[0] - x, q.c[1] - y) < 4);
    if (!pc) { toast('上の階が乗っていない屋上が見つかりませんでした（もう一度「地図で選ぶ」を押してタップしてください）'); return; }
    lrSel = pieceKey(pc); renderAnnex(b);
    const li = $('annexList').querySelector('li.sel'); li?.querySelector('select')?.focus();
    toast(`${pc.lv + 1}階の屋上・${dirName(pc.pos)}側を選びました。下屋かパラペットを選んでください`);
  }
  /** 範囲を描く（a があればその範囲を描き直す）。建物の各階・部分の角に合わせられるように、その外周を参考にする */
  /** 範囲を描いて付けた屋根・パラペットを消す */
  function lrDelete(b, a) {
    S.attach[b.id] = (S.attach[b.id] || []).filter((x) => x.id !== a.id); if (!S.attach[b.id].length) delete S.attach[b.id];
    lrHit = null; C.setSel3d?.(null); saveAtt(); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); toast(`${LR_NAME[a.type] || '下屋'}を削除しました（「1つ戻す」で戻せます）`);
  }
  /** 延ばした屋根の形（板状・三角）と厚さの欄。done：変えたあとの処理 */
  function followCtl(a, done) {
    const sel = el('select'), t = el('input'), l1 = el('label', 'inline', '形 '), l2 = el('label', 'inline', ' 厚さ ');
    for (const [v, n] of [['', '板状（勾配に沿う）'], ['1', '三角（下が水平）']]) { const o = el('option', null, n); o.value = v; sel.append(o); }
    sel.value = a.tri ? '1' : ''; sel.setAttribute('aria-label', '延ばした屋根の形'); sel.addEventListener('change', () => { if (sel.value) a.tri = 1; else delete a.tri; done(); });
    t.type = 'number'; t.min = '5'; t.max = '100'; t.step = '1'; t.value = String(Math.round(roofT(a) * 100)); t.className = 'heat-eta'; t.title = a.tri ? 'いちばん低い軒の所の厚さ（cm）' : '屋根の板の厚さ（cm）'; t.setAttribute('aria-label', '延ばした屋根の厚さ（cm）');
    t.addEventListener('change', () => { const v = Number(t.value); if (t.value === '' || !(v >= 5 && v <= 100)) { toast('厚さは5〜100cmで入力してください'); t.value = String(Math.round(roofT(a) * 100)); return; } a.th = v / 100; done(); });
    l1.append(sel); l2.append(t, 'cm'); return [l1, l2];
  }
  /** 3Dでダブルクリックした下屋・延ばした屋根・パラペット：画面の下に「範囲を描き直す」「削除」を出す。ほかを選んだら消す */
  function roofBar(o) {
    $('roofBar')?.remove(); if (!o) { lrHit = null; return; }
    if (S.attach?.[o.host]?.find((x) => x.id === o.aid)?.kind === 'wing') { wingBar(o); return; }
    const find = () => { const b = S.byId.get(o.host), a = S.attach?.[o.host]?.find((x) => x.id === o.aid); return b && a?.kind === 'lroof' ? { b, a } : null; }, h = find();
    if (S.viewOnly || !h) return;
    const bar = el('div', 'look-chip roof-bar'); bar.id = 'roofBar';
    const bt = (t, f, cls) => { const x = el('button', cls || null, t); x.type = 'button'; x.addEventListener('click', () => { const c = find(); C.setSel3d?.(null); if (c) f(c); }); return x; };
    bar.append(el('span', null, `選んだ屋根：${LR_NAME[h.a.follow ? 'follow' : h.a.type] || '下屋'}`)); if (h.a.follow) bar.append(...followCtl(h.a, () => { saveAtt(); C.applyHeights(); C.refreshAll(); C.selectBuilding(o.host); roofBar(o); })); if (!h.a.auto) bar.append(bt('範囲を描き直す', ({ b, a }) => lrDraw(b, a))); bar.append(bt('削除', ({ b, a }) => lrDelete(b, a), 'danger'), bt('閉じる', () => {}));
    document.getElementById('mapWrap').append(bar);
  }
  /** 3Dでダブルクリックした袖壁：画面の下の操作欄で、3Dを見ながら位置・出幅・高さを直す */
  function wingBar(o) {
    $('roofBar')?.remove(); if (S.viewOnly) return;
    const find = () => { const b = S.byId.get(o.host), a = S.attach?.[o.host]?.find((x) => x.id === o.aid); return b && a?.kind === 'wing' ? { b, a } : null; }, h = find(); if (!h) return;
    const { b, a } = h, k = attFloor(a, b) - 1, r2 = (v) => Math.round(v * 100) / 100, bar = el('div', 'look-chip roof-bar'); bar.id = 'roofBar';
    const set = (p) => { const c = find(); if (!c) return; Object.assign(c.a, p); peWingSaved(c.b); wingBar(o); };
    const bt = (t, f, cls) => { const x = el('button', cls || null, t); x.type = 'button'; x.addEventListener('click', f); return x; };
    const num = (tl, v, lo, hi, f) => { const i = el('input'), l = el('label', 'inline'); i.type = 'number'; i.min = String(lo); i.max = String(hi); i.step = '0.05'; i.value = String(r2(v)); i.setAttribute('aria-label', `袖壁の${tl}（m）`); i.addEventListener('change', () => { const n = Number(i.value); if (i.value === '' || !(n >= lo && n <= hi)) { i.value = String(r2(v)); toast(`${lo}〜${hi}mで入力してください`); return; } f(n); }); l.append(el('span', null, tl), i, el('span', null, 'm')); return l; };
    // 壁に沿って動かす（pos は外から見て左端0〜右端100、袖壁の厚さの真ん中の位置）
    const slide = (d) => { const c = find(); if (!c) return; const ring = ringAt(c.b, c.a.z), e = attachEdge(c.b, c.a), p = ring[e], q = ring[(e + 1) % ring.length], L = p && q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0; if (!(L > 0.3)) return; const lo = (c.a.w / 2 / L) * 100, now = Math.max(lo, Math.min(100 - lo, c.a.pos ?? 50)), nx = Math.max(lo, Math.min(100 - lo, now + (d / L) * 100)); if (Math.abs(nx - now) < 1e-6) { toast('壁の端です'); return; } set({ pos: Math.round(nx * 100) / 100 }); };
    bar.append(el('span', null, `袖壁（${dirName(a.az)}の壁）`), bt('◀ 左へ', () => slide(-0.1)), bt('右へ ▶', () => slide(0.1)),
      num('出幅', a.d, 0.1, 5, (n) => set({ d: n })), num('高さ', a.h, 0.3, 10, (n) => set({ h: n })), num('下端（地面から）', a.z, k ? r2(flAt(b, k) - 0.25) : 0, r2(flAt(b, k + 1) - 0.4), (n) => set({ z: n })));
    if (b.kind === 'plan') bar.append(bt('平面図で直す', () => { C.setSel3d?.(null); planWing(o.host, o.aid); }));
    bar.append(bt('削除', () => { const c = find(); C.setSel3d?.(null); if (!c) return; S.attach[o.host] = S.attach[o.host].filter((x) => x.id !== o.aid); peWingSaved(c.b); toast('袖壁を消しました（「1つ戻す」で戻せます）'); }, 'danger'), bt('閉じる', () => C.setSel3d?.(null)));
    document.getElementById('mapWrap').append(bar);
  }
  /** 袖壁を「3 間取り」の平面図で開く */
  function planWing(hostId, aid) {
    const a = S.attach?.[hostId]?.find((x) => x.id === aid), hb = S.byId.get(hostId); if (!a || !hb) return;
    const k = attFloor(a, hb) - 1; C.selectBuilding(hostId); C.reveal($('wallBox')); const nb = S.byId.get(hostId) || hb, ps = $('partFloor'); if ([...ps.options].some((o) => o.value === String(k))) ps.value = String(k);
    openPlanEd(nb, k, 'sel'); if (PE) { PE.sel = { g: aid }; drawPlanEd(); }
  }
  function lrDraw(b, a = null) {
    if (!PCX) pcDiff([[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 0], [1, 1]]); // 図形の部品を先に読み込んでおく（今の屋根に重なる分を除くため）
    const rings = (b.levelParts || [{ xy: b.xy }]).map((p) => p.xy.map(([x, y]) => S.proj.toLL(x, y)));
    for (const c of (b.userItem ? b.userItem.cuts : b.cuts) || []) rings.push(c.ring);
    for (const rp of b.roofPieces || []) if (rp.xy?.length >= 3) rings.push(rp.xy.map(([x, y]) => S.proj.toLL(x, y))); // 今の屋根の外周（Ctrl＋クリックで合わせる）
    startDraw('lroof', b.id, null, { ref: rings, aid: a?.id || null });
  }
  $('lrDraw').addEventListener('click', () => {
    const b = S.selected; if (!b || b.kind === 'attach') return;
    const sun = Number($('lrPitch').value), ofs = Number($('lrOfs').value), h = Number($('lrH').value);
    const ty = $('lrType').value;
    if (ty === 'follow' && !topRoof(b)) { toast('この建物には、延ばせる勾配屋根がありません（屋根の形を先に設定してください）'); return; }
    if ((ty === 'shed' || ty === 'canopy') && !(sun >= 0.5 && sun <= 20)) { toast('勾配は0.5〜20寸で入力してください'); return; }
    if (ty === 'shed' && !(ofs >= 0 && ofs <= 3)) { toast('軒の高さは屋上から0〜3mで入力してください'); return; }
    if (ty === 'canopy' && !(ofs >= 1.8 && ofs <= 3)) { toast('屋根だけのときは、軒の高さを屋上（バルコニーの床）から1.8〜3mで入力してください（例：2.2）'); return; }
    if ($('lrType').value === 'parapet' && !(h >= 0.1 && h <= 3)) { toast('パラペットの高さは0.1〜3mで入力してください'); return; }
    lrDraw(b);
  });
  /** 描き終えた範囲を、下屋・パラペットにする（描き直しなら範囲だけ入れ替える） */
  function lrFinish(dm, ring) {
    const b = S.byId.get(dm.bid); if (!b) return;
    const list = (S.attach[b.id] ||= []);
    const old = dm.aid ? list.find((x) => x.id === dm.aid) : null;
    if (old) old.ring = ring;
    else {
      const ty = $('lrType').value, shed = ty === 'shed' || ty === 'canopy' || ty === 'follow';
      if (ty === 'follow') list.push({ id: uid('lr'), kind: 'lroof', type: 'shed', ring, follow: 1, open: 1, sun: 3, ofs: 0, dir: 180, w: 0, d: 0, z: 0, zfix: 1 }); // follow：母屋の屋根の面を延ばす
      else list.push(shed ? { id: uid('lr'), kind: 'lroof', type: 'shed', ring, dir: (Number($('lrDir').value) + 180) % 360, // 入力は水上の向き、保存は水下の向き
        sun: Number($('lrPitch').value), ofs: Number($('lrOfs').value), w: 0, d: 0, z: 0, zfix: 1, ...(ty === 'canopy' ? { open: 1 } : {}) } // open：屋根だけ（下は開いたまま）
        : { id: uid('lr'), kind: 'lroof', type: 'parapet', ring, h: Number($('lrH').value), w: 0, d: 0, z: 0, zfix: 1 });
    }
    saveAtt(); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id);
    const it = old || list[list.length - 1]; if (it.follow && !S.byId.get(`${b.id}#${it.id}#0`)) { toast('描いた範囲に屋根を延ばせませんでした。今の屋根のない所（バルコニーの上など）を囲んでください'); return; }
    toast(old ? '範囲を描き直しました' : $('lrType').value === 'shed' ? '下屋を載せました' : $('lrType').value === 'canopy' ? '屋根を掛けました（下は開いたまま）' : $('lrType').value === 'follow' ? '母屋の屋根を延ばしました（下は開いたまま）' : 'パラペットを付けました');
  }
  // ---------- 一部の高さを変える（ポーチ・下屋など） ----------
  /** 既存建物の今の「一部の高さ」（検討プラン中はそのプランの値） */
  function cutsOf(b) {
    if (b.userItem) return b.userItem.cuts || [];
    const ch = S.scenario?.changes?.[b.id];
    if (ch && 'cuts' in ch) return ch.cuts || [];
    if (ch?.ring) return [];
    return S.edits[b.id]?.cuts || [];
  }
  /** 一部の高さの保存先：検討プラン中はそのプランだけ、現況なら現況のデータ修正（全検討プランに反映） */
  function setCutsOf(b, cuts) {
    const shape = b.usePc && cuts.length ? 'pc' : undefined; // 点群の屋根の一部だけを直したときは、残りの部分は点群のまま
    if (S.scenario) { editBuilding(b, { cuts, ...(shape ? { shape } : {}) }); return; }
    C.setCuts(b.id, cuts, shape);
  }
  /** 点群の屋根に切り替える（手直しは外す）／箱の形に戻す。検討プラン中はそのプランだけに保存 */
  const pcCan = (b) => !!b && !b.deleted && !b.userItem && !b.mmodel && b.pc?.length > 0 && !Number.isFinite(S.edits?.[b.id]?.H) && !Number.isFinite(S.scenario?.changes?.[b.id]?.H) && !S.scenario?.changes?.[b.id]?.ring && S.road?.up?.[b.id] == null;
  function setShapeOf(b, shape) {
    if (!S.scenario) { C.setShape(b.id, shape); return; }
    const ed = S.edits?.[b.id] || {}, own = !!(ed.cuts?.length || ed.slope || ed.shape === 'box');
    editBuilding(b, shape === 'pc' ? { shape: own ? 'pc' : null, cuts: ed.cuts?.length ? [] : null, slope: ed.slope ? 0 : null } : { shape: 'box' });
  }
  $('bldgShape').addEventListener('click', () => {
    const b = S.byId.get(S.selected?.id); if (!pcCan(b)) return; const on = !b.usePc; setShapeOf(b, on ? 'pc' : 'box');
    toast(on ? '点群で測った屋根の形にしました（手で直した一部の高さ・屋根は外しました）' : '点群の屋根を使わず、箱の形にしました');
  });
  function addCut(b, cut) {
    if (b.userItem) { (b.userItem.cuts ||= []).push(cut); persist(b); C.applyHeights(); C.refreshAll(); }
    else setCutsOf(b, [...cutsOf(b), cut]);
    toast(`囲んだ部分の高さを ${cut.h}m にしました`);
  }
  $('partDraw').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    const h = Number($('partH').value);
    if (!(h >= 0 && h <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    startDraw('part', b.id, Math.round(h * 10) / 10);
  });
  $('partUndo').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    if (b.userItem) { b.userItem.cuts?.pop(); if (!b.userItem.cuts?.length) delete b.userItem.cuts; persist(b); C.applyHeights(); C.refreshAll(); }
    else setCutsOf(b, cutsOf(b).slice(0, -1));
  });
  $('planDemolish').addEventListener('change', (e) => {
    const b = S.selected; if (b?.kind !== 'plan') return;
    editBuilding(b, { demolish: e.target.checked });
  });
  $('slopeApply').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    const north = Number($('slopeNorth').value);
    if (!(north >= 0 && north <= 50)) { toast('北側の壁から境界線までの距離は0〜50mで入力してください'); return; }
    const abs = Number($('slopeAbs').value) || null;
    const roadAz = [...$('slopeRoadBox').querySelectorAll('input[data-az]')].filter((x) => x.checked).map((x) => Number(x.dataset.az));
    setSlopeOf(b, { kind: Number($('slopeKind').value), north, abs, ...(roadAz.length ? { roadAz } : {}), ...(b.slope?.roof ? { roof: b.slope.roof } : {}) }); // 屋根の形は残す
    const nb = S.byId.get(b.id);
    if (nb) toast(`斜線を反映しました（最も高い部分 ${(nb.top - nb.base).toFixed(1)}m）`);
  });
  $('slopeClear').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    setSlopeOf(b, b.slope?.roof ? { roof: b.slope.roof } : null); // 屋根の形は残す
  });
  // ---------- 屋根の形（切妻・片流れ） ----------
  let roofLine = null; // 地図で指定した線 { bid, p, q }（[経度,緯度]）
  const isSlope = (sl) => [1, 2, 3].includes(sl?.kind);
  const ROOF_NAME = { gable: '切妻', shed: '片流れ', hip: '寄棟', flat: '陸屋根' };
  /** 勾配の表示：k は水平1に対する立ち上がり（4寸＝0.4） */
  const sunTxt = (k) => `${(k * 10).toFixed(1)}寸（${((Math.atan(k) * 180) / Math.PI).toFixed(1)}°）`;
  /** 軒・水上（棟）・勾配のうち2つから残りを出す。mode：'h'＝軒と水上の高さ、'eave'＝軒＋勾配、'ridge'＝水上＋勾配。D：水上から軒までの水平距離 */
  function pitchSolve(mode, eave, ridge, sun, D) {
    const k = sun / 10;
    if (mode === 'eave') return { eave, ridge: Math.round((eave + k * D) * 100) / 100, k };
    if (mode === 'ridge') return { eave: Math.round((ridge - k * D) * 100) / 100, ridge, k };
    return { eave, ridge, k: D > 0 ? (ridge - eave) / D : 0 };
  }
  const roofRing = (b) => (b.levelParts ? b.levelParts[b.levelParts.length - 1].xy : b.xy);
  /** 屋根の線（棟・片流れの高い側の辺）の両端 [経度,緯度]。寄棟は null */
  function roofLineOf(b, type, dir) {
    if (type === 'hip') return { p: null, q: null };
    if (dir === 'map') return roofLine && roofLine.bid === b.id ? { p: roofLine.p, q: roofLine.q } : null;
    return autoRoofLine(b, dir, type);
  }
  /** 棟（水上）から軒までの水平距離：寄棟は短い辺の半分、切妻・片流れは線からいちばん遠い軒まで */
  function roofRun(b, type, line) {
    const ring = roofRing(b);
    if (type === 'hip') return minRect(ring).d / 2;
    if (!line?.p) return 0;
    const p = S.proj.toXY(line.p[0], line.p[1]), q = S.proj.toXY(line.q[0], line.q[1]);
    const ux = q[0] - p[0], uy = q[1] - p[1], L = Math.hypot(ux, uy); if (!(L > 0.1)) return 0;
    const nx = -uy / L, ny = ux / L, n0 = nx * p[0] + ny * p[1];
    const ds = ring.map(([x, y]) => nx * x + ny * y - n0);
    return Math.max(0, ...ds, ...ds.map((d) => -d));
  }
  /** 切妻の線の左側（A）・右側（B）のいちばん遠い軒までの距離と、それぞれの側の方位の名前（地図の上下左右も） */
  const SIDE_HINT = { 北: '上', 北東: '右上', 東: '右', 南東: '右下', 南: '下', 南西: '左下', 西: '左', 北西: '左上' };
  function roofSides(b, line) {
    if (!line?.p) return null;
    const ring = roofRing(b), p = S.proj.toXY(line.p[0], line.p[1]), q = S.proj.toXY(line.q[0], line.q[1]);
    const ux = q[0] - p[0], uy = q[1] - p[1], L = Math.hypot(ux, uy); if (!(L > 0.1)) return null;
    const nx = -uy / L, ny = ux / L, n0 = nx * p[0] + ny * p[1];
    const ds = ring.map(([x, y]) => nx * x + ny * y - n0);
    const azA = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360, nmA = dirName(azA), nmB = dirName((azA + 180) % 360);
    return { dPos: Math.max(0, ...ds), dNeg: Math.max(0, ...ds.map((d) => -d)), nameA: `線の${nmA}側（${SIDE_HINT[nmA]}）`, nameB: `線の${nmB}側（${SIDE_HINT[nmB]}）` };
  }
  /** 屋根の入力欄：入力のしかたに合わせて、計算で出す欄を入力できないようにし、出した値と勾配を表示する */
  function roofCalc() {
    const b = S.selected, type = $('roofType').value, mode = $('roofMode').value;
    const flat = type === 'flat';
    $('roofModeRow').hidden = flat; $('roofPitchRow').hidden = flat || mode === 'h';
    $('roofEave').readOnly = mode === 'ridge'; $('roofRidge').readOnly = mode === 'eave';
    $('roofCalc').textContent = '';
    const asym = type === 'gable' ? $('roofAsym').value : '';
    $('roofAsymRow').hidden = type !== 'gable'; $('roofPitchARow').hidden = $('roofPitchBRow').hidden = !asym;
    if (asym) { $('roofModeRow').hidden = true; $('roofPitchRow').hidden = true; $('roofEave').readOnly = asym === 'ridge'; $('roofRidge').readOnly = asym === 'eave'; }
    if (!b || flat) return null;
    const line = roofLineOf(b, type, $('roofDir').value), D = roofRun(b, type, line);
    if (asym) {
      const sd = roofSides(b, line);
      if (!sd || !(sd.dPos > 0.3 && sd.dNeg > 0.3)) { $('roofCalc').textContent = '左右で勾配を変えるには、建物の中を通る屋根の線が必要です（「地図で線を指定」）'; return null; }
      $('roofSideA').textContent = sd.nameA; $('roofSideB').textContent = sd.nameB;
      const sA = Number($('roofPitchA').value), sB = Number($('roofPitchB').value);
      if (!(sA >= 0.5 && sA <= 20 && sB >= 0.5 && sB <= 20)) { $('roofCalc').textContent = '勾配は0.5〜20寸で入力してください'; return null; }
      const g = gableAsym(sd.dPos, sd.dNeg, { asym, kA: sA / 10, kB: sB / 10, eave: Number($('roofEave').value), ridge: Number($('roofRidge').value) });
      const eave = Math.min(g.eaveA, g.eaveB), r2 = (v) => Math.round(v * 100) / 100;
      if (asym === 'eave') $('roofRidge').value = g.ridge.toFixed(2); else $('roofEave').value = eave.toFixed(2);
      const top = b.levelParts ? b.levelParts[b.levelParts.length - 1].top - b.base : null;
      $('roofCalc').textContent = `${sd.nameA}：勾配 ${sunTxt(sA / 10)}・軒 ${g.eaveA.toFixed(2)}m（棟から水平 ${(sd.dPos - g.r).toFixed(2)}m）／${sd.nameB}：勾配 ${sunTxt(sB / 10)}・軒 ${g.eaveB.toFixed(2)}m（棟から水平 ${(sd.dNeg + g.r).toFixed(2)}m）／棟 ${g.ridge.toFixed(2)}m${asym === 'eave' && Math.abs(g.r) > 0.005 ? `（線から${g.r > 0 ? sd.nameA.replace(/^線の|（.*$/g, '') : sd.nameB.replace(/^線の|（.*$/g, '')}へ ${Math.abs(g.r).toFixed(2)}m ずらす）` : ''}${top != null && eave < top - 0.05 ? `。低い方の軒が最上階の天井（${top.toFixed(2)}m）より低いので、最上階の壁が屋根で切られます` : ''}`;
      return { eave: r2(eave), ridge: r2(g.ridge), k: 0, D, asym, sA, sB };
    }
    if (!(D > 0.3)) { if (mode !== 'h') $('roofCalc').textContent = type === 'hip' ? '' : '勾配で入れるには、屋根の線が必要です（「地図で線を指定」）'; return null; }
    const r = pitchSolve(mode, Number($('roofEave').value), Number($('roofRidge').value), Number($('roofPitch').value), D);
    if (mode === 'eave' && Number.isFinite(r.ridge)) $('roofRidge').value = r.ridge.toFixed(2);
    if (mode === 'ridge' && Number.isFinite(r.eave)) $('roofEave').value = r.eave.toFixed(2);
    if (r.ridge > r.eave) $('roofCalc').textContent = `軒 ${r.eave.toFixed(2)}m・${type === 'shed' ? '水上' : '棟'} ${r.ridge.toFixed(2)}m・勾配 ${sunTxt(r.k)}（${type === 'shed' ? '水上' : '棟'}から軒まで水平 ${D.toFixed(2)}m${type === 'gable' ? '、棟が中心からずれているときは遠い側の勾配' : ''}）`;
    return { ...r, D };
  }
  for (const id of ['roofMode', 'roofPitch', 'roofEave', 'roofRidge', 'roofDir', 'roofAsym', 'roofPitchA', 'roofPitchB']) $(id).addEventListener('input', () => roofCalc());
  $('roofAsym').addEventListener('change', () => roofLabels());
  function roofLabels() {
    const shed = $('roofType').value === 'shed', hip = $('roofType').value === 'hip', flat = $('roofType').value === 'flat';
    $('roofDirRow').hidden = hip || flat; $('roofPick').hidden = hip || flat; // 寄棟は形が自動で決まる
    $('roofEaveRow').hidden = flat; $('roofRidgeRow').hidden = flat; // 陸屋根は建物の高さのまま平ら
    $('roofLineLabel').textContent = shed ? '高い側の辺' : '棟の線';
    $('roofRidgeLabel').textContent = shed ? '水上（高い側）の高さ（m）' : '棟の高さ（m）';
    { const o = $('roofMode').querySelector('option[value="ridge"]'); if (o) o.textContent = shed ? '水上の高さ＋勾配' : '棟の高さ＋勾配'; }
    roofCalc();
  }
  $('roofType').addEventListener('change', roofLabels);
  function renderRoof(b) {
    const box = $('roofBox');
    box.hidden = b.kind === 'attach'; // 階ごとの建物は最上階に屋根をかける
    if (box.hidden) return;
    const rf = b.slope?.roof;
    if (roofLine && roofLine.bid !== b.id) roofLine = null;
    if (rf) {
      $('roofType').value = rf.type; if (rf.type !== 'flat') { $('roofEave').value = rf.eave; $('roofRidge').value = rf.ridge; $('roofMode').value = rf.mode || 'h'; if (rf.sun) $('roofPitch').value = String(rf.sun); }
      $('roofDir').value = rf.type === 'hip' ? 'long' : (rf.dir || 'map');
      if (!roofLine && rf.dir === 'map') roofLine = { bid: b.id, p: rf.p, q: rf.q };
      $('roofAsym').value = rf.type === 'gable' && rf.asym ? rf.asym : ''; if (rf.asym) { $('roofPitchA').value = String(rf.sA); $('roofPitchB').value = String(rf.sB); }
    } else {
      // 初期値：棟は実測高さ（最も高い部分）、軒はLOD1の高さ（屋根の中央値）が軒と棟の中ほどになるように
      const H = b.userItem ? b.H : b.lod1H;
      let ridge = b.r?.h != null && b.r.h > H + 0.3 ? b.r.h : H + 1.0; // 実測高さが中央値とほぼ同じなら、棟を1m高く見込む
      let eave = Math.max(2.5, Math.min(H, 2 * H - ridge));
      if (b.levelParts) { eave = b.levelParts[b.levelParts.length - 1].top - b.base; ridge = eave + 1.5; } // 階ごとの建物：最上階の天井が軒
      $('roofEave').value = eave.toFixed(1); $('roofRidge').value = ridge.toFixed(1);
      if (!roofLine) $('roofDir').value = 'long';
      $('roofAsym').value = '';
    }
    roofLabels();
    $('roofClear').hidden = !rf;
    $('roofNote').textContent = rf ? (rf.type === 'flat' ? '反映中：陸屋根（平ら）' : `反映中：${ROOF_NAME[rf.type]}・軒 ${rf.eave}m・${rf.type === 'shed' ? '水上' : '棟'} ${rf.ridge}m${(() => { const D = roofRun(b, rf.type, rf.type === 'hip' ? null : { p: rf.p, q: rf.q }); return D > 0.3 ? `・勾配 ${sunTxt((rf.ridge - rf.eave) / D)}` : ''; })()}`) : '';
    const rl = b.slope?.rail;
    $('roofRail').checked = !!rl; $('roofRailH').value = String(rl?.h ?? 1.1); $('roofRailT').value = rl && rl.wall === false ? '0' : '1';
  }
  /** 自動の線：建物を囲む最小の長方形の、長い辺（短い辺）に平行な中心線。片流れは、その線と平行ないちばん北側の辺 */
  function autoRoofLine(b, dir, type) {
    const mr = minRect(b.levelParts ? b.levelParts[b.levelParts.length - 1].xy : b.xy); // 階ごとの建物は最上階の外周
    const th = (-mr.rot * Math.PI) / 180; // 長い辺の向き
    const ang = dir === 'short' ? th + Math.PI / 2 : th;
    const ux = Math.cos(ang), uy = Math.sin(ang), half = (dir === 'short' ? mr.d : mr.w) / 2;
    let cx = mr.cx, cy = mr.cy;
    if (type === 'shed') {
      // 高い側は北側（南へ下がる片流れ）
      const nx = -uy, ny = ux, off = (dir === 'short' ? mr.w : mr.d) / 2;
      const s = ny >= 0 ? 1 : -1;
      cx += nx * off * s; cy += ny * off * s;
    }
    return { p: S.proj.toLL(cx - ux * half, cy - uy * half), q: S.proj.toLL(cx + ux * half, cy + uy * half) };
  }
  $('roofPick').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    startDraw('roofline', b.id, $('roofType').value);
  });
  $('roofApply').addEventListener('click', () => applyRoof());
  // ルーフバルコニーの手すり壁（チェック・高さ・種類を変えたらすぐ反映）
  const applyRail = () => {
    const b = S.selected; if (!b || b.kind === 'attach') return;
    const h = Number($('roofRailH').value);
    if ($('roofRail').checked && !(h >= 0.3 && h <= 3)) { toast('手すり壁の高さは0.3〜3mで入力してください'); return; }
    const sl = { ...(b.slope || {}) };
    if ($('roofRail').checked) sl.rail = { h, wall: $('roofRailT').value === '1' }; else delete sl.rail;
    setSlopeOf(b, Object.keys(sl).length ? sl : null);
  };
  for (const id of ['roofRail', 'roofRailT']) $(id).addEventListener('change', applyRail);
  $('roofRailH').addEventListener('change', () => { if ($('roofRail').checked) applyRail(); });
  function applyRoof() {
    const b = S.selected; if (!b) return;
    const type = $('roofType').value; let eave = Number($('roofEave').value), ridge = Number($('roofRidge').value);
    const keep = (sl) => ({ ...(isSlope(sl) ? { kind: sl.kind, north: sl.north, abs: sl.abs, ...(sl.road ? { road: sl.road } : {}), ...(sl.roadAz ? { roadAz: sl.roadAz } : {}) } : {}), ...(sl?.rail ? { rail: sl.rail } : {}) });
    if (type === 'flat') { setSlopeOf(b, { ...keep(b.slope), roof: { type: 'flat' } }); toast('陸屋根（平ら）にしました'); return; }
    const asym = type === 'gable' ? $('roofAsym').value : '';
    let asymR = null;
    if (asym) { asymR = roofCalc(); if (!asymR?.asym) { toast($('roofCalc').textContent || '左右の勾配から高さを出せませんでした'); return; } eave = asymR.eave; ridge = asymR.ridge; }
    const mode = asym ? 'h' : $('roofMode').value, sun = Number($('roofPitch').value);
    if (mode !== 'h' && !(sun >= 0.5 && sun <= 20)) { toast('勾配は0.5〜20寸で入力してください'); return; }
    if (mode !== 'h') { const r = roofCalc(); if (!r) { toast('勾配から高さを出せませんでした（屋根の線を確認してください）'); return; } eave = r.eave; ridge = r.ridge; }
    if (!(eave >= 1 && eave <= 300)) { toast('軒の高さは1〜300mで入力してください'); return; }
    if (!(ridge > eave + 0.1 && ridge <= 300)) { toast(`${type === 'shed' ? '水上' : '棟'}の高さは、軒の高さより高くしてください`); return; }
    let dir = $('roofDir').value, line;
    if (type === 'hip') { dir = 'auto'; line = { p: null, q: null }; } // 寄棟は線を使わない
    else if (dir === 'map') {
      if (!roofLine || roofLine.bid !== b.id) { toast('「地図で線を指定（2点）」で線を指定してください'); return; }
      line = { p: roofLine.p, q: roofLine.q };
    } else line = autoRoofLine(b, dir, type);
    const roof = { type, dir, p: line.p, q: line.q, eave: Math.round(eave * 100) / 100, ridge: Math.round(ridge * 100) / 100, ...(mode !== 'h' ? { mode, sun } : {}), ...(asymR ? { asym, sA: asymR.sA, sB: asymR.sB, kA: asymR.sA / 10, kB: asymR.sB / 10 } : {}) };
    const sl = b.slope;
    setSlopeOf(b, { ...keep(sl), roof });
    toast(`${ROOF_NAME[type]}の屋根を反映しました`);
  }
  $('roofClear').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    const sl = b.slope;
    const kept = { ...(isSlope(sl) ? { kind: sl.kind, north: sl.north, abs: sl.abs, ...(sl.road ? { road: sl.road } : {}), ...(sl.roadAz ? { roadAz: sl.roadAz } : {}) } : {}), ...(sl?.rail ? { rail: sl.rail } : {}) };
    setSlopeOf(b, Object.keys(kept).length ? kept : null);
    roofLine = null;
  });
  /** 屋根の斜線の保存先：追加した建物はその建物、検討プラン中の既存建物はそのプランだけ、現況なら現況のデータ修正（全検討プランに反映） */
  function setSlopeOf(b, slope) {
    if (b.userItem) { editBuilding(b, { slope }); return; }
    if (S.scenario) { editBuilding(b, { slope: slope || 0 }); return; }
    C.setSlope(b.id, slope);
  }
  /**
   * 外形（平面座標）を、外形を囲む最小の長方形が 間口w×奥行d・回転rot になるように伸び縮み・回転させる（形の比率は保つ）。
   * anchor：'c' 中心、'n'/'s'/'e'/'w' その向きの辺の位置を動かさない
   */
  function resizeRing(xy, w, d, rot, anchor) {
    const mr = minRect(xy);
    if (!(mr.w > 0.05 && mr.d > 0.05)) return null;
    const th = (-mr.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th); // 長い辺の向き u=(c,s)、短い辺の向き v=(−s,c)
    const sw = w / mr.w, sd = d / mr.d;
    // 基準の辺：u・v の正負のうち、指定した向きにいちばん近いもの
    const dir = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[anchor];
    let fu = 0, fv = 0;
    if (dir) {
      const du = dir[0] * c + dir[1] * s, dv = -dir[0] * s + dir[1] * c;
      if (Math.abs(du) >= Math.abs(dv)) fu = Math.sign(du) * mr.w / 2; else fv = Math.sign(dv) * mr.d / 2;
    }
    const dr = ((-(rot - mr.rot)) * Math.PI) / 180, rc = Math.cos(dr), rs = Math.sin(dr); // 回転の変化（画面上の時計回りを正）
    return xy.map(([x, y]) => {
      const X = x - mr.cx, Y = y - mr.cy;
      let u = X * c + Y * s, v = -X * s + Y * c;
      u = fu + (u - fu) * sw; v = fv + (v - fv) * sd; // 基準の辺の位置は変えずに伸び縮み
      const px = u * c - v * s, py = u * s + v * c;
      return [mr.cx + px * rc - py * rs, mr.cy + px * rs + py * rc];
    });
  }
  // 間口・奥行・回転・高さは、入力と同時に地図・3Dに反映し、入力が止まったら保存して計算し直す
  let liveBase = null, liveTimer = 0, commitTimer = 0;
  function liveShape() {
    const b = S.selected; const a = b?.userItem; if (!a) return;
    if (!liveBase || liveBase.id !== a.id) liveBase = { id: a.id, ring: a.ring.map((p) => p.slice()) };
    const H = Number($('planH2').value);
    if (!a.levels && H > 0 && H <= 300) { a.H = H; a.floors = Math.max(1, Math.round(H / 3)); }
    const w = Number($('planW2').value), d = Number($('planD2').value), rot = Number($('planRot2').value) || 0;
    if (!a.levels && w > 0 && w <= 200 && d > 0 && d <= 200) {
      if (a.rect) { a.rect.w = w; a.rect.d = d; a.rect.rot = rot; a.ring = ringLL(rectRing(a.rect.cx, a.rect.cy, w, d, rot)); }
      else {
        const nxy = resizeRing(liveBase.ring.map(([lng, lat]) => S.proj.toXY(lng, lat)), w, d, rot, $('planAnchor').value);
        if (nxy) a.ring = ringLL(nxy);
      }
    }
    C.applyHeights(); C.scheduleDraw();
    clearTimeout(commitTimer);
    commitTimer = setTimeout(() => {
      liveBase = null;
      const nb = S.byId.get(a.id) || b;
      persist(nb); C.refreshAll(); renderPlanList();
    }, 700);
  }
  for (const id of ['planW2', 'planD2', 'planRot2', 'planH2']) $(id).addEventListener('input', () => { clearTimeout(liveTimer); liveTimer = setTimeout(liveShape, 120); });
  $('planAnchor').addEventListener('change', () => { liveBase = null; }); // 基準の辺は次の入力から使う
  $('planApply').addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem) return;
    const a = b.userItem;
    const H = Number($('planH2').value);
    if (!(H > 0 && H <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    a.name = ($('planName2').value || '').trim().slice(0, 30) || a.name;
    if (!a.levels) { a.H = H; a.floors = Math.max(1, Math.round(H / 3)); } // 階ごとの建物の高さは「階ごとの形」で変える
    if (a.rect) {
      const w = Number($('planW2').value), d = Number($('planD2').value), rot = Number($('planRot2').value) || 0;
      if (w > 0 && d > 0) { a.rect.w = w; a.rect.d = d; a.rect.rot = rot; a.ring = ringLL(rectRing(a.rect.cx, a.rect.cy, w, d, rot)); }
    } else if (!a.levels) {
      const w = Number($('planW2').value), d = Number($('planD2').value), rot = Number($('planRot2').value) || 0;
      if (!(w > 0 && w <= 200 && d > 0 && d <= 200)) { toast('間口・奥行は0〜200mで入力してください'); return; }
      const xy = a.ring.map(([lng, lat]) => S.proj.toXY(lng, lat));
      const nxy = resizeRing(xy, w, d, rot, $('planAnchor').value);
      if (nxy) a.ring = ringLL(nxy);
    }
    persist(b); C.applyHeights(); C.refreshAll(); renderPlanList(); toast('建物を更新しました');
  });
  $('planRemove').addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem) return;
    removeUserItem(b);
  });
  /** 地図にない建物・計画建物を削除する。すぐには消さず、ごみ箱に入れて「変更の一覧」から戻せるようにする */
  function removeUserItem(b) {
    const it = b.userItem;
    const tr = { id: uid('tr'), kind: isGlobalExtra(b) ? 'extra' : b.kind === 'extra' ? 'plan-extra' : b.kind, item: JSON.parse(JSON.stringify(it)), windows: S.windows[b.id] || null, removed: new Date().toISOString() };
    if (isGlobalExtra(b)) { S.extra = S.extra.filter((a) => a.id !== b.id); saveExtra(); }
    else if (S.scenario) { tr.scenId = S.scenario.id; tr.scenName = S.scenario.name; S.scenario.added = S.scenario.added.filter((a) => a.id !== b.id); saveScen(); }
    S.trash.unshift(tr); S.trash = S.trash.slice(0, 100); saveTrash();
    delete S.windows[b.id]; saveWin();
    if (S.selected?.id === b.id) C.selectBuilding(null);
    C.applyHeights(); C.refreshAll(); renderScenList(); toast('建物を削除しました（「変更の一覧」の削除した建物から戻せます）');
  }

  // ---------- 変更の一覧（追加・削除・修正した建物を確かめて、1件ずつ戻す） ----------
  const fmtDT = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function focusOn(b) {
    if (!b) return;
    map.flyTo({ center: S.proj.toLL(b.cx, b.cy), zoom: Math.max(map.getZoom(), 19), duration: 700 });
    if (!b.deleted) C.selectBuilding(b.id);
  }
  function chgRow(ul, title, sub, btns) {
    const li = el('li'); const t = el('div', 't', title);
    if (sub) t.append(el('small', null, sub));
    li.append(t);
    for (const [label, fn, primary] of btns) { const bt = el('button', primary ? 'mini primary' : 'mini', label); bt.type = 'button'; bt.addEventListener('click', fn); li.append(bt); }
    ul.append(li);
  }
  function editText(ed, b) {
    const parts = [];
    if (ed.deleted) parts.push('除外中');
    if (Number.isFinite(ed.H)) { const org = !b ? NaN : S.basis === 'measured' && b.r.h != null ? b.r.h : b.lod1H; /* 読み込んでいない範囲の建物（別の物件のまわり）は元の高さが分からない */ parts.push(`高さ ${ed.H.toFixed(1)}m（元 ${Number.isFinite(org) ? org.toFixed(1) : '—'}m）`); }
    if (ed.ring) parts.push('建て替え（形を変更）');
    if (ed.cuts?.length) parts.push(`一部の高さ ${ed.cuts.length}か所`);
    if ([1, 2, 3].includes(ed.slope?.kind)) parts.push('斜線あり'); else if (ed.slope === 0) parts.push('斜線なし');
    if (ed.slope?.roof) parts.push(`${{ gable: '切妻', shed: '片流れ', hip: '寄棟' }[ed.slope.roof.type] || ''}の屋根`);
    if (Array.isArray(ed.cuts) && !ed.cuts.length) parts.push('一部の高さなし');
    if (ed.shape) parts.push(ed.shape === 'box' ? '点群の屋根を使わない' : '点群の屋根');
    return parts.join('・') || '変更あり';
  }
  const baseName = (b) => (b ? C.describe(b).replace(/（[^）]*）$/, '') : '建物');
  function renderChanges() {
    const box = $('chgBox'); if (!box || !box.closest('details').open) { updateChgCount(); return; }
    box.replaceChildren();
    const near = (id) => S.byId?.has(id);
    let total = 0;
    // 1. 現況のデータ修正
    const ids = Object.keys(S.edits || {});
    const nearIds = ids.filter(near), farN = ids.length - nearIds.length;
    box.append(el('p', 'chg-h', '現況のデータ修正（すべての検討プランに反映）'));
    let ul = el('ul', 'chg-list'); box.append(ul);
    for (const id of nearIds) {
      const b = S.byId.get(id); total++;
      chgRow(ul, baseName(b), editText(S.edits[id], b), [['地図で見る', () => focusOn(b)], ...(!S.scenario && pcCan(b) && !b.usePc ? [['点群の形にする', () => setShapeOf(b, 'pc')]] : []), ['元に戻す', () => { C.revertEdit(id); toast('元のデータに戻しました'); }]]);
    }
    if (!nearIds.length) box.append(el('p', 'chg-empty', 'この物件の周りにはありません'));
    if (farN) box.append(el('p', 'chg-other', `ほかの物件の周りの修正：${farN}棟`));
    // 2. 地図にない建物（以前の仕組みで現況に追加したもの。今は検討プランごとに追加する）
    if ((S.extra || []).length) {
    box.append(el('p', 'chg-h', '地図にない建物（以前に現況へ追加したもの・すべての検討プランに反映）'));
    ul = el('ul', 'chg-list'); box.append(ul);
    const ex = (S.extra || []).filter((a) => near(a.id));
    for (const a of ex) { const b = S.byId.get(a.id); total++; chgRow(ul, a.name, `高さ ${Number(a.H).toFixed(1)}m`, [['地図で見る', () => focusOn(b)], ['削除', () => removeUserItem(b)]]); }
    if (!ex.length) box.append(el('p', 'chg-empty', 'ありません'));
    if ((S.extra || []).length > ex.length) box.append(el('p', 'chg-other', `ほかの物件の周り：${S.extra.length - ex.length}棟`));
    }
    // 3. 選んでいる検討プランの変更
    box.append(el('p', 'chg-h', S.scenario ? `検討プラン「${S.scenario.name}」だけの変更` : '検討プランの変更（検討プランを選ぶと表示します）'));
    if (S.scenario) {
      ul = el('ul', 'chg-list'); box.append(ul);
      for (const [id, ch] of Object.entries(S.scenario.changes)) {
        const b = S.byId.get(id); total++;
        chgRow(ul, baseName(b), editText(ch, b), [['地図で見る', () => focusOn(b)], ...(pcCan(b) && !b.usePc ? [['点群の形にする', () => setShapeOf(b, 'pc')]] : []), ['元に戻す', () => { delete S.scenario.changes[id]; saveScen(); C.applyHeights(); C.refreshAll(); toast('検討プランでの変更を元に戻しました'); }]]);
      }
      for (const a of S.scenario.added) {
        const b = S.byId.get(a.id); total++;
        chgRow(ul, a.ex ? `地図にない建物「${a.name}」` : `計画建物「${a.name}」`, `高さ ${Number(a.H).toFixed(1)}m${b?.demolished?.length ? `・取り壊す既存建物 ${b.demolished.length}棟` : ''}`, [['地図で見る', () => focusOn(b)], ['削除', () => b && removeUserItem(b)]]);
      }
      if (!ul.children.length) box.append(el('p', 'chg-empty', 'まだ変更はありません'));
    }
    // 4. 削除した建物（ごみ箱）
    box.append(el('p', 'chg-h', '削除した建物'));
    ul = el('ul', 'chg-list'); box.append(ul);
    for (const t of S.trash) {
      const where = t.kind === 'extra' ? '地図にない建物（全検討プラン共通）' : `${t.kind === 'plan-extra' ? '地図にない建物' : '計画建物'}（検討プラン「${t.scenName || '—'}」）`;
      chgRow(ul, t.item.name || '建物', `${where}・${fmtDT(t.removed)}に削除`, [['戻す', () => restoreTrash(t), true], ['完全に消す', () => { S.trash = S.trash.filter((x) => x !== t); saveTrash(); renderChanges(); }]]);
    }
    if (!S.trash.length) box.append(el('p', 'chg-empty', 'ありません'));
    updateChgCount(total);
  }
  function updateChgCount(n) {
    if (n == null) n = Object.keys(S.edits || {}).filter((id) => S.byId?.has(id)).length + (S.extra || []).filter((a) => S.byId?.has(a.id)).length + (S.scenario ? Object.keys(S.scenario.changes).length + S.scenario.added.length : 0);
    $('chgCount').textContent = `${n}件${S.trash.length ? `・削除 ${S.trash.length}件` : ''}`;
  }
  function restoreTrash(t) {
    if (t.kind === 'extra') {
      if (!S.extra.some((a) => a.id === t.item.id)) S.extra.push(t.item);
      saveExtra();
    } else {
      const sc = S.scenarios.find((x) => x.id === t.scenId);
      if (!sc) { toast(`検討プラン「${t.scenName || ''}」がないため戻せません`); return; }
      if (!sc.added.some((a) => a.id === t.item.id)) sc.added.push(t.item);
      saveScen();
      if (S.scenario?.id !== sc.id) toast(`検討プラン「${sc.name}」に戻しました（その検討プランを選ぶと表示されます）`);
    }
    if (t.windows) { // 窓は、建物を戻した検討プランに入れる（いま選んでいる検討プランではなく）
      if (t.kind === 'extra' || S.scenario?.id === t.scenId) S.windows[t.item.id] = t.windows;
      else { const st = WS.all(); ((st.scopes ||= {})[t.scenId] ||= {})[t.item.id] = t.windows; }
      saveWin();
    }
    S.trash = S.trash.filter((x) => x !== t); saveTrash();
    C.applyHeights(); C.refreshAll(); renderScenList(); toast('建物を戻しました');
  }
  $('chgBox').closest('details').addEventListener('toggle', () => renderChanges());

  // ---------- 窓の日照時間 ----------
  // お客様用の画面：窓のある対象建物 → 窓のある計画建物 → 窓のあるほかの建物（物件に近い順） → 計画建物 → 対象建物 の順に選ぶ
  const viewHost = () => {
    const ok = (b) => b && !b.deleted;
    const hasWin = (b) => ok(b) && S.windows?.[b.id]?.length > 0;
    if (hasWin(S.targetBldg)) return S.targetBldg;
    const plans = (S.buildings || []).filter((b) => b.kind === 'plan' && ok(b));
    const pw = plans.find(hasWin); if (pw) return pw;
    const others = Object.keys(S.windows || {}).map((id) => S.byId?.get(id)).filter(hasWin).sort((p, q) => Math.hypot(p.cx, p.cy) - Math.hypot(q.cx, q.cy));
    return others[0] || plans[0] || S.targetBldg || null;
  };
  /** お客様用URLに入れる窓：対象建物・計画建物と、物件から30m以内の建物に付いた窓だけ（以前の別の物件の窓は入れない） */
  const VIEW_WIN_RANGE = 30;
  /** お客様用URLに入れる冷暖房負荷の設定（窓のある建物の分と、期間・室温） */
  const viewLoad = () => { const h = viewHost(); return { pf: perfNow(), c: h ? { [h.id]: loadCfg(h) } : {}, s: { h1: season.h1, h2: season.h2, c1: season.c1, c2: season.c2, tH: season.tH, tC: season.tC, sv: 5 } }; };
  const setViewLoad = (v) => { if (v && typeof v === 'object') { viewPerf = v.pf && typeof v.pf === 'object' ? { grade: String(v.pf.grade || ''), winU: Number(v.pf.winU) || undefined, doorU: Number(v.pf.doorU) || undefined, gl: typeof v.pf.gl === 'string' && GLASS[v.pf.gl] ? v.pf.gl : undefined } : null; if (v.c && typeof v.c === 'object') for (const [k, c] of Object.entries(v.c)) if (c && typeof c === 'object') loadStore[k] = c; if (v.s && typeof v.s === 'object') { for (const k of ['h1', 'h2', 'c1', 'c2', 'tH', 'tC']) if (Number.isFinite(v.s[k])) season[k] = v.s[k]; if (v.s.sv !== 4 && v.s.sv !== 5) { season.tH = 22; season.tC = 25; } } } }; // sv のない以前のお客様用URLは暖房22℃・冷房25℃にそろえる。sv 4 のURLは、作ったときの値のまま（お渡しした資料と数字が変わらないように）
  const viewWindows = () => {
    const out = {};
    for (const [id, list] of Object.entries(S.windows || {})) {
      const b = S.byId?.get(id);
      if (!b || b.deleted || !list?.length) continue;
      if (b === S.targetBldg || b.kind === 'plan' || Math.hypot(b.cx, b.cy) <= VIEW_WIN_RANGE) out[id] = list;
    }
    return out;
  };
  const winHost = () => S.selected || (S.viewOnly ? viewHost() : S.targetBldg);
  // 窓の種類と大きさ（サッシの規格寸法。掃き出し窓16520、腰窓16511）。1階の中心の高さは地面から
  const SHUTTER_MIN_W = 1.2; // シャッターを付けられる窓の幅（m）
  const WIN_TYPES = { haki: { name: '掃き出し窓', w: 1.69, h: 2.03, z1: 1.5, slide: true }, koshi: { name: '腰窓', w: 1.69, h: 1.17, z1: 2.0, slide: true }, tate: { name: '縦すべり出し窓', w: 0.405, h: 1.17, z1: 2.0 }, tdoor: { name: 'テラスドア', w: 0.78, h: 2.03, z1: 1.5 }, direct: { name: 'ダイレクトウインドウ', w: 2.4, h: 1.8, z1: 1.55 }, door: { name: '玄関ドア', w: 0.92, h: 2.33, z1: 1.67, door: true } }; // 引き違いはサッシの規格寸法（16520・16511）、縦すべり出しはLIXILの03611程度、玄関ドアはLIXILジエスタ2の片開き（幅924×高さ2330）程度
  // テラスドア：ガラス入りの開き戸（サッシの規格07420）。窓と同じ扱い（日差し・日射熱が入る。U値は検討プランの窓の設定。メーカーの資料でも窓のシリーズの一品種）。引き違いではないのでシャッターは付かない
  // 自分で追加した窓の種類（このブラウザに保存）：{ id, name, w, h, k: 'slide'（引き違い）|'win'（引き違い以外）|'door' }
  const WT_KEY = 'fujiya-sunlight-wintypes';
  const okWT = (t) => t && /^c-[\w-]{1,40}$/.test(t.id) && typeof t.name === 'string' && t.name.trim() && okDimV(t.w) && okDimV(t.h) && ['slide', 'win', 'door'].includes(t.k);
  function okDimV(v) { return Number.isFinite(v) && v >= 0.2 && v <= 10; }
  let customTypes = (load(WT_KEY, []) || []).filter(okWT);
  const addTypeDef = (t) => { WIN_TYPES[t.id] = { name: t.name.slice(0, 20), w: t.w, h: t.h, z1: t.k === 'door' ? 1.67 : 2.0, slide: t.k === 'slide', door: t.k === 'door', custom: true }; };
  customTypes.forEach(addTypeDef);
  const canShutterT = (t, wd) => !!WIN_TYPES[t]?.slide && wd >= SHUTTER_MIN_W - 1e-6; // シャッターは引き違いの窓で幅1.2m以上だけ
  const isDoor = (w) => !!WIN_TYPES[w?.t]?.door;
  // 種類を選ぶ前に登録した窓は、高さが 1.5m＋3m の倍数なら掃き出し窓、それ以外は腰窓とみなす
  const winType = (w) => WIN_TYPES[w.t] ? w.t : (Math.abs(((w.h - 1.5) % 3 + 3) % 3) < 0.05 ? 'haki' : 'koshi');
  /** 窓の階（窓の種類の1階の中心の高さから、3mごとに1階上がる） */
  const floorNoOf = (w) => Math.max(0, Math.round((w.h - WIN_TYPES[winType(w)].z1) / 3)) + 1;
  /** 窓の付いている建物 */
  const hostOfWin = (w) => { const k = Object.keys(S.windows || {}).find((id) => (S.windows[id] || []).includes(w)); return k ? S.byId.get(k) : null; };
  // 各階の床の高さ（建物の地面から）。全体で1つの設定。4階より上は3階と2階の差ずつ
  const FLV_KEY = 'fujiya-sunlight-floors', FLV_DEF = [0.45, 3.15, 5.85];
  const okFlv = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && a[0] >= 0 && a[0] < a[1] && a[1] < a[2] && a[2] - a[1] >= 1.5 && a[2] <= 14;
  // 建物ごとの設定 { g: 設定していない建物の値, b: { 建物ID: [1階,2階,3階] } }。以前の全体の値（配列）は g に引き継ぐ
  let FLS = (() => { const v = load(FLV_KEY, null); if (okFlv(v)) return { g: v, b: {} }; const g = okFlv(v?.g) ? v.g : FLV_DEF.slice(), b = {}; for (const [k, a] of Object.entries(v?.b || {})) if (okFlv(a)) b[k] = a; const last = {}; for (const [k, a] of Object.entries(v?.last || {})) if (Array.isArray(a) && a.length >= 2 && a.every(Number.isFinite)) last[k] = a; return { g, b, last }; })();
  /** 階ごとに描いた建物の床の高さ：1階は設定の値、2階より上は各階の部分の下端、最後に最上階の上端（その上は同じ間隔） */
  const levelFloors = (b, f1) => { const lv = [...b.levelParts].sort((p, q) => p.base - q.base); return [f1, ...lv.slice(1).map((p) => p.base - b.base), lv[lv.length - 1].top - b.base].map((v) => Math.round(v * 1000) / 1000); };
  /**
   * マンションなど（地図の建物データに地上階数が入っている4階建て以上の建物）：床の高さを、建物の高さ÷階数の等間隔で割り出す（1階の床は地面から0.3m）。
   * 1階あたり2.2〜4.5mに収まらないとき・計画建物・階ごとの形の建物・3階建て以下は null（今までの決め方）
   */
  const bodyH = (b) => b.flH ?? (b.top - b.base); // 階の高さの割り出しに使う建物の高さ
  const autoFloors = (b) => {
    const n = b?.r?.s; if (!b || b.userItem || b.levelParts?.length || b.kind === 'attach' || !Number.isInteger(n) || n < 4 || n > 60) return null;
    const p = (bodyH(b) - 0.3) / n; if (!(p >= 2.2 && p <= 4.5)) return null;
    return [0.3, 0.3 + p, 0.3 + 2 * p].map((v) => Math.round(v * 1000) / 1000);
  };
  const lvOf = (b) => { const own = (b && FLS.b[b.id]) || (Number.isFinite(b?.userItem?.fl1) ? [b.userItem.fl1, ...FLS.g.slice(1)] : autoFloors(b) || FLS.g); return b?.levelParts?.length ? levelFloors(b, own[0]) : own; };
  const flvAt = (L, k) => { const m = L.length - 1; return k <= m ? L[k] : L[m] + (k - m) * (L[m] - L[m - 1]); };
  const flIdx = (L, hc) => { let k = 0; for (let i = 0; i < 60; i++) { if (hc >= flvAt(L, i) - 0.05) k = i; else break; } return k; };
  function floorLevels(b) {
    const L = lvOf(b), st = L[L.length - 1] - L[L.length - 2], n = b?.levelParts?.length ? Math.max(3, b.levelParts.length) : Math.max(3, Math.min(60, Math.ceil(((b ? bodyH(b) : 9) - L[0]) / st) || 3));
    return Array.from({ length: n }, (_, i) => Math.round(flvAt(L, i) * 1000) / 1000);
  }
  /** 建物の床の高さを変える：その建物の窓（すべての検討プラン）を、階と窓上の高さ（床から）を変えずに付き直す。a が null なら初期値に戻す */
  function setFloors(b, a) {
    if (!b) return false;
    const old = lvOf(b).slice();
    if (b.levelParts?.length) { // 階ごとの建物は1階の床だけ変えられる
      if (a && !(Number.isFinite(a[0]) && a[0] >= 0 && a[0] < old[1] - 1)) return false;
      if (a) FLS.b[b.id] = [a[0], ...FLS.g.slice(1)]; else delete FLS.b[b.id];
    } else {
      if (a && !okFlv(a)) return false;
      if (a) FLS.b[b.id] = a.slice(); else delete FLS.b[b.id];
    }
    const L = lvOf(b); if (b.levelParts?.length) (FLS.last ||= {})[b.id] = L.slice();
    const move = (w) => { if (w.flv !== 2 || !Number.isFinite(w.h)) return; const k = flIdx(old, w.h); w.h = Math.round((flvAt(L, k) + (w.h - flvAt(old, k))) * 1000) / 1000; };
    if (S.viewOnly) (S.windows?.[b.id] || []).forEach(move);
    else {
      const st = WS.all();
      for (const sc of Object.values(st.scopes || {})) { const ws = sc?.[b.id]; if (Array.isArray(ws)) ws.forEach(move); }
      const lg = st.legacy?.[b.id]; if (Array.isArray(lg)) lg.forEach(move);
      save(FLV_KEY, FLS); saveWin();
    }
    return true;
  }
  /** 前の床の高さ（1階0.5m、階ごとの建物はその階の下端、それ以外は3mごと）。今ある窓を付け直すときだけ使う */
  function oldFloorLevels(b) {
    if (b?.levelParts?.length) return [...b.levelParts].sort((p, q) => p.base - q.base).map((p, i) => (i === 0 ? 0.5 : p.base - b.base));
    return Array.from({ length: 20 }, (_, i) => 0.5 + i * 3);
  }
  /** 床の高さを変える前の窓を、階と窓上の高さ（床から）を変えずに新しい床の高さへ付け直す */
  let undoing = false; // 「1つ戻す」の途中：窓も一緒に戻しているので、床の高さの違いでもう一度動かさない
  function migrateWinFloors() {
    let n = 0;
    // 階ごとの建物：形の高さが変わったら、その建物の窓を階と窓上の高さ（床から）を保って付き直す
    if (!S.viewOnly) {
      for (const [bid, ws] of Object.entries(S.windows || {})) {
        const b = S.byId.get(bid); if (!b?.levelParts?.length || !Array.isArray(ws) || !ws.length) continue;
        const cur = lvOf(b), prev = FLS.last?.[bid] || (FLS.b[bid] || FLS.g);
        if (prev.length === cur.length && prev.every((v, i) => Math.abs(v - cur[i]) < 1e-3)) continue;
        if (undoing) { (FLS.last ||= {})[bid] = cur.slice(); save(FLV_KEY, FLS); continue; }
        const st = WS.all();
        const move = (w) => { if (w.flv !== 2 || !Number.isFinite(w.h)) return; const k = flIdx(prev, w.h); w.h = Math.round((flvAt(cur, k) + (w.h - flvAt(prev, k))) * 1000) / 1000; };
        for (const sc of Object.values(st.scopes || {})) { const l = sc?.[bid]; if (Array.isArray(l)) l.forEach(move); }
        (FLS.last ||= {})[bid] = cur.slice(); save(FLV_KEY, FLS); n++;
      }
    }
    for (const [bid, ws] of Object.entries(S.windows || {})) {
      const b = S.byId.get(bid); if (!b || !Array.isArray(ws)) continue;
      if (b.mmodel && !S.viewOnly && !undoing) try { if (mmUpgrade(b, ws)) n++; } catch (e) { console.warn(e); }
      for (const w of ws) {
        if (w.flv === 2) continue;
        const L0 = oldFloorLevels(b); let k = 0; for (let i = 0; i < L0.length; i++) if (w.h >= L0[i] - 0.05) k = i;
        if (k >= L0.length - 1 && !b.levelParts) k = Math.max(0, Math.floor((w.h - 0.5 + 0.05) / 3));
        const top = w.h + winDims(w).h / 2 - L0[k];
        w.h = Math.round((flAt(b, k) + top - winDims(w).h / 2) * 1000) / 1000; w.flv = 2; n++;
      }
    }
    if (n && !S.viewOnly) autoSave(['win'], saveWin);
    return n;
  }
  const flAt = (b, k) => flvAt(lvOf(b), k);
  /** 建物の階数：階ごとに描いた建物はその数、計画建物は入れた階数、それ以外はその階の床から2mの天井が建物の高さに収まる階まで */
  function nFloors(b) {
    if (!b) return 3;
    if (b.levelParts?.length) return b.levelParts.length;
    const f = b.userItem?.floors; if (Number.isInteger(f) && f >= 1 && f <= 60) return f;
    if (!FLS.b[b.id] && autoFloors(b)) return b.r.s; // 地図の建物データの地上階数
    const H = (b.roof ? b.roof.eave : bodyH(b)) || 9, L = lvOf(b); let n = 0;
    while (n < 60 && flvAt(L, n) + 2.0 <= H + 1e-6) n++;
    return Math.max(1, n);
  }
  /** 窓の中心の高さ（建物の地面から）がある階（0＝1階） */
  const floorIdxOf = (b, hc) => flIdx(lvOf(b), hc);
  const topDefault = (t) => (WIN_TYPES[t]?.door ? WIN_TYPES[t].h : 2.0); // 窓上の初期値（床から）：窓は2.0m、ドアはドアの高さ
  /** 窓上の高さ（その階の床から） */
  const winTopOf = (b, w) => { const k = floorIdxOf(b, w.h); return w.h + winDims(w).h / 2 - flAt(b, k); };
  const winLabel = (w) => { const b = hostOfWin(w); return `${w.name}（${b ? floorIdxOf(b, w.h) + 1 : floorNoOf(w)}階）`; };
  /** 窓の寸法（幅・高さ m）。入力がなければ窓の種類の規格寸法 */
  const okDim = (v) => Number.isFinite(v) && v >= 0.2 && v <= 10;
  const winRaw = (w) => { const t = WIN_TYPES[winType(w)]; return { w: okDim(w.ww) ? w.ww : t.w, h: okDim(w.wh) ? w.wh : t.h }; }; // 入力した寸法
  const winNarrow = new WeakMap(); // 壁より幅の広い窓：壁に収まる幅（windowGeom で決める）
  const winDims = (w) => { const d = winRaw(w), m = winNarrow.get(w); return m && m < d.w ? { w: m, h: d.h } : d; };
  const winDesc = (w) => { const d = winDims(w); return `${WIN_TYPES[winType(w)].name}・幅${d.w}m×高さ${d.h}m`; };
  /** 窓の面の判定点（横3×縦3、壁から0.3m外側） */
  function winSamples(g, d) {
    const a = (g.normalAz * Math.PI) / 180, tx = Math.cos(a), ty = -Math.sin(a); // 壁に沿った水平方向
    const pts = [];
    for (const u of [-1 / 3, 0, 1 / 3]) for (const v of [-1 / 3, 0, 1 / 3]) pts.push({ x: g.x + tx * u * d.w, y: g.y + ty * u * d.w, z: g.z + v * d.h });
    return pts;
  }
  const WIN_MAX_AZ = 80; // 太陽が壁の正面からこの角度以上ずれていたら、窓に日が当たらないとみなす
  const WIN_PART_MIN = 3; // 9点のうち、この数以上に日が当たれば「一部」
  /**
   * 点(x,y,高さz)のまわり r m に影を落とせる建物を、「見上げる角度の大きさ」（高さの差÷距離）の順に並べた表。
   * 太陽の高さ t＝tan(高度) より小さい建物は影が届かないので、そこで調べるのを打ち切れる（判定の結果は、全部の建物を調べたときと同じ）。
   * 1年分を計算するときだけ使う。計算の間、建物は変わらない（変わったら計算をやめる）
   */
  function shadeList(x, y, r, z, src) {
    const L = [];
    for (const b of src) {
      if (b.deleted || b.top <= z) continue;
      let k = 0;
      for (const p of b.parts || [b]) {
        if (p.top <= z) continue; const q = p.bbox;
        const d = Math.hypot(Math.max(0, Math.max(q[0] - x, x - q[2]) - r), Math.max(0, Math.max(q[1] - y, y - q[3]) - r));
        k = Math.max(k, d > 0 ? (p.top - z) / d : Infinity);
      }
      if (k > 0) L.push({ b, k: k * (1 + 1e-9) }); // 計算の端数で取りこぼさないように、ごくわずかに大きくする
    }
    L.sort((p, q) => (q.k > p.k ? 1 : q.k < p.k ? -1 : 0));
    return { b: L.map((q) => q.b), k: Float64Array.from(L, (q) => q.k) };
  }
  /** 表のうち、太陽の高さ t のとき影が届くかもしれない建物の数 */
  const shadeN = (L, t) => { let a = 0, z = L.k.length; while (a < z) { const m = (a + z) >> 1; if (L.k[m] >= t) a = m + 1; else z = m; } return a; };
  /** 表を使った日照の判定（isSunlit と同じ結果） */
  const litBy = (L, x, y, z, sun) => !!sun && sun.altitude > 0 && isSunlit(x, y, z, sun, L.b.slice(0, shadeN(L, Math.tan((sun.altitude * Math.PI) / 180))), null);
  /** 窓の判定点のいちばん低い高さと、中心からの広がり */
  const ptsSpan = (g, pts) => { let zmin = Infinity, r = 0; for (const p of pts) { zmin = Math.min(zmin, p.z); r = Math.max(r, Math.hypot(p.x - g.x, p.y - g.y)); } return { zmin, r: r + 0.5 }; };
  /** 窓用の表 */
  const winShade = (g, pts) => { const { zmin, r } = ptsSpan(g, pts); return shadeList(g.x, g.y, r, zmin, S.buildings); };
  /** 長い計算の合間に画面へ順番をゆずる。setTimeout は、画面が隠れているとChromeが1秒〜1分に引き延ばすので使わない */
  const breathCh = new MessageChannel(), breathQ = []; breathCh.port1.onmessage = () => breathQ.shift()?.();
  const breathe = () => new Promise((res) => { breathQ.push(res); breathCh.port2.postMessage(0); });
  /** 観測地点の太陽の位置・日の出入り（1年分の計算で、窓・壁ごとに同じ計算をくり返さないように覚えておく） */
  const sunMemo = new Map(), dayMemo = new Map();
  function stSun(st, ymd, i, mid) {
    let M = sunMemo.get(st.code); if (!M) { M = new Array(8760); sunMemo.set(st.code, M); }
    if (!M[i] || M[i].ymd !== ymd || M[i].mid !== mid) M[i] = { ymd, mid, s: sunPosition(jstDate(ymd, mid * 60), st.lat, st.lng) };
    return M[i].s;
  }
  const stDay = (st, ymd) => { const k = `${st.code}|${ymd}`; let t = dayMemo.get(k); if (!t) { t = sunTimes(ymd, st.lat, st.lng); dayMemo.set(k, t); } return t; };
  /** 窓の日当たり：2＝窓全体に当たる、1＝一部に当たる（9点中3点以上）、0＝当たらない。L：winShade の表（1年分を計算するとき） */
  function winLight(g, pts, sun, cells, L) {
    if (cells) cells.length = 0;
    if (!sun || sun.altitude <= 0 || azDiff(sun.azimuth, g.normalAz) >= WIN_MAX_AZ) return 0; // 壁とほぼ平行な光は数えない
    // まず窓全体（判定点すべて）に影を落とす可能性のある建物だけに絞り、9点はその中で判定する（計算を軽くするため）
    const { zmin, r } = ptsSpan(g, pts);
    const t = Math.tan((sun.altitude * Math.PI) / 180), dx = -Math.sin((sun.azimuth * Math.PI) / 180), dy = -Math.cos((sun.azimuth * Math.PI) / 180);
    const cands = [];
    const hit = (p) => {
      if (p.top <= zmin) return false;
      const s1 = Math.min((p.top - zmin) / t, 5000), ex = g.x - dx * s1, ey = g.y - dy * s1, bb = p.bbox;
      return !((g.x > ex ? g.x : ex) + r < bb[0] || (g.x < ex ? g.x : ex) - r > bb[2] || (g.y > ey ? g.y : ey) + r < bb[1] || (g.y < ey ? g.y : ey) - r > bb[3]);
    };
    const src = L ? L.b : S.buildings, nb = L ? shadeN(L, t) : src.length;
    for (let i = 0; i < nb; i++) {
      const b = src[i]; if (b.deleted || b.top <= zmin) continue;
      if (b.parts) { if (b.parts.length > 1 && !hit(partsBox(b.parts))) continue; for (const p of b.parts) if (hit(p)) { cands.push(b); break; } } else if (hit(b)) cands.push(b);
    }
    let n = 0; for (const p of pts) { const on = isSunlit(p.x, p.y, p.z, sun, cands, null); if (on) n++; if (cells) cells.push(on); } // cells：9マスそれぞれに日が当たるか
    return n === pts.length ? 2 : n >= WIN_PART_MIN ? 1 : 0; // 角をかすめる程度（2点以下）は「当たらない」
  }
  /** 1日の窓の日当たり（5分刻み）。区間 { from, to, st } の並び */
  // 1日の窓の日当たりは、建物・日付・窓が変わらなければ計算し直さない
  let tlCache = new Map(), tlCacheRef = null;
  function winTimeline(g, pts, lat, lng) {
    if (tlCacheRef !== S.buildings) { tlCache = new Map(); tlCacheRef = S.buildings; }
    const key = `${S.ymd}|${lat}|${lng}|${S.times.sunrise}|${JSON.stringify(pts)}|${g.normalAz}`;
    const hitC = tlCache.get(key); if (hitC) return hitC;
    const out = winTimelineCalc(g, pts, lat, lng);
    tlCache.set(key, out);
    return out;
  }
  function winTimelineCalc(g, pts, lat, lng) {
    const out = [];
    for (let m = S.times.sunrise; m < S.times.sunset; m += 5) {
      const end = Math.min(m + 5, S.times.sunset);
      const st = winLight(g, pts, sunPosition(jstDate(S.ymd, (m + end) / 2), lat, lng));
      const last = out[out.length - 1];
      if (last && last.st === st) last.to = end; else out.push({ from: m, to: end, st });
    }
    return out;
  }
  // ---------- 窓から入る日射熱（NEDO METPV-20 平均年の1時間ごとの日射量） ----------
  // データは 1時間ごとの水平面直達日射量・水平面散乱日射量（0.01MJ/㎡）。index j は j時〜j+1時の積算
  const METPV_PTS = [
    { code: '44071', name: '練馬', lat: 35 + 44.3 / 60, lng: 139 + 35.5 / 60, elev: 51 },
    { code: '44132', name: '東京（北の丸公園）', lat: 35 + 41.5 / 60, lng: 139 + 45.0 / 60, elev: 25 },
  ];
  // 窓（サッシ込み）の日射熱取得率η：LIXIL「平成28年省エネルギー基準評価対象製品性能一覧」の付属部材なしの値。「約」はガラスのみの値×0.8
  const GLASS = {
    loweS: { name: 'Low-E複層・遮熱型（日射遮蔽型）', eta: 0.32 },
    loweG: { name: 'Low-E複層・断熱型（日射取得型）', eta: 0.51 },
    tripleG: { name: 'Low-Eトリプル・断熱型（日射取得型・約）', eta: 0.43 },
    double: { name: '一般複層（約）', eta: 0.63 },
    single: { name: '単板', eta: 0.70 },
  };
  const GLASS_DEF = 'loweS';
  // ---- マンションの部屋の断熱：築年月からの想定（mmEra）に、分かっている仕様と、画面で選んだ値を重ねる。保存は 検討プラン → 部屋番号ごと ----
  const MM_TH_KEY = 'fujiya-sunlight-mansion-heat-v1', mmTh = load(MM_TH_KEY, {});
  const mmX = () => MM_LIST.find((x) => S.scenario?.mm && (x.mm || x.m) === S.scenario.mm) || null;
  const mmOwn = (no) => mmTh[S.scenario?.id]?.[no] || {};
  const mmSet1 = (no, o) => { const p = (mmTh[S.scenario.id] ||= {}), v = { ...(p[no] || {}), ...o }; for (const k of Object.keys(v)) if (v[k] == null) delete v[k]; if (Object.keys(v).length) p[no] = v; else delete p[no]; save(MM_TH_KEY, mmTh); };
  /** その部屋の仕様。e：断熱の年代、w：窓、sp：U値、a0：隣との損失を0にできるか（決まりから）、adj：使う温度差係数 */
  function mmSpec(x, no) {
    const o = mmOwn(no), e0 = mmEra(x.ym), e = MM_ERA.find((q) => q.k === o.era) || e0, wk = MM_WIN[o.win] ? o.win : x.known.win || e0.win, w = MM_WIN[wk], sp = { wall: e.wall, roof: e.roof, base: e.base, door: e.door, winU: w.u }, a0 = mmAdj0({ ...sp, winU: MM_WIN[x.known.win || e0.win].u });
    return { o, e, e0, wk, w, sp, a0, adj: o.adj === 1 ? MM_ADJ : 0 }; // 電気代は、隣も冷暖房しているとみて0が初期値（1戸の電気代との照合だけでは決められないため、少し逃げる場合も表に並べる）。UA値は a0 の決まりで出す
  }
  /** 図面から付けた部屋の窓・玄関ドアのU値とη（ほかの窓は null） */
  const mmWinSpec = (w) => { const x = w?.room && mmX(); if (!x) return null; const q = mmSpec(x, w.room); return isDoor(w) ? { u: q.sp.door, eta: 0 } : q.w; };
  // 検討プランの窓ガラスの選択（遮熱型＝日射遮蔽型、断熱型＝日射取得型）。初期値は遮熱型
  const GLASS_T = { s: { name: '遮熱型（日差しの熱を遮る）', short: '遮熱型' }, g: { name: '断熱型（日差しの熱を取り入れる）', short: '断熱型' }, d: { name: '一般複層（Low-Eなし）', short: '一般複層' } };
  const glassT = (gl) => ({ loweG: 'g', tripleG: 'g', double: 'd' }[gl] || 's');
  const glassKey = (t, win) => (t === 'd' ? 'double' : t === 'g' ? (win === 'tw3' ? 'tripleG' : 'loweG') : 'loweS'); // トリプルの窓の断熱型はトリプルの値
  /** 断熱等級の比較に使うガラス：等級4以下は一般複層、等級5・6は検討プランで選んだ遮熱型・断熱型 */
  const gradeGl = (G) => (G.gl === 'double' ? 'double' : glassT(perfNow()?.gl) === 'g' ? 'loweG' : 'loweS');
  const gradeGlName = () => GLASS_T[glassT(gradeGl({}))].short;
  // 内窓（樹脂サッシ）を今の窓の室内側に足したとき。ui：内窓だけのU値。二重窓のU値＝1/(1/外窓のU＋1/内窓のU−0.17＋0.173)、η＝外窓のη×f（f＝内窓のガラスのη×1.06×枠の割合の比0.72/0.8）。
  // 出典：建築研究所「エネルギー消費性能の評価に関する技術情報（住宅）」の二重窓の式（日本サッシ協会の資料 20-1101・24-0101 に式の値と表がある）。単板 6.51・複層 2.91・Low-E複層 1.90、ガラスのη 単板0.88・複層0.79・遮熱型0.40・断熱型0.64
  const INW_ = (name, short, ui, g) => ({ name, short, ui, f: g * 1.06 * (0.72 / 0.8) });
  const INW = { none: { name: 'なし', short: 'なし', f: 1 }, w1: INW_('単板ガラス', '内窓・単板', 6.51, 0.88), w2: INW_('複層ガラス', '内窓・複層', 2.91, 0.79), wS: INW_('Low-E複層・遮熱型', '内窓・遮熱', 1.90, 0.40), wG: INW_('Low-E複層・断熱型', '内窓・断熱', 1.90, 0.64) };
  const inwOf = (w) => (w.inw && w.inw !== 'none' && INW[w.inw] && !isDoor(w) ? INW[w.inw] : null), inwU = (u, v) => (v ? 1 / (1 / u + 1 / v.ui + 0.003) : u);
  const winEta = (w) => winEta0(w) * (inwOf(w)?.f ?? 1); // 内窓も入れた値
  const winEta0 = (w) => (isDoor(w) ? 0 : mmWinSpec(w) && !(w.eta > 0) && !GLASS[w.gl] ? mmWinSpec(w).eta : Number.isFinite(w.eta) && w.eta > 0 && w.eta <= 1 ? w.eta : (GLASS[w.gl] || GLASS[perfNow()?.gl] || GLASS[GLASS_DEF]).eta); // 玄関ドアは日射熱0。ガラスを選んでいない窓は検討プランの初期値（等級4未満は一般複層）
  const SEASON_KEY = 'fujiya-sunlight-heat-season-v1';
  // 設定温度の初期値（暖房22℃・冷房24℃）
  const season = Object.assign({ h1: 11, h2: 4, c1: 6, c2: 9, tH: 22, tC: 24 }, load(SEASON_KEY, {}));
  /** 保存済みの設定温度を、初期値の見直しに一度だけ合わせる：冷房が前の初期値（25℃）のままなら24℃に。ご自身で変えた温度はそのまま */
  function fixSeason() {
    if (season.sv === 5) return;
    if (season.sv !== 4) { season.tH = 22; season.tC = 24; } else if (season.tC === 25) season.tC = 24;
    season.sv = 5;
  }
  fixSeason();
  const U_DEF = 2.33; // 窓の熱貫流率 W/(㎡・K) の初期値
  // 窓のU値（LIXILビジネス情報「木造用 開口部（平成28年省エネ基準対応）」単体引違い窓の開口部の熱貫流率）
  const WIN_U = {
    std: { name: 'Low-E複層', u: 2.33 },
    al2: { name: 'アルミ＋一般複層（A6）', u: 4.65 }, // 2000年代の標準的な仕様（大分県「建設年代別既存住宅（6地域）」）
    s2h: { name: 'サーモスII-H Low-E複層・アルゴン', u: 1.78 }, // ブリッジ枠、ガラス中央部1.2以下（RWG154）
    tw2: { name: 'TW Low-E複層・アルゴン', u: 1.62 }, // ガラス中央部1.1以下（RWG236）
    tw3: { name: 'TW トリプル・アルゴン', u: 1.29 }, // ガラス中央部0.78以下（RWG235）
  };
  // 玄関ドアのU値：LIXIL ジエスタ2 k4仕様 2.04・k2仕様 1.79、グランデル2 ST1 1.11・HG1 0.79（採光なし、自己適合宣言書 DWG039）
  const DOOR_U = { al: { name: 'アルミ製ドア（断熱なし）', u: 6.51 }, k4: { name: 'ジエスタ2 k4仕様', u: 2.04 }, k2: { name: 'ジエスタ2 k2仕様', u: 1.79 }, st1: { name: 'グランデル2 ST1（採光なし）', u: 1.11 }, hg1: { name: 'グランデル2 HG1（採光なし）', u: 0.79 } };
  // 検討プランの断熱性能（新規作成のときに選ぶ）。お客様用の画面では送られてきた値を使う
  let viewPerf = null;
  const perfNow = () => S.scenario?.perf || viewPerf || null;
  const winU = (w) => inwU(winU0(w), inwOf(w)); // 内窓も入れた値
  const winU0 = (w) => (Number.isFinite(w.uv) && w.uv > 0 && w.uv <= 10 ? w.uv : mmWinSpec(w) ? mmWinSpec(w).u : isDoor(w) ? (perfNow()?.doorU ?? DOOR_U.k4.u) : (perfNow()?.winU ?? U_DEF));
  fillPerfSel(); perfReady = true; showCurPerf();
  const inMonths = (m, a, b) => (a <= b ? m >= a && m <= b : m >= a || m <= b);
  const nearestMetpv = (lat, lng) => METPV_PTS.map((p) => ({ ...p, km: Math.hypot((p.lat - lat) * 111.0, (p.lng - lng) * 111.0 * Math.cos((lat * Math.PI) / 180)) })).sort((p, q) => p.km - q.km)[0];
  const metpvData = new Map(); // code → Promise<Uint16Array(17520)>（前半8760＝直達、後半8760＝散乱）
  function loadMetpv(code) {
    if (!metpvData.has(code)) {
      metpvData.set(code, (async () => {
        const txt = (await (await fetch(`./metpv/${code}.b64?v=606`)).text()).trim();
        const bin = Uint8Array.from(atob(txt), (c) => c.charCodeAt(0));
        const ab = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        return new Uint16Array(ab);
      })().catch((e) => { metpvData.delete(code); throw e; }));
    }
    return metpvData.get(code);
  }
  // 外気温（METPV-20 平均年の1時間ごとの気温。0.1℃単位を、1時間ごとの差で保存）
  const metpvTemp = new Map();
  function loadTemp(code) {
    if (!metpvTemp.has(code)) {
      metpvTemp.set(code, (async () => {
        const txt = (await (await fetch(`./metpv/t${code}.b64?v=606`)).text()).trim();
        const bin = Uint8Array.from(atob(txt), (c) => c.charCodeAt(0));
        const dl = new Int8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        const t = new Float32Array(8760), clock = new Float32Array(8760), h24 = new Float32Array(8760); let v = 0;
        // データは「毎正時の瞬間値」が1時・2時…24時の順（NEDO 日射量データベース閲覧システム操作マニュアル）。i番目は i＋1時の気温
        for (let i = 0; i < 8760; i++) { v += dl[i]; h24[i] = v / 10; clock[(i + 1) % 8760] = v / 10; }
        // t：i時〜i＋1時の平均（1時間ごとの計算用。日射も同じ1時間の合計）、t.clock：i時ちょうどの気温（表示用）
        for (let i = 0; i < 8760; i++) t[i] = (clock[i] + clock[(i + 1) % 8760]) / 2;
        t.clock = clock; t.h24 = h24; return t; // h24：1時〜24時の順のまま（日平均は、気象庁と同じく1時〜24時の平均で出す）
      })().catch((e) => { metpvTemp.delete(code); throw e; }));
    }
    return metpvTemp.get(code);
  }
  const HEAT_YEAR = 2025; // 平年（365日）の暦で太陽の位置を出す
  const doyYmd = (doy) => { const d = new Date(Date.UTC(HEAT_YEAR, 0, 1 + doy)); return `${HEAT_YEAR}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; };
  const ymdDoy = (ymd) => { let [, m, d] = ymd.split('-').map(Number); if (m === 2 && d === 29) d = 28; return Math.round((Date.UTC(HEAT_YEAR, m - 1, d) - Date.UTC(HEAT_YEAR, 0, 1)) / 864e5); };
  const DOY_MONTH = Array.from({ length: 365 }, (_, i) => Number(doyYmd(i).slice(5, 7)));
  // NEDO「日射量データベース閲覧システム」の斜面日射量の計算（solar_lib.js の calcShamen と同じ式）。値は MJ/㎡（1時間の積算）
  // 斜面日射量 ＝ 直達日射 ＋ 散乱日射（Perezモデル）＋ 地面の照り返し（アルベド0.2）。傾斜角は90°（窓）、方位角は南0°・西回り
  const RAD = Math.PI / 180;
  const PZ = { E: [1.056, 1.253, 1.586, 2.134, 3.23, 5.98, 10.08, 999999], F11: [-0.011, -0.038, 0.166, 0.419, 0.71, 0.857, 0.734, 0.421], F12: [0.748, 1.115, 0.909, 0.646, 0.025, -0.37, -0.073, -0.661], F13: [-0.08, -0.109, -0.179, -0.262, -0.29, -0.279, -0.228, 0.097], F21: [-0.048, -0.023, 0.062, 0.14, 0.243, 0.267, 0.231, 0.119], F22: [0.073, 0.106, -0.021, -0.167, -0.511, -0.792, -1.18, -2.125], F23: [-0.024, -0.037, -0.05, -0.042, -0.004, 0.076, 0.199, 0.446] };
  function nedoSlope(d2, d3, dayNo, hour, st, houi, sunrise, sunset) {
    const keisha = 90;
    const x = ((dayNo - 1) * 2 * Math.PI) / 365;
    const sekii = (0.006918 - 0.399912 * Math.cos(x) + 0.070257 * Math.sin(x) - 0.006758 * Math.cos(2 * x) + 0.000907 * Math.sin(2 * x)) / RAD;
    let off = 0.5; // 時刻は1時間の真ん中。日の出・日の入りのある時間は、日が出ている間の真ん中
    if (sunrise - Math.floor(sunrise) !== 0 && hour === Math.floor(sunrise) + 1) off = (hour - sunrise) / 2;
    if (sunset - Math.floor(sunset) === 0) { if (hour === Math.floor(sunset)) off = 0.5; } else if (hour === Math.floor(sunset) + 1) off = 1 - (sunset - (hour - 1)) / 2;
    const eth = (0.0172 + 0.4281 * Math.cos(x) - 7.3515 * Math.sin(x) - 3.3495 * Math.cos(2 * x) - 9.3619 * Math.sin(2 * x)) / 60;
    const jikaku = -(12 + off - hour - (st.lng * 24) / 360 + 9 - eth) * 15;
    const ci = Math.cos(st.lat * RAD), si = Math.sin(st.lat * RAD), cd = Math.cos(sekii * RAD), sd = Math.sin(sekii * RAD), cj = Math.cos(jikaku * RAD), sj = Math.sin(jikaku * RAD);
    const ck = Math.cos(keisha * RAD), sk = Math.sin(keisha * RAD), ch = Math.cos(houi * RAD), sh = Math.sin(houi * RAD);
    const cosTh = (si * ck - ci * sk * ch) * sd + (ci * ck + si * sk * ch) * cd * cj + cd * sk * sh * sj;
    const cosThz = si * sd + ci * cd * cj;
    const kodo = Math.PI / 2 - Math.acos(Math.max(-1, Math.min(1, cosThz)));
    // 直達
    let ib = d2 * cosTh / cosThz; if (cosTh < 0 || cosThz < 0) ib = 0;
    // 散乱（Perez）
    let is = 0, isC = 0;
    if (kodo < Math.PI / 2 && Math.sin(kodo) >= 0.001 && d3 >= 0.000001 && kodo > 0) {
      const TH = Math.acos(Math.max(-1, Math.min(1, cosTh))), A = 25 * RAD;
      const eps = (d3 + d2 / Math.sin(kodo)) / d3;
      let k = 7; for (let i = 0; i < 8; i++) if (eps <= PZ.E[i]) { k = i; break; }
      let am = Math.pow(Math.sin(kodo) + 0.15 * Math.pow(kodo / RAD + 3.885, -1.253), -1) * Math.pow(1 - st.elev / 44308, 5.257);
      if (am < 1) am = 1;
      const ion = 4.97 * (1 + 0.033 * Math.cos((2 * Math.PI * (dayNo - 2)) / 365));
      const dl = (d3 * am) / ion, z = Math.PI / 2 - kodo;
      const f1 = PZ.F11[k] + PZ.F12[k] * dl + PZ.F13[k] * z, f2 = PZ.F21[k] + PZ.F22[k] * dl + PZ.F23[k] * z;
      let ph = 1; if (z >= Math.PI / 2 - A) ph = (Math.PI / 2 - z + A) / (2 * A);
      const pc = (Math.PI / 2 - TH + A) / (2 * A);
      const xc = TH < Math.PI / 2 - A ? ph * Math.cos(TH) : TH <= Math.PI / 2 + A ? ph * pc * Math.sin(pc * A) : 0;
      const xh = z < Math.PI / 2 - A ? Math.cos(z) : ph * Math.sin(ph * A);
      is = d3 * (0.5 * (1 + ck) * (1 - f1) + f1 * (xc / xh) + f2 * sk);
      isC = Math.max(0, Math.min(Math.max(0, is), d3 * f1 * (xc / xh))); // 太陽のまわりから来る分（直達と同じ向きなので、影も直達と同じに扱う）
    }
    // 地面の照り返し（積雪がないときのアルベド0.2）
    const ir = Math.max(0, (d2 + d3) * 0.2 * (1 - ck) / 2);
    return { ib: Math.max(0, ib), is: Math.max(0, is), isC, ir, mid: hour - off, cos: Math.max(0, Math.min(1, cosTh)) }; // mid：太陽の位置を出す時刻（時）
  }
  /** 熱の計算用の判定点（横5×縦8、壁から0.3m外側）。庇の影の高さを細かくとらえる */
  function heatSamples(g, d) {
    const a = (g.normalAz * Math.PI) / 180, tx = Math.cos(a), ty = -Math.sin(a);
    const pts = [];
    for (let i = 0; i < 5; i++) for (let k = 0; k < 8; k++) { const u = (i + 0.5) / 5 - 0.5, v = (k + 0.5) / 8 - 0.5; pts.push({ x: g.x + tx * u * d.w, y: g.y + ty * u * d.w, z: g.z + v * d.h }); }
    return pts;
  }
  // 計算結果：1時間ごと（8760）の 直達（影なし）・散乱＋照り返し（W/㎡）、日が当たる割合
  let heatCache = new Map(), heatCacheRef = null;
  const heatJobs = new Map();
  const heatKey = (g, d, st) => `n4|${st.code}|${g.x.toFixed(2)}|${g.y.toFixed(2)}|${g.z.toFixed(2)}|${g.normalAz.toFixed(1)}|${d.w}|${d.h}`;
  function heatGet(g, d, st) {
    if (heatCacheRef !== S.buildings) { heatCache = new Map(); heatCacheRef = S.buildings; heatJobs.clear(); }
    return heatCache.get(heatKey(g, d, st)) || null;
  }
  // ---------- 窓の1年分の日当たり（影）をブラウザに保存して使い回す ----------
  // 窓の位置・大きさ・向きと、窓から100m以内の建物（バルコニー・庇・袖壁なども建物として入る）が同じなら、前回の計算結果を使う
  const LIT_PFX = 'fslit1:', LIT_IDX = 'fslit1-idx', LIT_MAX = 250, LIT_R = 100; // 1窓 約12KB × 250 ≒ 3MB
  const fnv = (str, h = 0x811c9dc5) => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  // PLATEAUの建物はデータの値のまま、計画建物・地図にない建物・付属物と窓は地盤（S.groundZ）からの高さで比べる
  // （地盤の標高を取り直して数cmずれても、計画建物と窓は一緒に動くので同じとみなす。地盤は0.5m単位）
  function litEnvSig(g, d) {
    const gz = S.groundZ ?? 0, low = g.z - d.h / 2 - 0.2, r1 = (v) => (Math.round(v * 10) / 10).toFixed(1), parts = [`G${Math.round(gz * 2) / 2}`, `W${r1(g.z - gz)}`];
    for (const b of S.buildings) {
      if (b.deleted) continue;
      const bb = b.bbox; if (bb && (Math.max(bb[0] - g.x, g.x - bb[2], 0) ** 2 + Math.max(bb[1] - g.y, g.y - bb[3], 0) ** 2) > LIT_R * LIT_R) continue;
      const ps = b.parts || [b];
      if (Math.max(...ps.map((p) => p.top ?? b.top ?? 0)) < low) continue; // 窓より低い建物は影を落とさない
      const z0 = b.kind ? gz : 0;
      if (b.roof) parts.push(`R/${r1(b.roof.eave ?? 0)}/${r1(b.roof.ridge ?? 0)}/${b.roof.type || ''}/${b.roof.dir ?? ''}`);
      for (const p of ps) parts.push(`${r1((p.base ?? b.base ?? 0) - z0)}/${r1((p.top ?? b.top ?? 0) - z0)}/${(p.xy || b.xy || []).map(([x, y]) => `${r1(x)},${r1(y)}`).join(';')}`);
    }
    parts.sort();
    const all = parts.join('|');
    return `${fnv(all).toString(36)}${fnv(all, 0x12345678).toString(36)}${parts.length.toString(36)}`;
  }
  const litStat = { hit: 0, miss: 0 };
  const litIdx = () => { try { return JSON.parse(localStorage.getItem(LIT_IDX) || '{}') || {}; } catch { return {}; } };
  function litLoad(k) {
    try {
      const v = localStorage.getItem(LIT_PFX + k); if (!v) return null;
      const bin = atob(v), n = bin.length; if (n !== 8760) return null;
      const lit = new Float32Array(8760); for (let i = 0; i < n; i++) lit[i] = bin.charCodeAt(i) / 40;
      const idx = litIdx(); idx[k] = Date.now(); localStorage.setItem(LIT_IDX, JSON.stringify(idx));
      return lit;
    } catch { return null; }
  }
  function litSave(k, lit) {
    try {
      let bin = ''; for (let i = 0; i < 8760; i++) bin += String.fromCharCode(Math.max(0, Math.min(40, Math.round(lit[i] * 40))));
      const idx = litIdx(); idx[k] = Date.now();
      const keys = Object.keys(idx).sort((a, b) => idx[a] - idx[b]);
      while (keys.length > LIT_MAX) { const o = keys.shift(); delete idx[o]; localStorage.removeItem(LIT_PFX + o); }
      for (let t = 0; t < 3; t++) {
        try { localStorage.setItem(LIT_PFX + k, btoa(bin)); break; } catch { const o = keys.shift(); if (!o || o === k) return; delete idx[o]; localStorage.removeItem(LIT_PFX + o); } // 容量いっぱいなら古いものから消す
      }
      localStorage.setItem(LIT_IDX, JSON.stringify(idx));
    } catch { /* 保存できない環境 */ }
  }
  /** 1年分（8760時間）を計算する。重いので5日ずつ区切って画面を止めない */
  /**
   * 窓から見える空と地面（周りの建物・バルコニー・庇で狭くなる分）。散乱光と照り返しに掛ける。
   * sky：空全体から一様に来る光のうち、窓に届く割合（何もなければ1）。
   * 地面：窓の高さ h から見える地面を、見える量が同じになる3つの帯（窓から 0.66h・1.73h・5.9h の位置）で代表させる。
   *   gDif：その地面が空からの光を受ける割合（見えない帯は0）、groundLit(sun)：その時刻に日が当たっている割合
   */
  function viewFactors(g, pts, L) {
    const R = Math.PI / 180, cells = [];
    let sw = 0, sv = 0;
    for (let da = -75; da <= 75; da += 15) for (let al = 5; al < 90; al += 10) {
      const w = Math.cos(al * R) ** 2 * Math.cos(da * R); // 垂直な面に届く量の重み
      winLight(g, pts, { altitude: al, azimuth: (((g.normalAz + da) % 360) + 360) % 360 }, cells, L);
      sw += w; sv += w * (cells.length ? cells.filter(Boolean).length / cells.length : 0);
    }
    const a = g.normalAz * R, nx = Math.sin(a), ny = Math.cos(a);
    const near = S.buildings.filter((b) => !b.deleted && b.bbox && Math.hypot(Math.max(b.bbox[0] - g.x, g.x - b.bbox[2], 0), Math.max(b.bbox[1] - g.y, g.y - b.bbox[3], 0)) <= 150);
    // 窓の付いている建物（窓のすぐ内側の点を含む建物）。その足元を地面の高さにする
    const hx = g.x - nx * 0.8, hy = g.y - ny * 0.8;
    const hosts = near.filter((b) => b.kind !== 'attach' && b.xy && pointInRing(hx, hy, b.xy));
    const zg = hosts.length ? Math.min(...hosts.map((b) => b.base)) : (S.groundZ ?? g.z - 1.5);
    const hostIds = new Set(hosts.map((b) => b.id));
    const h = Math.max(0.5, g.z - zg);
    const gp = [0.66, 1.73, 5.9].map((k) => {
      const x = k * h, px = g.x + nx * x, py = g.y + ny * x, t = h / x;
      // 地面の点から窓が見えるか（間に建物・バルコニー・庇がないか）。窓の付いている建物の本体は数えない
      let vis = 1;
      for (const b of near) {
        if (hostIds.has(b.id)) continue;
        for (const p of b.parts || [b]) {
          if (!p.xy || p.top <= zg + 0.05) continue;
          const s0 = Math.max(0, (p.base ?? b.base) - zg) / t, s1 = Math.min((p.top - zg) / t, x);
          if (s1 > s0 && pointInShadow(px, py, p.xy, { s0, s1, dx: nx, dy: ny })) { vis = 0; break; }
        }
        if (!vis) break;
      }
      const GL = vis ? shadeList(px, py, 0, zg + 0.05, near) : null;
      let gw = 0, gv = 0; // その地面の点から見える空（水平な面に届く量の重み）
      if (vis) for (let az = 15; az < 360; az += 30) for (const al of [10, 30, 50, 70]) { const w = Math.sin(al * R) * Math.cos(al * R); gw += w; if (litBy(GL, px, py, zg + 0.05, { altitude: al, azimuth: az })) gv += w; }
      return { px, py, vis, GL, sky: gw ? gv / gw : 0 };
    });
    return {
      sky: sw ? sv / sw : 1, gAny: gp.some((q) => q.vis), gDif: gp.reduce((t, q) => t + q.vis * q.sky, 0) / gp.length,
      groundLit: (sun) => (sun && sun.altitude > 0 ? gp.reduce((t, q) => t + (q.vis && litBy(q.GL, q.px, q.py, zg + 0.05, sun) ? 1 : 0), 0) / gp.length : 0),
    };
  }
  /**
   * 外壁と屋根に当たる日射（1時間ごと、W/㎡）。wall：外壁全体の面積で平均した値、roof：屋根（水平面として）の値。
   * 外壁は階ごと・辺ごとに6点、屋根は建物の上の5点で、周りの建物の影を窓と同じ方法で求める。
   */
  let opaqueCache = new Map(), opaqueRef = null;
  // ---------- 外壁・屋根の日射（1年分）をブラウザ（IndexedDB）に保存して使い回す ----------
  // 建物の形・高さ・屋根と、100m以内の建物（バルコニー・庇なども）が同じなら、前回の結果を使う
  let opqDb = null;
  const opqOpen = () => (opqDb ||= new Promise((res, rej) => { const r = indexedDB.open('fujiya-sunlight-cache', 1); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('opq')) r.result.createObjectStore('opq'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  async function opqGet(k) { try { const db = await opqOpen(); return await new Promise((res) => { const q = db.transaction('opq').objectStore('opq').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; } }
  async function opqPut(k, v) { try { const db = await opqOpen(); db.transaction('opq', 'readwrite').objectStore('opq').put({ ...v, t: Date.now() }, k); } catch { /* 保存できない環境 */ } }
  function opqKey(b, st) {
    const bb = b.bbox || [0, 0, 0, 0], g = { x: (bb[0] + bb[2]) / 2, y: (bb[1] + bb[3]) / 2, z: (S.groundZ ?? 0) - 50 }; // 低い建物も含めるため z を下げる
    return `opq1|${st.code}|${b.id}|${litEnvSig(g, { h: 0 })}`;
  }
  function opaqueRun(b, st, onProgress) {
    if (opaqueRef !== S.buildings) { opaqueCache = new Map(); opaqueRef = S.buildings; }
    const key = `${st.code}|${b.id}`;
    if (opaqueCache.has(key)) return opaqueCache.get(key);
    const ref = S.buildings, pk = opqKey(b, st);
    const job = (async () => {
      const saved = await opqGet(pk);
      if (saved?.wall?.length === 8760 && saved?.roof?.length === 8760) return { wall: saved.wall, roof: saved.roof, n: saved.n, areaAll: saved.areaAll, cached: true }; // 前回と同じ条件：保存した結果
      const data = await loadMetpv(st.code);
      const lv = (b.levelParts || [{ xy: b.xy, base: b.base, top: b.roof ? b.base + b.roof.eave : b.top }]);
      let faces = [];
      for (const p of lv) {
        const xy = p.xy, h = p.top - p.base; if (!(h > 0.3)) continue;
        let ar = 0; for (let i = 0; i < xy.length; i++) { const a = xy[i], c = xy[(i + 1) % xy.length]; ar += a[0] * c[1] - c[0] * a[1]; }
        const sg = ar > 0 ? 1 : -1;
        for (let i = 0; i < xy.length; i++) {
          const a = xy[i], c = xy[(i + 1) % xy.length], ex = c[0] - a[0], ey = c[1] - a[1], L = Math.hypot(ex, ey); if (L < 0.3) continue;
          const nx = (sg * ey) / L, ny = (-sg * ex) / L, az = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360;
          const g = { x: (a[0] + c[0]) / 2 + nx * 0.3, y: (a[1] + c[1]) / 2 + ny * 0.3, z: p.base + h / 2, normalAz: az }, pts = [];
          for (const u of [1 / 6, 1 / 2, 5 / 6]) for (const v of [0.25, 0.75]) pts.push({ x: a[0] + ex * u + nx * 0.3, y: a[1] + ey * u + ny * 0.3, z: p.base + h * v });
          faces.push({ g, pts, area: L * h });
        }
      }
      const areaAll = faces.reduce((t, f) => t + f.area, 0) || 1;
      faces = faces.sort((p, q) => q.area - p.area).slice(0, 24); // 細かい辺が多い建物は、大きい面から24面まで（残りは平均と同じとみなす）
      const areaUse = faces.reduce((t, f) => t + f.area, 0) || 1;
      // 屋根の上の点（建物のいちばん高いところの少し上）
      const R = lv[lv.length - 1].xy, rz = Math.max(b.top, ...lv.map((p) => p.top)) + 0.2, rp = [];
      { let cx = 0, cy = 0; for (const [x, y] of R) { cx += x; cy += y; } cx /= R.length; cy /= R.length; rp.push([cx, cy]); for (const [x, y] of R.slice(0, 8)) rp.push([(x + cx) / 2, (y + cy) / 2]); }
      const roofPts = rp.filter(([x, y]) => pointInRing(x, y, R)).slice(0, 5); if (!roofPts.length) roofPts.push(rp[0]);
      const near = S.buildings.filter((o) => !o.deleted && o.bbox && o.top > rz && Math.hypot(Math.max(o.bbox[0] - rp[0][0], rp[0][0] - o.bbox[2], 0), Math.max(o.bbox[1] - rp[0][1], rp[0][1] - o.bbox[3], 0)) <= 300);
      for (const f of faces) { f.L = winShade(f.g, f.pts); f.vf = viewFactors(f.g, f.pts, f.L); }
      const roofL = roofPts.map(([x, y]) => shadeList(x, y, 0, rz, near));
      const wall = new Float32Array(8760), roof = new Float32Array(8760), W = 1e6 / 3600, cells = [];
      for (let doy = 0; doy < 365; doy++) {
        const ymd = doyYmd(doy), t = stDay(st, ymd), sr = t.sunrise / 60, ss = t.sunset / 60;
        for (let j = 0; j < 24; j++) {
          const i = doy * 24 + j, d2 = data[i] / 100, d3 = data[8760 + i] / 100;
          if (!d2 && !d3) continue;
          let sun = null, sw = 0;
          for (const f of faces) {
            const r = nedoSlope(d2, d3, doy + 1, j + 1, st, f.g.normalAz - 180, sr, ss);
            if (!sun && d2 > 0) sun = stSun(st, ymd, i, r.mid);
            let lit = 0;
            if (r.ib > 0) { winLight(f.g, f.pts, sun, cells, f.L); lit = cells.length ? cells.filter(Boolean).length / cells.length : 0; }
            const gl = d2 > 0 && f.vf.gAny ? f.vf.groundLit(sun) : 0;
            const refl = (r.ir * (d2 * gl + d3 * f.vf.gDif)) / (d2 + d3);
            sw += f.area * (r.ib * lit + (r.is - r.isC) * f.vf.sky + r.isC * (r.ib > 0 ? lit : f.vf.sky) + refl);
          }
          wall[i] = (sw / areaUse) * W;
          let rl = 0; if (d2 > 0 && sun) { roofPts.forEach(([x, y], q) => { if (litBy(roofL[q], x, y, rz, sun)) rl++; }); rl /= roofPts.length; }
          roof[i] = (d2 * rl + d3) * W;
        }
        if (doy % 10 === 9) { onProgress?.(doy + 1); await breathe(); if (S.buildings !== ref) throw new Error('stale'); }
      }
      const out = { wall, roof, n: faces.length, areaAll };
      opqPut(pk, out);
      return out;
    })();
    job.catch(() => { opaqueCache.delete(key); });
    opaqueCache.set(key, job);
    return job;
  }
  function heatRun(g, d, st, onProgress) {
    if (heatCacheRef !== S.buildings) { heatCache = new Map(); heatCacheRef = S.buildings; heatJobs.clear(); }
    const key = heatKey(g, d, st);
    if (heatJobs.has(key)) return heatJobs.get(key);
    const ref = S.buildings;
    const job = (async () => {
      const [data, temp] = await Promise.all([loadMetpv(st.code), loadTemp(st.code)]);
      const pts = heatSamples(g, d), cells = [];
      const litKey = `${st.code}|${g.x.toFixed(1)}|${g.y.toFixed(1)}|${g.normalAz.toFixed(0)}|${d.w}|${d.h}|${litEnvSig(g, d)}`, saved = litLoad(litKey);
      if (saved) litStat.hit++; else litStat.miss++;
      const dir = new Float32Array(8760), dif = new Float32Array(8760), lit = saved || new Float32Array(8760), ia = new Float32Array(8760).fill(1);
      const W = 1e6 / 3600; // MJ/㎡（1時間の積算）→ W/㎡（1時間の平均）
      const L = winShade(g, pts), vf = viewFactors(g, pts, L);
      const houi = g.normalAz - 180;
      for (let doy = 0; doy < 365; doy++) {
        const ymd = doyYmd(doy), t = stDay(st, ymd);
        const sr = t.sunrise / 60, ss = t.sunset / 60;
        for (let j = 0; j < 24; j++) {
          const i = doy * 24 + j, d2 = data[i] / 100, d3 = data[8760 + i] / 100;
          if (!d2 && !d3) continue;
          const r = nedoSlope(d2, d3, doy + 1, j + 1, st, houi, sr, ss);
          dir[i] = r.ib * W; ia[i] = glassAngle(r.cos);
          const needG = d2 > 0 && vf.gAny, sun = (r.ib > 0 && !saved) || needG ? stSun(st, ymd, i, r.mid) : null;
          if (r.ib > 0 && !saved) {
            winLight(g, pts, sun, cells, L);
            lit[i] = cells.length ? cells.filter(Boolean).length / cells.length : 0;
          }
          // 散乱光：空全体から来る分は窓から見える空の割合、太陽のまわりから来る分は直達と同じ影。
          // 照り返し：窓から見える地面のうち、日が当たっている分（直達）と空が見えている分（散乱）
          const gl = needG ? vf.groundLit(sun) : 0;
          const refl = d2 + d3 > 0 ? (r.ir * (d2 * gl + d3 * vf.gDif)) / (d2 + d3) : 0;
          dif[i] = ((r.is - r.isC) * vf.sky + r.isC * (r.ib > 0 ? lit[i] : vf.sky) + refl) * W;
        }
        if (doy % (saved ? 73 : 5) === 4) { onProgress?.(doy + 1); await breathe(); if (S.buildings !== ref) throw new Error('stale'); }
      }
      const out = { dir, dif, lit, temp, ia };
      if (!saved) litSave(litKey, lit);
      heatCache.set(key, out);
      return out;
    })();
    job.catch(() => {}).finally(() => heatJobs.delete(key));
    heatJobs.set(key, job);
    return job;
  }
  // ガラスの入射角の補正（glassAngle・GLASS_DIFFUSE は sun.js）：直達は入射角ごとの比、散乱・照り返しは全方向の平均を掛ける
  const DIF_ANGLE = GLASS_DIFFUSE;
  const iaOf = (hr, i) => (hr.ia ? hr.ia[i] : 1);
  const hrGain = (hr, i) => hr.dir[i] * hr.lit[i] * iaOf(hr, i) + hr.dif[i] * DIF_ANGLE; // 窓1㎡のガラスを通る量（影と入射角を考えた平均、W/㎡。η を掛ける前）
  const kwh = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  /** 窓カードの「部屋に入る日射熱」欄 */
  /** その時間の室温（暖房期・冷房期以外は null＝冷暖房しないので熱貫流は数えない） */
  const roomTemp = (m) => (inMonths(m, season.h1, season.h2) ? season.tH : inMonths(m, season.c1, season.c2) ? season.tC : null);
  /** 窓の熱貫流（W/㎡）。プラス＝外から入る、マイナス＝外へ逃げる */
  const condOf = (hr, i, u) => {
    const m = DOY_MONTH[Math.floor(i / 24)], tr = roomTemp(m);
    if (tr == null) return 0;
    const v = u * (hr.temp[i] - tr);
    return inMonths(m, season.c1, season.c2) && !inMonths(m, season.h1, season.h2) && v < 0 ? 0 : v; // 冷房期は外のほうが暑い時間だけ数える（涼しい時間は冷房を止める・窓を開けるとみなす）
  };
  const sgn = (v, unit) => `${v >= 0 ? '＋' : '−'}${Math.abs(v) >= 100 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(Math.abs(v) >= 10 ? 1 : 2)} ${unit}`;
  // 窓の付属部材。f＝閉めたときに日射熱に掛ける倍率、u＝閉めたときのU値の倍率
  // 出典：国総研「自立循環型住宅への設計ガイドライン」第6章の実験（アルミ熱遮断＋普通複層、遮蔽物なし η0.71・U2.9）の比
  //   厚手カーテン（レース＋ドレープ）η0.40・U2.4、内付けブラインド45度 η0.45・U2.5、すだれ η0.23・U2.8、レースカーテンのU2.3
  //   レースカーテンの日射熱は、当社ブログに合わせて0.5（半減）。外付けブラインドはLIXILのη値の比（0.40→0.11）、雨戸・シャッターは省エネ基準の付属部材の熱抵抗ΔR＝0.10㎡K/W（閉めたときのU値＝1/(1/U＋0.10)。U2.33なら1.89で約0.81倍）。
  //   ※LIXILの表の「シャッター・雨戸付 2.11」は、1日の半分だけ閉めるとして平均した値（U＝0.5Ud＋0.5Ud,r）なので、夜だけ掛ける倍率には使わない
  //   ハニカムシェードは、ニチベイ「レフィーナ」ココン（不透明）の公表値（複層ガラスのみ η0.64・U3.5 → 付けて η0.26・U1.9）。もとのU値が小さい窓で効きすぎないように、U値は増える熱抵抗（1/1.9−1/3.5＝0.24㎡K/W）で計算する
  const INNER = { none: { name: 'なし', f: 1, u: 1 }, lace: { name: 'レースカーテン', f: 0.5, u: 2.3 / 2.9 }, thick: { name: '厚手カーテン（レースと併用）', f: 0.40 / 0.71, u: 2.4 / 2.9 }, blind: { name: '内付けブラインド（45度）', f: 0.45 / 0.71, u: 2.5 / 2.9 }, honey: { name: 'ハニカムシェード', f: 0.26 / 0.64, u: 1.9 / 3.5, dR: 1 / 1.9 - 1 / 3.5 } };
  const OUTER = { none: { name: 'なし', f: 1, u: 1 }, sudare: { name: 'すだれ・オーニング', f: 0.23 / 0.71, u: 2.8 / 2.9 }, eblind: { name: '外付けブラインド', f: 0.28, u: 1 }, shutter: { name: 'シャッター・雨戸（夜だけ）', f: 1, u: 1, dR: 0.10 } };
  /** 窓の向きで決める初期値：南東〜南〜南西向きは昼は開けて夜だけ厚手カーテン、それ以外は昼もレースカーテン、夜は厚手カーテン。
   *  シャッターは掃き出し窓・腰窓で幅1.2m以上のときだけ（夜だけ閉める） */
  const southish = (az) => az != null && ((az % 360) + 360) % 360 >= 112.5 && ((az % 360) + 360) % 360 <= 247.5;
  const accOf = (w, az) => {
    const door = isDoor(w);
    const defDay = southish(az) ? 'none' : 'lace', defNight = 'thick';
    const t = winType(w), dims = winDims(w);
    const defOut = !door && !w.room && canShutterT(t, dims.w) ? 'shutter' : 'none';
    const dk = door ? 'none' : INNER[w.innDay] ? w.innDay : defDay;
    const nk = door ? 'none' : INNER[w.innNight] ? w.innNight : defNight;
    let ok = door ? 'none' : OUTER[w.out] ? w.out : defOut;
    if (ok === 'shutter' && !canShutterT(t, dims.w)) ok = 'none'; // シャッターは幅1.2m以上の引き違いの窓（掃き出し窓・腰窓など）だけ
    const okF = (v) => Number.isFinite(v) && v > 0 && v <= 1, uI = (k) => (INNER[k].dR ? 1 / (1 + winU(w) * INNER[k].dR) : INNER[k].u);
    const iOn = !w.innOff && (dk !== 'none' || nk !== 'none'), oOn = ok !== 'none' && !w.outOff; // 「使う」のチェックを外すと、選んだ種類と倍率は残したまま計算から外す
    const dF = okF(w.innF) ? w.innF : INNER[dk].f, oF = ok === 'shutter' ? 1 : okF(w.outF) ? w.outF : OUTER[ok].f;
    return { dk, nk, ok, iOn, oOn, dFv: dF, oFv: oF, dF: iOn ? dF : 1, oF: oOn ? oF : 1, dU: iOn ? uI(dk) : 1, nU: iOn ? uI(nk) : 1, oU: oOn ? (OUTER[ok].dR ? 1 / (1 + winU(w) * OUTER[ok].dR) : OUTER[ok].u) : 1, iU: iOn ? Math.min(uI(dk), uI(nk)) : 1 };
  };
  const isCoolM = (m) => inMonths(m, season.c1, season.c2) && !inMonths(m, season.h1, season.h2);
  const isNight = (hr, i) => hr.dir[i] + hr.dif[i] <= 0;
  /**
   * 夏（冷房期）の日射と、対策ごとの効果。hr：その窓の1時間ごとの日射、area：窓の面積、cfg：冷房COP・電気代
   * 返り値：{ g0（何も付けないときに入る熱 kWh）, per（窓1㎡あたり）, level（2 大きい・1 ふつう・0 小さい）, peak（日がいちばん入る時間帯 [始まり, 終わり]）,
   *           rows：[{ k, name, f（日射の倍率）, kwh, cut（減る割合）, yen（冷房費の差・最大） }], cur（今の設定で入る熱 kWh） }
   */
  const SUMMER_OPT = [['lace', 'レースカーテン（内側）', INNER.lace.f], ['blind', '内付けブラインド（内側）', INNER.blind.f], ['sudare', 'すだれ・オーニング（外側）', OUTER.sudare.f], ['eblind', '外付けブラインド（外側）', OUTER.eblind.f]];
  function summerOf(w, g, hr, area, cfg) {
    const e = winEta(w), acc = accOf(w, g.normalAz), byH = new Array(24).fill(0); let g0 = 0, cur = 0;
    for (let i = 0; i < 8760; i++) { if (!isCoolM(DOY_MONTH[Math.floor(i / 24)])) continue; const v = hrGain(hr, i) * e; g0 += v; cur += v * solarF(hr, i, acc); byH[i % 24] += v; }
    g0 = (g0 / 1000) * area; cur = (cur / 1000) * area;
    const mx = Math.max(...byH), on = byH.map((v) => mx > 0 && v >= mx * 0.6), h0 = on.indexOf(true), h1 = on.lastIndexOf(true);
    const per = area > 0 ? g0 / area : 0, yen = (k) => (k / (cfg?.copC || 4)) * (cfg?.price || 32);
    return { g0, cur, per, level: g0 >= 100 ? 2 : g0 >= 40 ? 1 : 0, peak: h0 >= 0 ? [h0, h1 + 1] : null, yen0: yen(g0), rows: SUMMER_OPT.map(([k, name, f]) => ({ k, name, f, kwh: g0 * f, cut: 1 - f, yen: yen(g0 * (1 - f)) })) };
  }
  const SUMMER_LV = ['小さい', 'ふつう', '大きい'];
  /** 夏の日射の対策のおすすめ（文） */
  function summerAdvice(s) {
    const r = (k) => s.rows.find((x) => x.k === k), y = (v) => `約${Math.round(v / 10) * 10}円`;
    if (s.level === 2) return `外側で遮るのが効きます。すだれ・オーニングを付けると、この窓から入る夏の熱が約${Math.round(r('sudare').cut * 100)}%減ります（冷房費 ひと夏で最大${y(r('sudare').yen)}）。室内のカーテンだけだと約${Math.round(r('lace').cut * 100)}%です。`;
    if (s.level === 1) return `レースカーテンを閉めると約${Math.round(r('lace').cut * 100)}%、すだれ・オーニングなら約${Math.round(r('sudare').cut * 100)}%減ります（冷房費 ひと夏で最大${y(r('sudare').yen)}）。`;
    return '夏に入る熱は小さい窓です。特別な対策はいりません。';
  }
  /** 夏の日射と対策の欄（窓1つ分） */
  function summerBox(s) {
    const box = el('div', 'heat-tot cool summer-box');
    box.append(el('b', null, `夏の日射と対策（冷房期 ${season.c1}〜${season.c2}月）`));
    box.append(el('div', null, `何も付けないときに入る熱 ${kwh(s.g0)} kWh（窓1㎡あたり ${kwh(s.per)} kWh）：${SUMMER_LV[s.level]}${s.peak ? `・日がいちばん入るのは ${s.peak[0]}〜${s.peak[1]}時` : ''}`));
    const tb = el('table', 'load-table'), hd = el('tr'); for (const t of ['対策', '入る熱 kWh', '減る割合', `冷房費の差（${season.c1}〜${season.c2}月の合計・最大）`]) hd.append(el('th', null, t)); tb.append(hd);
    for (const r of s.rows) { const tr = el('tr'); for (const t of [r.name, kwh(r.kwh), `${Math.round(r.cut * 100)}%`, `約${Math.round(r.yen / 10) * 10}円`]) tr.append(el('td', null, t)); tb.append(tr); }
    const wr = el('div', 'load-table-wrap'); wr.append(tb);
    box.append(wr, el('div', 'heat-net', summerAdvice(s)), el('div', 'heat-sub', `今の設定で入る熱 ${kwh(s.cur)} kWh。冷房費の差は冷房期の合計で、入った熱をすべて冷房で取り除くとした場合の上限です（時間を決めて運転する場合は、これより小さくなります）。すだれ・外付けブラインドは夏の昼だけ閉める前提です。`));
    return box;
  }
  /** その時間に日射熱に掛ける倍率：昼の内側（1年中）、外側のすだれ・外付けブラインドは冷房期の昼だけ */
  const solarF = (hr, i, a) => {
    if (isNight(hr, i)) return 1;
    const m = DOY_MONTH[Math.floor(i / 24)];
    let f = a.dF * (a.wF ?? 1); // wF・wU：マンションの部屋の内窓（一戸建ては winEta・winU に入っている）
    if (isCoolM(m) && a.ok !== 'shutter') f *= a.oF;
    return f;
  };
  /** その時間のU値の倍率：昼は昼の内側、夜は夜の内側。外側はシャッターが夜だけ、すだれ等は冷房期の昼だけ */
  const uF = (hr, i, a) => {
    const m = DOY_MONTH[Math.floor(i / 24)], night = isNight(hr, i), coolDay = !night && isCoolM(m);
    const inner = night ? a.nU : a.dU;
    const outer = (a.ok === 'shutter' ? night : coolDay) ? a.oU : 1;
    return inner * outer * (a.wU ?? 1);
  };
  const winOpen = new Set(); // 開いている窓のカード（窓のID）
  let selWin = null, lastWinSun = null; // 選んでいる窓（3D表示で青く囲む）・最後に描いたときの太陽
  /** 窓を選ぶ（null で外す）。3D表示と地図の印に反映する */
  /** 窓の青い選択を外す（3Dの窓でない所・Escキー・ほかのタブ） */
  const clearWin = () => { if (selWin) setSelWin(null); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selWin && !LK && !e.target.closest?.('input, select, textarea')) clearWin(); });
  function setSelWin(id) {
    if (selWin === id) return;
    selWin = id;
    document.querySelectorAll('.win-marker').forEach((m) => m.classList.toggle('sel', m.dataset.wid === id));
    document.querySelectorAll('#winList .win-card').forEach((c) => c.classList.toggle('sel', c.dataset.wid === id));
    if (lastWinSun) allWindowsNow(lastWinSun);
  }
  const heatOpen = new Set(); // 熱の欄を開いている窓
  /** 窓カードの「窓の熱の出入り」欄 */
  function heatPanel(b, w, g) {
    const box = el('details', 'heat-box');
    box.append(el('summary', 'heat-title', '窓の熱の出入り（日射熱と熱貫流・目安）'));
    box.open = heatOpen.has(w.id); // 最初は閉じておく。開いた窓は描き直しても開いたまま
    let started = false;
    const start = () => { if (started || !box.open) return; started = true; init(); };
    box.addEventListener('toggle', () => { if (box.open) heatOpen.add(w.id); else heatOpen.delete(w.id); start(); });
    box.addEventListener('click', (ev) => ev.stopPropagation()); // 欄の中を押しても、窓の位置へ地図を動かさない
    const d = winDims(w), area = d.w * d.h;
    const st = nearestMetpv(S.target.lat, S.target.lng);
    // 設定を変えたら、この窓の欄だけを計算し直す（一覧全体は描き直さない）
    const loadRe = () => document.querySelector('#loadWrap .load-box')?._recalc?.(); // 窓の設定を変えたら、建物全体の冷暖房負荷も計算し直す
    const recalc = () => { saveWin(); const hr0 = heatGet(g, d, st); if (hr0 && typeof show === 'function') show(hr0); loadRe(); };
    const rebuild = () => { saveWin(); heatOpen.add(w.id); const nb = heatPanel(b, w, g); box.replaceWith(nb); loadRe(); accTags(w); C.scheduleDraw(); }; // 窓名の下の付属部材と3Dの部材も付け直す
    const live = (inp, ok, set, msg) => {
      let tm = null;
      inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { const v = Number(inp.value); if (inp.value !== '' && ok(v)) { set(v); recalc(); } }, 400); });
      inp.addEventListener('change', () => { const v = Number(inp.value); if (ok(v)) { clearTimeout(tm); set(v); recalc(); } else toast(msg); });
    };
    // ガラスの種類・η・U値
    const gsel = el('select');
    for (const [k, v] of Object.entries(GLASS)) { const o = el('option', null, `${v.name}（η${v.eta.toFixed(2)}）`); o.value = k; gsel.append(o); }
    gsel.value = GLASS[w.gl] ? w.gl : GLASS[perfNow()?.gl] ? perfNow().gl : GLASS_DEF;
    const num = (v, min, max, step) => { const i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = v; i.className = 'heat-eta'; return i; };
    const eta = num(winEta0(w).toFixed(2), '0.01', '1', '0.01');
    const uin = num(winU0(w).toFixed(2), '0.1', '10', '0.01');
    gsel.addEventListener('change', () => { w.gl = gsel.value; delete w.eta; rebuild(); });
    live(eta, (v) => v > 0 && v <= 1, (v) => { w.eta = v; }, 'η値は0.01〜1で入力してください');
    live(uin, (v) => v > 0 && v <= 10, (v) => { w.uv = v; }, 'U値は0.1〜10で入力してください');
    uin.addEventListener('change', () => { if (Number(uin.value) > 0 && Number(uin.value) <= 10 && !box.querySelector('.u-man-tag')) setTimeout(rebuild, 0); }); // 「手入力」の表示を出す
    const row = el('div', 'row wrap heat-row');
    const lab = (t, x, u) => { const l = el('label', 'inline', t); l.append(x); if (u) l.append(el('span', 'heat-unit', u)); return l; };
    // 手で入れたU値の表示と「プランの値に戻す」
    const uMan = () => {
      const f = el('span', 'u-man');
      if (!(Number.isFinite(w.uv) && w.uv > 0)) return f;
      const plan = isDoor(w) ? (perfNow()?.doorU ?? DOOR_U.k4.u) : (perfNow()?.winU ?? U_DEF);
      const rb = el('button', 'mini', `プランの値（${plan.toFixed(2)}）に戻す`); rb.type = 'button';
      rb.addEventListener('click', (ev) => { ev.stopPropagation(); delete w.uv; rebuild(); C.scheduleDraw(); });
      f.append(el('span', 'u-man-tag', '手入力'), rb);
      return f;
    };
    if (isDoor(w)) {
      const dsel = el('select'); for (const [k, v] of Object.entries(DOOR_U)) { const o = el('option', null, `${v.name}（U値${v.u.toFixed(2)}）`); o.value = k; dsel.append(o); }
      const o2 = el('option', null, '手入力'); o2.value = ''; dsel.append(o2);
      dsel.value = Object.keys(DOOR_U).find((k) => Math.abs(DOOR_U[k].u - winU(w)) < 1e-6) ?? '';
      dsel.addEventListener('change', () => { if (dsel.value) w.uv = DOOR_U[dsel.value].u; rebuild(); });
      row.append(lab('ドア ', dsel), lab('U値 ', uin, 'W/㎡K'), uMan());
      box.append(row, el('div', 'heat-sub', '玄関ドアはガラス部分がほとんどないので、日射熱は0として熱貫流だけを計算します。'));
    } else {
    row.append(lab('ガラス ', gsel), lab('η値 ', eta), lab('U値 ', uin, 'W/㎡K'), uMan());
    box.append(row);
    { const sl = el('select'); for (const [a, v] of Object.entries(INW)) { const o = el('option', null, v.name); o.value = a; sl.append(o); } sl.value = inwOf(w) ? w.inw : 'none'; sl.addEventListener('change', () => { if (sl.value === 'none') delete w.inw; else w.inw = sl.value; rebuild(); }); const r = el('div', 'row wrap heat-row'); r.append(lab('内窓 ', sl)); if (inwOf(w)) r.append(el('span', 'heat-sub', `内窓を入れた値：η ${winEta(w).toFixed(2)}・U値 ${winU(w).toFixed(2)}（上のη値・U値は外側の窓だけの値）`)); box.append(r); }
    // 付属部材（内側・外側）
    const acc0 = accOf(w, g.normalAz);
    const accSel = (tbl, cur, skip) => { const sl = el('select'); for (const [k, v] of Object.entries(tbl)) { if (skip?.(k)) continue; const o = el('option', null, v.name); o.value = k; sl.append(o); } sl.value = cur; return sl; };
    const canShutter = canShutterT(winType(w), winDims(w).w);
    const dsel = accSel(INNER, acc0.dk), nsel = accSel(INNER, acc0.nk), osel = accSel(OUTER, acc0.ok, (k) => k === 'shutter' && !canShutter);
    const iF = num(acc0.dFv.toFixed(2), '0.05', '1', '0.05'), oF = num(acc0.oFv.toFixed(2), '0.05', '1', '0.05');
    // 窓ごとに直した項目は記録しておき、一括設定で上書きしないようにする（day：内側・昼、night：内側・夜、out：外側）
    const man = (...ks) => { w.manAcc = { ...(w.manAcc || {}) }; for (const k of ks) w.manAcc[k] = true; }; // 印は rebuild で付け直す
    const chk = (on, dis, key) => { const c = el('input'); c.type = 'checkbox'; c.checked = on; c.disabled = dis; c.title = '使う（外しても種類と倍率は残ります）'; c.addEventListener('change', () => { if (c.checked) delete w[key]; else w[key] = true; if (key === 'innOff') man('day', 'night'); else man('out'); rebuild(); }); return c; };
    const ic = chk(!w.innOff, acc0.dk === 'none' && acc0.nk === 'none', 'innOff'), oc = chk(!w.outOff, acc0.ok === 'none', 'outOff');
    oF.disabled = acc0.ok === 'shutter' || acc0.ok === 'none'; iF.disabled = acc0.dk === 'none';
    dsel.addEventListener('change', () => { w.innDay = dsel.value; delete w.innF; delete w.innOff; man('day'); rebuild(); });
    nsel.addEventListener('change', () => { w.innNight = nsel.value; delete w.innOff; man('night'); rebuild(); });
    osel.addEventListener('change', () => { w.out = osel.value; delete w.outF; delete w.outOff; man('out'); rebuild(); });
    live(iF, (v) => v > 0 && v <= 1, (v) => { w.innF = v; man('day'); }, '倍率は0.05〜1で入力してください');
    live(oF, (v) => v > 0 && v <= 1, (v) => { w.outF = v; man('out'); }, '倍率は0.05〜1で入力してください');
    const manTag = (k) => (w.manAcc?.[k] ? [el('span', 'u-man-tag', '個別')] : []);
    const row2 = el('div', 'row wrap heat-row');
    const useLab = (c) => { const l = el('label', 'inline heat-use'); l.append(c, el('span', null, '使う')); return l; };
    const r2a = el('div', 'row wrap heat-row'), r2b = el('div', 'row wrap heat-row');
    r2a.append(useLab(ic), lab('内側 昼 ', dsel), ...manTag('day'), lab('日射×', iF), lab(' 夜 ', nsel), ...manTag('night'));
    r2b.append(useLab(oc), lab('外側 ', osel), ...manTag('out'), lab('日射×', oF));
    if (w.innOff) r2a.classList.add('off'); if (w.outOff) r2b.classList.add('off');
    row2.append(r2a, r2b);
    box.append(row2, el('div', 'heat-sub', `初期値：南東〜南西向きの窓は昼はカーテンを開け、夜は厚手カーテン。それ以外の向きは昼もレースカーテン、夜は厚手カーテン。シャッターは幅1.2m以上の引き違いの窓（掃き出し窓・腰窓など）だけで夜に閉めます。すだれ・外付けブラインドは冷房期の昼だけ閉めます。閉めている間はU値も下がります。倍率は国総研の実験値の比（レースカーテンの日射熱は0.5、ハニカムシェードはニチベイ「レフィーナ」不透明生地の公表値）です。`));
    }
    const res = el('div', 'heat-res'); box.append(res);
    const show = (hr) => {
      res.replaceChildren();
      const e = winEta(w), u = winU(w), acc = accOf(w, g.normalAz);
      const doy = ymdDoy(S.ymd), [, mm, dd] = S.ymd.split('-').map(Number), tr = roomTemp(mm);
      const pick = (bar, c, info, text) => { bar.querySelectorAll('.hb.sel').forEach((x) => x.classList.remove('sel')); c.classList.add('sel'); info.className = 'heat-pick'; info.textContent = text; };
      /** 上向き（日射で入る）と下向き（熱貫流）の棒 */
      /** 上：日射で入る熱＋熱貫流で入る熱（積み上げ）、下：熱貫流で逃げる熱 */
      const bars = (cls, items, scale) => {
        const bar = el('div', `heat-bars2 ${cls}`);
        for (const it of items) {
          const c = el('div', `hb${it.cls ? ' ' + it.cls : ''}`);
          const up = el('div', 'up'), dn = el('div', 'dn');
          const stack = el('div', 'stk'); // 下から日射→熱貫流（入る）の順に積む
          const fg = el('i', 'g'), fi = el('i', `${it.cool ? 'cool' : 'warm'} in`), fo = el('i', it.cool ? 'cool' : 'warm');
          fg.style.height = `${Math.max(0, it.gain) / scale * 100}%`;
          fi.style.height = `${Math.max(0, it.cIn) / scale * 100}%`;
          fo.style.height = `${Math.max(0, -it.cOut) / scale * 100}%`;
          stack.append(fi, fg); up.append(stack); dn.append(fo);
          c.append(up, dn, el('span', null, it.label)); c.title = it.title || '';
          c.addEventListener('click', (ev) => { ev.stopPropagation(); it.onPick(c); });
          bar.append(c);
        }
        return bar;
      };
      // ---- 選んだ日（時刻別） ----
      const dayG = [], dayC = [];
      for (let j = 0; j < 24; j++) { const i = doy * 24 + j; dayG.push(hrGain(hr, i) * e * solarF(hr, i, acc)); dayC.push(condOf(hr, i, u * uF(hr, i, acc))); }
      const sG = dayG.reduce((s, v) => s + v, 0) / 1000, sC = dayC.reduce((s, v) => s + v, 0) / 1000;
      res.append(el('div', 'win-sum', `${mm}月${dd}日 日射で入る熱：この窓で ${kwh(sG * area)} kWh（窓1㎡あたり ${kwh(sG)} kWh/㎡）`));
      if (tr == null) res.append(el('div', 'win-sum', `熱貫流：${mm}月は暖房期・冷房期ではないので数えていません`));
      else res.append(el('div', 'win-sum', `熱貫流（室温${tr}℃）：この窓で ${sgn(sC * area, 'kWh')}　→ 差し引き ${sgn((sG + sC) * area, 'kWh')}`));
      const dscale = Math.max(...dayG.map((g2, j) => g2 + Math.max(0, dayC[j])), ...dayC.map((v) => -v), 1);
      const dInfo = el('div', 'heat-pick hint', '棒を押すと、その1時間の数字が出ます');
      const ditems = [];
      for (let j = 0; j < 24; j++) {
        const i = doy * 24 + j;
        ditems.push({ cool: inMonths(mm, season.c1, season.c2), gain: dayG[j], cIn: Math.max(0, dayC[j]), cOut: Math.min(0, dayC[j]), label: j % 3 === 0 ? String(j) : '', title: `${j}時〜${j + 1}時`, onPick: (c) => {
          const lp = Math.round(hr.lit[i] * 100);
          const cT = tr == null ? '熱貫流は数えていません' : `外気温 ${hr.temp[i].toFixed(1)}℃・熱貫流 この窓で ${sgn(dayC[j] * area, 'W')} → 差し引き ${sgn((dayG[j] + dayC[j]) * area, 'W')}`;
          pick(dbar, c, dInfo, `${mm}月${dd}日 ${j}時〜${j + 1}時：斜面日射量 ${Math.round(hr.dir[i] + hr.dif[i])} W/㎡（直達 ${Math.round(hr.dir[i])}・散乱と照り返し ${Math.round(hr.dif[i])}〔周りの建物で空と地面が隠れる分を引いた値〕）、直達が当たる割合 ${lp}％ → 日射で入る熱 この窓で ${Math.round(dayG[j] * area)} W（窓1㎡あたり ${Math.round(dayG[j])} W/㎡）／${cT}`);
        } });
      }
      const dbar = bars('heat-day', ditems, dscale);
      res.append(dbar, el('div', 'heat-sub', '上＝部屋に入る熱（日射＋熱貫流で入る分を薄い色で積み上げ）、下＝熱貫流で逃げる熱'), dInfo);
      // ---- 選んでいる時刻（W）：講座の負荷計算と同じ並び（12:00なら11時〜12時の1時間の値） ----
      const tw = el('div', 'heat-w');
      const renderW = () => {
        const j = Math.min(23, Math.max(0, Math.ceil(S.minutes / 60) - 1)), i = doy * 24 + j;
        const slopeW = hr.dir[i] + hr.dif[i], litA = area * hr.lit[i], sf = solarF(hr, i, acc), uu = u * uF(hr, i, acc), wNow = (hr.dir[i] * litA * iaOf(hr, i) + hr.dif[i] * area * DIF_ANGLE) * e * sf;
        const to = hr.temp[i], cW = condOf(hr, i, uu) * area, coolSkip = tr != null && inMonths(mm, season.c1, season.c2) && !inMonths(mm, season.h1, season.h2) && to < tr;
        const lines = [
          el('div', 'win-sum', `${mm}月${dd}日 ${j}時〜${j + 1}時：日射で入る熱 約 ${Math.round(wNow)} W${tr == null ? '' : `／熱貫流 ${sgn(cW, 'W')}／差し引き ${sgn(wNow + cW, 'W')}`}`),
          el('div', 'heat-sub', `日射：（直達 ${Math.round(hr.dir[i])} W/㎡ × 日が当たる面積 ${litA.toFixed(2)}㎡ × 入射角の補正 ${iaOf(hr, i).toFixed(2)} ＋ 散乱と照り返し ${Math.round(hr.dif[i])} W/㎡ × ${area.toFixed(2)}㎡ × ${DIF_ANGLE}）× η ${e.toFixed(2)}${sf < 1 ? ` × 付属部材 ${sf.toFixed(2)}` : ''} ＝ ${Math.round(wNow)} W（斜面日射量 ${Math.round(slopeW)} W/㎡）`),
        ];
        lines.push(el('div', 'heat-sub', tr == null ? `熱貫流：${mm}月は冷暖房しない月として数えていません（外気温 ${to.toFixed(1)}℃）` : (coolSkip ? `熱貫流：外気温 ${to.toFixed(1)}℃が室温 ${tr}℃より低いので、冷房を止める時間として数えていません（0 W）` : `熱貫流：U値 ${uu.toFixed(2)}${uu < u ? `（カーテン・シャッターを閉めて ${u.toFixed(2)}→${uu.toFixed(2)}）` : ''} × ${area.toFixed(2)}㎡ ×（外気温 ${to.toFixed(1)}℃ − 室温 ${tr}℃）＝ ${sgn(cW, 'W')}`)));
        tw.replaceChildren(...lines);
      };
      renderW(); box._renderW = renderW; // 時刻を動かしたら書き直す
      res.append(tw);
      // ---- 月別 ----
      const monG = new Array(12).fill(0), monC = new Array(12).fill(0), monIn = new Array(12).fill(0), monOut = new Array(12).fill(0);
      for (let i = 0; i < 8760; i++) { const k = DOY_MONTH[Math.floor(i / 24)] - 1; monG[k] += hrGain(hr, i) * e * solarF(hr, i, acc); const cv = condOf(hr, i, u * uF(hr, i, acc)); monC[k] += cv; if (cv > 0) monIn[k] += cv; else monOut[k] += cv; }
      for (let k = 0; k < 12; k++) { monG[k] /= 1000; monC[k] /= 1000; monIn[k] /= 1000; monOut[k] /= 1000; } // kWh/㎡
      const mscale = Math.max(...monG.map((g2, k) => g2 + monIn[k]), ...monOut.map((v) => -v), 0.001);
      const mInfo = el('div', 'heat-pick hint', '棒を押すと、その月の数字が出ます');
      const mitems = monG.map((v, k) => {
        const m = k + 1, c2 = monC[k], trm = roomTemp(m);
        return { cool: inMonths(m, season.c1, season.c2), gain: v, cIn: monIn[k], cOut: monOut[k], label: String(m), cls: inMonths(m, season.h1, season.h2) ? 'heat-h' : inMonths(m, season.c1, season.c2) ? 'heat-c' : '', title: `${m}月`, onPick: (c) => pick(mbar, c, mInfo, `${m}月：日射で入る熱 この窓で ${kwh(v * area)} kWh（窓1㎡あたり ${kwh(v)} kWh/㎡、η掛け前の日射量 ${kwh(v / e)} kWh/㎡）／${trm == null ? '熱貫流は数えていません（冷暖房しない月）' : `熱貫流（室温${trm}℃）この窓で 入る ${kwh(monIn[k] * area)} kWh・逃げる ${kwh(-monOut[k] * area)} kWh（合計 ${sgn(c2 * area, 'kWh')}）→ 差し引き ${sgn((v + c2) * area, 'kWh')}`}`) };
      });
      const mbar = bars('heat-mon', mitems, mscale);
      res.append(el('div', 'heat-sub', '月ごと（上＝部屋に入る熱：日射〈オレンジ、冷暖房しない月は灰〉＋熱貫流で入る分〈薄い色〉／下＝熱貫流で逃げる熱。熱貫流は冷房期がオレンジ系、それ以外は青系）'), mbar, mInfo);
      // ---- 期間の合計 ----
      const sum = (arr, a, b2) => arr.reduce((s, v, k) => s + (inMonths(k + 1, a, b2) ? v : 0), 0);
      const line = (t, gK, cK, troom) => {
        const box2 = el('div', 'heat-tot');
        box2.append(el('b', null, t));
        box2.append(el('div', null, `日射で入る熱 ${kwh(gK * area)} kWh　熱貫流（室温${troom}℃）${sgn(cK * area, 'kWh')}`));
        box2.append(el('div', 'heat-net', `差し引き ${sgn((gK + cK) * area, 'kWh')}（窓1㎡あたり ${sgn(gK + cK, 'kWh/㎡')}）`));
        return box2;
      };
      res.append(line(`暖房期（${season.h1}〜${season.h2}月）`, sum(monG, season.h1, season.h2), sum(monC, season.h1, season.h2), season.tH),
        line(`冷房期（${season.c1}〜${season.c2}月）`, sum(monG, season.c1, season.c2), sum(monC, season.c1, season.c2), season.tC));
      res.append(el('div', 'heat-sub', `1年の日射で入る熱：この窓で ${kwh(monG.reduce((s, v) => s + v, 0) * area)} kWh`));
      if (!isDoor(w)) res.append(summerBox(summerOf(w, g, hr, area, loadCfg(b))));
      const det = el('details', 'heat-note');
      det.append(el('summary', null, '計算のしかた'));
      det.append(el('p', 'hint', `日射量・気温：NEDO 日射量データベース METPV-20（平均年）「${st.name}」（物件から約${st.km.toFixed(1)}km）の1時間ごとの値。日射は、NEDOの閲覧システムと同じ式で傾斜角90°・窓の向きの「斜面日射量」（直達＋散乱＋地面の照り返し〈アルベド0.2〉）にし、×1000×1000÷3600でW/㎡に直しています。散乱は窓から見える空の割合、照り返しは窓の前の地面のうち窓から見えて日が当たっている割合を掛けています（まわりの建物・バルコニー・庇で隠れる分）。直達日射は、窓の40点（横5×縦8）のうち日が当たる点の割合（庇・バルコニー・まわりの建物の影を考えた、日が当たる面積）にだけ掛け、散乱と照り返しは窓全体に掛けて、η値（日射熱取得率）を掛けます。熱貫流は「U値 × 窓の面積 ×（外気温 − 室温）」で、暖房期は室温${season.tH}℃、冷房期は室温${season.tC}℃とします。冷房期は外気温が室温より高い時間だけ数え（涼しい時間は冷房を止める・窓を開けるとみなす）、冷暖房しない月は数えていません。付属部材は、内側は昼と夜で別々に選べます（初期値：南東〜南西向きは昼は開けて夜は厚手カーテン、それ以外の向きは昼もレースカーテン、夜は厚手カーテン）。昼に閉めている内側は1年中日射熱に倍率を掛け、外側のすだれ・外付けブラインドは冷房期の昼だけ閉めます。シャッターは幅1.2m以上の引き違いの窓（掃き出し窓・腰窓など）だけで、夜に閉めます。閉めている間はU値にも倍率を掛けます。倍率は国総研「自立循環型住宅への設計ガイドライン」の実験値（遮蔽物なしη0.71・U2.9との比）で、レースカーテンの日射熱は0.5、外付けブラインドはLIXILのη値の比、シャッター・雨戸は省エネ基準の付属部材の熱抵抗ΔR＝0.10㎡K/Wを閉めている夜に足します（U2.33の窓なら閉めたときU1.89、約0.81倍）。プラスは部屋に入る熱、マイナスは逃げる熱です。1時間ずつ足してkWhにしています（1kWh＝3.6MJ）。ガラスに斜めに当たると入りにくくなる性質、窓枠と壁の間のすき間風は入れていない目安の値です。`));
      res.append(det);
    };
    const init = () => {
    const hr = heatGet(g, d, st);
    if (hr) show(hr);
    else {
      const go = el('button', null, '年間の熱量を計算'); go.type = 'button';
      const run = () => {
        go.disabled = true; go.textContent = '計算中… 0%';
        heatRun(g, d, st, (n) => { go.textContent = `計算中… ${Math.round((n / 365) * 100)}%`; }).then((r) => { if (box.isConnected) show(r); }).catch(() => { if (box.isConnected) { go.disabled = false; go.textContent = '年間の熱量を計算'; } });
      };
      go.addEventListener('click', () => { w.heat = 1; saveWin(); run(); });
      res.append(go);
      if (w.heat) run(); // 一度計算した窓は、建物や窓が変わったら自動で計算し直す
    }
    };
    start();
    return box;
  }
  function seasonRow() {
    const tg = (i) => { const g = el('span', 'season-t'); g.append(el('span', null, '室温'), i, el('span', null, '℃')); return g; }; // 狭いときは「室温 22℃」をまとめて次の行へ
    const row = el('div', 'row wrap heat-season');
    const mk = (k) => { const s = el('select'); for (let m = 1; m <= 12; m++) { const o = el('option', null, `${m}月`); o.value = String(m); s.append(o); } s.value = String(season[k]); s.addEventListener('change', () => { season[k] = Number(s.value); save(SEASON_KEY, season); renderWindows(); }); return s; };
    const tk = (k) => { const i = el('input'); i.type = 'number'; i.min = '5'; i.max = '35'; i.step = '0.5'; i.value = String(season[k]); i.className = 'heat-eta'; i.addEventListener('change', () => { const v = Number(i.value); if (v >= 5 && v <= 35) { season[k] = v; save(SEASON_KEY, season); renderWindows(); } else toast('室温は5〜35℃で入力してください'); }); return i; };
    row.append(el('span', null, '暖房期'), mk('h1'), el('span', null, '〜'), mk('h2'), tg(tk('tH')));
    const row2 = el('div', 'row wrap heat-season');
    row2.append(el('span', null, '冷房期'), mk('c1'), el('span', null, '〜'), mk('c2'), tg(tk('tC')));
    const wrap = el('div', 'heat-season-box'); wrap.append(row, row2);
    return wrap;
  }

  /** その場所（平面座標 x,y と対象地点の地面からの高さ z）に立って、az の向きを水平に見る。3D表示でなければ3D表示にする */
  // ---------- 窓・バルコニーから眺める（小窓で見回す・立つ位置を動かす） ----------
  let lookSaved = null; // 眺める前の視点（「元の視点に戻る」で戻す）
  let lookFov0 = null, lookFov = 80; // 眺める前の画角（縦・度）と、眺めるときの画角
  let LK = null; // 眺めている視点：{ x, y（平面座標）, z（対象地点の地面からの目の高さ）, az（向き）, p（傾き 90＝水平）, az0（正面）, what }
  function lookEnd(restore, why) {
    lookLight(false); // 地図の描画の細かさを元に戻す
    if (!restore && LK && why) toast(`${why}ので、眺めるのを終えました`); // 自動で終えたときは理由を出す（操作盤が急に消えたように見えないように）
    const back2D = restore && lookSaved?.was2D;
    if (restore && lookSaved) { const { was2D, ...v } = lookSaved; try { map.jumpTo(v); } catch (e) { console.warn(e); } }
    partSel = null; lookPartBtn();
    lookSaved = null; LK = null; S.looking = false; renderSite(); C.V?.setSky?.(null); C.V?.setEye?.(null); C.V?.setLookShadow?.(null); C.V?.setPeek?.(null); C.V?.setSunPatches?.(null);
    if (S.times && (S.minutes < S.times.sunrise || S.minutes > S.times.sunset)) C.setMinutes(720); // 夜の時刻のまま終えたら、12時に戻す（ふだんの画面は日の出〜日の入りだけ）
    $('lookBar').hidden = true; lookDock(); C.V?.setInside?.(null); lookLines(true);
    if (document.body.classList.contains('looking')) { document.body.classList.remove('looking'); setTimeout(() => map.resize(), 50); } // 横向きスマホの左右分けを戻す
    // ふつうの視点操作に戻す（傾きは70°まで・地面のまわりを回る・拡大はズーム22まで）
    lookNear(false); // 手前の描かない範囲を地図の自動に戻す
    try { if (lookFov0 != null) { map.setVerticalFieldOfView?.(lookFov0); lookFov0 = null; } } catch (e) { console.warn(e); } // 画角を元に戻す
    try { map.setMaxPitch(S.view3d ? (map.setCenterElevation ? 90 : 85) : 70); if (S.view3d) map.setMaxZoom(22); if (!restore) map.setCenterElevation?.(S.view3d ? 1.5 : 0); } catch (e) { console.warn(e); }
    if (back2D && S.view3d) $('view3d').click(); // 2D表示から眺め始めたときは、2D表示に戻す
  }
  /** 目の位置 (x,y,z) から az・p の向きを見る視点に移す */
  /**
   * 眺めている間：手前の描かない範囲（ニア面）を目から約20cmまで縮める。地図はニア面を画面の高さの1/50で決めるので、
   * 画角を広げる（ズームが下がる）と1m以上になり、すぐ下の床や横の壁が切れて外が見えてしまうため。on=false で地図の自動に戻す
   */
  function lookNear(on) {
    const t = map.transform; if (!t?.overrideNearFarZ) return;
    try {
      t.clearNearFarZOverride?.();
      if (!on) return;
      const ppm = t.pixelsPerMeter, near = Number.isFinite(ppm) && ppm > 0 ? Math.min(t.nearZ, 0.2 * ppm) : t.nearZ;
      if (near < t.nearZ && t.farZ > near) t.overrideNearFarZ(near, t.farZ);
    } catch (e) { console.warn(e); }
  }
  function lookApply() {
    if (!LK) return;
    const g = (LK.az * Math.PI) / 180, el0 = ((LK.p - 90) * Math.PI) / 180, from = S.proj.toLL(LK.x, LK.y);
    const at = (d) => [S.proj.toLL(LK.x + Math.sin(g) * Math.cos(el0) * d, LK.y + Math.cos(g) * Math.cos(el0) * d), LK.z + Math.sin(el0) * d];
    try {
      // 見る先までの距離をズームの段階に直すと画面が大きいほど高くなる。上限を超えると視点が後ろへずれるので、超えるときは見る先を遠くする
      let d = 20, [to, tz] = at(d), o = map.calculateCameraOptionsFromTo(from, LK.z, to, tz);
      for (let k = 0; k < 4 && o.zoom > map.getMaxZoom() - 0.1; k++) { d *= Math.pow(2, o.zoom - map.getMaxZoom() + 0.3); [to, tz] = at(d); o = map.calculateCameraOptionsFromTo(from, LK.z, to, tz); }
      LK.busy = true; map.jumpTo(o); LK.busy = false; // 動きながらだと中心の高さが変わらないので、すぐ移す
      lookNear(true);
    } catch (e) { console.error(e); toast('この版の地図では視点を移せませんでした'); }
    lookInfo();
  }
  /**
   * パソコン・iPad（幅900px以上）：眺めている間、操作盤を左の操作パネルのいちばん上に入れて、景色を広く見せる。
   * 景色の上には、1行の説明と「元の視点に戻る」だけの小さな帯（lookChip）を出す。スマホは今までどおり景色の上に操作盤を出す
   */
  function lookDock() {
    const bar = $('lookBar'), chip = $('lookChip'), wrap = $('mapWrap');
    const on = !!LK && !bar.hidden && matchMedia('(min-width: 900px)').matches && !matchMedia('(orientation: landscape) and (max-height: 500px)').matches; // 横向きの大きなスマホは今までどおり（左に操作盤・右に景色）
    // 操作盤は景色の左端に重ねる（景色の上に置いたものは、どのパソコンでも描ける）。左の操作パネルは隠す
    if (bar.parentElement !== wrap) chip.before(bar);
    if (on) { if (!bar.classList.contains('docked')) { bar.classList.add('docked'); bar.classList.remove('folded'); bar.style.bottom = ''; bar.scrollTop = 0; } if (bar.style.display) bar.style.display = ''; }
    else bar.classList.remove('docked');
    const was = document.body.classList.contains('look-docked');
    document.body.classList.toggle('look-docked', on);
    if (was !== on) setTimeout(() => { // 左のパネルを隠した・戻した分、地図の大きさを合わせ、景色の中心を操作盤の右側の真ん中にする
      map.resize();
      try { map.setPadding({ top: 0, bottom: 0, right: 0, left: on ? bar.offsetWidth : 0 }); } catch (e) { console.warn(e); }
      if (LK) lookApply();
    }, 0);
    chip.hidden = !on;
  }
  $('lookChipBack').addEventListener('click', () => lookEnd(true));
  /** 左の操作盤を描き直す（パソコンで操作盤が白いまま出てこないとき用）。full：いったん隠して出し直す（ボタンから）。false：描く層だけ作り直す（マウスを乗せたとき。入力中の操作は切らない） */
  function panelRepaint(full) {
    const p = $('panel'), bar = $('lookBar'); if (!p) return;
    if (full) { const st = p.scrollTop; p.style.display = 'none'; void p.offsetHeight; p.style.display = ''; p.scrollTop = st; lookDock(); }
    for (const e of [p, bar]) if (e) { e.style.transform = 'translateZ(0)'; void e.offsetHeight; }
    requestAnimationFrame(() => requestAnimationFrame(() => { for (const e of [p, bar]) if (e) e.style.transform = ''; }));
  }
  $('lookChipRedraw')?.addEventListener('click', () => { panelRepaint(true); toast('操作盤を出し直しました'); });
  { let t0 = 0; $('lookBar').addEventListener('pointerenter', () => { if (!LK || !document.body.classList.contains('look-docked') || lookBarBusy) return; const t = performance.now(); if (t - t0 < 800) return; t0 = t; panelRepaint(false); }); } // 操作盤にマウスを乗せたら描き直す
  for (const ev of ['mousedown', 'wheel', 'dblclick']) $('lookChip').addEventListener(ev, (e) => e.stopPropagation());
  function lookFoldTxt() { const f = $('lookBar').classList.contains('folded'); const b = $('lookFold'); if (b) { const sp = matchMedia('(max-width: 600px)').matches; b.textContent = f ? '▼ 操作' : sp ? '▲' : '▲ たたむ'; b.title = f ? '操作ボタンを出す' : '操作ボタンをしまう'; } }
  /** 小窓の位置：スマホは下から出る欄の上に出す */
  function lookPos() {
    const bar = $('lookBar'); if (bar.hidden) return;
    if (bar.classList.contains('docked')) { bar.style.bottom = ''; return; } // 左のパネルに入れているとき
    const pb = C.mapPadding?.().bottom || 0, H = bar.parentElement.clientHeight;
    bar.style.bottom = `${Math.round(Math.max(10, Math.min(pb + 10, H - bar.offsetHeight - 70)))}px`; // 上にはみ出さないように
  }
  window.addEventListener('resize', () => { lookDock(); lookPos(); if (LK) setTimeout(() => { map.resize(); lookApply(); }, 80); }); // 向きを変えたら景色を描き直す
  /** 操作盤と方位の印を描き直させる（3Dの地図の上で、まれに表示されないことがあるため。視点を動かすたびに行う） */
  let lookBarBusy = false; // 操作盤のボタン・スライダーを押している間
  $('lookBar').addEventListener('pointerdown', () => { lookBarBusy = true; });
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { lookBarBusy = false; });
  function lookRepaint() {
    for (const id of ['lookBar', 'north']) {
      const e = $(id); if (!e || e.hidden) continue;
      // 操作盤が左のパネルにあるとき（地図の上にない）と、操作盤を押している間は出し直さない（出し直しの途中で描画が抜けたり、スライダーの操作が切れたりするため）
      if (id === 'lookBar' && lookBarBusy) continue;
      if (id === 'lookBar' && e.classList.contains('docked')) { // 左のパネルにあるときは、形を変えずに塗り直しだけ頼む（パソコンで白く抜けたままになるのを戻す）
        e.style.opacity = '0.999'; requestAnimationFrame(() => { e.style.opacity = ''; }); continue;
      }
      e.style.display = 'none'; void e.offsetHeight; e.style.display = '';
    }
  }
  map.on('moveend', () => { if (LK) lookRepaint(); });
  function lookInfo() {
    if (!LK) return;
    if ($('lookBar').hidden) $('lookBar').hidden = false; // 眺めている間は操作盤を必ず出す
    lookDock();
    lookRepaint();
    lookPos();
    const az = ((LK.az % 360) + 360) % 360, tilt = Math.round(LK.p - 90);
    const hf = LK.z - LK.floor, tl = tilt === 0 ? '水平' : tilt > 0 ? `${tilt}°見上げ` : `${-tilt}°見下ろし`;
    $('lookMsg').replaceChildren(
      el('span', 'lm-full', `${LK.what}から眺めています　向き ${dirName(az)}（${az.toFixed(0)}°）・${tl}・目の高さ 床から${hf.toFixed(1)}m（地面から${LK.z.toFixed(1)}m）`),
      el('span', 'lm-short', `${LK.what}　${dirName(az)}${az.toFixed(0)}°・${tl}・床から${hf.toFixed(1)}m`)); // たたんだときの1行
    $('lookChipMsg').textContent = `${LK.what}　${dirName(az)}向き・${tl}`; // 景色の上の小さな帯（パソコン・iPad）
    const hi = $('lookH'); if (hi) { hi.max = String(LK.ceil || 2.4); if (document.activeElement !== hi) hi.value = String(Math.round(hf * 20) / 20); $('lookHVal').textContent = `${hf.toFixed(2)}m`; }
    const ng = $('lookNbr'); if (ng) ng.hidden = !(LK.nbr || (LK.win && !S.viewOnly)); // 窓から眺めているとき（当社用）も、窓を上下の階・左右へ動かせる
    C.V?.setEye?.([LK.x, LK.y, LK.z]); C.V?.setLookShadow?.([LK.x, LK.y]); // 影は目のまわりだけ細かく（軽くするため） // 壁に穴をあける窓（室内から直接見える窓だけ）を、今の立つ位置で決め直す
    skyUpdate(C.lastSun); lookTimeSync(); // 空の太陽・通り道と、操作盤の日付・時刻を合わせる // 周辺の建物から眺めているときだけ「窓の位置」のボタンを出す
  }
  /** 目の位置がほかの建物の中なら、外に出るまで向いている方へずらす（最大3m） */
  function lookOut(x, y, z, az, hostId) {
    const g0 = S.groundZ ?? 0, g = (az * Math.PI) / 180;
    const inside = (px, py) => S.buildings.some((o) => !o.deleted && o.id !== hostId && o.kind !== 'attach' && o.bbox[0] <= px && o.bbox[2] >= px && o.bbox[1] <= py && o.bbox[3] >= py && o.base - g0 - 0.1 < z && o.top - g0 > z && pointInRing(px, py, o.xy));
    for (let k = 0; k <= 12; k++) { const px = x + Math.sin(g) * k * 0.25, py = y + Math.cos(g) * k * 0.25; if (!inside(px, py)) return { x: px, y: py, moved: k * 0.25 }; }
    return { x, y, moved: 0, stuck: true };
  }
  /** 室内から眺める間は、地図の建物の外周の線を消す（壁の上に重なって見えるため）。終えたら戻す */
  function lookLines(on) { for (const id of ['bldg-line', 'bldg-line-est', 'bldg-sel', 'bldg-plan', 'bldg-target']) try { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch (e) { console.warn(e); } }
  /** 眺めている間は、地図の描画の細かさを1倍に下げて軽くする（目の高さでは近くの壁が画面いっぱいになり、影の計算が重くなるため）。on=false で元に戻す */
  let lookPR = null;
  /**
   * グラフィック機能が控えめなパソコン（Intel の HD・UHD Graphics など）か。眺めている間の3Dを軽くして、操作盤を描く余力を残すために使う。
   * URL に ?lite=1 で必ず軽く、?lite=0 で軽くしない
   */
  let weakGpuV = null;
  function weakGPU() {
    if (weakGpuV != null) return weakGpuV;
    const q = new URLSearchParams(location.search).get('lite'); if (q === '1' || q === '0') return (weakGpuV = q === '1');
    try {
      const cv = map.getCanvas(), gl = cv.getContext('webgl2') || cv.getContext('webgl'), ext = gl?.getExtension('WEBGL_debug_renderer_info'), r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      weakGpuV = (/Intel/i.test(r) && /(HD|UHD) Graphics/i.test(r) && !/Iris/i.test(r)) || /SwiftShader|llvmpipe|Basic Render/i.test(r);
    } catch (e) { weakGpuV = false; }
    return weakGpuV;
  }
  function lookLight(on) {
    try {
      const lite = on && weakGPU(); C.V?.setLookLite?.(lite); // 影の画像も一段小さく
      if (on && lookPR == null && lite && map.setPixelRatio) { lookPR = map.getPixelRatio?.() ?? window.devicePixelRatio; map.setPixelRatio(0.75); } // 景色の細かさを下げる（描く量はおよそ半分）
      else if (on && lookPR == null && (window.devicePixelRatio || 1) > 1.05 && map.setPixelRatio) { lookPR = map.getPixelRatio?.() ?? window.devicePixelRatio; map.setPixelRatio(1); }
      else if (!on && lookPR != null) { map.setPixelRatio(lookPR); lookPR = null; }
    } catch (e) { console.warn(e); lookPR = null; }
  }
  function lookFrom(x, y, z, az, what, hostId, floor = z - 1.5, inside = null, ceilH = 2.4, room = null) {
    partSel = null; lookPartBtn(); // 選んでいた間仕切りは外す（室内を描き直すため）
    lookLight(true); // ceilH：天井の高さ（床から）。室内から眺めるときは天井の板を描く // floor：立つ床の高さ（対象地点の地面から）。inside：室内から眺めるときの、その階の外周（その建物の窓を抜き、壁を白く、床を描く）
    C.V?.setInside?.(inside ? hostId : null, inside && { z: floor, zc: floor + ceilH, xy: inside, room }); lookLines(!inside); // room：全部の階の床・天井（吹き抜けの穴つき）
    if (!lookSaved) lookSaved = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation?.() ?? 0, was2D: !S.view3d }; // 続けて別の場所から眺めても、最初の視点に戻る
    const o = lookOut(x, y, z, az, hostId);
    closePlanEd();
    LK = { x: o.x, y: o.y, z, az, p: 90, az0: az, what, floor, ceil: ceilH, in: inside ? hostId : null, inXY: inside || null }; S.looking = true; renderSite(); C.V?.setPeek?.(null); sunPatches(C.lastSun); // 眺めている間は、夜の時刻も昼へ戻さない
    if (o.stuck) toast('目の位置がほかの建物の中にあります。「前へ」で外へ出してください（重なっている既存建物は「この建物を除外」で外せます）');
    else if (o.moved) toast(`ほかの建物の中だったので、${o.moved.toFixed(2)}m前に出ました`);
    if (!LK.again) $('lookBar').classList.toggle('folded', matchMedia('(max-width: 600px)').matches); // スマホは最初はたたんで出す
    if (matchMedia('(max-width: 899px)').matches) { C.openSheet?.(false); setTimeout(lookPos, 350); } // スマホ：下の欄を小さくして景色を広く（縦向き・横向きは眺めている間は欄を隠す：CSS）
    $('lookBar').hidden = false; lookFoldTxt();
    document.body.classList.add('looking'); setTimeout(() => { map.resize(); if (LK) lookApply(); }, 60); // 横向きスマホは左に操作盤・右に景色（CSS）
    const open = () => {
      map.setMaxZoom(24); map.setMaxPitch(map.setCenterElevation ? 110 : 85); // 眺める間だけ水平より上・近くまで
      if (map.setVerticalFieldOfView) { if (lookFov0 == null) lookFov0 = map.getVerticalFieldOfView(); map.setVerticalFieldOfView(lookFov); $('lookFov').value = String(lookFov); } // 眺める間だけ広角
      lookApply();
    };
    if (!S.view3d) { $('view3d').click(); setTimeout(open, 750); } else open();
  }
  // 小窓のボタン
  {
    const bar = $('lookBar'), rows = el('div', 'look-btns');
    const fold = el('button', 'mini look-fold'); fold.type = 'button'; fold.id = 'lookFold';
    fold.addEventListener('click', () => { bar.classList.toggle('folded'); lookFoldTxt(); lookPos(); });
    bar.prepend(fold);
    const two = (node, t, sh) => { node.append(el('span', 't-long', t), el('span', 't-short', sh)); return node; }; // スマホは短い文字
    const mk = (t, title, fn) => { const [lg, sh] = Array.isArray(t) ? t : [t, t]; const b = two(el('button', 'mini'), lg, sh); b.type = 'button'; b.title = title; b.addEventListener('click', () => { if (!LK) return; fn(); lookApply(); }); return b; };
    const lab0 = (lg, sh) => two(el('span', 'look-lab'), lg, sh);
    const turn = (d) => { LK.az = (LK.az + d + 360) % 360; }, tilt = (d) => { LK.p = Math.min(110, Math.max(5, LK.p + d)); };
    const move = (d, side = 0) => { const g = ((LK.az + side) * Math.PI) / 180; LK.x += Math.sin(g) * d; LK.y += Math.cos(g) * d; }; // side：90＝右、−90＝左
    const g1 = el('span', 'look-grp'); g1.append(lab0('向きを変える（その場で）', '向き'), mk(['◀ 左', '◀'], '左へ15°', () => turn(-15)), mk(['右 ▶', '▶'], '右へ15°', () => turn(15)), mk(['▲ 上', '▲'], '10°見上げる', () => tilt(10)), mk(['▼ 下', '▼'], '10°見下ろす', () => tilt(-10)), mk('正面', '最初の向き・水平に戻す', () => { LK.az = LK.az0; LK.p = 90; }));
    const g2 = el('span', 'look-grp'); g2.append(lab0('立つ位置を動かす', '位置'), mk(['前へ', '前'], '向いている方へ0.5m', () => move(0.5)), mk(['後ろへ', '後'], '向いている方と反対へ0.5m', () => move(-0.5)), mk(['左へ', '左'], '向いている方から見て左へ0.5m', () => move(0.5, -90)), mk(['右へ', '右'], '向いている方から見て右へ0.5m', () => move(0.5, 90)), mk(['高く', '高'], '目の高さ＋0.3m', () => { LK.z = Math.min(LK.floor + 10, LK.z + 0.3); }), mk(['低く', '低'], '目の高さ−0.3m', () => { LK.z = Math.max(LK.floor + 0.3, LK.z - 0.3); }));
    { // 床からの目の高さ（数字で入れる）
      // スライダーで動かす：床（0.1m）からその階の天井まで（天井の高さが分からないときは2.4m）
      const hi = el('input'); hi.id = 'lookH'; hi.type = 'range'; hi.min = '0.1'; hi.max = '2.4'; hi.step = '0.05'; hi.className = 'look-hs'; hi.setAttribute('aria-label', '床からの目の高さ');
      hi.addEventListener('input', () => { const v = Number(hi.value); if (!LK || !(v > 0)) return; LK.z = LK.floor + v; lookApply(); });
      hi.addEventListener('keydown', (e) => e.stopPropagation());
      const hv = el('span', 'look-hval'); hv.id = 'lookHVal';
      const lab = el('label', 'look-grp'); lab.append('床から', hi, hv); g2.append(lab);
    }
    { // 画角（縦）。広いほど近くが大きく、まわりまで映る
      const sel = el('select'); sel.id = 'lookFov';
      for (const [v, t] of [[80, '広角 80°'], [100, '超広角 100°']]) { const o = el('option', null, t); o.value = String(v); sel.append(o); }
      sel.addEventListener('change', () => { lookFov = Number(sel.value); if (LK && map.setVerticalFieldOfView) { map.setVerticalFieldOfView(lookFov); lookApply(); } });
      const lab = el('label', 'look-grp'); lab.append(lab0('画角', '画角'), sel); g1.append(lab);
      if (!map.setVerticalFieldOfView) lab.hidden = true;
    }
    rows.append(g1, g2);
    $('lookBack').before(rows);
    two($('lookBack'), '元の視点に戻る', '戻る'); $('lookBack').firstChild.nodeType === 3 && $('lookBack').firstChild.remove(); // スマホは「戻る」
    $('lookBack').addEventListener('click', () => lookEnd(true));
    bar.addEventListener('mousedown', (e) => e.stopPropagation()); bar.addEventListener('wheel', (e) => e.stopPropagation());
    // iPhone：操作盤のボタンを続けて押したとき、2回目をダブルタップの拡大に使わせない（ボタンとしては押したことにする）
    let lastTap = 0;
    bar.addEventListener('touchend', (e) => {
      const now = Date.now(), b = e.target.closest('button');
      if (b && now - lastTap < 350) { e.preventDefault(); b.click(); }
      lastTap = now;
    }, { passive: false });
    bar.addEventListener('dblclick', (e) => e.preventDefault());
    // 矢印キーで見回す（地図の矢印キーの移動より先に受け取る）。Escで元の視点に戻る
    window.addEventListener('keydown', (e) => {
      if (!LK || S.drawMode) return;
      const t = e.target; if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      const f = { ArrowLeft: () => turn(-15), ArrowRight: () => turn(15), ArrowUp: () => tilt(10), ArrowDown: () => tilt(-10) }[e.key];
      if (f) { e.preventDefault(); e.stopImmediatePropagation(); f(); lookApply(); }
      else if (e.key === 'Escape') { e.preventDefault(); lookEnd(true); }
    }, true);
    // ドラッグで動かしたら、小窓の向き・位置・高さの表示もそろえる
    map.on('moveend', (e) => {
      if (!LK || LK.busy || !e?.originalEvent || !map.transform?.getCameraLngLat) return; // 手で動かしたときだけ（画角の切り替えなどで動いたときは、眺める位置を書き換えない）
      const c = map.transform.getCameraLngLat(), k = S.proj.toXY(c.lng, c.lat);
      LK.x = k[0]; LK.y = k[1]; LK.z = map.transform.getCameraAltitude(); LK.az = map.getBearing(); LK.p = map.getPitch(); lookInfo();
    });
  }
  /** 窓を選ぶだけ（3Dで窓をダブルクリックしたとき）：その建物を選び、窓を青くする。窓がなければ false */
  function pickWin(wid) {
    const bid = Object.keys(S.windows || {}).find((k) => (S.windows[k] || []).some((x) => x.id === wid)); if (!bid) return false;
    if (!S.viewOnly && winHost()?.id !== bid) C.selectBuilding(bid);
    setSelWin(wid);
    document.querySelectorAll('#winList .win-card').forEach((c) => c.classList.toggle('sel', c.dataset.wid === wid));
    document.querySelector(`#winList .win-card[data-wid="${wid}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return true;
  }
  /** 窓のIDから、その窓から眺める（お客様用の画面で窓を押したとき）。窓がなければ false */
  /** 道に立って家を見る場所（浸水を見る：flood.js）：窓・玄関のある壁の正面で、ほかの建物に当たらない所。pole：ものさしを立てる所 */
  function streetSpot(b) {
    const R = b.xy, ws = (S.windows?.[b.id] || []), hit = (x, y) => S.buildings.some((o) => !o.deleted && o !== b && o.kind !== 'attach' && o.bbox[0] <= x && o.bbox[2] >= x && o.bbox[1] <= y && o.bbox[3] >= y && pointInRing(x, y, o.xy));
    let best = null;
    for (let i = 0; i < R.length; i++) {
      const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 2.5) continue;
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L; let nx = uy, ny = -ux; if (pointInRing(mx + nx * 0.2, my + ny * 0.2, R)) { nx = -nx; ny = -ny; }
      let d = 0; while (d < 11 && ![-1.2, 0, 1.2].some((s) => hit(mx + nx * (d + 0.6) + ux * s, my + ny * (d + 0.6) + uy * s))) d += 0.25;
      const az = (Math.atan2(nx, ny) * 180 / Math.PI + 360) % 360, n = ws.filter((w) => Math.abs(((w.az - az + 540) % 360) - 180) < 30).length, sc = Math.min(d, 9) * 1.5 + Math.min(n, 6);
      if (d >= 3 && (!best || sc > best.sc)) best = { sc, x: mx + nx * Math.min(d, 9), y: my + ny * Math.min(d, 9), az: (az + 180) % 360, pole: [mx + nx * 0.6 - ux * (L / 2 + 0.35), my + ny * 0.6 - uy * (L / 2 + 0.35)] };
    }
    return best;
  }
  function lookStreet(b) { const o = streetSpot(b); if (!o) return false; lookFrom(o.x, o.y, 1.5, o.az, '家の前の道', b.id, 0); if (LK) { LK.p = 97; setTimeout(() => { if (LK) lookApply(); }, 90); } return true; }
  function lookWindow(wid) {
    const bid = Object.keys(S.windows || {}).find((k) => (S.windows[k] || []).some((x) => x.id === wid)); if (!bid) return false;
    const b = S.byId.get(bid), w = S.windows[bid].find((x) => x.id === wid), g = b && windowGeom(b, w); if (!g) return false;
    if (!S.viewOnly && winHost()?.id !== bid) C.selectBuilding(bid); // 別の建物の窓なら、その建物を選んでから
    lookWin(b, w, g);
    if (S.viewOnly) document.dispatchEvent(new CustomEvent('fs-viewlog', { detail: { type: '窓から眺める', detail: winLabel(w) } })); // お客様用画面の閲覧記録
    return true;
  }
  /** 窓から眺める：室内の窓際（窓ガラスのすぐ内側。壁の面から0.2m）・その階の床から1.5mの目の高さ。その建物の窓はガラスを描かず、窓の形に外が見える */
  function lookWin(b, w, g) {
    if (!S.viewOnly) { winHlOn = mbHlOn = false; showWallHl(); } // 壁の青い表示が、眺めをおおわないように
    const g0 = S.groundZ ?? 0, a = (g.normalAz * Math.PI) / 180, rel = g.z - b.base; // 窓の中心の高さ（建物の地面から）
    const floor = flAt(b, floorIdxOf(b, rel)); // その階の床（建物の地面から）
    const z = b.base - g0 + floor + 1.5, IN = 0.2; // 室内の窓際：窓ガラスのすぐ内側（壁の面から0.2m）・その階の床から1.5m。部屋の中へは「後ろへ」で下がる
    // 天井の高さ：階の高さ−天井のふところ0.4m（分からなければ2.4m。屋根より上にはしない）。床からの高さのスライダーの上限と、天井の板の高さに使う
    const st = flAt(b, floorIdxOf(b, rel) + 1) - floor, room = b.top - b.base - floor - 0.1;
    let ceilH = st > 2.4 && st < 4.5 ? Math.round((st - 0.4) * 20) / 20 : 2.4; if (room > 1.8 && room < ceilH) ceilH = Math.round(room * 20) / 20;
    { const fk = floorIdxOf(b, rel), ci = ceilInfo(b, fk), F = ci.set || ci.drop != null ? roomLevels(b).floors.find((q) => q.k === fk) : null; if (F) ceilH = Math.max(1.8, Math.round((F.z1 - F.z0) * 100) / 100); } // 天井高・勾配天井を入れた階（勾配天井は、いちばん高い所まで）
    lookFrom(g.x - Math.sin(a) * (0.3 + IN), g.y - Math.cos(a) * (0.3 + IN), z, g.normalAz, winLabel(w) + '（室内）', b.id, z - 1.5, ringAt(b, w.h), ceilH, roomLevels(b));
    if (LK && !w.gar) { LK.win = w.id; LK.winB = b.id; lookInfo(); } // この窓から眺めている印（操作盤に「窓の位置」のボタンを出す）
  }
  /**
   * 眺めている窓を動かす（操作盤のボタン。周辺の建物から眺めるときと同じ）。df：階（＋1 上の階、−1 下の階）、ds：壁に沿って（m。外を見て右が＋）
   * 窓そのものの階・位置が変わる（保存する）。目の位置も窓へ移し、見ている向き・目の高さ（床から）はそのまま
   */
  function winShift(df, ds) {
    const b = LK?.winB && S.byId.get(LK.winB), w = b && (S.windows[b.id] || []).find((x) => x.id === LK.win);
    if (!w) { toast('この窓が見つからないため、動かせません'); return; }
    const keep = { h: w.h, edge: w.edge, pos: w.pos, az: w.az }, d = winDims(w);
    if (df) {
      const k = floorIdxOf(b, w.h), nk = k + df, nF = nFloors(b);
      if (nk < 0) { toast('1階です'); return; }
      if (nk >= nF) { toast('いちばん上の階です'); return; }
      const nh = Math.round((flAt(b, nk) + winTopOf(b, w) - d.h / 2) * 1000) / 1000;
      const g = windowGeom(b, w), top = g ? nbrTopAt(b, g.x - Math.sin((g.normalAz * Math.PI) / 180) * 0.3, g.y - Math.cos((g.normalAz * Math.PI) / 180) * 0.3, g.normalAz) : b.top - b.base;
      if (df > 0 && nh + d.h / 2 > top - 0.05) { toast(`この部分の高さは${top.toFixed(1)}mなので、これより上の階には付けられません`); return; }
      w.h = nh;
    }
    if (ds) {
      const ring = ringAt(b, w.h), pw0 = windowGeom(b, w), pos0 = (pw0?.pos ?? w.pos ?? 50) / 100, pw = placeWindow(ring, w.az, pos0, pw0?.edge ?? (Number.isInteger(w.edge) && w.edge < ring.length ? w.edge : null));
      if (!pw) { toast('この窓の壁が見つからないため、動かせません'); return; }
      const step = -Math.sign(ds) * 0.1, n = Math.round(Math.abs(ds) / 0.1), mg = d.w / 2 + 0.05; // 外から見て右へが＋なので、室内から見て右へは逆向き。窓が壁の端からはみ出さない所まで
      let cur = null;
      for (let i = 0; i < n; i++) { const wk = walkWall(ring, cur ? cur.edge : pw.edge, cur ? cur.pos : pos0, step, mg, true); if (!wk || wk.end) break; cur = wk; }
      if (!cur) { toast(`この壁の${ds < 0 ? '左' : '右'}端です（ほかの壁へ移すときは、窓の「変更」で壁を選び直してください）`); return; }
      w.edge = cur.edge; w.pos = Math.round(cur.pos * 10000) / 100; w.az = Math.round(cur.normalAz * 10) / 10;
    }
    const g2 = windowGeom(b, w);
    if (!g2) { Object.assign(w, keep); toast('この位置には動かせません'); return; }
    saveWin(); renderWindows(); C.scheduleDraw();
    const az = LK.az, p = LK.p, hf = LK.z - LK.floor;
    lookWin(b, w, g2);
    if (LK) { LK.az = az; LK.p = p; LK.z = LK.floor + Math.max(0.3, Math.min(hf, LK.ceil || hf)); lookApply(); }
  }
  /** 窓の名前の下に、今の付属部材（昼・夜の内側、外側）を出す。一括のあとに窓ごとに変えた項目は色付き（紫＝内側、緑＝外側）。
   *  card を省くと画面の窓のカードを探して付け直す */
  const ACC_SHORT = { none: 'なし', lace: 'レース', thick: '厚手カーテン', blind: 'ブラインド', honey: 'ハニカム', sudare: 'すだれ', eblind: '外付けブラインド', shutter: 'シャッター' };
  function accTags(w, card) {
    card ||= document.querySelector(`#winList .win-card[data-wid="${w.id}"]`); if (!card) return;
    card.querySelector(':scope > .acc-state')?.remove();
    if (S.viewOnly || isDoor(w) || isMansion()) return;
    const az = Number(card.dataset.az); if (!Number.isFinite(az)) return;
    const a = accOf(w, az), line = el('div', 'acc-state');
    const part = (t, man, cls) => line.append(man ? el('span', `acc-tag ${cls}`, `${t}（個別）`) : el('span', 'acc-plain', t));
    part(`昼 ${a.iOn ? ACC_SHORT[a.dk] : 'なし'}`, w.manAcc?.day, 'in');
    part(`夜 ${a.iOn ? ACC_SHORT[a.nk] : 'なし'}`, w.manAcc?.night, 'in');
    if (inwOf(w)) part(INW[w.inw].short, false, 'in');
    part(`外 ${a.oOn ? ACC_SHORT[a.ok] : 'なし'}`, w.manAcc?.out, 'out');
    card.querySelector(':scope > .win-head')?.after(line);
  }
  /** 窓の付属部材をまとめて設定する欄（玄関ドア以外。対象は向きで絞れる）。窓ごとの設定はあとから個別に直せる */
  let bulkOpen = false;
  function bulkAccBox(b, list) {
    const det = el('details', 'heat-box bulk-acc'); det.open = bulkOpen;
    det.addEventListener('toggle', () => { bulkOpen = det.open; });
    det.append(el('summary', 'heat-title', '窓の付属部材をまとめて設定（玄関ドア以外）'));
    const DIRS = { all: 'すべての窓', S: '南向き', E: '東向き', W: '西向き', N: '北向き' };
    const dirOf = (az) => { const a = ((az % 360) + 360) % 360; return a >= 315 || a < 45 ? 'N' : a < 135 ? 'E' : a < 225 ? 'S' : 'W'; };
    const mk = (tbl) => { const sl = el('select'); sl.append(Object.assign(el('option', null, '変えない'), { value: '' }), Object.assign(el('option', null, '初期値（向きで決める）'), { value: 'def' })); for (const [k, v] of Object.entries(tbl)) sl.append(Object.assign(el('option', null, v.name), { value: k })); return sl; };
    const tsel = el('select'); for (const [k, v] of Object.entries(DIRS)) tsel.append(Object.assign(el('option', null, v), { value: k }));
    const dsel = mk(INNER), nsel = mk(INNER), osel = mk(OUTER), wsel = mk(INW); wsel.querySelector('option[value="def"]').remove();
    const lab = (t, x) => { const l = el('label', 'inline', t); l.append(x); return l; };
    const go = el('button', 'primary', 'まとめて設定'); go.type = 'button';
    go.addEventListener('click', () => {
      if (!dsel.value && !nsel.value && !osel.value && !wsel.value) { toast('変える付属部材を選んでください'); return; }
      const tg = list.filter((w) => { if (isDoor(w)) return false; if (tsel.value === 'all') return true; const g = windowGeom(b, w); return g && dirOf(g.normalAz) === tsel.value; });
      if (!tg.length) { toast(`${DIRS[tsel.value]}の窓がありません`); return; }
      const who = DIRS[tsel.value] === 'すべての窓' ? '玄関ドア以外のすべての窓' : `${DIRS[tsel.value]}の窓`;
      const manN = tg.filter((w) => (dsel.value && w.manAcc?.day) || (nsel.value && w.manAcc?.night) || (osel.value && w.manAcc?.out)).length;
      // シャッターは幅1.2m以上の引き違いの窓（掃き出し窓・腰窓など）だけに付く
      const canSh = (w) => canShutterT(winType(w), winDims(w).w);
      const shOn = osel.value === 'shutter' ? tg.filter(canSh).length : null, shOff = shOn == null ? 0 : tg.length - shOn;
      const shMsg = shOff ? `うち${shOff}か所は幅1.2m未満の窓（または引き違い以外の窓）のため、シャッターは付きません（外側なしになります）。` : '';
      if (!confirm(`${who}（${tg.length}か所）を、選んだ付属部材に戻します。${shMsg}${manN ? `個別に変えていた${manN}か所の窓も、一括の設定に戻ります。` : ''}よろしいですか。`)) return;
      const put = (w, key, v) => { if (v === 'def') delete w[key]; else w[key] = v; };
      const done = (w, k) => { if (w.manAcc) { delete w.manAcc[k]; if (!Object.keys(w.manAcc).length) delete w.manAcc; } };
      for (const w of tg) { // 一括で選んだ項目は、個別に変えていた窓も含めて全部その設定に戻す
        if (dsel.value) { put(w, 'innDay', dsel.value); delete w.innF; delete w.innOff; done(w, 'day'); }
        if (nsel.value) { put(w, 'innNight', nsel.value); delete w.innOff; done(w, 'night'); }
        if (wsel.value) { if (wsel.value === 'none') delete w.inw; else w.inw = wsel.value; }
        if (osel.value) { put(w, 'out', osel.value); delete w.outF; delete w.outOff; done(w, 'out'); }
      }
      saveWin(); renderWindows(); C.scheduleDraw();
      toast(`${tg.length}か所の窓に設定しました${shOn == null ? '' : `（シャッターが付いたのは${shOn}か所）`}。窓ごとの欄で個別に直せます`);
    });
    const r1 = el('div', 'row wrap heat-row'); r1.append(lab('対象 ', tsel));
    const r2 = el('div', 'row wrap heat-row'); r2.append(lab('内側 昼 ', dsel), lab(' 夜 ', nsel));
    const r3 = el('div', 'row wrap heat-row'); r3.append(lab('外側 ', osel), lab(' 内窓 ', wsel), go);
    const r4 = el('div', 'heat-sub bulk-legend'); r4.append('一括のあとに窓ごとの欄で変えた項目には「個別」の印が付きます。3D表示では窓の上に印を出します：', el('span', 'acc-dot in'), '内側を個別に設定　', el('span', 'acc-dot out'), '外側を個別に設定');
    det.append(r1, r2, r3, r4, el('div', 'heat-sub', 'シャッターは幅1.2m以上の引き違いの窓（掃き出し窓・腰窓など）だけに付きます。すだれ・外付けブラインドは冷房期の昼だけ閉めた扱いです。'));
    return det;
  }

  // お客様用の画面：カーテン・シャッターを変えてみる欄。変えた内容は開いている画面だけで、保存も送信もしない
  const ACC_KEYS = ['innDay', 'innNight', 'innF', 'innOff', 'out', 'outF', 'outOff', 'inw'];
  let vaFirst = null, vaOpen = false; // vaFirst：開いたときの設定と電気代（「最初の設定に戻す」用）
  const accDraw = () => C.scheduleDraw(); // 部屋ごとの室温の欄の中では、C は熱容量を指すため
  const accAt = (x) => { const a = accOf(x.w, x.g.normalAz); return { day: a.iOn ? a.dk : 'none', night: a.iOn ? a.nk : 'none', out: a.oOn ? a.ok : 'none', inw: inwOf(x.w) ? x.w.inw : 'none' }; };
  const accCanSh = ({ w }) => canShutterT(winType(w), winDims(w).w);
  function accPut(x, k, v) { // 「使う」を外してある窓は、見えている状態（なし）から変える。当社用では「個別」の印を付ける
    const w = x.w, c = accAt(x), man = (...ks) => { if (!S.viewOnly) { w.manAcc = { ...(w.manAcc || {}) }; for (const q of ks) w.manAcc[q] = true; } };
    if (k === 'inw') { if (v === 'none') delete w.inw; else w.inw = v; return; }
    if (k === 'out') { w.out = v; delete w.outF; delete w.outOff; man('out'); return; }
    if (w.innOff) { w.innDay = c.day; w.innNight = c.night; delete w.innOff; delete w.innF; man('day', 'night'); }
    if (k === 'day') { w.innDay = v; delete w.innF; } else w.innNight = v; man(k);
  }
  const accNames = (tbl, ks) => Object.fromEntries((ks || Object.keys(tbl)).map((k) => [k, tbl[k].name]));
  const ACC_OPT = () => (S.viewOnly
    ? { day: { none: 'カーテンを開ける', lace: 'レースを閉める', thick: 'レースと厚手を閉める', honey: 'ハニカムシェードを閉める' }, night: { none: 'カーテンを開ける', lace: 'レースを閉める', thick: 'レースと厚手を閉める', honey: 'ハニカムシェードを閉める' }, out: { none: '閉めない', shutter: '閉める' } }
    : { day: accNames(INNER), night: accNames(INNER), out: accNames(OUTER) });
  /** 選ぶ欄。いまの設定が選択肢にないとき（お客様用で、ブラインド・すだれなど）は、その名前も出す。v：null は「窓ごとに違います」 */
  function accSelect(label, opts, v, tbl, f) {
    const s = el('select'); s.setAttribute('aria-label', label); const add = (k, t) => { const o = el('option', null, t); o.value = k; s.append(o); return o; };
    if (v == null) add('', '窓ごとに違います').disabled = true; else if (!(v in opts)) add(v, tbl[v]?.name || v);
    for (const [k, t] of Object.entries(opts)) add(k, t); s.value = v ?? ''; s.addEventListener('change', () => f(s.value)); return s;
  }
  const accRow = (t, s) => { const l = el('label', 'va-row'); l.append(el('span', null, t), s); return l; };
  /** 1つの窓のカーテン・シャッターの欄（昼・夜・外側）。done：変えたあとにすること */
  function accWinRows(x, done) {
    const O = ACC_OPT(), c = accAt(x), nm = winLabel(x.w), sh = accCanSh(x), ro = S.viewOnly, put = (k) => (v) => { accPut(x, k, v); done(); };
    const rows = [accRow('昼（内側）', accSelect(`${nm}の昼の内側`, O.day, c.day, INNER, put('day'))), accRow('夜（内側）', accSelect(`${nm}の夜の内側`, O.night, c.night, INNER, put('night')))];
    const oo = { ...O.out }; if (!sh) delete oo.shutter;
    if (!ro || sh || c.out !== 'none') rows.push(accRow(ro && (c.out === 'none' || c.out === 'shutter') ? '夜のシャッター' : '外側', accSelect(`${nm}の外側`, ro && !sh ? { none: '外側に何も付けない' } : oo, c.out, OUTER, put('out'))));
    if (!isDoor(x.w)) rows.push(accRow('内窓（樹脂）', accSelect(`${nm}の内窓`, accNames(INW), c.inw, INW, put('inw'))));
    return rows;
  }
  const vaNow = (wins) => JSON.stringify(wins.map(({ w }) => [w.id, ...ACC_KEYS.map((k) => w[k] ?? null)]));
  /** 窓の設定を変えたときの、電気代の見比べと「最初の設定に戻す」（変えていなければ null） */
  function viewAccRes(b, wins, cost, redo) {
    if (vaFirst?.bid !== b.id || vaFirst.n !== wins.length) vaFirst = { bid: b.id, n: wins.length, v: vaNow(wins), cost };
    const yen = (v) => `${Math.round(v).toLocaleString()}円`;
    if (vaNow(wins) !== vaFirst.v) {
      const r = el('div', 'va-res'), bk = el('button', 'mini', '↺ 窓の設定を最初に戻す'); bk.type = 'button';
      bk.addEventListener('click', () => { const m = new Map(JSON.parse(vaFirst.v).map(([id, ...v]) => [id, v])); for (const { w } of wins) { const v = m.get(w.id); if (v) ACC_KEYS.forEach((k, i) => { if (v[i] == null) delete w[k]; else w[k] = v[i]; }); } redo(); C.scheduleDraw(); });
      r.append(el('b', null, `1年の電気代（時間を決めて運転） 約${yen(cost)}`), el('span', 'heat-sub', `画面を開いたとき 約${yen(vaFirst.cost)}`), bk); return r;
    }
    return null;
  }
  /** 間仕切りがなく、部屋ごとの室温の図を出せない建物だけに出す欄。
   *  wins：[{ w, g }]（玄関ドアを除く）、cost：時間を決めて運転したときの1年の電気代、redo：計算し直す */
  function viewAccBox(b, wins, cost, redo) {
    const box = el('div', 'rm-vac va-box');
    const done = () => { redo(); C.scheduleDraw(); }, O = ACC_OPT(), at = accAt, all = (xs, k) => (v) => { xs.forEach((x) => accPut(x, k, v)); done(); };
    const same = (xs, k) => { const v = new Set(xs.map((x) => at(x)[k])); return v.size === 1 ? [...v][0] : null; };
    box.append(el('b', 'rm-vac-h', 'カーテン・シャッターを変えてみる'), el('b', 'va-sub', `すべての窓（${wins.length}か所）をまとめて`));
    box.append(accRow('昼（内側）', accSelect('すべての窓の昼の内側', O.day, same(wins, 'day'), INNER, all(wins, 'day'))), accRow('夜（内側）', accSelect('すべての窓の夜の内側', O.night, same(wins, 'night'), INNER, all(wins, 'night'))));
    const sh = wins.filter((x) => accCanSh(x) && ['none', 'shutter'].includes(at(x).out)); // すだれなどを付けた窓は、まとめての対象にしない
    if (sh.length) box.append(accRow(`夜のシャッター${sh.length < wins.length ? `（付けられる${sh.length}か所）` : ''}`, accSelect('すべての窓の夜のシャッター', O.out, same(sh, 'out'), OUTER, all(sh, 'out'))));
    box.append(accRow('内窓（樹脂）', accSelect('すべての窓の内窓', accNames(INW), same(wins, 'inw'), INW, all(wins, 'inw'))));
    const rs = viewAccRes(b, wins, cost, redo); if (rs) box.append(rs);
    const det = el('details', 'va-each'); det.open = vaOpen; det.addEventListener('toggle', () => { vaOpen = det.open; }); det.append(el('summary', null, '窓ごとに変える'));
    for (const x of wins) { const d = el('div', 'va-win'); d.append(el('b', null, `${winLabel(x.w)}（${dirName(x.g.normalAz)}向き）`), ...accWinRows(x, done)); det.append(d); }
    box.append(det);
    box.append(el('p', 'heat-sub', '変えると、電気代と下の「部屋ごとの室温」を計算し直します。カーテン・ハニカムシェードは日差しの熱と窓から逃げる熱を減らし、シャッターは夜に窓から逃げる熱を減らし、内窓は一日中どちらも減らすものとして計算しています。この画面だけの設定で、開き直すと元に戻ります。'));
    return box;
  }

  function windowGeom(b, w) {
    if (w.gar) { const g = porchGeom(b, w); if (g) return { ...g, z: b.base + w.h }; } // ポーチの奥・横の壁（ポーチがなくなったら、向きで外周の壁に付ける）
    const ring = ringAt(b, w.h);
    let e = Number.isInteger(w.edge) && w.edge < ring.length ? w.edge : null, pos = (w.pos ?? 50) / 100;
    let pw = placeWindow(ring, w.az, pos, e); if (!pw) return null;
    if (e != null && Number.isFinite(w.az) && azDiff(pw.normalAz, w.az) > 60) { const p2 = placeWindow(ring, w.az, pos, null); if (p2 && azDiff(p2.normalAz, w.az) <= 60) { pw = p2; e = p2.edge; } } // 形を直して、覚えていた番号の壁の向きが変わった：向きの合う壁へ
    // 窓が壁の端からはみ出さないように寄せる（入力した位置・寸法は変えない。形を戻せば元の位置に戻る）
    const d = winRaw(w), mg = 0.03, half = (d.w / 2 + mg) / pw.length;
    if (half > 0.5) { winNarrow.set(w, Math.max(0.1, Math.round((pw.length - 2 * mg) * 100) / 100)); pos = 0.5; } else { winNarrow.delete(w); pos = Math.max(half, Math.min(1 - half, pos)); }
    if (Math.abs(pos - (w.pos ?? 50) / 100) > 1e-9) pw = placeWindow(ring, w.az, pos, pw.edge) || pw;
    // 上端が壁の高さを超えるときは下げる（窓の左右の端で低いほうの高さ）
    const a = (pw.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), hw = Math.max(0, winDims(w).w / 2 - 0.05), tp = Math.min(...[-hw, hw].map((t) => nbrTopAt(b, pw.x - nx * 0.3 + ny * t, pw.y - ny * 0.3 - nx * t, pw.normalAz)));
    let h = Math.min(w.h, Math.max(d.h / 2, tp - 0.03 - d.h / 2)); if (!(w.h - h <= 1)) h = w.h; // 1mを超えて下がるのは、低い部分の高さを拾ったとき（別の階へ動いてしまう）なので動かさない
    const fit = [winNarrow.has(w) ? `壁の幅が足りないため、幅${winDims(w).w.toFixed(2)}mに縮めて表示・計算しています` : '', !winNarrow.has(w) && Math.abs(pos * 100 - (w.pos ?? 50)) * pw.length > 1 ? '壁の端からはみ出さないように、内側へ寄せています' : '', w.h - h > 0.01 ? `壁の高さに収まるように、${(w.h - h).toFixed(2)}m下げています` : ''].filter(Boolean).join('。');
    return { ...pw, pos: pos * 100, z: b.base + h, fit };
  }
  function fillWallSelect() {
    const b = winHost(); const sel = $('winWall'); const prev = sel.value; sel.replaceChildren();
    const o0 = el('option', null, '向きに最も近い壁（自動）'); o0.value = ''; sel.append(o0);
    if (!b) { wallHostId = null; return; }
    const az = Number($('winAz').value);
    for (const w of wallList(ringAt(b, Number($('winH').value) || 1.5)).filter((w) => azDiff(w.az, az) <= 45).sort((p, q) => q.len - p.len)) {
      const o = el('option', null, `${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); sel.append(o);
    }
    for (const pw of porchWalls(b, Number($('winH').value) || 1.5)) { const o = el('option', null, pw.label); o.value = pw.v; sel.append(o); }
    if (b.id === wallHostId && prev !== '' && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    wallHostId = b.id;
  }
  $('winAz').addEventListener('change', () => { hlFrom = 'win'; winHlOn = true; fillWallSelect(); showWallHl(); });
  // 窓を付ける予定の壁（プルダウンで選んだ壁、「自動」なら自動で選ばれる壁）を地図と3D表示で青く光らせる
  const winDetails = $('winAdd').closest('details');
  let hlFrom = 'win'; // 窓とバルコニーの欄を両方開いているときは、あとから操作したほうの壁を光らせる
  let mbHlOn = false; // マンションのバルコニーを付ける壁を光らせるのは、壁を選んでいる間だけ
  let winHlOn = false; // 窓を付ける壁を光らせるのは、窓の向き・壁・高さなどを操作している間だけ。窓を追加したら消す
  function showWallHl() {
    const src = map.getSource('wall-hl');
    const b = winHost();
    let seg = null;
    const attOpen = $('attDetails')?.open;
    if (canRecess(b) && !S.viewOnly && hlFrom === 'mb' && mbHlOn && $('mbDetails')?.open) { // 既存マンションのバルコニーを付ける壁（元の外周）
      const ring = b.xyOuter || b.xy, i = Number($('mbWall').value), wl = $('mbWall').value !== '' && wallList(ring).find((x) => x.i === i);
      if (wl) { const a = (wl.az * Math.PI) / 180; seg = { p: ring[i], q: ring[(i + 1) % ring.length], nx: Math.sin(a), ny: Math.cos(a), z0: b.base, z1: b.top }; }
    } else
    if (b && !S.viewOnly && attOpen && hlFrom === 'att' && b.xy?.length >= 3) { // バルコニー・庇を付ける壁（バルコニーの欄を操作したときだけ）
      const z = Number($('attZ').value) || 0;
      const ring = ringAt(b, z), v = $('attWall').value;
      const i = v !== '' ? Number(v) : placeWindow(ring, Number($('attAz').value), 0.5, null)?.edge;
      if (Number.isInteger(i) && i >= 0 && i < ring.length) {
        const wl = wallList(ring).find((x) => x.i === i), a = ((wl?.az ?? 0) * Math.PI) / 180;
        const lv = b.levelParts?.find((x) => b.base + z >= x.base - 1e-6 && b.base + z < x.top);
        seg = { p: ring[i], q: ring[(i + 1) % ring.length], nx: Math.sin(a), ny: Math.cos(a), z0: lv ? lv.base : b.base, z1: lv ? lv.top : b.top };
      }
    } else if (b && !S.viewOnly && winDetails?.open && winHlOn && b.xy?.length >= 3) {
      const h = Number($('winH').value) || 1.5;
      const ring = ringAt(b, h);
      const v = $('winWall').value;
      const pw = /^g/.test(v) ? porchWalls(b, null).find((x) => x.v === v) : null;
      const i = pw ? null : v !== '' ? Number(v) : placeWindow(ring, Number($('winAz').value), 0.5, null)?.edge;
      if (pw) { const a = (pw.az * Math.PI) / 180; seg = { p: pw.e.p, q: pw.e.q, nx: Math.sin(a), ny: Math.cos(a), z0: b.base, z1: b.base + pw.G.h, inner: true }; }
      else if (Number.isInteger(i) && i >= 0 && i < ring.length) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        const w = wallList(ring).find((x) => x.i === i);
        const a = ((w?.az ?? 0) * Math.PI) / 180;
        const lv = b.levelParts?.find((x) => b.base + h >= x.base - 1e-6 && b.base + h < x.top);
        seg = { p, q, nx: Math.sin(a), ny: Math.cos(a), z0: lv ? lv.base : b.base, z1: lv ? lv.top : b.top };
      }
    }
    src?.setData({ type: 'FeatureCollection', features: seg ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [S.proj.toLL(...seg.p), S.proj.toLL(...seg.q)] } }] : [] });
    C.V?.setWallHighlight?.(seg);
  }
  $('winWall').addEventListener('change', () => { hlFrom = 'win'; winHlOn = true; showWallHl(); });
  $('winH').addEventListener('input', () => { hlFrom = 'win'; winHlOn = true; fillWallSelect(); showWallHl(); });
  winDetails?.addEventListener('toggle', () => { hlFrom = 'win'; winHlOn = false; showWallHl(); }); // 窓の欄を開いただけでは壁を光らせない（向き・壁・高さなどを操作したときだけ）
  // 最後に使った窓の設定（向き・種類・階・高さ・位置）。次に開いたときの初期値にする
  const WIN_LAST_KEY = 'fujiya-sunlight-win-last-v1';
  const winLast = load(WIN_LAST_KEY, null);
  if (winLast && typeof winLast === 'object') {
    if ([...$('winAz').options].some((o) => o.value === String(winLast.az))) $('winAz').value = String(winLast.az);
    fillTypeSel(); // 追加した種類も一覧に入れてから、前回の種類を選ぶ
    if (winLast.t in WIN_TYPES) $('winType').value = winLast.t;
    if (Number.isFinite(winLast.top) && winLast.top > 0 && winLast.top <= 6) $('winTop').value = String(winLast.top);
    if (Number.isFinite(winLast.pos)) $('winPos').value = String(Math.max(0, Math.min(100, winLast.pos)));
  }
  $('winAdd').addEventListener('click', () => {
    const b = winHost();
    if (!b) { toast('窓を付ける建物（対象建物か計画建物）をクリックして選んでください'); return; }
    syncWinH();
    const top = Number($('winTop').value);
    if (!(top >= 0.3 && top <= 6)) { toast('窓上の高さ（床から）は0.3〜6mで入力してください'); return; }
    const h = Number($('winH').value), az = Number($('winAz').value), pos = Number($('winPos').value);
    if (!(h >= 0 && h <= 300)) { toast('窓の高さは0〜300mで入力してください'); return; }
    const list = S.windows[b.id] || (S.windows[b.id] = []);
    const wv = $('winWall').value;
    const t = $('winType').value in WIN_TYPES ? $('winType').value : 'haki';
    const ww = Number($('winW').value), wh = Number($('winHt').value);
    if (!okDim(ww) || !okDim(wh)) { toast('窓の幅・高さは0.2〜10mで入力してください'); return; }
    const nw = { id: uid('w'), name: ($('winName').value || '').trim().slice(0, 20) || `${dirName(az)}の${WIN_TYPES[t].name}${list.length + 1}`, t, h, az, pos: Math.max(0, Math.min(100, Number.isFinite(pos) ? pos : 50)), edge: null, ww, wh, flv: 2 };
    setWinWall(nw, wv);
    if (nw.gar) { const pw = porchWalls(b, null).find((x) => x.gi === nw.gar.gi && x.ei === nw.gar.ei); if (pw) { nw.az = Math.round(pw.az); if (!($('winName').value || '').trim()) nw.name = `${garLabel(b, pw.gi)}の${WIN_TYPES[t].name}`; } }
    // 階ごとの建物に最初の窓を付けるとき：今の床の高さを「前回の床の高さ」として覚える（付けた直後に、初期値の床の高さから付け直されて窓がずれないように）
    if (b.levelParts?.length && !S.viewOnly && !Object.values(WS.all().scopes || {}).some((sc) => sc?.[b.id]?.length)) { (FLS.last ||= {})[b.id] = lvOf(b).slice(); save(FLV_KEY, FLS); }
    list.push(nw);
    $('winName').value = ''; winHlOn = false; saveWin();
    save(WIN_LAST_KEY, { az, t, top: Number($('winTop').value), pos: Math.max(0, Math.min(100, Number.isFinite(pos) ? pos : 50)), f: winFloor });
    renderWindows(); C.scheduleDraw();
  });
  // 階のボタン：窓の種類に合った中心の高さを入れる。種類を変えたときも、今の階のまま高さを合わせる
  let winFloor = winLast && Number.isInteger(winLast.f) && winLast.f >= 0 ? winLast.f : 0;
  // 床の高さ（建物ごと）の欄：窓の欄で選んでいる建物の値を出す
  function showFlv() {
    const b = winHost(), L = lvOf(b);
    const lvB = !!b?.levelParts?.length;
    $('flvBox').hidden = lvB; $('flvNote').hidden = !lvB; // 階ごとの建物は「階ごとの形」で変える
    [0, 1, 2].forEach((i) => { const e = $('flv' + i); if (e && document.activeElement !== e) { e.value = flvAt(L, i).toFixed(2); e.disabled = !b || (lvB && i > 0); } });
    const t = $('flvWho'); if (t) t.textContent = !b ? '（建物を選んでください）' : (FLS.b[b.id] ? '（この建物の設定）' : autoFloors(b) ? `（地上${b.r.s}階・建物の高さから割り出し）` : '（初期値）');
  }
  function applyFlv(a) {
    const b = winHost(); if (!b) { toast('先に建物を選んでください'); return; }
    if (!setFloors(b, a)) { toast(b.levelParts?.length ? '1階の床は、2階の床より1m以上低くしてください' : '床の高さは、1階＜2階＜3階で、階の間を1.5m以上にしてください'); showFlv(); return; }
    const L = lvOf(b); showFlv(); syncWinH(); renderWindows(); C.scheduleDraw(); toast(`この建物の床の高さ：1階${L[0]}m・2階${flvAt(L, 1)}m・3階${flvAt(L, 2)}m`);
  }
  // 窓の中心の高さ（計算に使う、建物の地面から）＝その階の床＋窓上（床から）−窓の高さの半分
  function syncWinH() {
    const b = winHost(), top = Number($('winTop').value), wh = Number($('winHt').value);
    if (b && winFloor >= nFloors(b)) winFloor = nFloors(b) - 1; // 前の建物より階が少ないとき
    if (!(top > 0) || !(wh > 0)) { fillWinFloors(); return; }
    $('winH').value = String(Math.round((flAt(b, winFloor) + top - wh / 2) * 1000) / 1000);
    fillWinFloors();
  }
  const setWinH = () => { syncWinH(); hlFrom = 'win'; winHlOn = true; fillWallSelect(); showWallHl(); };
  /** 窓の追加欄の階のボタン：選んでいる建物の階の数だけ出す（建物を選んでいないときは3つ） */
  function fillWinFloors() {
    const box = $('winFloorBtns'); if (!box) return;
    const b = winHost(), n = Math.max(1, b ? nFloors(b) : 3);
    if (box.children.length !== n) {
      box.replaceChildren();
      for (let f = 0; f < n; f++) { const bt = el('button', null, `${f + 1}階`); bt.type = 'button'; bt.addEventListener('click', () => { winFloor = f; setWinH(); }); box.append(bt); }
    }
    [...box.children].forEach((x, i) => x.classList.toggle('on', i === winFloor));
  }
  /** 窓の種類の一覧（追加欄）を作り直す */
  function fillTypeSel(keep) {
    const sel = $('winType'), prev = keep ?? sel.value; sel.replaceChildren();
    for (const [k, v] of Object.entries(WIN_TYPES)) { const o = el('option', null, `${v.name}（幅${v.w}m×高さ${v.h}m）${v.custom ? '・追加した種類' : ''}`); o.value = k; sel.append(o); }
    sel.value = prev in WIN_TYPES ? prev : 'haki';
    $('wtDel').hidden = !WIN_TYPES[sel.value]?.custom;
  }
  const typeUsed = (id) => { const st = WS.all(); const lists = [...Object.values(st.scopes || {}).flatMap((sc) => Object.values(sc || {})), ...Object.values(st.legacy || {})]; return lists.some((l) => Array.isArray(l) && l.some((w) => w.t === id)); };
  $('wtOpen').addEventListener('click', () => { $('wtBox').hidden = !$('wtBox').hidden; if (!$('wtBox').hidden) $('wtName').focus(); });
  $('wtCancel').addEventListener('click', () => { $('wtBox').hidden = true; });
  $('wtSave').addEventListener('click', () => {
    const name = ($('wtName').value || '').trim().slice(0, 20), w = Number($('wtW').value), h = Number($('wtH').value), k = $('wtK').value;
    if (!name) { toast('種類の名前を入れてください'); return; }
    if (!okDimV(w) || !okDimV(h)) { toast('幅・高さは0.2〜10mで入れてください'); return; }
    if (Object.values(WIN_TYPES).some((v) => v.name === name)) { toast('同じ名前の種類があります'); return; }
    const t = { id: uid('c'), name, w, h, k };
    customTypes.push(t); addTypeDef(t); save(WT_KEY, customTypes);
    fillTypeSel(t.id); $('winType').dispatchEvent(new Event('change'));
    $('wtBox').hidden = true; $('wtName').value = '';
    toast(`窓の種類「${name}」を追加しました`);
  });
  $('wtDel').addEventListener('click', () => {
    const id = $('winType').value; if (!WIN_TYPES[id]?.custom) return;
    if (typeUsed(id)) { toast('この種類の窓があるので削除できません（先に窓の種類を変えてください）'); return; }
    const nm = WIN_TYPES[id].name; delete WIN_TYPES[id]; customTypes = customTypes.filter((t) => t.id !== id); save(WT_KEY, customTypes);
    fillTypeSel('haki'); $('winType').dispatchEvent(new Event('change'));
    toast(`窓の種類「${nm}」を削除しました`);
  });
  fillTypeSel();
  const setWinDims = () => { const t = WIN_TYPES[$('winType').value]; $('winW').value = String(t.w); $('winHt').value = String(t.h); };
  $('winType').addEventListener('change', () => { $('wtDel').hidden = !WIN_TYPES[$('winType').value]?.custom; setWinDims(); $('winTop').value = String(topDefault($('winType').value)); setWinH(); });
  for (const id of ['winTop', 'winHt']) $(id).addEventListener('input', setWinH);
  setWinDims(); syncWinH();
  // 床の高さ（全体の設定）
  $('flvReset')?.addEventListener('click', () => applyFlv(null));
  for (let i = 0; i < 3; i++) $('flv' + i)?.addEventListener('change', () => applyFlv([0, 1, 2].map((k) => Number($('flv' + k).value))));
  showFlv();

  function renderWindows() {
    migrateWinFloors(); // 床の高さを変える前の窓は、一覧を出す前に付け直す
    showFlv();
    const b = winHost(); const box = $('winList'); if ($('winPlanBox')) $('winPlanBox').hidden = !(b?.kind === 'plan' && b.userItem && !S.viewOnly); box.replaceChildren(); $('loadWrap').replaceChildren(); $('insWrap')?.replaceChildren(); $('repairWrap')?.replaceChildren();
    if (selWin && !(b && (S.windows[b.id] || []).some((x) => x.id === selWin))) selWin = null; // ほかの建物を選んだら、窓の選択は外す
    $('winHost').textContent = b ? (b.userItem ? b.userItem.name : b === S.targetBldg ? '対象建物' : C.describe(b)) : '建物が選ばれていません（対象建物か計画建物をクリック）';
    if (WS.resolve()) { autoSave(['win'], saveWin); C.scheduleDraw(); } // 以前の形式の既存建物の窓を、この検討プランへ振り分け
    if (AS.resolve()) { autoSave(['att'], saveAtt); setTimeout(() => C.applyHeights(), 0); }
    try { syncWinH(); showFlv(); fillAttFloors(); syncAttZ(); } catch { /* 起動直後 */ } // 建物が変わったら、その建物の床の高さで窓の中心を求め直す
    fillWallSelect(); showWallHl(); renderOtherWindows(b);
    for (const m of winMarkers.splice(0)) m.remove();
    if (!b || !S.times || S.times.sunrise == null) return;
    const list = S.windows[b.id] || [];
    if (!list.length) box.append(el('p', 'hint', 'まだ窓がありません。向きと高さを選んで「窓を追加」を押してください。'));
    const { lat, lng } = S.target;
    const loadBox = list.length && !isMansion() ? loadPanel(b, list) : null; // 建物全体の冷暖房負荷（「バルコニー・庇を付ける」の下の欄。お客様用の画面は結果だけ）
    $('insWrap')?.replaceChildren(); if (loadBox && !S.viewOnly) $('insWrap')?.append(loadBox._ins);
    if (loadBox) $('loadWrap').append(loadBox); // 窓のカードを作る途中で止まっても、冷暖房負荷の欄は出るように先に置く
    if (list.length && !S.viewOnly && !isMansion()) box.append(bulkAccBox(b, list)); // 暖房期・冷房期と室温は、冷暖房負荷の欄に出す
    for (const w of list) {
      try {
        const g = windowGeom(b, w);
        if (!g) { // 壁の位置を求められない窓も、抜けたことがわかるように表示する
          const card = el('div', 'win-card'); const head = el('div', 'win-head');
          head.append(el('b', null, winLabel(w)), el('span', null, `${winDesc(w)}・窓上 床から${(hostOfWin(w) ? winTopOf(hostOfWin(w), w) : w.h).toFixed(2)}m`));
          if (!S.viewOnly) { const del = el('button', 'mini', '削除'); del.type = 'button'; del.addEventListener('click', () => { S.windows[b.id] = list.filter((x) => x !== w); saveWin(); renderWindows(); }); head.append(del); }
          card.append(head, el('div', 'win-sum', 'この窓は位置を計算できませんでした（向きに合う壁が見つかりません）'));
          box.append(card); continue;
        }
        const tl = winTimeline(g, winSamples(g, winDims(w)), lat, lng);
        const sumOf = (st) => tl.filter((x) => x.st === st).reduce((s, x) => s + x.to - x.from, 0);
        const fullMin = sumOf(2), partMin = sumOf(1), sunMin = fullMin + partMin;
        const card = el('div', 'win-card');
        const head = el('div', 'win-head');
        // 社内用の画面では、窓のカードは名前だけにたたんでおき、名前の行を押すと開く（お客様用は開いたまま）
        const fold = !S.viewOnly;
        if (fold && !winOpen.has(w.id)) card.classList.add('folded');
        const tg = el('span', 'win-tg', '▶');
        head.append(...(fold ? [tg] : []), el('b', null, winLabel(w)), el('span', 'win-desc', `${winDesc(w)}・壁の向き ${dirName(g.normalAz)}（${g.normalAz.toFixed(0)}°）・窓上 床から${(hostOfWin(w) ? winTopOf(hostOfWin(w), w) : w.h).toFixed(2)}m`));
        if (fold) head.addEventListener('click', (e) => { if (e.target.closest('button, input, select')) return; e.stopPropagation(); const op = card.classList.toggle('folded') === false; if (op) { winOpen.add(w.id); setSelWin(w.id); } else { winOpen.delete(w.id); if (selWin === w.id) setSelWin(null); } });
        const edit = el('button', 'mini', '変更'); edit.type = 'button';
        const del = el('button', 'mini', '削除'); del.type = 'button';
        del.addEventListener('click', () => { S.windows[b.id] = list.filter((x) => x !== w); saveWin(); renderWindows(); });
        const look = el('button', 'mini look-btn', 'この窓から眺める'); look.type = 'button'; // お客様用の画面でも出す
        look.addEventListener('click', () => lookWin(b, w, g));
        head.append(edit, del);
        const bar = el('div', 'timeline-bar');
        const span = S.times.sunset - S.times.sunrise;
        for (const seg of tl) { const s = el('span', seg.st === 2 ? 'sun' : seg.st === 1 ? 'part' : 'shade'); s.style.width = `${((seg.to - seg.from) / span) * 100}%`; bar.append(s); }
        const segs = tl.filter((x) => x.st).map((x) => `${fmtTime(x.from)}〜${fmtTime(x.to)}（${x.st === 2 ? '全体' : '一部'}）`).join('、');
        card.append(head, bar, el('div', 'win-sum', sunMin ? `窓に日が当たる時間 ${hm(sunMin)}（窓全体 ${hm(fullMin)}・一部 ${hm(partMin)}）` : '終日、窓に直射日光は当たりません'));
        if (g.fit && !S.viewOnly) card.append(el('div', 'win-sum win-fit', g.fit));
        card.dataset.wid = w.id; card.dataset.az = String(g.normalAz); accTags(w, card); // 名前の下に今の付属部材
        if (sunMin) card.append(el('div', 'win-sum', segs));
        { const r = el('div', 'row look-row'); r.append(look); card.append(r); } // この窓からの眺め（3D）
        card.append(causeList((m) => { const sun = sunPosition(jstDate(S.ymd, m), lat, lng); if (azDiff(sun.azimuth, g.normalAz) >= WIN_MAX_AZ) return 'back'; return sunBlocker(g.x, g.y, g.z, sun, S.buildings, null); }));
        if (!S.viewOnly && !isMansion()) card.append(heatPanel(b, w, g)); // 日射熱は社内用（お客様用の画面には出さない）
        card.dataset.wid = w.id;
        edit.addEventListener('click', () => { card.classList.remove('folded'); winOpen.add(w.id); setSelWin(w.id); if (card.querySelector('.win-edit')) return; const ed = windowEditor(w); card.insertBefore(ed, head.nextSibling); card.append(ed._btns); });
        // カードを押すと、地図上でその窓を目立たせる（ボタン・入力欄を押したときは除く）
        card.addEventListener('click', (e) => { if (e.target.closest('button, input, select, textarea, .win-edit')) return; setSelWin(w.id); focusWindow(w, g, card); });
        if (w.id === selWin) card.classList.add('sel');
        card.classList.add('clickable');
        box.append(card);
        // 地図上の窓の印（壁の向きの矢印）
        const mk = el('div', 'win-marker'); mk.title = winLabel(w); mk.dataset.wid = w.id;
        if (!S.viewOnly) mk.addEventListener('click', (e) => { if (S.drawMode) return; e.stopPropagation(); openWindow(w.id); });
        if (w.id === selWin) mk.classList.add('sel');
        winMarkers.push(new maplibregl.Marker({ element: mk, rotation: g.normalAz, rotationAlignment: 'map' }).setLngLat(S.proj.toLL(g.x, g.y)).addTo(map));
      } catch (e) { console.error(e); const card = el('div', 'win-card'); card.append(el('div', 'win-sum', `${winLabel(w)}：表示できませんでした（${e.message}）`)); box.append(card); } // 1つの窓で止まっても、ほかの窓は出す
    }

  }
  // ---------- 建物全体の冷暖房負荷（概算） ----------
  // 外皮：部位ごとのU値×面積、換気：第三種、または第一種（全熱交換が基本。顕熱交換も選べる）、日射：この建物の全部の窓、内部発熱：人＋家電・調理・照明（建築研究所の標準の生活スケジュール）
  // 気温・日射：NEDO METPV-20 平均年、湿度：気象庁 東京の1時間ごとの蒸気圧（平均年と同じ年・月）から絶対湿度
  const metpvHum = new Map();
  function loadHum(code) {
    if (!metpvHum.has(code)) {
      metpvHum.set(code, (async () => {
        const txt = (await (await fetch(`./metpv/h${code}.b64?v=606`)).text()).trim();
        const bin = Uint8Array.from(atob(txt), (c) => c.charCodeAt(0));
        const dl = new Int8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        const x = new Float32Array(8760); let v = 0;
        for (let i = 0; i < 8760; i++) { v += dl[i]; x[i] = v / 10; } // g/kg
        return x;
      })().catch((e) => { metpvHum.delete(code); throw e; }));
    }
    return metpvHum.get(code);
  }
  const LOAD_KEY = 'fujiya-sunlight-load-v1';
  const loadStore = load(LOAD_KEY, {});
  // 断熱等級ごとの部位のU値 W/(㎡・K)・外皮の部位の熱容量 kJ/(㎡K)（6地域・木造軸組・充填断熱）
  // 壁・天井・床：PASS環境デザインサポートの「等級○相当（6地域）」の仕様（高性能GW16K・XPSなど）
  // 窓・ドア：等級4はアルミ＋一般複層4.65（仕様基準の窓 U4.7相当）・ジエスタ2 k4 2.04、等級5はLow-E複層2.33・ジエスタ2 k4 2.04、等級6はLIXIL TW 1.62・グランデル2 ST1 1.11
  const GRADE_SPEC = {
    // 等級4未満：大分県の省エネ改修資料「建設年代別既存住宅（6地域）」の1990年代（壁GW45mm U1.03・天井GW45mm U0.93）と2000年代（壁GW75mm U0.62・天井GW100mm U0.45）の間の仕様
    // （壁GW50〜55mm程度 U0.75・天井GW80mm程度 U0.55、床ポリスチレンフォーム1種40mm U0.85、アルミ枠複層A6 U4.65、アルミ製ドア U6.51）
    g3: { name: '等級4未満', gl: 'double', tb: 0.10, ua: 1.0, wall: 0.75, ceil: 0.55, floor: 0.85, win: 4.65, door: 6.51, cW: 10.375 },
    g4: { name: '等級4', gl: 'double', tb: 0.10, ua: 0.87, wall: 0.50, ceil: 0.23, floor: 0.43, win: 4.65, door: 2.04, cW: 10.375 },
    g5: { name: '等級5', gl: 'loweS', tb: 0.03, ua: 0.60, wall: 0.44, ceil: 0.23, floor: 0.43, win: 2.33, door: 2.04, cW: 10.375 },
    g6: { name: '等級6', gl: 'loweS', tb: 0.03, ua: 0.46, wall: 0.29, ceil: 0.18, floor: 0.28, win: 1.62, door: 1.11, cW: 16.59 },
  };
  // 熱容量（PASS環境デザインサポートの熱容量の計算と同じ）：天井7.885・床25.08 kJ/(㎡K)、間仕切り・床組など床面積×40、家具など躯体の2割
  const CAP_CEIL = 7.885, CAP_FLOOR = 25.08, CAP_IN = 40, CAP_FURN = 0.2, CAP_DOMA = 200; // 土間コンクリート100mm：200 kJ/(㎡K)
  const FLOOR_H = 0.7; // 床下に面する床の温度差係数（省エネ基準の外皮計算と同じ）
  // 熱橋の割増 W/(㎡K)：外皮面積×この値を熱損失に足す。壁などのU値は柱・間柱を含む平均の値なので、
  // 等級5・6（新築）は梁・土台・金物・基礎まわりの分だけ 0.03、等級4以下（古い仕様・気流止めがないなど）は 0.10、手入力の断熱仕様は cfg.tbV（初期値0.10）
  const TB_DEF = 0.10;
  const tbOf = (c) => GRADE_SPEC[c.spec]?.tb ?? (c.tbV > 0 ? c.tbV : TB_DEF);
  const tbName = (c) => (tbOf(c) <= 0.05 ? '熱橋（梁・土台・金物・基礎まわり）' : '熱橋（柱・梁・金物・気流止めなし等）');
  // ---------- 仕様のひな形（建売仕様・高性能仕様） ----------
  // 断熱等級・C値（冷暖房負荷の欄）と外壁材・屋根材（修繕の欄）をまとめて入れる。注文住宅は高性能仕様、建売は建売仕様、中古は指定なし
  const PRESETS = {
    tateuri: { name: '建売仕様', grade: 'g5', cval: 2.0, wallMat: 'siding', roofMat: 'slate', housan: false }, // ホウ酸処理なし（5年ごとの防蟻処理を入れる）
    asset: { name: '高性能仕様', grade: 'g6', cval: 0.5, wallMat: 'swiss', roofMat: 'galvaHi', housan: true, extra: { seismic: 'g3', chouki: true, taika: true, struct: 'i', rebuildAge: 75 } }, // 耐震等級3・長期優良住宅（建て替えの目安 築75年）・準耐火建築物（保険はイ構造） // ホウ酸処理あり（防蟻の再処理なし）
  };
  const presetForKind = (k) => (k === 'used' ? '' : k === 'tateuri' ? 'tateuri' : 'asset');
  // A3資料の入力は検討プランごとに保存する（同じ場所に注文・建売など複数のプランがあっても、互いに変わらないように）。
  // 前の版は場所ごとに1つだった。プランごとの入力がまだないときは、場所ごとの入力を元にする（最初に保存したときにプランの分として分かれる）
  const a3Loc = () => (S.target ? `${S.target.lat.toFixed(5)},${S.target.lng.toFixed(5)}` : 'x');
  const a3K = () => (S.scenario?.id && S.scenario.id !== 'view' ? `${a3Loc()}|${S.scenario.id}` : a3Loc());
  const a3All = () => { try { return JSON.parse(localStorage.getItem('fujiya-sunlight-a3') || '{}') || {}; } catch { return {}; } };
  const a3Of = (all) => all[a3K()] || all[a3Loc()] || null;
  const a3Get = () => a3Of(a3All());
  const a3Patch = (o) => { const all = a3All(); all[a3K()] = { ...(a3Of(all) || {}), ...o }; save('fujiya-sunlight-a3', all); };
  /** 仕様の値と違う項目の名前（断熱等級・C値・外壁材・屋根材） */
  const presetDiff = (c, a3 = a3Get()) => {
    const P = PRESETS[c?.preset]; if (!P) return [];
    const w = a3?.wallMat || 'siding', r = a3?.roofMat || 'slate';
    return [c.spec !== P.grade ? '断熱等級' : '', Math.abs((c.cval ?? 0) - P.cval) > 1e-9 ? 'C値' : '', w !== P.wallMat ? '外壁材' : '', r !== P.roofMat ? '屋根材' : ''].filter(Boolean);
  };
  /** 仕様を選ぶ（値を入れ替える）。検討プランの断熱等級（窓・ドアのU値）もそろえる */
  function applyPreset(b, c, p) {
    c.preset = p; c.presetV = 1;
    const P = PRESETS[p];
    if (P) {
      const G = GRADE_SPEC[P.grade]; c.spec = P.grade; c.uW = G.wall; c.uC = G.ceil; c.uR = G.ceil; c.uF = G.floor; c.pg = P.grade;
      c.cval = P.cval; c.cvalSet = true;
      a3Patch({ wallMat: P.wallMat, roofMat: P.roofMat, cW: 0, cR: -1, wRenewAge: 30, rRenewAge: 30, housan: P.housan, ...(P.extra || {}) }); c.housanV = 1; c.renewV = 1; c.extraV = 1; c.roofV = 1;
      if (S.scenario && $('curGrade') && (S.scenario.perf?.grade || 'g5') !== P.grade) { const auto = !!autoKinds; setTimeout(() => { const ev = new Event('change'); ev.auto = auto; $('curGrade').value = P.grade; $('curGrade').dispatchEvent(ev); }, 0); }
    }
    loadStore[b.id] = c; save(LOAD_KEY, loadStore);
  }
  let repairOpen = false; // 修繕の欄を開いていたか（欄を作り直しても開いたままにする）
  const loadCfg = (b) => autoSave(['load', 'a3'], () => loadCfg0(b)); // 初期値を入れる・古い設定を直す保存は、戻す内容にしない
  const loadCfg0 = (b) => {
    const g = GRADE_SPEC[perfNow()?.grade] ? perfNow().grade : 'g5'; // 部位のU値の初期値は検討プランの断熱等級
    const st = loadStore[b.id] || {};
    const c = Object.assign({ ins: 'ceil', n: 4, ach: 0.5, vent: 3, hx: 0, hxT: 1, rhH: 40, rhC: 60, winAOv: null, copH: 4, copC: 4, price: 32, cap: 'std', capV: 90, tUp: 25 }, st);
    // C値：自分で選んでいなければ、A3資料の種類で決める（注文住宅0.5、建売・中古2.0）
    if (!c.cvalSet) { let kd = 'custom'; try { const a3 = a3Get(); if (a3?.kind) kd = a3.kind; } catch { /* 読めなければ注文住宅 */ } c.cval = kd === 'custom' ? 0.5 : 2.0; }
    if (!c.opV) { for (const k of ['opH', 'opC']) if (JSON.stringify(c[k]) === OP_OLD) c[k] = null; c.opV = 1; } // 前の初期値のままなら、新しい初期値に（1回だけ）
    if (!okOp(c.opH)) c.opH = OP_DEF.map((x) => x.slice()); if (!okOp(c.opC)) c.opC = OP_DEF.map((x) => x.slice()); // 間歇運転の時間帯（暖房期・冷房期）
    if (typeof c.opStd !== 'boolean') c.opStd = bldStd(c); // 省エネ基準の時間割を使うか（これまでの初期値のままなら使う。時間を変えてあるプランはそのまま）
    if (st.spec && GRADE_SPEC[st.spec] && st.specV !== 3) { const G = GRADE_SPEC[st.spec]; c.uW = G.wall; c.uC = G.ceil; c.uR = G.ceil; c.uF = G.floor; } // 等級の値を見直したので、等級を選んでいる建物は新しい値に
    c.specV = 3;
    if (c.copV !== 3) { c.copH = 4; c.copC = 4; c.copV = 3; } // エアコンの効率（COP）を、保存済みの建物も含めて一度だけ4にそろえる（そのあとで変えた値はそのまま）
    if (c.priceV !== 2) { if (c.price === 31) c.price = 32; c.priceV = 2; } // 電気代の初期値を31→32円/kWhに（31円のままの建物は32円に）
    if (!('spec' in st)) { // 以前のUA値入力の設定は、等級の部位U値に置き換える
      c.spec = g; const G = GRADE_SPEC[g]; c.uW = G.wall; c.uC = G.ceil; c.uR = G.ceil; c.uF = G.floor;
      delete c.ua; delete c.uaMode; delete c.areaOv;
    }
    // 検討プランの等級を変えたら（または合わせたことがなければ）、等級を選んでいる建物（手入力でない建物）はその等級の値にする。
    // pg：最後に合わせた検討プランの等級。建物の欄で等級を選び直した値は、検討プランの等級が変わるまでそのまま
    const pg = perfNow()?.grade;
    if (pg && GRADE_SPEC[pg] && c.spec && c.pg !== pg) { const G = GRADE_SPEC[pg]; c.spec = pg; c.uW = G.wall; c.uC = G.ceil; c.uR = G.ceil; c.uF = G.floor; c.pg = pg; }
    // 仕様：まだ決めていない建物（今ある建物も）は、A3資料の物件の種類で決めて値を入れ替える（注文住宅→高性能仕様、建売→建売仕様、中古→指定なし）
    if (!c.presetV && !S.viewOnly) applyPreset(b, c, presetForKind(a3Get()?.kind || 'custom'));
    else if (!c.housanV && !S.viewOnly) { if (PRESETS[c.preset]) a3Patch({ housan: PRESETS[c.preset].housan }); c.housanV = 1; loadStore[b.id] = c; save(LOAD_KEY, loadStore); } // すでに仕様を選んである建物：ホウ酸処理を仕様に合わせる（1回だけ）
    if (c.presetV && !c.roofV && !S.viewOnly) { if (c.preset === 'asset' && (a3Get()?.roofMat || 'galva') === 'galva') a3Patch({ roofMat: 'galvaHi', cR: -1 }); c.roofV = 1; loadStore[b.id] = c; save(LOAD_KEY, loadStore); } // すでに高性能仕様でガルバリウム鋼板の建物：更新なしの屋根に（1回だけ）
    if (c.presetV && !c.extraV && !S.viewOnly) { if (PRESETS[c.preset]?.extra) a3Patch(PRESETS[c.preset].extra); c.extraV = 1; loadStore[b.id] = c; save(LOAD_KEY, loadStore); } // すでに高性能仕様の建物：耐震等級3・長期優良住宅・準耐火に（1回だけ）
    if (c.presetV && !c.renewV && !S.viewOnly) { if (PRESETS[c.preset]) a3Patch({ wRenewAge: 30, rRenewAge: 30 }); c.renewV = 1; loadStore[b.id] = c; save(LOAD_KEY, loadStore); } // すでに仕様を選んである建物：更新の年数を築30年に（1回だけ）
    return c;
  };
  // 間歇運転：運転する時間帯（[開始, 終了] 時、2つまで。開始＝終了はその枠を使わない。終了は0〜24）。平日・休日は分けない
  const OP_DEF = [[6, 8], [17, 24]], OP_OLD = '[[6,9],[17,23]]'; // OP_OLD：前の初期値（保存済みのプランを新しい初期値へ置き換えるため）
  const okOp = (a) => Array.isArray(a) && a.length === 2 && a.every((r) => Array.isArray(r) && r.length === 2 && r.every((h) => Number.isInteger(h) && h >= 0 && h <= 24));
  const opOn = (slots, j) => slots.some(([a, z]) => (a < z ? j >= a && j < z : a > z ? j >= a || j < z : false)); // j時〜j+1時に運転しているか（日をまたぐ枠も可）
  const opTxt = (slots) => slots.filter(([a, z]) => a !== z).map(([a, z]) => `${a}〜${z}時`).join('・') || 'なし';
  // 1時間ごとのON・OFF（24文字の0/1。部屋ごとの室温の間取り図で札を押して作る）
  const okHm = (v) => typeof v === 'string' && /^[01]{24}$/.test(v);
  const hmOf = (slots) => Array.from({ length: 24 }, (_, h) => (opOn(slots, h) ? '1' : '0')).join('');
  const hmRuns = (m) => { const out = []; let a = -1; for (let h = 0; h <= 24; h++) { const on = h < 24 && m[h] === '1'; if (on && a < 0) a = h; if (!on && a >= 0) { out.push([a, h]); a = -1; } } return out; };
  // ---- 省エネ基準の時間割（平日・休日別。rooms.js の STD_AC）。建物全体の時間帯は、LDK（主たる居室）の時間割を使う ----
  const eqDef = (a) => !okOp(a) || JSON.stringify(a) === JSON.stringify(OP_DEF);
  const bldStd = (c) => (typeof c?.opStd === 'boolean' ? c.opStd : eqDef(c?.opH) && eqDef(c?.opC));
  const stdTxt = (st) => { const a = opTxt(hmRuns(st[0])), z = opTxt(hmRuns(st[1])); return a === z ? a : `平日 ${a}／休日 ${z}`; };
  const bldSlots = (c, cool, hol) => (bldStd(c) ? hmRuns(STD_AC.main[cool ? 'c' : 'h'][hol ? 1 : 0]) : cool ? c.opC : c.opH);
  const bldTxt = (c, cool) => (bldStd(c) ? stdTxt(STD_AC.main[cool ? 'c' : 'h']) : opTxt(cool ? c.opC : c.opH));
  const opLabel = (c) => (bldTxt(c, false) === bldTxt(c, true) ? bldTxt(c, false) : `暖房 ${bldTxt(c, false)}／冷房 ${bldTxt(c, true)}`);
  const LEAK_CP = 0.1; // 風圧係数影響度：市街密集地
  const LEAK_WIND = [2.7, 3.0, 3.1, 3.2, 3.1, 2.8, 3.2, 2.9, 2.7, 2.6, 2.5, 2.6]; // 気象庁 東京の平年値（1991〜2020年）月ごとの平均風速 m/s
  // ---- エアコンの運転時間・設定温度を初期設定に戻す（プランどうしを同じ条件で比べるため）。エアコンの置き方・台数・能力・パイプファンは変えない ----
  const T_DEF = { tH: 22, tC: 24 };
  // エアコン1台ずつの運転時間は、冬（暖房）と夏（冷房）で別々に持てる。
  // 部屋ごと：rc.ac[部屋] の op・hm＝冬、opC・hmC＝夏。家全体：rc.wop・rc.whm＝冬、rc.wopC・rc.whmC＝夏。
  // sep（家全体は rc.wsep[部屋]）が付くまでは、夏も冬と同じ値を使う（分ける前に作ったプランの時間を変えないため）
  const acRaw = (rc, key, cool) => {
    if (rc.mode === 'whole') { const c = cool && rc.wsep?.[key]; return { op: rc[c ? 'wopC' : 'wop']?.[key], hm: rc[c ? 'whmC' : 'whm']?.[key] }; }
    const o = rc.ac[key] || {}, c = cool && o.sep; return { op: c ? o.opC : o.op, hm: c ? o.hmC : o.hm };
  };
  /** その季節の運転時間を入れる。v：{ op } か { hm }（空なら初期値に戻す） */
  const acSetRun = (rc, key, cool, v) => {
    const W = rc.mode === 'whole', put = (g, x) => { if (W) { if (x === undefined) { if (rc[g]) delete rc[g][key]; } else (rc[g] ||= {})[key] = x; } else if (x === undefined) delete rc.ac[key][g]; else rc.ac[key][g] = x; };
    if (!W) rc.ac[key] = { ...(rc.ac[key] || {}), on: true };
    const G = (c) => (W ? (c ? ['wopC', 'whmC'] : ['wop', 'whm']) : c ? ['opC', 'hmC'] : ['op', 'hm']);
    if (!(W ? rc.wsep?.[key] : rc.ac[key].sep)) { const w = acRaw(rc, key, false); put(G(true)[0], w.op?.map((x) => x.slice())); put(G(true)[1], w.hm); if (W) (rc.wsep ||= {})[key] = 1; else rc.ac[key].sep = 1; } // はじめて変えるとき：今の時間を夏にも写してから分ける
    put(G(cool)[0], v.op?.map((x) => x.slice())); put(G(cool)[1], v.hm);
  };
  /** その季節の1台の運転時間：u.h（冬）・u.c（夏）。op が空（家全体で変えていない）なら建物全体の時間帯 */
  const acRunOf = (u, cool) => (cool ? u.c : u.h);
  // q.std：省エネ基準の時間割 [平日, 休日]（部屋ごとに1台で、時間を変えていない部屋）。hol：休日か
  const acSlots = (u, cfg, cool, hol) => { const q = acRunOf(u, cool); return q.hm ? hmRuns(q.hm) : q.op || (q.std ? hmRuns(q.std[hol ? 1 : 0]) : bldSlots(cfg, cool, hol)); };
  const acOnAt = (u, cfg, h, cool, hol) => { const q = acRunOf(u, cool); return q.hm ? q.hm[h] === '1' : opOn(acSlots(u, cfg, cool, hol), h); };
  /** その季節が省エネ基準の時間割のままか（1台だけの時間を入れていない） */
  const acIsStd = (u, cfg, cool) => { const q = acRunOf(u, cool); return !q.hm && !q.op && (q.std ? true : bldStd(cfg)); };
  /** その季節の運転時間の表示（平日と休日が違えば「平日 …／休日 …」） */
  const acTxt = (u, cfg, cool) => { const a = opTxt(acSlots(u, cfg, cool, false)), z = opTxt(acSlots(u, cfg, cool, true)); return a === z ? a : `平日 ${a}／休日 ${z}`; };
  const acOwn = (u) => !!(u.h.op || u.h.hm || u.c.op || u.c.hm); // 1台だけの時間が入っているか
  /** 稼働時間の表示（夏・冬が同じなら1つ、違えば「冬 …／夏 …」） */
  const acBoth = (u, cfg) => { const a = acTxt(u, cfg, false), c = acTxt(u, cfg, true); return a === c ? a : `冬 ${a}／夏 ${c}`; };
  /** 運転時間が初期設定から変わっているか */
  const acChanged = (c) => {
    const r = c?.rm || {}, eq = (a) => !okOp(a);
    return !bldStd(c) || Object.values(r.ac || {}).some((v) => v && v.on !== false && (v.hm || !eq(v.op) || v.hmC || !eq(v.opC))) || Object.keys(r.whm || {}).length > 0 || Object.keys(r.wop || {}).length > 0 || Object.keys(r.whmC || {}).length > 0 || Object.keys(r.wopC || {}).length > 0;
  };
  const acToDefault = (c) => { c.opH = OP_DEF.map((x) => x.slice()); c.opC = OP_DEF.map((x) => x.slice()); c.opStd = true; const r = c.rm; if (r && typeof r === 'object') { for (const v of Object.values(r.ac || {})) if (v) for (const g of ['hm', 'op', 'hmC', 'opC', 'sep']) delete v[g]; for (const g of ['whm', 'wop', 'whmC', 'wopC', 'wsep']) delete r[g]; } };
  const tempDefault = () => season.tH === T_DEF.tH && season.tC === T_DEF.tC;
  const acDefTxt = () => `初期設定の時間割（省エネ基準の時間割。寝室の暖房と子供部屋は当社で調整）：LDK ${stdTxt(STD_AC.main.h)}／寝室 冬 ${stdTxt(STD_AC.bed.h)}・夏 ${stdTxt(STD_AC.bed.c)}／子供部屋 冬 ${stdTxt(STD_AC.kid.h)}・夏 ${stdTxt(STD_AC.kid.c)}（子供部屋はどの部屋も同じ時間割）。家全体のときはLDKの時間割／設定温度（当社の設定） 暖房${T_DEF.tH}℃・冷房${T_DEF.tC}℃`;
  /** 初期設定に戻すボタンの欄（当社用） */
  function acResetRow(b, cfg) {
    const w = el('div', 'ac-reset'), done = (t) => { Object.assign(season, T_DEF); save(SEASON_KEY, season); renderWindows(); toast(t); }, row = el('div', 'row wrap'), stt = el('span', 'ac-state');
    const x = el('button', 'mini', '↺ このプランを初期設定に戻す'); x.type = 'button'; x.addEventListener('click', () => { acToDefault(cfg); saveLoadCfg(b, cfg); done('このプランの運転時間と設定温度を、初期設定に戻しました'); });
    const y = el('button', 'mini', '↺ 全プランを初期設定に戻す'); y.type = 'button'; y.addEventListener('click', () => {
      if (y.dataset.arm !== '1') { y.dataset.arm = '1'; y.textContent = 'もう一度押すと、全プランを戻します'; setTimeout(() => { y.dataset.arm = ''; y.textContent = '↺ 全プランを初期設定に戻す'; }, 4000); return; }
      let n = 0; for (const c of Object.values(loadStore)) if (c && typeof c === 'object') { if (acChanged(c)) n++; acToDefault(c); } acToDefault(cfg); saveLoadCfg(b, cfg); done(`全プランの運転時間と設定温度を、初期設定に戻しました（変わったのは${n}件）`);
    });
    w._upd = () => { const isDef = !acChanged(loadStore[b.id] || cfg) && tempDefault(); stt.className = `ac-state${isDef ? ' def' : ''}`; stt.textContent = isDef ? '✓ 初期設定のまま' : '初期設定から変更あり'; x.disabled = isDef; }; w._upd(); // 設定を変えるたびに saveLoadCfg から呼ぶ
    row.append(stt, x, y); w.append(row, el('div', 'heat-sub', `初期設定　${acDefTxt()}`)); return w;
  }
  const saveLoadCfg = (b, c) => { loadStore[b.id] = c; save(LOAD_KEY, loadStore); document.querySelectorAll('.ac-reset').forEach((x) => x._upd?.()); };
  const SHF_MIN = 0.4; // 冷房負荷最小顕熱比（建築研究所「住宅のエネルギー消費性能の算定方法」第四章第三節 ルームエアコンディショナー）
  const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2; };
  const ringPerim = (r) => { let L = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; L += Math.hypot(x2 - x1, y2 - y1); } return L; };
  const mpArea = (mp) => mp.reduce((s, poly) => s + poly.reduce((t, ring, k) => t + (k === 0 ? 1 : -1) * ringArea(ring), 0), 0);
  const closeR = (r) => { const c = r.map(([x, y]) => [x, y]); const a = c[0], z = c[c.length - 1]; if (a[0] !== z[0] || a[1] !== z[1]) c.push([a[0], a[1]]); return c; };
  const CEIL_H = 2.4, CEIL_GAP = 0.4; // 天井高の目安・天井と上の階の床の間（ふところ）
  /** 外皮面積（壁・天井/屋根・床）と気積。ins：'ceil'＝天井断熱、'roof'＝屋根断熱 */
  async function envelopeOf(b, ins) {
    const PCm = await loadPC();
    // 斜線で切った階ごとの建物：各階を、切ったあとの外周と上限の面で数える（全部切られた階は数えない）
    const cutP = (p) => (b.slopeCut && b.levelParts ? (b.roofPieces || []).find((r) => Math.abs(r.base - p.base) < 0.01) || null : undefined);
    const lv = (b.levelParts || [{ xy: b.xy, base: b.base, top: b.roof ? b.base + b.roof.eave : b.top }]).map((p, k) => { const c = cutP(p); return c === null ? null : { k, xy: c ? c.xy : p.xy, base: p.base, top: c ? Math.min(p.top, b.base + c.h) : p.top, shedK: p.shedK, planes: c?.planes?.length ? c.planes : null }; }).filter(Boolean).sort((p, q) => p.base - q.base);
    // 階ごとの建物で、軒がいちばん上の階の上端より低い屋根：その階を屋根の面で切って、壁・体積を数える（上端より上は下の「軒より上」で足す）
    const topP = b.levelParts && b.roof && lv.length ? lv[lv.length - 1] : null, topPl = topP ? (b.roofPieces || []).slice().reverse().find((x) => x.planes?.length)?.planes : null, lowEave = !!(topPl && !topP.planes && b.base + b.roof.eave < topP.top - 0.02);
    if (lowEave) topP.planes = topPl;
    const csI = topP && topPl ? ceilInfo(b, topP.k) : null, slopeC = csI?.drop != null; // 勾配天井
    let cutTop = null; // 斜線で切った最上階の屋根の面積（勾配どおり）
    const inter = (r1, r2) => { try { return mpArea(PCm.intersection([closeR(r1)], [closeR(r2)])); } catch { return 0; } };
    let wall = 0, ceilFlat = 0, lowerRoof = 0, roofTop = 0, gable = 0, floor = 0, ovh = 0, vol = 0, attic = 0, fa = 0, fa1 = 0, perim1 = 0, base1 = 0;
    const fl1 = b.levelParts?.length ? lvOf(b)[0] : Number.isFinite(b.userItem?.fl1) ? b.userItem.fl1 : 0.45; let roomH1 = CEIL_H;
    lv.forEach((p, i) => {
      const A = ringArea(p.xy), h = p.top - p.base;
      const zc = p.planes ? (x, y) => Math.max(0, Math.min(h, roofZ(p.planes, x, y) - (p.base - b.base))) : null; // その地点の、この階の高さ
      if (zc) { for (let k = 0; k < p.xy.length; k++) { const [x1, y1] = p.xy[k], [x2, y2] = p.xy[(k + 1) % p.xy.length], L = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(L / 0.2)); for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; wall += (L / n) * zc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); } } }
      else wall += ringPerim(p.xy) * h;
      // 気積は部屋の中の体積（床面積×天井高）。階ごとの建物：階の高さ − ふところ0.4m（1階は床の高さも引く）。それ以外：高さ3mごとに1階・天井高2.4m
      // 屋根断熱のときは、いちばん上の階の天井の上（小屋裏）も断熱の内側なので、ふところを引かない（軒より上の分は下で足す）
      const topRoofIns = ins === 'roof' && i === lv.length - 1;
      const roomH = b.levelParts ? Math.max(1.8, topRoofIns ? h - (i === 0 ? fl1 : 0) : Math.min(ceilInfo(b, p.k).h, h - (i === 0 ? fl1 : 0))) : Math.min(h, Math.max(1, Math.round(h / 3)) * CEIL_H + (topRoofIns ? CEIL_GAP : 0));
      if (i === 0) { perim1 = ringPerim(p.xy); base1 = Math.min(fl1, Math.max(0, h - 1.8)); }
      if (slopeC && p === topP) { // 勾配天井：屋根の面から drop だけ下までが部屋
        let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity; for (const [x, y] of p.xy) { xa = Math.min(xa, x); ya = Math.min(ya, y); xb = Math.max(xb, x); yb = Math.max(yb, y); }
        const c = 0.2, f0 = p.base - b.base + (i === 0 ? fl1 : 0); for (let x = xa + c / 2; x < xb; x += c) for (let y = ya + c / 2; y < yb; y += c) if (pointInRing(x, y, p.xy)) vol += c * c * Math.max(0, Math.min(csI.set ? csI.h : Infinity, roofZ(topPl, x, y, b.roof.ridge) - f0 - csI.drop));
      } else if (zc) { // 部屋の体積・屋根の面積を、0.2mの格子で数える
        let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity; for (const [x, y] of p.xy) { xa = Math.min(xa, x); ya = Math.min(ya, y); xb = Math.max(xb, x); yb = Math.max(yb, y); }
        const c = 0.2, off = i === 0 && b.levelParts ? fl1 : 0; let v = 0, sA = 0;
        for (let x = xa + c / 2; x < xb; x += c) for (let y = ya + c / 2; y < yb; y += c) {
          if (!pointInRing(x, y, p.xy)) continue;
          const z = zc(x, y); v += c * c * Math.max(0, Math.min(roomH, z - off));
          let pl = null, zm = Infinity; for (const q of p.planes) { const u = q.a + q.bx * x + q.by * y; if (u < zm) { zm = u; pl = q; } }
          sA += c * c * (z < h - 1e-6 && pl ? Math.hypot(1, pl.bx, pl.by) : 1);
        }
        vol += v; if (i === lv.length - 1) cutTop = sA;
      } else vol += A * roomH;
      if (i === 0) roomH1 = b.levelParts ? roomH : Math.min(h, CEIL_H);
      fa += A * Math.max(1, Math.round(h / 3)); if (i === 0) fa1 = A; // 延床面積（階ごとでない建物は高さ3mごとに1階と数える）・1階の床面積
      const up = lv[i + 1], dn = lv[i - 1];
      const topExp = up && Math.abs(up.base - p.top) < 0.2 ? A - inter(p.xy, up.xy) : A; // 上の階が乗っていない部分＝天井（下の階の屋上・パラペットの内側を含む）
      if (up) lowerRoof += Math.max(0, topExp) * (ins === 'roof' && p.shedK ? Math.hypot(1, p.shedK) : 1); else roofTop = A; // 下屋で屋根断熱なら勾配どおりの面積
      if (i === 0) floor += A; // 1階の床
      else ovh += dn && Math.abs(dn.top - p.base) < 0.2 ? Math.max(0, A - inter(p.xy, dn.xy)) : A; // 下の階より張り出した部分の床（ポーチの上など。天井断熱・温度差係数1.0）
    });
    ceilFlat = roofTop;
    // 屋根の面（勾配）
    const rp = (b.roofPieces || []).slice().reverse().find((x) => x.planes?.length); // 階ごとの建物は、最後（最上階）が屋根
    let sloped = null;
    if (rp && b.roof) {
      const ring = b.levelParts ? lv[lv.length - 1].xy : b.xy, eaveRel = lowEave ? topP.top - b.base : b.roof.eave, ridge = b.roof.ridge;
      const zAt = (x, y) => { let z = Infinity, k = -1; rp.planes.forEach((pl, j) => { const v = pl.a + pl.bx * x + pl.by * y; if (v < z) { z = v; k = j; } }); return { z: Math.min(z, ridge), pl: rp.planes[k] }; };
      let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity; for (const [x, y] of ring) { xa = Math.min(xa, x); ya = Math.min(ya, y); xb = Math.max(xb, x); yb = Math.max(yb, y); }
      const c = 0.25; let sA = 0;
      for (let x = xa + c / 2; x < xb; x += c) for (let y = ya + c / 2; y < yb; y += c) {
        if (!pointInRing(x, y, ring)) continue;
        const { z, pl } = zAt(x, y);
        const f = z >= ridge - 1e-6 || !pl ? 1 : Math.hypot(1, pl.bx, pl.by);
        sA += c * c * f; attic += c * c * Math.max(0, z - eaveRel);
      }
      for (let i = 0; i < ring.length; i++) { // 妻壁など、軒より上の壁
        const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length], L = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(L / c));
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; gable += (L / n) * Math.max(0, zAt(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t).z - eaveRel); }
      }
      sloped = sA;
    }
    if (sloped == null && cutTop != null && ins === 'roof') sloped = cutTop; // 屋根の形はなく、斜線だけで切った屋根
    const roofIns = ins === 'roof' && sloped != null;
    const top = roofIns ? sloped : ceilFlat;
    // ビルトインガレージ：外側の壁は外皮から外し、室内との間の壁・ガレージの上の床（天井断熱）を外皮に加える。床・気積・延床からは除く
    const gs = garagesOf(b);
    const gOutL = gs.reduce((t, G) => t + G.edges.filter((e) => e.outer).reduce((u, e) => u + e.L, 0), 0);
    const gOut = gs.reduce((t, G) => t + G.edges.filter((e) => e.outer).reduce((u, e) => u + e.L, 0) * G.h, 0);
    const gWall = gs.reduce((t, G) => t + G.edges.filter((e) => !e.outer).reduce((u, e) => u + e.L, 0) * Math.max(0, G.h - base1), 0); // 室内の床より下は数えない
    // 床断熱：1階の床より下（基礎の立ち上がり）は断熱の外なので、外皮の壁から外す（ガレージの外側の壁は下で丸ごと外すので除く）
    const baseA = base1 * Math.max(0, perim1 - gOutL);
    const gCeil = gs.reduce((t, G) => t + G.area, 0), gVol = gs.reduce((t, G) => t + G.area * Math.min(G.h, roomH1), 0); // 気積から除くのは、1階の部屋の高さまで
    const walls = Math.max(0, wall + (roofIns ? gable : 0) - gOut - baseA);
    floor = Math.max(0, floor - gCeil);
    // 吹き抜け：上の階の床の厚み（天井のふところ）の分だけ、暖める空気が増える。床面積は、国の計算方法（建築研究所「吹抜け等の仮想床面積の計算方法について」）に合わせて、仮想の床があるものとして今のまま数える
    const voidA = voidAreaOf(b), voidVol = [...new Set(voidsOf(b).map((v) => v.fl))].reduce((t, fl) => t + voidRings(b, fl).reduce((u, r) => u + ringArea(r), 0) * Math.max(0, flAt(b, fl) - flAt(b, fl - 1) - ceilInfo(b, fl - 1).h), 0); vol += voidVol;
    return { voidA, voidVol, lv, wallAll: wall, baseA, base1, gableA: gable, sloped, roofTopA: roofTop, walls, top, lowerRoof, floor, ovh, gWall, gCeil, gOut, total: walls + top + lowerRoof + floor + ovh + gWall + gCeil, vol: Math.max(1, vol + (roofIns && !slopeC ? attic : 0) - gVol), roofIns, hasRoof: sloped != null, fa: Math.max(1, fa - gCeil), fa1: Math.max(0, fa1 - gCeil) };
  }
  /** 「選択した建物」の欄に出す各階の床面積と外皮面積（冷暖房負荷の計算と同じ面積） */
  async function envInfo(b) {
    const cfg = loadCfg(b), env = await envelopeOf(b, cfg.ins);
    const lv = env.lv; // 斜線で切った階は、切ったあとの形
    const floors = []; // 各階の床面積
    for (const p of lv) { const A = ringArea(p.xy), n = Math.max(1, Math.round((p.top - p.base) / 3)); for (let k = 0; k < n; k++) floors.push(A); }
    const DIR8 = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'], wd = {};
    lv.forEach((p, li) => { // 向きごとの外壁の面積（1階の床より下の基礎は除く）
      const xy = p.xy, h = p.top - p.base - (li === 0 ? env.base1 : 0); let ar = 0; for (let i = 0; i < xy.length; i++) { const a = xy[i], c = xy[(i + 1) % xy.length]; ar += a[0] * c[1] - c[0] * a[1]; }
      const sg = ar > 0 ? 1 : -1;
      for (let i = 0; i < xy.length; i++) { const a = xy[i], c = xy[(i + 1) % xy.length], ex = c[0] - a[0], ey = c[1] - a[1], L = Math.hypot(ex, ey); if (L < 0.05) continue; const az = ((Math.atan2(sg * ey, -sg * ex) * 180) / Math.PI + 360) % 360, k = DIR8[Math.round(az / 45) % 8]; let hh = h; if (p.planes) { const n = Math.max(1, Math.ceil(L / 0.2)); hh = 0; for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; hh += Math.max(0, Math.min(p.top - p.base, roofZ(p.planes, a[0] + ex * t, a[1] + ey * t) - (p.base - b.base)) - (li === 0 ? env.base1 : 0)) / n; } } wd[k] = (wd[k] || 0) + L * hh; }
    });
    for (const G of garagesOf(b)) for (const e of G.edges) if (e.outer && wd[e.dir] != null) wd[e.dir] = Math.max(0, wd[e.dir] - e.L * Math.max(0, G.h - env.base1)); // ガレージの外側の壁は除く

    let aWin = 0, aDoor = 0;
    let aWinP = 0, aDoorP = 0; // ポーチの壁の窓・ドア
    for (const w of S.windows[b.id] || []) { const g = windowGeom(b, w); if (!g || inGarage(b, g)) continue; const d = winDims(w), A = d.w * d.h; if (g.gar) { if (isDoor(w)) aDoorP += A; else aWinP += A; } else if (isDoor(w)) aDoor += A; else aWin += A; }
    if (cfg.winAOv) aWin = cfg.winAOv;
    const gA = garagesOf(b).reduce((t, G) => t + G.area, 0); if (gA && floors.length) floors[0] = Math.max(0, floors[0] - gA); // 1階の床面積はガレージを除く
    return { env, floors, gA, gName: garKinds(b), aWinP, aDoorP, wd: DIR8.filter((k) => wd[k] > 0.05).map((k) => [k, wd[k]]), aWin, aDoor, gable: Math.max(0, env.walls - Object.values(wd).reduce((t, v) => t + v, 0)) };
  }
  const xSat = (T, rh) => { const es = 6.1078 * Math.pow(10, (7.5 * T) / (T + 237.3)); const e = (es * rh) / 100; return (622 * e) / (1013.25 - e); }; // g/kg
  function loadPanel(b, list) {
    const box = el('details', 'heat-box load-box');
    const sumEl = el('summary', 'heat-title load-title'); const sumMain = el('span', null, '建物全体の冷暖房負荷と電気代（概算）'), sumVal = el('span', 'load-sumval', ''); sumEl.append(sumMain, sumVal);
    box.append(sumEl);
    const ro = !!S.viewOnly; // お客様用の画面：入力欄は出さず、結果だけ
    box.open = ro || heatOpen.has('load:' + b.id);
    const insBox = el('div', 'heat-box ins-box'); box._ins = insBox; // 断熱性能の入力欄（「6 断熱性能」のタブに出す）
    const cfg = loadCfg(b), st = nearestMetpv(S.target.lat, S.target.lng);
    const res = el('div', 'heat-res');
    let started = false; const hid = () => !ro && !!C.loadHidden?.(); // ほかのタブで窓などを直している間は計算を待ち、「6 断熱性能」「7 電気代・修繕」に戻ったときに計算する（編集が重くならないように）
    const reopen = () => { saveLoadCfg(b, cfg); heatOpen.add('load:' + b.id); const nb = loadPanel(b, list); box.replaceWith(nb); $('insWrap')?.replaceChildren(nb._ins); };
    box.addEventListener('toggle', () => { if (box.open) heatOpen.add('load:' + b.id); else heatOpen.delete('load:' + b.id); if (box.open && !started && !hid()) { started = true; run(); } });
    box._start = () => { if (!started) { started = true; run(); } };
    if (repairOpen && !S.viewOnly) setTimeout(() => { if (!hid()) box._start(); }, 0); // 修繕の欄を開いていたら、作り直したあとも計算して出す // 「修繕」の欄から、冷暖房負荷の欄を開かずに計算だけ始める
    box.addEventListener('click', (ev) => ev.stopPropagation());
    const num = (v, min, max, step, w2) => { const i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = v; i.className = 'heat-eta'; if (w2) i.style.width = w2; return i; };
    const lab = (t, x, u) => { const l = el('label', 'inline', t); l.append(x); if (u) l.append(el('span', 'heat-unit', u)); return l; };
    const liveIn = (inp, ok, set) => { let tm = null; const go = () => { const v = Number(inp.value); if (inp.value !== '' && ok(v)) { set(v); saveLoadCfg(b, cfg); calc(); } }; inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(go, 400); }); inp.addEventListener('change', go); };
    // 断熱仕様（等級ごとの部位のU値）・断熱の位置
    const ssel = el('select'); for (const [k, v] of Object.entries(GRADE_SPEC)) { const o = el('option', null, v.name); o.value = k; ssel.append(o); }
    { const o = el('option', null, '手入力'); o.value = ''; ssel.append(o); }
    ssel.value = cfg.spec;
    // 仕様の欄：選ぶと断熱等級・C値・外壁材・屋根材を入れ替える。仕様と違う値にした欄は色を付ける
    const psel = el('select'); for (const [k, t] of [['tateuri', PRESETS.tateuri.name], ['asset', PRESETS.asset.name], ['', '指定なし']]) { const o = el('option', null, t); o.value = k; psel.append(o); }
    psel.value = cfg.preset || '';
    const pDiff = el('span', 'heat-sub preset-diff'), pBack = el('button', 'mini', '仕様に戻す'); pBack.type = 'button';
    const markDiff = () => {
      const d = presetDiff(cfg); pDiff.textContent = PRESETS[cfg.preset] ? (d.length ? `仕様から変えた項目：${d.join('・')}` : '仕様のとおり') : ''; pBack.hidden = !d.length;
      ssel.classList.toggle('pre-diff', d.includes('断熱等級')); insBox.querySelector('.cval-sel')?.classList.toggle('pre-diff', d.includes('C値'));
    };
    psel.addEventListener('change', () => { applyPreset(b, cfg, psel.value); reopen(); });
    pBack.addEventListener('click', () => { applyPreset(b, cfg, cfg.preset); reopen(); });
    const rPre = el('div', 'row wrap heat-row'); rPre.append(lab('仕様 ', psel, ''), pDiff, pBack);
    // 壁・天井・屋根・床は部位全体の熱抵抗 R（＝1÷U、㎡K/W）で表示・入力する（計算はU値）
    const rTxt = (u) => (1 / u).toFixed(2);
    const uWi = num(rTxt(cfg.uW), '0.2', '20', '0.01'), uCi = num(rTxt(cfg.uC), '0.2', '20', '0.01'), uRi = num(rTxt(cfg.uR), '0.2', '20', '0.01'), uFi = num(rTxt(cfg.uF), '0.2', '20', '0.01');
    const uIns = [uWi, uCi, uRi, uFi];
    const tbi = num(String(tbOf(cfg)), '0', '0.5', '0.01');
    const syncU = () => { const man = !ssel.value; for (const i of [...uIns, tbi]) { i.disabled = !man; i.classList.toggle('ua-off', !man); } tbi.value = String(tbOf(cfg)); };
    syncU();
    ssel.addEventListener('change', () => {
      cfg.spec = ssel.value; setTimeout(markDiff, 0);
      const ofPlan = S.scenario && ((S.scenario.added || []).some((a) => a.id === b.id) || S.targetBldg?.id === b.id);
      if (ssel.value && ofPlan && (S.scenario.perf?.grade || 'g5') !== ssel.value) { // 検討プランの等級も変え、窓・玄関ドアをその等級の標準にする（欄は作り直される）
        const G = GRADE_SPEC[ssel.value]; cfg.uW = G.wall; cfg.uC = G.ceil; cfg.uR = G.ceil; cfg.uF = G.floor; cfg.pg = ssel.value; saveLoadCfg(b, cfg); heatOpen.add('load:' + b.id);
        $('curGrade').value = ssel.value; $('curGrade').dispatchEvent(new Event('change')); toast(`断熱を${G.name}に変え、窓・玄関ドアもその等級の標準にしました`); return;
      }
      if (ssel.value) { const G = GRADE_SPEC[ssel.value]; cfg.uW = G.wall; cfg.uC = G.ceil; cfg.uR = G.ceil; cfg.uF = G.floor; uWi.value = rTxt(G.wall); uCi.value = rTxt(G.ceil); uRi.value = rTxt(G.ceil); uFi.value = rTxt(G.floor); }
      syncU(); saveLoadCfg(b, cfg); calc(); if (!ssel.value) uWi.focus();
    });
    const okR = (v) => v >= 0.2 && v <= 20;
    liveIn(tbi, (v) => v >= 0 && v <= 0.5, (v) => { cfg.tbV = v; }); liveIn(uWi, okR, (v) => { cfg.uW = 1 / v; }); liveIn(uCi, okR, (v) => { cfg.uC = 1 / v; }); liveIn(uRi, okR, (v) => { cfg.uR = 1 / v; }); liveIn(uFi, okR, (v) => { cfg.uF = 1 / v; });
    const isel = el('select'); for (const [k, t] of [['ceil', '天井断熱'], ['roof', '屋根断熱']]) { const o = el('option', null, t); o.value = k; isel.append(o); }
    isel.value = cfg.ins; isel.addEventListener('change', () => { cfg.ins = isel.value; reopen(); });
    const r1 = el('div', 'row wrap heat-row ua-row'); r1.append(lab('断熱仕様 ', ssel), lab('断熱 ', isel));
    // 検討プランの窓・玄関ドアの種類（「検討プラン」の断熱の設定。変えるとプランの窓・ドア全部の初期値が変わる）
    const rWD = el('div', 'row wrap heat-row wd-row'); rWD.hidden = ro || !S.scenario;
    if (!rWD.hidden) {
      const p = S.scenario.perf || {}, mk = (id, all, name, key, u0) => {
        const sl = el('select'); sl.setAttribute('aria-label', name); for (const [k, v] of Object.entries(all)) { const o = el('option', null, `${v.name}（U ${v.u.toFixed(2)}）`); o.value = k; sl.append(o); }
        { const o = el('option', null, '手入力'); o.value = 'man'; sl.append(o); }
        const u = p[`${key}U`] ?? u0; sl.value = p[key] || Object.keys(all).find((k) => Math.abs(all[k].u - u) < 1e-6) || 'man';
        const ui = num(String(u), '0.3', '7', '0.01'), ul = lab('U値 ', ui, 'W/㎡K'); ul.hidden = sl.value !== 'man';
        const send = () => { heatOpen.add('load:' + b.id); $(id).value = sl.value; $(id + 'U').value = ui.value; $(id).dispatchEvent(new Event('change')); };
        sl.addEventListener('change', () => { send(); toast(`${name}を変えました（このプランの全部に使います）`); });
        ui.addEventListener('change', () => { const v = Number(ui.value); if (!(v >= 0.3 && v <= 7)) { toast(`${name}のU値は0.3〜7で入力してください`); return; } send(); });
        rWD.append(lab(`${name} `, sl), ul);
      };
      mk('curWin', WIN_U, '窓の種類', 'win', U_DEF);
      const gs = el('select', 'gl-sel'); gs.setAttribute('aria-label', '窓ガラス'); for (const [k, v] of Object.entries(GLASS_T)) { const o = el('option', null, `${v.short}（η${GLASS[glassKey(k, p.win)].eta.toFixed(2)}）`); o.value = k; gs.append(o); }
      gs.value = glassT(p.gl); gs.title = 'η値：日差しの熱が部屋に入る割合。小さいほど夏に涼しく、大きいほど冬に日差しで暖まります';
      gs.addEventListener('change', () => { heatOpen.add('load:' + b.id); $('curGl').value = gs.value; $('curGl').dispatchEvent(new Event('change')); toast(`窓ガラスを${GLASS_T[gs.value].short}に変えました（このプランの窓全部に使います）`); });
      rWD.append(lab('窓ガラス ', gs), el('span', 'heat-sub', '遮熱型＝日差しの熱を遮る、断熱型＝冬の日差しの熱を取り入れる。η値は日差しの熱が入る割合'));
      mk('curDoor', DOOR_U, '玄関ドアの種類', 'door', 2.04);
    }
    const r1b = el('div', 'row wrap heat-row'); r1b.append(lab('熱抵抗R 壁 ', uWi), lab(cfg.ins === 'roof' ? '屋根 ' : '天井 ', cfg.ins === 'roof' ? uRi : uCi), lab('床 ', uFi, '㎡K/W（部位全体＝1÷U）'), lab('熱橋の割増 ', tbi, 'W/㎡K（外皮面積に掛ける。等級5・6は0.03、等級4以下は0.10）'));
    const envLine = el('div', 'heat-sub', '外皮面積を計算中…');
    const ain = num('', '0.1', '10000', '0.1', '80px'); ain.placeholder = '自動';
    liveIn(ain, (v) => v > 0, (v) => { cfg.winAOv = v; });
    ain.addEventListener('change', () => { if (ain.value === '') { cfg.winAOv = null; saveLoadCfg(b, cfg); calc(); } });
    if (cfg.winAOv) ain.value = String(cfg.winAOv);
    const r2 = el('div', 'row wrap heat-row'); r2.append(lab('窓面積の合計（手で直すとき） ', ain, '㎡'));
    // 熱容量（蓄熱）
    const csel = el('select'); for (const [k, t] of [['std', '標準（木造・簡易計算）'], ['mass', '蓄熱あり（1階に土間コンクリート100mm）'], ['', '手入力']]) { const o = el('option', null, t); o.value = k; csel.append(o); }
    csel.value = cfg.cap;
    const cin = num(String(cfg.capV), '10', '1000', '1', '70px'), upin = num(String(cfg.tUp), '20', '30', '0.5');
    const syncC = () => { cin.disabled = !!csel.value; cin.classList.toggle('ua-off', !!csel.value); };
    syncC();
    csel.addEventListener('change', () => { cfg.cap = csel.value; syncC(); saveLoadCfg(b, cfg); calc(); if (!csel.value) cin.focus(); });
    liveIn(cin, (v) => v >= 10 && v <= 1000, (v) => { cfg.capV = v; }); liveIn(upin, (v) => v >= 20 && v <= 30, (v) => { cfg.tUp = v; });
    const r6 = el('div', 'row wrap heat-row'); r6.append(lab('熱容量 ', csel), lab('', cin, 'kJ/㎡K（床面積あたり）'), lab('冬に日射で上がってよい室温 ', upin, '℃'));
    const capLine = el('div', 'heat-sub', '');
    const nin = num(String(cfg.n), '0', '20', '1'), achin = num(String(cfg.ach), '0.1', '3', '0.1');
    liveIn(nin, (v) => v >= 0 && v <= 20, (v) => { cfg.n = v; }); liveIn(achin, (v) => v > 0 && v <= 3, (v) => { cfg.ach = v; });
    // 気密（C値）と換気の方式：すき間風の量を「max{b1×C×√温度差−b2, 0}」で1時間ごとに出す
    const cvsel = el('select'); cvsel.className = 'cval-sel'; for (const c of [0.5, 1.0, 2.0]) { const o = el('option', null, c.toFixed(1)); o.value = String(c); cvsel.append(o); }
    cvsel.value = String(cfg.cval); cvsel.addEventListener('change', () => { cfg.cval = Number(cvsel.value); cfg.cvalSet = true; saveLoadCfg(b, cfg); markDiff(); calc(); });
    const vsel = el('select'); for (const [k, t] of [[3, '第三種'], [1, '第一種']]) { const o = el('option', null, t); o.value = String(k); vsel.append(o); }
    vsel.value = String(cfg.vent); const hxin = num(String(cfg.hx), '0', '95', '5'), hxl = lab('熱交換の効率 ', hxin, '%（0＝熱交換なし）');
    const hxsel = el('select'); hxsel.setAttribute('aria-label', '熱交換の種類'); for (const [k, t] of [[1, '全熱交換'], [0, '顕熱交換']]) { const o = el('option', null, t); o.value = String(k); hxsel.append(o); }
    hxsel.value = cfg.hxT === 0 ? '0' : '1'; hxsel.title = '全熱交換：温度と湿気の両方を回収します。顕熱交換：温度だけ回収します';
    hxsel.addEventListener('change', () => { cfg.hxT = Number(hxsel.value); saveLoadCfg(b, cfg); calc(); });
    const hxtl = lab('', hxsel, '');
    const syncV = () => { hxl.hidden = hxtl.hidden = cfg.vent !== 1; }; syncV();
    vsel.addEventListener('change', () => { cfg.vent = Number(vsel.value); syncV(); saveLoadCfg(b, cfg); calc(); });
    liveIn(hxin, (v) => v >= 0 && v <= 95, (v) => { cfg.hx = v; });
    const r3 = el('div', 'row wrap heat-row'); r3.append(lab('人数 ', nin, '人'), lab('換気 ', vsel, ''), lab('', achin, '回/h'), hxtl, hxl);
    const rAir = el('div', 'row wrap heat-row'); rAir.append(lab('気密 C値 ', cvsel, 'cm²/㎡'));
    const rhH = num(String(cfg.rhH), '10', '90', '5'), rhC = num(String(cfg.rhC), '10', '90', '5');
    liveIn(rhH, (v) => v >= 10 && v <= 90, (v) => { cfg.rhH = v; }); liveIn(rhC, (v) => v >= 10 && v <= 90, (v) => { cfg.rhC = v; });
    const r4 = el('div', 'row wrap heat-row'); r4.append(lab('室内の湿度　暖房期 ', rhH, '％'), lab('　冷房期 ', rhC, '％'));
    const cH = num(String(cfg.copH), '0.5', '10', '0.1'), cC = num(String(cfg.copC), '0.5', '10', '0.1'), pr = num(String(cfg.price), '1', '200', '1');
    liveIn(cH, (v) => v > 0 && v <= 10, (v) => { cfg.copH = v; }); liveIn(cC, (v) => v > 0 && v <= 10, (v) => { cfg.copC = v; }); liveIn(pr, (v) => v > 0 && v <= 200, (v) => { cfg.price = v; });
    const r5 = el('div', 'row wrap heat-row'); r5.append(lab('エアコン 暖房COP ', cH), lab(' 冷房COP ', cC), lab(' 電気代 ', pr, '円/kWh'));
    // 間歇運転の時間帯（暖房期・冷房期。2枠まで、開始＝終了はその枠を使わない）
    const hourSel = (v) => { const sl = el('select'); for (let h = 0; h <= 24; h++) { const o = el('option', null, String(h)); o.value = String(h); sl.append(o); } sl.value = String(v); return sl; };
    const opRow = (key, label) => {
      const r = el('div', 'row wrap heat-row'); r.append(el('span', null, label));
      cfg[key].forEach((slot, k) => {
        const a = hourSel(slot[0]), z = hourSel(slot[1]);
        const ch = () => { cfg[key][k] = [Number(a.value), Number(z.value)]; saveLoadCfg(b, cfg); calc(); };
        a.addEventListener('change', ch); z.addEventListener('change', ch); a.disabled = z.disabled = bldStd(cfg);
        const l = el('label', 'inline', k ? '　' : ' '); l.append(a, el('span', null, '〜'), z, el('span', 'heat-unit', '時')); r.append(l);
      });
      return r;
    };
    const r7 = opRow('opH', '間歇運転の時間帯：暖房'), r7c = opRow('opC', '　冷房');
    const r7s = el('div', 'row wrap heat-row'), stdCk = el('input'); stdCk.type = 'checkbox'; stdCk.checked = bldStd(cfg);
    { const l = el('label', 'inline'); l.append(stdCk, el('span', null, ` 間歇運転は省エネ基準の時間割を使う（${stdTxt(STD_AC.main.h)}）`)); r7s.append(l); }
    stdCk.addEventListener('change', () => { cfg.opStd = stdCk.checked; for (const x of [...r7.querySelectorAll('select'), ...r7c.querySelectorAll('select')]) x.disabled = cfg.opStd; saveLoadCfg(b, cfg); calc(); });
    const R7N = '省エネ基準の時間割は、建築研究所の計算プログラムの在室時間（4人世帯のLDK）で、平日251日・休日114日に分けて計算します。チェックを外すと、下の時間帯を毎日使います（平日・休日は分けません）。開始と終了を同じにすると、その枠は使いません（例：12〜12）。23〜6のように日をまたぐ時間帯も入れられます。', r7n = el('div', 'heat-sub', R7N);
    if (ro) { box.classList.add('load-ro'); sumMain.textContent = '冷暖房の電気代の目安'; box.append(res); } else { rPre.id = 'insPre'; rWD.id = 'insWin'; rAir.id = 'insAir'; insBox.append(rPre, r1, rWD, rAir, r1b, r2, envLine); box.append(res, acResetRow(b, cfg), r6, capLine, r3, seasonRow(), r4, r5, r7s, r7, r7c, r7n); markDiff(); }
    let data = null, env = null, calcNo = 0;
    const run0 = async () => {
      res.replaceChildren(el('div', 'heat-sub', '計算中…')); if (!sumVal.textContent) sumVal.textContent = '計算中…';
      env = await envelopeOf(b, cfg.ins);
      const [temp, hum, sunH] = await Promise.all([loadTemp(st.code), loadHum(st.code), loadMetpv(st.code)]);
      const wins = [], doors = [];
      let k = 0; litStat.hit = 0; litStat.miss = 0;
      for (const w of list) {
        k++;
        const g = windowGeom(b, w); if (!g) continue;
        if (inGarage(b, g)) continue; // ガレージの壁の窓・シャッターは冷暖房負荷に入れない
        if (isDoor(w)) { const dd = winDims(w); doors.push({ w, g, area: dd.w * dd.h }); continue; } // 玄関ドア：熱貫流だけ
        const d = winDims(w);
        let hr = heatGet(g, d, st);
        if (!hr) { res.replaceChildren(el('div', 'heat-sub', `窓の日射を計算中…（${k}/${list.length}）`)); hr = await heatRun(g, d, st); w.heat = 1; }
        wins.push({ w, hr, g, area: d.w * d.h, acc: accOf(w, g.normalAz) });
      }
      saveWin();
      res.replaceChildren(el('div', 'heat-sub', '外壁・屋根の日射を計算中…'));
      const opq = await opaqueRun(b, st, (n) => { if (box.isConnected) res.replaceChildren(el('div', 'heat-sub', `外壁・屋根の日射を計算中… ${Math.round((n / 365) * 100)}%`)); });
      data = { opq, temp, hum, sunH, wins, doors, litMsg: `${litStat.hit + litStat.miss ? `窓の1年分の日当たり：保存した結果を使用 ${litStat.hit}か所／計算 ${litStat.miss}か所。` : ''}外壁・屋根の日射：${opq.cached ? '保存した結果を使用' : '計算して保存'}（このブラウザに保存。建物・周りの建物・付属物を変えると計算し直します）` };
      if (box.isConnected) calc();
    };
    const calc = () => {
      if (!data || !env) return;
      const V = env.vol, Q = cfg.ach * V, m = Q / 0.83; // 換気量 ㎥/h、空気 kg/h（比容積0.83）
      // すき間風（漏気）：n = max{b1×C値×√温度差 − b2, 0}（b1：平屋0.022・2階建て以上0.020、b2：第一種0、第三種 平屋0.28・2階建て以上0.13）
      // すき間風（漏気）：Q[㎥/h] = αA ×(0.0144×Cp×U² + 0.0049×ΔT)^(1/N)（αA＝C値×床面積、Cp＝0.1〈市街密集地〉、N＝1.5。趙・荏原・吉野 1998、PASS「⑱漏気量」と同じ式）
      // U：気象庁の東京の平年値（1991〜2020年）の月ごとの平均風速 m/s。ΔT：1時間ごとの室温と外気温の差
      const leakN = (dT, mo) => (cfg.cval * env.fa * Math.pow(0.0144 * LEAK_CP * LEAK_WIND[mo - 1] ** 2 + 0.0049 * Math.abs(dT), 1 / 1.5)) / V, leakM = (dT, mo) => (leakN(dT, mo) * V) / 0.83; // 回/h、kg/h
      const mS = m * (cfg.vent === 1 ? 1 - cfg.hx / 100 : 1); // 換気のうち顕熱で効く量（第一種の熱交換の分を引く）
      const hxTot = cfg.vent === 1 && cfg.hxT !== 0, mVL = hxTot ? mS : m; // 換気のうち潜熱（湿気）で効く量。全熱交換は湿気も同じ効率で回収する。顕熱交換・第三種は全量
      const hxName = cfg.hx > 0 ? `${hxTot ? '全熱交換' : '顕熱交換'}${cfg.hx}%` : '';
      for (const x of data.wins) x.acc = accOf(x.w, x.g.normalAz); // カーテン・すだれなどは、いまの設定で
      // 窓・ドアの面積（窓面積を手で直したときは、付けた窓の割合で増減する）
      const aWin0 = data.wins.reduce((t, x) => t + x.area, 0), kWin = cfg.winAOv && aWin0 > 0 ? cfg.winAOv / aWin0 : 1;
      const aWin = aWin0 * kWin, aDoor = data.doors.reduce((t, x) => t + x.area, 0);
      // ポーチの奥・横の壁に付けた窓・ドアは、外壁でなく「ポーチとの間の壁」から引く
      const aInW = data.wins.reduce((t, x) => t + (x.g?.gar ? x.area * kWin : 0), 0), aInD = data.doors.reduce((t, x) => t + (x.g?.gar ? x.area : 0), 0), aIn = aInW + aInD;
      const wallNet = Math.max(0, env.walls - aWin - aDoor + aIn), gWallNet = Math.max(0, env.gWall - aIn);
      /** 部位ごとの「U値×面積（×温度差係数）」の合計 W/K。sp を渡すとその等級の値（窓・ドアもその等級の値）で計算 */
      const lossOf = (sp) => {
        const uW = sp ? sp.wall : cfg.uW, uC = sp ? sp.ceil : cfg.uC, uR = sp ? sp.ceil : cfg.uR, uF = sp ? sp.floor : cfg.uF;
        const parts = {
          wall: uW * wallNet, top: (env.roofIns ? uR : uC) * env.top, lower: uC * env.lowerRoof, floor: uF * FLOOR_H * env.floor,
          gWall: uW * gWallNet, gCeil: uC * env.gCeil, // ガレージ・ポーチとの間の壁・ガレージの上の床（温度差係数1.0）
          ovh: uC * env.ovh, // 張り出した床（ポーチの上など）：天井断熱の扱い・温度差係数1.0
          win: data.wins.reduce((t, x) => t + (sp ? sp.win : winU(x.w)) * x.area, 0) * kWin,
          door: data.doors.reduce((t, x) => t + (sp ? sp.door : winU(x.w)) * x.area, 0),
          tb: (sp ? sp.tb : tbOf(cfg)) * env.total, // 熱橋の割増（外皮面積×等級ごとの値）
        };
        let tot = Object.values(parts).reduce((t, v) => t + v, 0);
        // 等級4・5・6は、その等級の基準のUA値（6地域：0.87・0.60・0.46）を超えない。建物の形や窓の量で超えるときは、
        // まず熱橋の割増を減らし、それでも超えるなら全体を同じ割合で下げて基準値ちょうどにする（実際はその等級に入るよう仕様を上げるため）
        const G = sp || GRADE_SPEC[cfg.spec], lim = G && G !== GRADE_SPEC.g3 ? G.ua * env.total : Infinity;
        let fit = false;
        // 窓・玄関ドアをその等級の標準より良いものにしたとき：標準の窓・ドアで基準値に合わせた仕様（壁・天井・床など）はそのままで、窓・ドアだけ良くなったものとする（合わせ直すと、良くした分が電気代に出ないため）
        if (!sp && Number.isFinite(lim)) {
          const w0 = G.win * aWin, d0 = G.door * aDoor;
          if (parts.win + parts.door < w0 + d0 - 1e-9 && tot - parts.win - parts.door + w0 + d0 > lim + 1e-9) {
            const B = { ...parts, win: w0, door: d0 }; let t0 = Object.values(B).reduce((t, v) => t + v, 0);
            const cut = Math.min(B.tb, t0 - lim); B.tb -= cut; t0 -= cut;
            const k = t0 > lim ? lim / t0 : 1; for (const key of Object.keys(B)) B[key] *= k;
            B.win = parts.win * k; B.door = parts.door * k; tot = Object.values(B).reduce((t, v) => t + v, 0);
            return { parts: B, tot, ua: tot / env.total, fit: true, better: true };
          }
        }
        if (tot > lim + 1e-9) {
          fit = true;
          const cut = Math.min(parts.tb, tot - lim); parts.tb -= cut; tot -= cut;
          if (tot > lim + 1e-9) { const k = lim / tot; for (const key of Object.keys(parts)) parts[key] *= k; tot = lim; }
        }
        return { parts, tot, ua: tot / env.total, fit };
      };
      const LS = lossOf(null);
      envLine.textContent = `外皮面積 ${env.total.toFixed(1)}㎡（壁${env.roofIns ? '・妻壁' : ''} ${env.walls.toFixed(1)}〔うち窓 ${(aWin - aInW).toFixed(1)}${cfg.winAOv ? '（手入力）' : ''}・ドア ${(aDoor - aInD).toFixed(1)}〕・${env.roofIns ? '屋根（勾配）' : '天井'} ${env.top.toFixed(1)}・下の階の屋上の天井 ${env.lowerRoof.toFixed(1)}・床 ${env.floor.toFixed(1)}${env.ovh > 0.05 ? `・張り出した床（ポーチの上など） ${env.ovh.toFixed(1)}` : ''}${env.gCeil ? `・${garKinds(b)}との間の壁 ${env.gWall.toFixed(1)}${aIn > 0.05 ? `〔うち窓 ${aInW.toFixed(1)}・ドア ${aInD.toFixed(1)}〕` : ''}・${garKinds(b)}の上の床 ${env.gCeil.toFixed(1)}` : ''}）→ 計算したUA値 ${LS.ua.toFixed(2)}${LS.fit ? `（${GRADE_SPEC[cfg.spec].name}の基準 ${GRADE_SPEC[cfg.spec].ua} に合わせて調整${LS.better ? 'し、窓・玄関ドアを良くした分を引いた値' : ''}）` : ''}／気積 ${V.toFixed(0)}㎥${env.roofIns ? '（小屋裏を含む）' : ''} → 換気 ${Q.toFixed(0)}㎥/h${env.baseA > 0.05 ? `。壁は1階の床から上（基礎の立ち上がり ${env.base1.toFixed(2)}m・${env.baseA.toFixed(1)}㎡は除く）` : ''}${!env.hasRoof && cfg.ins === 'roof' ? '（この建物は屋根の形がないので平らな天井で計算）' : ''}`;
      if (env.voidA > 0) envLine.textContent += `　吹き抜け ${env.voidA.toFixed(1)}㎡：気積に${env.voidVol.toFixed(1)}㎥を加算（床面積は仮想の床があるものとして数える。上下の温度差は計算に入らない）`;
      const xiH = xSat(season.tH, cfg.rhH), xiC = xSat(season.tC, cfg.rhC);
      // 窓の日射は先に1時間ごとに出しておく
      // gl を渡すと、ガラスを選んでいない窓はそのガラスで計算（等級の比較表用。等級4以下は一般複層、等級5・6は検討プランで選んだ遮熱型・断熱型）
      const solCache = new Map();
      const solFor = (gl) => {
        const key = gl || '';
        if (solCache.has(key)) return solCache.get(key);
        const etas = data.wins.map((x) => (gl && !isDoor(x.w) && !(Number.isFinite(x.w.eta) && x.w.eta > 0 && x.w.eta <= 1) && !GLASS[x.w.gl] ? GLASS[gl].eta : winEta(x.w)));
        const a = new Float32Array(8760);
        for (let i = 0; i < 8760; i++) { let sol = 0; data.wins.forEach((x, k) => { sol += hrGain(x.hr, i) * etas[k] * solarF(x.hr, i, x.acc) * x.area; }); a[i] = sol * kWin; }
        solCache.set(key, a); return a;
      };
      const solNow = solFor(null); let solArr = solNow;
      // 外壁・屋根（天井）・ドアに当たる日射で入る熱：省エネ基準と同じ「0.034×U値×面積×日射量」。U値で変わるので等級ごとに出す
      const OPQ = 0.034;
      const opqFor = (L) => { const kw = OPQ * (L.parts.wall + L.parts.door), kr = OPQ * (L.parts.top + L.parts.lower), a = new Float32Array(8760); for (let i = 0; i < 8760; i++) a[i] = kw * data.opq.wall[i] + kr * data.opq.roof[i]; return a; };
      // 人・家電・調理の発熱（時刻ごと）。人数と調理の水蒸気は建築研究所の標準の生活スケジュール、1人の顕熱・潜熱は室温で決まる。[暖房期, 冷房期, 冷暖房しない月]
      const pplH = briRow(BRI_PEOPLE, cfg.n), vapH = briRow(BRI_COOK_VAPOR, cfg.n), appH = briHouseGain(cfg.n, env.fa); // appH：家電・調理・照明の発熱 W
      const inTab = [season.tH, season.tC, (season.tH + season.tC) / 2].map((T) => ({ S: pplH.map((p, h) => p * psnS(T) + appH[h]), L: pplH.map((p, h) => p * psnL(T) + (vapH[h] * 2501) / 3600) }));
      const opqNow = opqFor(LS); let opqArr = opqNow;
      // カーテン・シャッターを閉めている間は、窓から逃げる熱（U値）も減る（窓ごとの欄と同じ倍率）。cutK：窓の「U値×面積」のうち、その時間に減る割合。等級の比較でも同じ割合を使う
      const cutK = new Float32Array(8760); { const s = data.wins.reduce((t, x) => t + winU(x.w) * x.area, 0); if (s > 0) for (const x of data.wins) { const k = (winU(x.w) * x.area) / s; for (let i = 0; i < 8760; i++) cutK[i] += k * (1 - uF(x.hr, i, x.acc)); } }
      let winP = LS.parts.win; // 計算中の仕様の窓の「U値×面積」
      const hour = (i, Hc = LS.tot - winP * cutK[i]) => {
        const mo = DOY_MONTH[Math.floor(i / 24)], tr = roomTemp(mo); if (tr == null) return null;
        const cool = isCoolM(mo), to = data.temp[i], xo = data.hum[i], xi = cool ? xiC : xiH;
        const mL = leakM(to - tr, mo), cond = Hc * (to - tr), vent = ((mS + mL) * 1.006 * (to - tr)) / 3.6;
        const sol = solArr[i], opq = opqArr[i];
        const inS = inTab[cool ? 1 : 0].S[i % 24], inL = inTab[cool ? 1 : 0].L[i % 24];
        const sens = cond + vent + sol + opq + inS;
        const ventL = ((mVL + mL) * 2501 * (xo - xi)) / 1000 / 3.6; // W（＋は外から湿気が入る。すき間風の分も）
        const r = { mo, cool, to, xo, xi, tr, cond, vent, leak: leakN(to - tr, mo), sol, opq, inS, inL, ventL, heat: 0, coolS: 0, coolL: 0, hum: 0 };
        if (cool) { if (sens > 0) { r.coolS = sens; r.coolL = Math.max(0, ventL + inL); } }
        else { r.heat = Math.max(0, -sens); r.hum = Math.max(0, -ventL - inL); }
        return r;
      };
      // 熱容量 kJ/K（cW：外壁の部位の熱容量）
      // 内訳（天井・外壁・床・間仕切りや床組など・土間コンクリート・家具）。部屋ごとの室温で、熱をためる部分を分けるのに使う。熱容量を手で入れたときは、同じ割合で合計を合わせる
      const capParts = (cW) => {
        const p = { ceil: CAP_CEIL * (env.top + env.lowerRoof + env.gCeil + env.ovh), wall: cW * (wallNet + gWallNet), floor: CAP_FLOOR * env.floor, inner: CAP_IN * env.fa, doma: cfg.cap === 'mass' ? CAP_DOMA * env.fa1 : 0 };
        p.furn = (p.ceil + p.wall + p.floor + p.inner + p.doma) * CAP_FURN;
        if (!cfg.cap) { const s = Object.values(p).reduce((t, v) => t + v, 0), k = s > 0 ? (cfg.capV * env.fa) / s : 0; for (const key of Object.keys(p)) p[key] *= k; }
        return p;
      };
      const capOf = (cW) => (cfg.cap ? Object.values(capParts(cW)).reduce((t, v) => t + v, 0) : cfg.capV * env.fa);
      const capNow = capOf(GRADE_SPEC[cfg.spec]?.cW ?? 10.375), capPNow = capParts(GRADE_SPEC[cfg.spec]?.cW ?? 10.375);
      capLine.textContent = `熱容量 ${Math.round(capNow).toLocaleString()} kJ/K（延床面積 約${env.fa.toFixed(0)}㎡あたり ${(capNow / env.fa).toFixed(0)} kJ/㎡K。一般的な木造住宅は70〜90程度、日射熱を活かす目安は170）`;
      /** 1年分を1時間ずつ計算する（室温を熱容量で持ち越す）。keep：1時間ごとの値も残す */
      const year = (Hc, capKJ, keep, op) => { // op：true＝間歇運転（cfg.opH・opC の時間帯だけ運転）
        const mo = Array.from({ length: 12 }, () => ({ heat: 0, coolS: 0, coolL: 0, hum: 0 }));
        const Cj = capKJ * 1000, dt = 3600; let leakSum = 0, leakCnt = 0;
        const tin = keep ? new Float32Array(8760) : null, hA = keep ? new Float32Array(8760) : null, cA = keep ? new Float32Array(8760) : null;
        let T = season.tH;
        for (let pass = 0; pass < 2; pass++) { // 1回目は年初の室温を決めるための助走
          for (let i = 0; i < 8760; i++) {
            const mon0 = DOY_MONTH[Math.floor(i / 24)], tr = roomTemp(mon0), cool = isCoolM(mon0), to = data.temp[i];
            const inK = inTab[tr == null ? 2 : cool ? 1 : 0], inS = inK.S[i % 24], inL = inK.L[i % 24];
            const mL = leakM(T - to, mon0), Ht = Hc - winP * cutK[i] + ((mS + mL) * 1.006) / 3.6, ex = Math.exp((-3600 * Ht) / Cj), mLat = mVL + mL; // すき間風はその時間の室温と外気温の差で
            if (pass === 1 && tr != null) { leakSum += leakN(T - to, mon0); leakCnt++; }
            const Teq = to + (solArr[i] + opqArr[i] + inS) / Ht; // 冷暖房しないときに近づく室温
            const Tf = Teq + (T - Teq) * ex; // 1時間後の室温（冷暖房なし）
            let heat = 0, coolS = 0, coolL = 0, hum = 0;
            const on = !op || opOn(bldSlots(cfg, cool, isHol(i)), i % 24); // 間歇運転で止めている時間は冷暖房しない（室温は成り行き。運転を始めた時間に設定温度まで戻す分も負荷に入る）
            if (tr != null && !cool && !on) T = Math.min(Tf, Math.max(season.tH, cfg.tUp));
            else if (tr != null && cool && !on) T = Tf;
            else if (tr != null && !cool) { // 暖房期
              if (Tf < season.tH) { heat = Math.max(0, Ht * (season.tH - Teq) + (Cj * (season.tH - T)) / dt); T = season.tH; }
              else T = Math.min(Tf, Math.max(season.tH, cfg.tUp)); // 日射で上がった分はためる（上限より上は窓を開けるなどで逃がす）
              const xi = xiH, ventL = (mLat * 2501 * (data.hum[i] - xi)) / 1000 / 3.6; hum = Math.max(0, -ventL - inL);
            } else if (tr != null && cool) { // 冷房期
              if (Tf > season.tC) { coolS = Math.max(0, Ht * (Teq - season.tC) + (Cj * (T - season.tC)) / dt); T = season.tC; const ventL = (mLat * 2501 * (data.hum[i] - xiC)) / 1000 / 3.6; coolL = Math.max(0, ventL + inL); }
              else T = Tf;
            } else T = Math.min(Tf, Math.max(season.tC, to)); // 冷暖房しない月：成り行き。冷房の設定温度より上がる分は窓を開けて逃がす（外気温より下には下がらない）
            if (pass === 1) {
              if (tr != null) { const M = mo[mon0 - 1]; M.heat += heat / 1000; M.coolS += coolS / 1000; M.coolL += coolL / 1000; M.hum += hum / 1000; }
              if (keep) { tin[i] = T; hA[i] = heat; cA[i] = coolS + coolL; }
            }
          }
        }
        const sm = (key, a, b2) => mo.reduce((s2, M, k) => s2 + (inMonths(k + 1, a, b2) ? M[key] : 0), 0);
        const H = sm('heat', season.h1, season.h2), HU = sm('hum', season.h1, season.h2), CS = sm('coolS', season.c1, season.c2), CL = sm('coolL', season.c1, season.c2);
        const eH = H / cfg.copH, eC = (CS + CL) / cfg.copC;
        return { mon: mo, H, HU, CS, CL, eH, eC, cost: (eH + eC) * cfg.price, tin, hA, cA, leakAvg: leakCnt ? leakSum / leakCnt : 0 };
      };
      const Y = year(LS.tot, capNow, true), mon = Y.mon, { H, HU, CS, CL } = Y;
      const YI = year(LS.tot, capNow, true, true), monI = YI.mon; // 間歇運転
      let opL = opLabel(cfg), opH = bldTxt(cfg, false), opC = bldTxt(cfg, true), byRooms = false;
      const vaHold = el('div', 'va-hold'); // お客様用：窓の設定を変えたときの電気代を、間取り図の所に出す入れ物
      // 月ごとの「潜熱÷顕熱」（家全体の間歇運転）。部屋ごとの計算で、電気代と、エアコンの冷房能力のうち顕熱に使える割合に使う
      const latOf = (yI) => yI.mon.map((M2) => (M2.coolS > 0 ? M2.coolL / M2.coolS : 0)), latM = latOf(YI);
      let roomSun = null, roomSec = null, roomA3 = null, roomCosts = null; // 部屋ごとの室温（間仕切りのある計画建物）
      try {
        const rr = roomSection({ vaHold, b, cfg, env, data, LS, capNow, capP: capPNow, latM, mS, mV: m, leakM, kWin, OPQ, ro, recalc: () => calc(), gradeX: (k) => { const G = GRADE_SPEC[k]; return { LS: lossOf(G), capNow: capOf(G.cW), capP: capParts(G.cW), gl: gradeGl(G) }; } });
        if (rr) {
          roomSun = rr.sun; roomSec = rr.el; roomA3 = rr.a3; roomCosts = rr.setCosts;
          // 間歇運転の冷暖房の量・電気代は、部屋ごとの室温と同じ計算（エアコンを置いた部屋・運転の時間帯・ドア）にそろえる。
          // 冷房の潜熱（除湿）は部屋ごとの計算にないので、家全体の計算の月ごとの「潜熱÷顕熱」の割合を掛ける
          const Q = rr.q; byRooms = true;
          let H2 = 0, CS2 = 0, CL2 = 0, FH = 0, FC = 0; // FH・FC：パイプファンの電気
          monI.forEach((M2, k) => {
            const lat = M2.coolS > 0 ? M2.coolL / M2.coolS : 0; M2.heat = Q.mon[k].heat; M2.coolS = Q.mon[k].coolS; M2.coolL = Q.mon[k].coolS * lat; M2.fan = Q.mon[k].fan || 0;
            if (inMonths(k + 1, season.h1, season.h2)) { H2 += M2.heat; FH += M2.fan; }
            if (inMonths(k + 1, season.c1, season.c2)) { CS2 += M2.coolS; CL2 += M2.coolL; FC += M2.fan; }
          });
          const latAll = CS2 > 0 ? CL2 / CS2 : 0;
          YI.H = H2; YI.CS = CS2; YI.CL = CL2; YI.eH = H2 / cfg.copH + FH; YI.eC = (CS2 + CL2) / cfg.copC + FC; YI.cost = (YI.eH + YI.eC) * cfg.price;
          for (let i = 0; i < 8760; i++) { YI.hA[i] = Q.hA[i]; YI.cA[i] = Q.cA[i] * (1 + latAll); }
          YI.byRoom = true;
          if (Q.label) { const pf = Q.whole ? '家全体' : '部屋ごと'; opL = `${pf}：${Q.label}`; opH = `${pf}：${Q.labelH}`; opC = `${pf}：${Q.labelC}`; }
        }
      } catch (e) { console.warn(e); }
      { const perRoom = byRooms && opL.startsWith('部屋ごと'); r7.hidden = perRoom; r7c.hidden = perRoom; r7n.textContent = perRoom ? '部屋ごとに1台ずつのときは、「部屋ごとの室温（目安）」の欄で決めた部屋ごとの時間帯で、室温も電気代も計算します。' : R7N; }
      // 断熱等級（4未満・4・5・6）の比較（同じ建物・同じ窓の配置で、部位・窓・ドアのU値だけその等級の値に）
      /** 比較用（C値・断熱等級）の間歇運転の電気代。部屋ごとの計算をしている建物は、上の大きい金額と同じ計算にする。yI：家全体の間歇運転（月ごとの潜熱の割合に使う） */
      const costRooms = (yI, L, cp, gl, capP) => {
        if (!byRooms) return yI.cost;
        const Q = roomSection({ b, cfg, env, data, LS: L, capNow: cp, capP, latM: latOf(yI), mS, mV: m, leakM, kWin, OPQ, ro, gl, qOnly: true })?.q; if (!Q) return yI.cost;
        let e = 0; yI.mon.forEach((M2, k) => { const lat = M2.coolS > 0 ? M2.coolL / M2.coolS : 0; if (inMonths(k + 1, season.h1, season.h2)) e += Q.mon[k].heat / cfg.copH + (Q.mon[k].fan || 0); if (inMonths(k + 1, season.c1, season.c2)) e += (Q.mon[k].coolS * (1 + lat)) / cfg.copC + (Q.mon[k].fan || 0); });
        return e * cfg.price;
      };
      const gradeCost = ([k, G]) => { const L = lossOf(G), cp = capOf(G.cW); solArr = solFor(gradeGl(G)); opqArr = opqFor(L); winP = L.parts.win; try { return { k, name: G.name, ua: L.ua, ...year(L.tot, cp, false), costI: costRooms(year(L.tot, cp, false, true), L, cp, gradeGl(G), capParts(G.cW)) }; } finally { solArr = solNow; opqArr = opqNow; winP = LS.parts.win; } };
      const cmp = ro ? [] : Object.entries(GRADE_SPEC).map(gradeCost);
      // 「部屋ごとの室温」の間取り図の所にも、いまの設定の電気代を等級ごとに出す
      const rcm = new Map([['own', { cost: Y.cost, costI: YI.cost }], ...cmp.map((c) => [c.k, { cost: c.cost, costI: c.costI }])]);
      roomCosts?.(rcm);
      const cn = ++calcNo;
      if (ro && roomCosts) (async () => { // お客様用の画面：スマホで重くならないように、画面を出したあとで1つずつ計算して入れる。設定が変わったら、新しい計算にまかせてやめる
        for (const k of ['g4', 'g5', 'g6']) { if (k === cfg.spec) continue; await breathe(); if (cn !== calcNo) return; const c = gradeCost([k, GRADE_SPEC[k]]); rcm.set(k, { cost: c.cost, costI: c.costI }); roomCosts(rcm); }
      })().catch((e) => console.warn(e));
      res.replaceChildren();
      const yen = (v) => `${Math.round(v).toLocaleString()}円`;
      const days = (a, b2) => { let n = 0; for (let k = 0; k < 365; k++) if (inMonths(DOY_MONTH[k], a, b2)) n++; return n; };
      const dH = days(season.h1, season.h2), dC = days(season.c1, season.c2);
      const eH = H / cfg.copH, eC = (CS + CL) / cfg.copC; // エアコンの電気量 kWh（加湿はエアコンでは処理しないので入れない）
      const t1 = el('div', 'heat-tot load-tot'); t1.append(el('b', null, `暖房期（${season.h1}〜${season.h2}月・${dH}日）`), el('div', 'load-big', `24時間：暖房負荷 ${kwh(H)} kWh → 電気 ${kwh(eH)} kWh・電気代 約${yen(eH * cfg.price)}`), el('div', null, `1日あたり 負荷 ${kwh(H / dH)} kWh・電気 ${kwh(eH / dH)} kWh・約${yen((eH / dH) * cfg.price)}（COP ${cfg.copH}、${cfg.price}円/kWh）`), el('div', 'heat-sub', `加湿負荷（潜熱） ${kwh(HU)} kWh（エアコンでは処理しないので電気代に入れていません）`));
      const t2 = el('div', 'heat-tot load-tot cool'); t2.append(el('b', null, `冷房期（${season.c1}〜${season.c2}月・${dC}日）`), el('div', 'load-big', `24時間：冷房負荷 ${kwh(CS + CL)} kWh → 電気 ${kwh(eC)} kWh・電気代 約${yen(eC * cfg.price)}`), el('div', null, `1日あたり 負荷 ${kwh((CS + CL) / dC)} kWh・電気 ${kwh(eC / dC)} kWh・約${yen((eC / dC) * cfg.price)}（COP ${cfg.copC}）`), el('div', 'heat-sub', `顕熱 ${kwh(CS)} kWh・潜熱（除湿） ${kwh(CL)} kWh`));
      const t3 = el('div', 'load-year', ro ? `1年の冷暖房の電気代　時間を決めて運転 約${yen(YI.cost)}／24時間つけっぱなし 約${yen(Y.cost)}` : `1年の冷暖房の電気代　24時間 約${yen(Y.cost)}（電気 ${kwh(eH + eC)} kWh）／間歇 約${yen(YI.cost)}（電気 ${kwh(YI.eH + YI.eC)} kWh）`);
      sumVal.textContent = ro ? `年 約${yen(YI.cost)}（24時間なら 約${yen(Y.cost)}）` : `電気代 年 24時間 約${yen(Y.cost)}・間歇 約${yen(YI.cost)}`;
      // 気密：すき間風の年平均と、C値を変えたときの電気代（当社用）
      const cvCosts = []; // C値ごとの年間の電気代（A3資料の説明にも使う）
      const leakLine = ro ? null : (() => {
        const c0 = cfg.cval, rows = [0.5, 1.0, 2.0].map((c) => { cfg.cval = c; try { const a = year(LS.tot, capNow, false), bI = year(LS.tot, capNow, false, true); const cI = c === c0 ? YI.cost : costRooms(bI, LS, capNow, undefined, capPNow); cvCosts.push({ c, cost: a.cost, costI: cI }); return `C値${c.toFixed(1)}：24時間 約${yen(a.cost)}・間歇 約${yen(cI)}`; } finally { cfg.cval = c0; } });
        return el('div', 'heat-sub', `すき間風（C値${cfg.cval.toFixed(1)}・市街密集地・風速は東京の月ごとの平年値）：冷暖房する月の平均 約${Y.leakAvg.toFixed(2)}回/h（計画換気 ${cfg.ach}回/hに加わる）／${rows.join('　')}`);
      })();
      t1.append(el('div', 'load-int', `間歇運転（${opH}）：暖房負荷 ${kwh(YI.H)} kWh → 電気 ${kwh(YI.eH)} kWh・電気代 約${yen(YI.eH * cfg.price)}（1日あたり 約${yen((YI.eH / dH) * cfg.price)}）`));
      t2.append(el('div', 'load-int', `間歇運転（${opC}）：冷房負荷 ${kwh(YI.CS + YI.CL)} kWh → 電気 ${kwh(YI.eC)} kWh・電気代 約${yen(YI.eC * cfg.price)}（1日あたり 約${yen((YI.eC / dC) * cfg.price)}）`));
      // 月別（上＝冷房：顕熱＋潜熱、下＝暖房：顕熱＋加湿）
      const scale = Math.max(...mon.map((M) => Math.max(M.coolS + M.coolL, M.heat + M.hum)), 0.001);
      const bar = el('div', 'heat-bars2 load-mon'), info = el('div', 'heat-pick hint', '棒を押すと、その月の数字が出ます');
      mon.forEach((M, k) => {
        const c = el('div', 'hb'), up = el('div', 'up'), dn = el('div', 'dn'), st2 = el('div', 'stk'), st3 = el('div', 'stk dstk');
        const iL = el('i', 'cl'), iS = el('i', 'cs'), iH = el('i', 'hh'), iU = el('i', 'hu');
        iS.style.height = `${(M.coolS / scale) * 100}%`; iL.style.height = `${(M.coolL / scale) * 100}%`; iH.style.height = `${(M.heat / scale) * 100}%`; iU.style.height = `${(M.hum / scale) * 100}%`;
        st2.append(iL, iS); st3.append(iH, iU); up.append(st2); dn.append(st3);
        c.append(up, dn, el('span', null, String(k + 1)));
        c.addEventListener('click', (ev) => { ev.stopPropagation(); bar.querySelectorAll('.hb.sel').forEach((x) => x.classList.remove('sel')); c.classList.add('sel'); info.className = 'heat-pick'; const dm = DOY_MONTH.filter((x) => x === k + 1).length, eM = M.heat / cfg.copH + (M.coolS + M.coolL) / cfg.copC; const MI = monI[k], eMI = MI.heat / cfg.copH + (MI.coolS + MI.coolL) / cfg.copC + (MI.fan || 0); info.textContent = `${k + 1}月（棒は24時間運転）：暖房負荷 ${kwh(M.heat)} kWh・加湿 ${kwh(M.hum)} kWh／冷房負荷 顕熱 ${kwh(M.coolS)} kWh・潜熱 ${kwh(M.coolL)} kWh → エアコンの電気 ${kwh(eM)} kWh・電気代 約${yen(eM * cfg.price)}（1日あたり ${kwh((M.heat + M.coolS + M.coolL) / dm)} kWh の負荷・約${yen((eM / dm) * cfg.price)}）／間歇運転なら 負荷 ${kwh(MI.heat + MI.coolS + MI.coolL)} kWh・電気代 約${yen(eMI * cfg.price)}`; });
        bar.append(c);
      });
      // 月ごとの表（冷暖房する月だけ）
      const monTable = (forView) => {
        const tb = el('table', 'load-table'), hd = el('tr');
        for (const t of forView ? ['月', '冷暖房', '時間を決めて運転', '24時間つけっぱなし'] : ['月', '冷暖房', '負荷 kWh', '電気 kWh', '電気代', '1日あたり', '間歇 負荷 kWh', '間歇 電気代']) hd.append(el('th', null, t));
        tb.append(hd);
        let sL = 0, sE = 0, sD = 0, sLI = 0, sEI = 0;
        for (let mo = 1; mo <= 12; mo++) {
          const k = mo - 1, M = mon[k], cool = isCoolM(mo);
          if (roomTemp(mo) == null) continue;
          const L = cool ? M.coolS + M.coolL : M.heat, E = cool ? L / cfg.copC : L / cfg.copH, dm = DOY_MONTH.filter((x) => x === mo).length;
          const MI = monI[k], LI = cool ? MI.coolS + MI.coolL : MI.heat, EI = (cool ? LI / cfg.copC : LI / cfg.copH) + (MI.fan || 0);
          sL += L; sE += E; sD += dm; sLI += LI; sEI += EI;
          const tr = el('tr', cool ? 'c' : 'h');
          const cells = forView ? [`${mo}月`, cool ? '冷房' : '暖房', yen(EI * cfg.price), yen(E * cfg.price)] : [`${mo}月`, cool ? '冷房' : '暖房', kwh(L), kwh(E), yen(E * cfg.price), yen((E / dm) * cfg.price), kwh(LI), yen(EI * cfg.price)];
          for (const t of cells) tr.append(el('td', null, t));
          tb.append(tr);
        }
        const ft = el('tr', 'sum');
        for (const t of forView ? ['合計', '', yen(sEI * cfg.price), yen(sE * cfg.price)] : ['合計', '', kwh(sL), kwh(sE), yen(sE * cfg.price), '', kwh(sLI), yen(sEI * cfg.price)]) ft.append(el('td', null, t));
        tb.append(ft);
        const w = el('div', 'load-table-wrap'); w.append(tb); return w;
      };
      const sunBox = () => sunTab({ sunIn: roomSun?.sunIn || monSum([solNow]), cp: cfg, title: '時間を決めて運転', base: monI.map((M) => ({ h: M.heat, c: M.coolS })), off: roomSun?.off || (() => { solArr = new Float32Array(8760); try { return year(LS.tot, capNow, false, true).mon.map((M) => ({ h: M.heat, c: M.coolS })); } finally { solArr = solNow; } }) });
      /** 窓の対策で減らせる負荷：全部の窓に設定を重ねて計算し直す（計算の間だけ data.wins を入れ替える） */
      const saveBox = () => {
        const W0 = data.wins, now = W0.map(accAt), all = (f) => now.every(f), lat = latM, sOf = (mon) => sumHC(mon.map((M) => ({ h: M.heat, c: M.coolS })));
        const run = (p) => {
          const keep = data.wins, c0 = cutK.slice(), s0 = solArr, w0 = winP;
          try {
            data.wins = keep.map((x) => { const w = { ...x.w, ...p }; return { ...x, w, acc: accOf(w, x.g.normalAz) }; }); const L2 = lossOf(null);
            if (byRooms) { const Q = roomSection({ b, cfg, env, data, LS: L2, capNow, capP: capPNow, latM: lat, mS, mV: m, leakM, kWin, OPQ, ro, qOnly: true })?.q; if (Q) return sOf(Q.mon); }
            cutK.fill(0); const t = data.wins.reduce((v, x) => v + winU(x.w) * x.area, 0); if (t > 0) for (const x of data.wins) { const k = (winU(x.w) * x.area) / t; for (let i = 0; i < 8760; i++) cutK[i] += k * (1 - uF(x.hr, i, x.acc)); }
            solArr = new Float32Array(8760); for (const x of data.wins) { const e = winEta(x.w); for (let i = 0; i < 8760; i++) solArr[i] += hrGain(x.hr, i) * e * solarF(x.hr, i, x.acc) * x.area * kWin; }
            winP = L2.parts.win; return sOf(year(L2.tot, capNow, false, true).mon);
          } finally { data.wins = keep; cutK.set(c0); solArr = s0; winP = w0; }
        };
        const inn = (d, n) => ({ innDay: d, innNight: n, innF: undefined, innOff: undefined }), out = (k) => ({ out: k, outF: undefined, outOff: undefined }), anySh = W0.some(accCanSh);
        return saveTab({ cp: cfg, run, note: '「時間を決めて運転」の計算です。すだれ・外付けブラインドは冷房期の昼だけ、シャッターは付けられる窓だけ1年中の夜に閉めるものとしています。', groups: [
          { name: 'カーテン系', none: inn('none', 'none'), rows: SV_IN.map(([d, n, name]) => ({ name, p: inn(d, n), cur: all((v) => v.day === d && v.night === n) })) },
          { name: 'すだれ系（外側）', none: out('none'), rows: ['sudare', 'eblind', ...(anySh ? ['shutter'] : [])].map((k) => ({ name: OUTER[k].name, p: out(k), cur: all((v, i) => v.out === k || (k === 'shutter' && v.out === 'none' && !accCanSh(W0[i]))) })) },
          { name: '内窓（樹脂）', none: { inw: undefined }, rows: Object.keys(INW).filter((k) => k !== 'none').map((k) => ({ name: INW[k].name, p: { inw: k }, cur: all((v) => v.inw === k) })) }] });
      };
      // 断熱等級の比較表
      const cmpTable = (forView) => {
        const tb = el('table', 'load-table cmp-table'), hd = el('tr');
        for (const t of forView ? ['断熱', '年間の電気代', '1日あたり（冬）', '1日あたり（夏）'] : ['断熱', '概算UA値', '暖房負荷 kWh', '冷房負荷 kWh', '年間の電気代', '差額', '間歇の電気代']) hd.append(el('th', null, t));
        tb.append(hd);
        const rows = [{ k: 'now', name: forView ? 'この家（想定）' : 'このプラン', ua: LS.ua, ...Y, cost: Y.cost, costI: YI.cost }, ...cmp];
        for (const r of rows) {
          const tr = el('tr', r.k === 'now' ? 'sum' : (cfg.spec === r.k ? 'cur' : ''));
          const d = r.cost - Y.cost;
          const cells = forView
            ? [r.name, yen(r.cost), yen((r.eH / dH) * cfg.price), yen((r.eC / dC) * cfg.price)]
            : [r.name, r.ua.toFixed(2), kwh(r.H), kwh(r.CS + r.CL), yen(r.cost), r.k === 'now' ? '' : `${d >= 0 ? '+' : '−'}${yen(Math.abs(d))}`, yen(r.costI)];
          for (const t of cells) tr.append(el('td', null, t));
          tb.append(tr);
        }
        const w = el('div', 'load-table-wrap'); w.append(tb); return w;
      };
      /** 夏の日射が大きい窓と対策（家全体のまとめ）。forView：お客様用（やさしい言葉・行を押すとその窓から眺める） */
      const summerSum = (forView) => {
        const ss = data.wins.filter((x) => !isDoor(x.w)).map((x) => ({ x, s: summerOf(x.w, x.g, x.hr, x.area, cfg) })).sort((p, q) => q.s.g0 - p.s.g0);
        const hot = ss.filter((o) => o.s.level >= 1), cutOf = (o) => o.s.rows.find((r) => r.k === 'sudare'), term = `${season.c1}〜${season.c2}月`, y10 = (v) => `約${(Math.round(v / 10) * 10).toLocaleString()}円`;
        const sb = el('div', 'heat-tot cool summer-box'); sb.append(el('b', null, forView ? '夏の日差しが強い窓と対策' : `夏の日射が大きい窓と対策（冷房期 ${term}）`));
        if (!hot.length) { sb.append(el('div', null, forView ? '夏の日差しが特に強い窓はありません。' : '夏に入る熱が大きい窓はありません。')); return sb; }
        const tb = el('table', 'load-table'), hd = el('tr');
        for (const t of forView ? ['窓', '向き', '日差し', '日が入る時間'] : ['窓', '向き', '入る熱 kWh', '大きさ', '日が入る時間', 'すだれ・オーニングで']) hd.append(el('th', null, t)); tb.append(hd);
        for (const o of hot.slice(0, 5)) {
          const r = cutOf(o), tr = el('tr'), pk = o.s.peak ? `${o.s.peak[0]}〜${o.s.peak[1]}時` : '';
          const cells = forView ? [winLabel(o.x.w), dirName(o.x.g.normalAz), o.s.level === 2 ? '強い' : 'やや強い', pk]
            : [winLabel(o.x.w), dirName(o.x.g.normalAz), kwh(o.s.g0), SUMMER_LV[o.s.level], pk, `−${kwh(o.s.g0 - r.kwh)} kWh（ひと夏で最大${y10(r.yen)}）`];
          for (const t of cells) tr.append(el('td', null, t));
          tb.append(tr);
          if (forView) { // お客様用：効果は窓の下の行に（横にはみ出さないように）。行を押すと、3Dでその窓を選んで正面に向ける
            const t2 = el('tr', 'summer-sub'), td = el('td', null, `すだれ・オーニングを付けると、入る熱が約${Math.round(r.cut * 100)}%減（冷房費 ひと夏で最大${y10(r.yen)}）`); td.colSpan = 4; t2.append(td); tb.append(t2);
            const go = () => {
              if (LK) return; pickWin(o.x.w.id);
              tb.querySelectorAll('tr.sel').forEach((x) => x.classList.remove('sel')); tr.classList.add('sel'); t2.classList.add('sel');
              if (S.view3d) try { map.easeTo({ center: S.proj.toLL(o.x.g.x, o.x.g.y), bearing: (o.x.g.normalAz + 180) % 360, zoom: Math.max(map.getZoom(), 19.5), pitch: Math.max(map.getPitch(), 50), duration: 700 }); } catch (e) { console.warn(e); } // 窓が正面に、大きく見えるように
              toast(`${winLabel(o.x.w)}を選びました（地図の青い囲み）。窓を2回続けてタップすると、その窓から外を眺めます`);
            };
            for (const x of [tr, t2]) { x.style.cursor = 'pointer'; x.title = '地図でこの窓を選ぶ'; x.addEventListener('click', go); }
          }
        }
        const wr = el('div', 'load-table-wrap'); wr.append(tb);
        const big = ss.filter((o) => o.s.level === 2), tk = big.reduce((t, o) => t + o.s.g0 - cutOf(o).kwh, 0), ty = big.reduce((t, o) => t + cutOf(o).yen, 0), all = ss.reduce((t, o) => t + o.s.g0, 0), pct = Math.round((tk / Math.max(1e-9, all)) * 100), y100 = `約${(Math.round(ty / 100) * 100).toLocaleString()}円`;
        sb.append(wr, el('div', 'heat-net', forView
          ? (big.length ? `日差しが「強い」窓${big.length}か所の外側にすだれ・オーニングを付けると、家じゅうの窓から入る夏の熱が約${pct}%減ります。冷房費は、ひと夏（${term}の合計）で最大${y100}の差です。` : '日差しが「やや強い」窓は、レースカーテンを閉めるだけでも入る熱が半分になります。')
          : (big.length ? `「大きい」の窓${big.length}か所にすだれ・オーニングを付けると、窓から入る夏の熱が ${kwh(tk)} kWh（家全体の窓の約${pct}%）減ります。冷房費は、ひと夏（${term}の合計）で最大${y100}の差です。` : '「大きい」の窓はありません。「ふつう」の窓は、レースカーテンを閉めるだけでも入る熱が半分になります。')));
        sb.append(el('div', 'heat-sub', forView
          ? `金額は${term}の合計で、窓から入った熱をすべて冷房で取り除くとした場合の上限です。すだれ・オーニングは夏の昼だけ使い、冬は外して日差しを入れる前提です。表の行を押すと、地図でその窓が青く囲まれます。窓を2回続けてタップすると、その窓から外を眺められます。`
          : `大きさは、何も付けないときにその窓から入る熱で分けています（100kWh以上＝大きい、40kWh以上＝ふつう）。冷房費の差は${term}の合計で、入った熱をすべて冷房で取り除くとした場合の上限です。窓ごとの対策の比較は、「窓・面ごとの日照」の各窓の「窓の熱の出入り」に出ます。`));
        return sb;
      };
      // 選んでいる時刻（W）
      const tw = el('div', 'heat-w');
      const renderW = () => {
        const doy = ymdDoy(S.ymd), [, mm, dd] = S.ymd.split('-').map(Number), j = Math.min(23, Math.max(0, Math.ceil(S.minutes / 60) - 1)), r = hour(doy * 24 + j);
        if (!r) { tw.replaceChildren(el('div', 'win-sum', `${mm}月${dd}日は冷暖房しない月として数えていません`)); return; }
        { const i = doy * 24 + j; r.tr = Y.tin[i].toFixed(1); if (r.cool) { const tot = Y.cA[i]; r.coolL = Math.min(r.coolL, tot); r.coolS = Math.max(0, tot - r.coolL); } else r.heat = Y.hA[i]; } // 熱容量で持ち越した室温・負荷
        const f = (v) => sgn(v, 'W');
        tw.replaceChildren(
          el('div', 'win-sum', `${mm}月${dd}日 ${j}時〜${j + 1}時（外 ${r.to.toFixed(1)}℃・${r.xo.toFixed(1)}g/kg／室内 ${r.tr}℃・${r.xi.toFixed(1)}g/kg）：${r.cool ? `冷房負荷 顕熱 ${Math.round(r.coolS)} W・潜熱 ${Math.round(r.coolL)} W → エアコンの消費電力 約${Math.round((r.coolS + r.coolL) / cfg.copC)} W` : `暖房負荷 ${Math.round(r.heat)} W・加湿 ${Math.round(r.hum)} W → エアコンの消費電力 約${Math.round(r.heat / cfg.copH)} W`}`),
          el('div', 'heat-sub', `外皮：Σ（U値×面積）＋熱橋 ${(LS.tot - LS.parts.win * cutK[doy * 24 + j]).toFixed(1)} W/K${cutK[doy * 24 + j] > 0.005 ? `（カーテンなどで窓の分を${Math.round(cutK[doy * 24 + j] * 100)}%減）` : ''} ×（${r.to.toFixed(1)} − ${r.tr}）＝ ${f(r.cond)}／換気：${(m).toFixed(0)}kg/h × 1.006 × 温度差 ÷ 3.6 ＝ ${f(r.vent)}／窓の日射 ${f(r.sol)}／外壁・屋根の日射 ${f(r.opq)}／人・家電・調理・照明 ${f(r.inS)}`),
          el('div', 'heat-sub', `潜熱：換気 ${mVL.toFixed(0)}kg/h${hxTot && cfg.hx > 0 ? `（全熱交換${cfg.hx}%で回収した残り）` : ''}＋すき間風 × 2501 × 絶対湿度の差 ÷ 3.6 ＝ ${f(r.ventL)}／人・調理 ${f(r.inL)}`),
          (() => { const i = doy * 24 + j, w = r.cool ? YI.cA[i] : YI.hA[i], cop = r.cool ? cfg.copC : cfg.copH; if (byRooms) return el('div', 'heat-sub', `間歇運転（部屋ごとの室温と同じ計算）：この時間の${r.cool ? '冷房' : '暖房'}負荷 ${Math.round(w)} W → 消費電力 約${Math.round(w / cop)} W`); const on = opOn(r.cool ? cfg.opC : cfg.opH, j); return el('div', 'heat-sub', `間歇運転（${opTxt(r.cool ? cfg.opC : cfg.opH)}）：この時間は${on ? `運転中 室温 ${YI.tin[i].toFixed(1)}℃・${r.cool ? '冷房' : '暖房'}負荷 ${Math.round(w)} W → 消費電力 約${Math.round(w / cop)} W` : `止めている時間 室温 ${YI.tin[i].toFixed(1)}℃（成り行き）`}`); })(),
        );
      };
      renderW(); box._renderW = renderW; box._recalc = calc;
      if (ro) {
        const v1 = el('div', 'heat-tot load-tot'); v1.append(el('b', null, `冬（暖房期 ${season.h1}〜${season.h2}月）`), el('div', 'load-big', `時間を決めて運転（${opH}） 約${yen(YI.eH * cfg.price)}（1日あたり 約${yen((YI.eH / dH) * cfg.price)}）`), el('div', null, `24時間つけっぱなし 約${yen(eH * cfg.price)}（1日あたり 約${yen((eH / dH) * cfg.price)}）`));
        const v2 = el('div', 'heat-tot load-tot cool'); v2.append(el('b', null, `夏（冷房期 ${season.c1}〜${season.c2}月）`), el('div', 'load-big', `時間を決めて運転（${opC}） 約${yen(YI.eC * cfg.price)}（1日あたり 約${yen((YI.eC / dC) * cfg.price)}）`), el('div', null, `24時間つけっぱなし 約${yen(eC * cfg.price)}（1日あたり 約${yen((eC / dC) * cfg.price)}）`));
        const gName = GRADE_SPEC[cfg.spec]?.name; // お客様用の画面は、当社用で設定した断熱仕様ひとつだけ（等級ごとの比較は出さない）
        const gLine = el('div', 'heat-sub', gName ? `断熱${gName}・窓ガラスは${GLASS_T[glassT(perfNow()?.gl)].short}を想定した目安です` : `当社で設定した断熱仕様（概算UA値${LS.ua.toFixed(2)}）・窓ガラスは${GLASS_T[glassT(perfNow()?.gl)].short}を想定した目安です`);
        res.append(gLine, t3, v1, v2, ...(data.wins.length && !roomSec ? [viewAccBox(b, data.wins, YI.cost, calc)] : []), el('div', 'heat-sub', '月ごとの冷暖房の量（上＝冷房、下＝暖房）'), bar, info, el('div', 'heat-sub', '月ごとの電気代'), monTable(true), sunBox(), ...(data.wins.length ? [saveBox()] : []), summerSum(true), el('p', 'hint', `「時間を決めて運転」は${opL}だけエアコンを運転し、ほかの時間は止めた場合、「24時間つけっぱなし」はずっと運転した場合の目安です（室温 冬${season.tH}℃・夏${season.tC}℃、エアコンの効率COP ${cfg.copH}、電気代${cfg.price}円/kWh）。グラフは24時間つけっぱなしの場合です。実際の電気代は、使う時間・人数・設定温度・建物の性能などで大きく変わります。`));
        if (roomSec) { res.append(roomSec); const rs = data.wins.length ? viewAccRes(b, data.wins, YI.cost, calc) : null; vaHold.replaceChildren(...(rs ? [rs] : [])); } // 窓の設定を変えたときの電気代は、間取り図の下に
        return;
      }
      // A3資料（日当たりと住まいのお金）：入力欄を開いて「作る」で新しいタブに出す
      // 修繕・住まいのお金（A3資料）：「修繕」の見出しの欄に出す（冷暖房負荷の欄とは分ける）
      const a3X = () => ({ b, env, data, cfg, LS, Y, aWin, aInW, aDoor, aInD, wallNet, gWallNet, monthly: mon.map((M, k) => { const mo = k + 1; if (roomTemp(mo) == null) return { mo, cool: false, cost: 0, costI: 0 }; const cool = isCoolM(mo), L = cool ? M.coolS + M.coolL : M.heat; const MI = monI[k], LI = cool ? MI.coolS + MI.coolL : MI.heat; return { mo, cool, cost: (cool ? L / cfg.copC : L / cfg.copH) * cfg.price, costI: ((cool ? LI / cfg.copC : LI / cfg.copH) + (MI.fan || 0)) * cfg.price }; }), YI, opL, cvCosts, rooms: roomA3 });
      const rw = $('repairWrap');
      if (rw) {
        const was = rw.querySelector('details.repair-box');
        const rd = el('details', 'heat-box load-box repair-box'); rd.open = repairOpen || !!was?.open;
        const rs = el('summary', 'heat-title load-title'); rs.append(el('span', null, '修繕費・住まいのお金（A3資料）'), el('span', 'load-sumval', `建物：${b.userItem?.name || b.id}`)); rd.append(rs);
        const fb = el('div', 'a3-form'); rd.append(el('p', 'hint', '外壁・屋根・設備の修繕、税金・保険、ローン、冷暖房費（「冷暖房負荷」の計算を使います）をまとめて、A3資料を作ります。'), fb);
        const fill = () => { if (!fb.childElementCount) a3Form(fb, a3X()); };
        rd.addEventListener('toggle', () => { repairOpen = rd.open; if (rd.open) fill(); }); rd.addEventListener('click', (ev) => ev.stopPropagation());
        if (rd.open) fill();
        rw.replaceChildren(rd);
      }
      res.append(t3, leakLine, t1, t2, el('div', 'heat-sub', `断熱等級（4未満・4・5・6）の比較（同じ建物・同じ窓の配置で、壁・天井・床・窓・ドアのU値と窓ガラスの種類をその等級の値にしたとき。等級4・5・6は、UA値がその等級の基準（0.87・0.60・0.46）を超えるときは基準値に合わせる。ガラスは等級4以下＝一般複層、等級5・6＝Low-E複層・${gradeGlName()}。窓ごとにガラスを選んである窓はそのまま）`), cmpTable(false), el('div', 'heat-sub', '月ごと（上＝冷房負荷：濃い色＝顕熱、薄い色＝潜熱／下＝暖房負荷：濃い色＝顕熱、薄い色＝加湿）'), bar, info, el('div', 'heat-sub', '月ごとの冷暖房負荷と電気代（エアコンの電気＝負荷÷COP）'), monTable(false), sunBox(), ...(data.wins.length ? [saveBox()] : []), tw, ...(data.litMsg ? [el('div', 'heat-sub', data.litMsg)] : []));
      res.append(summerSum(false));
      const det = el('details', 'heat-note'); det.append(el('summary', null, '計算のしかた'));
      det.append(el('p', 'hint', `1時間ごとに「外皮（部位ごとのU値×面積×温度差。窓は、カーテン・シャッターなどを閉めている間はU値を下げる）＋換気（${cfg.vent === 1 ? `第一種換気、${cfg.ach}回/h×気積${hxName ? `、${hxName}` : ''}` : `第三種換気、${cfg.ach}回/h×気積`}、比容積0.83）＋すき間風（㎥/h＝C値×床面積×(0.0144×Cp×風速²＋0.0049×室内外の温度差)^(1/1.5)。Cp＝0.1〈市街密集地〉、風速は気象庁の東京の平年値〈1991〜2020年〉の月ごとの平均、温度差は1時間ごと。趙・荏原・吉野 1998の簡易予測式）＋窓の日射（この建物の${data.wins.length}か所の窓。影・付属部材・ガラスの入射角の補正込み。散乱光は窓から見える空の割合、照り返しは窓から見える地面に日が当たっている割合を掛ける）＋外壁・屋根の日射（0.034×U値×面積×その面の日射量。周りの建物の影込み。屋根は水平面の日射量）＋人（家にいる人数は時刻ごと。${cfg.n}人世帯で1日のべ${pplH.reduce((t, v) => t + v, 0).toFixed(0)}人・時間。1人の発熱は合計${PSN_TOTAL}Wで、暖房${season.tH}℃のとき顕熱${psnS(season.tH).toFixed(0)}W・潜熱${psnL(season.tH).toFixed(0)}W、冷房${season.tC}℃のとき顕熱${psnS(season.tC).toFixed(0)}W・潜熱${psnL(season.tC).toFixed(0)}W）＋調理の水蒸気（1日 約${vapH.reduce((t, v) => t + v, 0).toFixed(0)}g。朝・昼・夕の時間に潜熱として足す）＋家電・調理・照明（時刻ごと。${cfg.n}人世帯・延床${env.fa.toFixed(0)}㎡で1日 約${(appH.reduce((t, v) => t + v, 0) / 1000).toFixed(1)}kWh、平均${(appH.reduce((t, v) => t + v, 0) / 24).toFixed(0)}W）」を足し、建物の熱容量で室温を1時間ずつ持ち越して計算します（室温＝（外気温＋発熱÷熱損失−前の室温）×（1−e^(−熱損失÷熱容量×時間)）＋前の室温、PASS環境デザインサポートの室温予測と同じ考え方）。暖房期は室温が${season.tH}℃を下回る分を暖房負荷とし、日射で上がった熱は${cfg.tUp}℃までためて夜に使います。冷房期は${season.tC}℃を上回る分を冷房負荷（冷房する時間は湿気の潜熱も）とします。熱容量は、天井7.9・外壁10.4（等級6は16.6）・床25.1 kJ/㎡K×各面積＋間仕切り・床組など延床面積×40 kJ/㎡K（蓄熱ありは1階に土間コンクリート100mm 200 kJ/㎡K）に、家具などの分として2割を足した値です。エアコンの電気量は負荷÷COP（暖房${cfg.copH}・冷房${cfg.copC}）、電気代は電気量×${cfg.price}円/kWhです（初期値は32円/kWh）。「24時間」は暖房期・冷房期とも24時間ずっと室温を保つ前提なので、実際の使い方より大きめに出ます。「間歇」は、決めた時間帯（${opL}）だけ運転し、止めている時間は冷暖房せずに室温を成り行き（外気・日射・人・家電・熱容量で変化）にして計算します。運転を始めた時間は、下がった（上がった）室温を設定温度に戻す分（建物の熱容量×温度差）も負荷に入れています。エアコンの能力の上限は入れていません。除湿・加湿の潜熱も運転している時間だけ数えます。家にいる人数・1人の発熱・調理の水蒸気と、家電・調理・照明の発熱は、建築研究所の暖冷房負荷計算プログラム（heat_load_calc）の標準の生活スケジュール（1〜4人世帯。平日・休日を1年の日数の割合で平均。5人以上は、人数は4人の値を人数の割合で増やし、家電・調理・照明は4人の値のまま。家電・調理は世帯人数で、照明は床面積で決まり、床面積は省エネ基準の標準住戸の割合〈主たる居室29.81㎡・その他の居室51.34㎡・非居室38.93㎡〉で分ける）と人体発熱の式（顕熱＝63−4×（室温−24）W、潜熱＝119W−顕熱）に合わせています。${cfg.vent === 1 && cfg.hx > 0 ? (hxTot ? `全熱交換は、換気の湿気も温度と同じ効率（${cfg.hx}%）で回収するものとして、冷房期の潜熱と暖房期の加湿を減らしています（すき間風の湿気は減りません）。` : '顕熱交換は温度だけを回収し、換気の湿気はそのまま入るものとしています。') : ''}省エネ基準でルームエアコンに使う「居室間歇運転」に近い考え方ですが、冷暖房する範囲は家全体のままです。外皮の熱損失は、壁（窓・ドアを除く）・天井または屋根・下の階の屋上の天井・床（温度差係数0.7）・各窓・玄関ドアの「U値×面積」の合計に、熱橋の分として「外皮面積×割増」を足したもので（割増は等級5・6が0.03〈梁・土台・金物・基礎まわり。柱・間柱は壁のU値に含む〉、等級4以下が0.10〈古い仕様で気流止めがないなどの分を含む〉、手入力は${tbOf(cfg)}）、UA値はそれを外皮面積で割った値です（熱橋は部位ごとに計算せず、外皮全体に一律で割増した概算です）。部位のU値の初期値は、等級4が仕様基準（天井0.24・壁0.53・床0.48、窓はアルミ＋一般複層 U4.65）、等級5がLIXILのモデル住宅（天井HG16-38 155mm・壁100mm・床XPS 60mm）、等級6がパラマウント硝子工業の等級6推奨仕様（天井200mm・壁105mm・床80mm）から計算した値です。外壁・屋根に当たる日射は入れていない概算です。気温・日射はNEDO METPV-20（平均年）「${st.name}」、湿度は気象庁「東京」の1時間ごとの蒸気圧（平均年と同じ年・月）から出した絶対湿度です。外皮面積は、天井断熱では最上階の天井と下の階の屋上の天井を平らな面積で、屋根断熱では最上階を屋根の勾配どおりの面積（妻壁を含む）で数え、パラペット・バルコニーは外皮に入れていません。`));
      res.append(det);
      if (roomSec) res.append(roomSec);
    };
    // 計算が途中で失敗したとき（気象データを読み込めなかったなど）：「計算中…」のまま止めず、やり直せるようにする
    let tries = 0;
    const run = async () => {
      try { await run0(); tries = 0; } catch (e) {
        if (!box.isConnected) { started = false; return; } // 欄が作り直された：新しい欄のほうで計算する
        const stale = e?.message === 'stale';
        if (stale ? tries < 10 : tries < 2) { // 計算中に建物のデータが変わった・気象データを読めなかった：ボタンを押さなくても自動でやり直す
          tries++; res.replaceChildren(el('div', 'heat-sub', '計算し直しています…')); await new Promise((q) => setTimeout(q, stale ? 200 : 1500)); if (!box.isConnected) { started = false; return; }
          if (S.byId.get(b.id) !== b) { renderWindows(); return; } // 建物そのものが新しくなった：欄を作り直す
          return run();
        }
        console.error(e); started = false; tries = 0; sumVal.textContent = '計算できませんでした';
        const again = el('button', 'mini', 'もう一度計算する'); again.type = 'button'; again.addEventListener('click', () => { started = true; run(); });
        res.replaceChildren(el('div', 'heat-sub', `計算できませんでした（${e?.message === 'stale' ? '建物のデータが変わりました' : '気象データなどを読み込めなかった可能性があります'}）。`), again);
      }
    };
    if (box.open && !hid()) { started = true; run(); }
    else setTimeout(() => { if (box.isConnected && C.loadShown?.()) box._start(); }, 0); // 「6 断熱性能」「7 電気代・修繕」を見ている間は、欄を作り直したらすぐ計算する
    return box;
  }
  // ---------- A3資料（日当たりと住まいにかかるお金） ----------
  const A3_KEY = 'fujiya-sunlight-a3', A3U_KEY = 'fujiya-sunlight-a3unit';
  const A3_UNIT_NAME = { wallSpecial: ['光セラなどの再塗装（専用下塗り）（仮）', '円/㎡'], plasterPatch: ['スイス漆喰の簡易補修（仮）', '円/㎡'], plasterCoat: ['スイス漆喰の塗り替え（仮）', '円/㎡'], scaf: ['足場（養生ネット含む）', '円/㎡'], scaf3: ['3階建ての足場追加', '円/㎡'], guard: ['防護管', '円/式'], board: ['目隠しボード', '円/式'], road: ['道路使用許可', '円/式'], man: ['ガードマン', '円/人'], roofScaf: ['屋根足場', '円/㎡'], wash: ['高圧洗浄', '円/㎡'], wall: ['外壁塗装', '円/㎡'], roof: ['屋根塗装', '円/㎡'], seal: ['シーリング打替え', '円/m'], jointPerM2: ['外壁の目地の長さ', 'm/㎡'], bal: ['防水', '円/㎡'], waste: ['産業廃棄物処理', '円/式'], keihi: ['諸経費', '%'], gas: ['ガス給湯器の交換', '円'], eco: ['エコキュートの交換', '円'], kitchen: ['キッチンの交換', '円'], bath: ['浴室の交換', '円'], senmen: ['洗面化粧台の交換', '円'], toilet: ['トイレの交換（1台）', '円'], kitchenCyc: ['キッチンの周期', '年'], bathCyc: ['浴室の周期', '年'], senmenCyc: ['洗面の周期', '年'], toiletCyc: ['トイレの周期', '年'], waterCyc: ['給湯器の周期', '年'], roofCover: ['屋根カバー工法（仮）', '円/㎡'], roofReplace: ['屋根葺き替え（仮）', '円/㎡'], wallCover: ['外壁カバー工法（仮）', '円/㎡'], wallReplace: ['外壁張り替え（仮）', '円/㎡'], ant: ['防蟻処理（仮）', '円/回'], antCyc: ['防蟻処理の周期', '年'] };
  /** 窓の1日の日当たり：6:00〜18:00の30分ごとの状態（0当たらない・1一部・2全体）と、1日の合計（分） */
  function winDayA3(g, pts, ymd, lat, lng) {
    const t = sunTimes(ymd, lat, lng), cells = [];
    for (let k = 0; k < 24; k++) { const mid = 360 + k * 30 + 15; cells.push(t.sunrise != null && mid > t.sunrise && mid < t.sunset ? winLight(g, pts, sunPosition(jstDate(ymd, mid), lat, lng)) : 0); }
    let min = 0;
    if (t.sunrise != null) for (let m = t.sunrise; m < t.sunset; m += 5) { const e = Math.min(m + 5, t.sunset); if (winLight(g, pts, sunPosition(jstDate(ymd, (m + e) / 2), lat, lng))) min += e - m; }
    return { cells, min };
  }
  function a3Form(box, X) {
    const { b, env, data, cfg, LS, Y } = X;
    const key = a3K(); // 検討プランごと
    const all = load(A3_KEY, {}) || {}, unitSaved = load(A3U_KEY, {}) || {};
    const lv0 = (b.levelParts || [{ xy: b.xy }]).slice().sort((p, q) => (p.base ?? 0) - (q.base ?? 0))[0];
    const eaveH = b.roof ? b.roof.eave : (b.levelParts ? b.levelParts[b.levelParts.length - 1].top - b.base : b.top - b.base);
    const floors = Math.max(1, Math.min(5, Math.round(eaveH / 3)));
    const v = { customer: '', staff: '山本 亮', kind: 'custom', landP: 0, landF: 0, bldP: 0, bldF: 0, propP: 0, propF: 0, age0: 0, lastPaint: 0, lastWater: 0, water: 'gas', landVal: 0, bldVal: 0, newRed: floors >= 3 ? 5 : 3, struct: 'ro', seismic: '', after1981: true, shindan: false, fireAmt: 0, fire: 0, fireNote: '', fireManual: false, road: false, men: 0, roofScaf: false, wallMat: 'siding', roofMat: 'slate', cW: 0, cR: -1, lastRoof: 0, down: 0, loanAmt: 0, rate: 1.5, years: 35, loanCat: 'sho', kosodate: false, renewMethod: 'cover', wRenewAge: 30, rRenewAge: 30, chouki: false, built: '', landArea: 0, rosenka: 0, propName: '', landValManual: false, bldValManual: false, rebuildAge: 50, toiletN: 1, lastWet: 0, ...JSON.parse(JSON.stringify(a3Of(all) || {})) };
    if (!ROOF_MAT[v.roofMat]) { v.roofMat = 'slate'; v.cR = -1; } if (!WALL_MAT[v.wallMat]) { v.wallMat = 'siding'; v.cW = 0; } // なくした材料（陶器瓦）で保存してある物件は初期値に
    if (v.chouki && v.rebuildAge === 50) v.rebuildAge = 75; // 長期優良住宅で目安が築50年のままなら築75年に（開くたびに確かめる）
    if (v.wRenewAge === 40) v.wRenewAge = 30; if (v.rRenewAge === 40) v.rRenewAge = 30; // 前の版の「築40年で更新」は築30年に
    { const sv = a3Of(all) || {}; if (sv.landValManual === undefined && sv.landVal > 0) v.landValManual = true; if (sv.bldValManual === undefined && sv.bldVal > 0) v.bldValManual = true; if (sv.fireManual === undefined && sv.fire > 0 && sv.fire !== 45000) v.fireManual = true; } // 前の版で入れた金額は手入力として残す
    const u = { ...A3_UNIT, ...unitSaved };
    const row = () => { const r = el('div', 'row wrap heat-row'); box.append(r); return r; };
    const inp = (k, label, unit, w = '90px', type = 'number') => { const i = el('input'); i.type = type; i.value = v[k]; i.className = 'heat-eta'; i.style.width = w; i.addEventListener('input', () => { v[k] = type === 'number' ? Number(i.value) || 0 : i.value; keep(); }); const l = el('label', 'inline', label); l.append(i); if (unit) l.append(el('span', 'heat-unit', unit)); return l; };
    const keep = () => { all[key] = v; save(A3_KEY, all); };
    const preDiffEl = el('span', 'heat-sub preset-diff'); let preBack = null; // 変えるたびに保存（「1つ戻す」で戻せるように）
    const sel = (k, label, opts, onch) => { const s2 = el('select'); for (const [val, t] of opts) { const o = el('option', null, t); o.value = String(val); s2.append(o); } s2.value = String(v[k]); s2.addEventListener('change', () => { v[k] = /^\d+$/.test(s2.value) ? Number(s2.value) : s2.value; onch?.(); keep(); }); const l = el('label', 'inline', label); l.append(s2); return l; };
    let antBox = null; const antSync = () => { if (antBox) antBox.checked = typeof v.housan === 'boolean' ? v.housan : v.kind === 'custom'; };
    const chk = (k, label) => { const c = el('input'); c.type = 'checkbox'; c.checked = !!v[k]; c.addEventListener('change', () => { v[k] = c.checked; keep(); }); const l = el('label', 'a3chk'); l.append(c, el('span', null, label)); return l; }; // □の右に文字（長い文字は□の右で折り返す）
    box.append(el('div', 'heat-sub', 'A3横1枚の資料（左：日当たり、右：住まいにかかるお金）を新しいタブに出します。入力はこの物件ごとにこのブラウザに保存します。'));
    row().append(inp('customer', 'お客様名 ', '様', '140px', 'text'), inp('staff', '担当 ', '', '100px', 'text'));
    const kRow = row(), pRow = row(), uRow = row();
    const sync = () => { const used = v.kind === 'used', cu = v.kind === 'custom';
      pRow.replaceChildren(...(cu ? [inp('landP', '土地 ', '万円'), inp('landF', ' 諸費用 ', '万円'), inp('bldP', '　建物 ', '万円'), inp('bldF', ' 諸費用 ', '万円')] : [inp('propP', '物件価格 ', '万円'), inp('propF', ' 諸費用 ', '万円')]));
      uRow.replaceChildren(...(used ? [inp('built', '建築年月 ', '（例 2008-03。入れると築年数は自動）', '7em', 'text'), inp('age0', '　購入時の築年数 ', '年', '60px'), inp('lastPaint', '　前回の外壁の修繕 築', '年（なしは0）', '60px'), inp('lastRoof', '　前回の屋根の修繕 築', '年（なしは0）', '60px'), inp('lastWater', '　前回の給湯器の交換 築', '年（なしは0）', '60px'), inp('lastWet', '　水回り（キッチン・浴室・洗面・トイレ）の前回の交換 築', '年（なしは0）', '60px')] : [] /* 新築の固定資産税の軽減の年数は、階数・準耐火・長期優良から自動（下の「準耐火建築物」の欄に表示） */));
      if (used) { // 建築年月を入れたら、築年数の欄もその場で変える（今日の時点の満年数）
        const bi = uRow.querySelectorAll('input')[0], ai = uRow.querySelectorAll('input')[1];
        const fill = () => { const m = /^(\d{4})[-\/.年]?(\d{1,2})?/.exec(String(v.built || '').trim()); if (!m || Number(m[1]) < 1900) return; const n = new Date(), a0 = Math.max(0, Math.floor(((n.getFullYear() - Number(m[1])) * 12 + (n.getMonth() + 1 - (Number(m[2]) || 1))) / 12)); if (a0 > 150) return; v.age0 = a0; ai.value = a0; keep(); };
        bi.addEventListener('input', fill); fill();
      }
      uRow.hidden = !used; if (typeof antSync === 'function') antSync(); };
    // 仕様（建売仕様・高性能仕様）：選ぶと外壁材・屋根材と、冷暖房負荷の断熱等級・C値を入れ替える
    const setPreset = (p) => {
      const P = PRESETS[p]; if (P) Object.assign(v, { wallMat: P.wallMat, roofMat: P.roofMat, cW: 0, cR: -1, wRenewAge: 30, rRenewAge: 30, housan: P.housan, ...(P.extra || {}) });
      all[key] = v; save(A3_KEY, all); applyPreset(X.b, X.cfg, p);
      setTimeout(() => { box.replaceChildren(); a3Form(box, X); document.querySelector('#loadWrap .load-box')?._recalc?.(); }, 0);
    };
    kRow.append(sel('kind', '物件の種類 ', [['custom', '注文住宅（土地＋建物）'], ['tateuri', '建売'], ['used', '中古']], () => { sync(); const p = presetForKind(v.kind); if (p !== (X.cfg.preset || '')) setPreset(p); }), sel('water', '　給湯器 ', [['gas', 'ガス給湯器'], ['eco', 'エコキュート']]));
    { const r = row(), ps = el('select'); for (const [k, t] of [['tateuri', PRESETS.tateuri.name], ['asset', PRESETS.asset.name], ['', '指定なし']]) { const o = el('option', null, t); o.value = k; ps.append(o); }
      ps.value = X.cfg.preset || ''; ps.addEventListener('change', () => setPreset(ps.value));
      const bk = el('button', 'mini', '仕様に戻す'); bk.type = 'button'; bk.addEventListener('click', () => setPreset(X.cfg.preset || ''));
      const lb = el('label', 'inline', '仕様 '); lb.append(ps); r.append(lb, preDiffEl, bk); preBack = bk; }
    sync();
    row().append(inp('down', '住宅ローン　自己資金 ', '万円'), inp('loanAmt', '　借入額 ', '万円（0は購入費用−自己資金）'));
    row().append(inp('rate', '金利 年 ', '%（変動・金利は変わらない前提）', '60px'), inp('years', '　返済期間 ', '年（元利均等）', '50px'));
    row().append(sel('loanCat', '住宅ローン減税の区分 ', Object.entries(LOAN_CAT).map(([k, t]) => [k, t])), chk('kosodate', '　子育て世帯・若者夫婦世帯'));
    row().append(inp('propName', '資料に出す物件名 ', '（空欄は対象物件の名前）', '16em', 'text'));
    row().append(inp('landArea', '土地の面積 ', '㎡'), inp('rosenka', '　固定資産税路線価 ', '円/㎡', '7em'));
    { const r2 = row(), a = el('a', null, '路線価図（全国地価マップ・固定資産税路線価）を開く'); a.href = 'https://www.chikamap.jp/chikamap/Agreement?IsPost=False&MapId=226&RequestPage=%2fchikamap%2fPositionSelect%3fmid%3d226'; a.target = '_blank'; a.rel = 'noopener'; r2.append(a); }
    // 土地・建物の評価額：面積×路線価、延床×10.7万円×補正率÷0.8 を自動で入れる。書き換えたら手入力（↺自動で戻す）
    const evRow = (k, label, note, flag, unit = '万円') => {
      const lab = inp(k, label, unit), i = lab.querySelector('input'), rb = el('button', 'mini', '↺ 自動'), nt = el('div', 'heat-sub');
      rb.type = 'button'; i.addEventListener('input', () => { v[flag] = true; mark(); });
      rb.addEventListener('click', () => { v[flag] = false; recalc(); });
      const mark = () => { rb.hidden = !v[flag]; nt.textContent = v[flag] ? '手入力の金額で計算します' : note(); };
      const r2 = row(); r2.append(lab, rb); box.append(nt);
      return { i, mark };
    };
    const ageNow = () => { if (v.kind !== 'used') return 0; const bm2 = /^(\d{4})[-\/.年]?(\d{1,2})?/.exec(String(v.built || '').trim()); if (!bm2) return v.age0 || 0; const n2 = new Date(); return Math.max(0, Math.floor(((n2.getFullYear() - Number(bm2[1])) * 12 + (n2.getMonth() + 1 - (Number(bm2[2]) || 1))) / 12)); };
    const autoLand = () => (v.landArea > 0 && v.rosenka > 0 ? Math.ceil((v.landArea * v.rosenka) / 100) * 100 : 0);
    // 火災保険（地震保険を除く）の相場：東京都の新築木造一戸建て・延床100㎡・家財500万円・水災ありの2社の試算の平均（H構造 約30,000円、省令準耐火 約24,000円）を1㎡あたりに
    const FIRE_RATE = { ro: 300, i: 240 }; let FR = null;
    const autoFire = () => Math.round(((env.fa || 0) * FIRE_RATE[v.struct === 'i' ? 'i' : 'ro']) / 100) * 100;
    const autoBld = () => Math.ceil(((env.fa || 0) * NEW_UNIT * woodRate(ageNow() + 1)) / woodRate(1) / 1000) * 1000;
    const LV = evRow('landVal', '土地の評価額 ', () => (autoLand() ? `自動＝土地の面積${v.landArea}㎡×固定資産税路線価${Number(v.rosenka).toLocaleString()}円（100円未満切り上げ）` : '土地の面積と固定資産税路線価を入れると自動で入ります'), 'landValManual');
    const BV = evRow('bldVal', '建物の評価額 ', () => `自動＝延床面積${(env.fa || 0).toFixed(1)}㎡×107,000円×木造の補正率${woodRate(ageNow() + 1).toFixed(2)}÷0.8（${v.kind === 'used' ? `購入後1年目＝築${ageNow() + 1}年` : '新築1年目'}）。中古は納税通知書・評価証明書の金額を入れると、その金額で計算します`, 'bldValManual');
    const fmt = (yen) => Math.round(yen / 1000) / 10; // 万円（0.1万円まで）
    function recalc() {
      if (!v.landValManual) { v.landVal = fmt(autoLand()); LV.i.value = v.landVal; }
      if (!v.bldValManual) { v.bldVal = fmt(autoBld()); BV.i.value = v.bldVal; }
      if (FR && !v.fireManual) { v.fire = autoFire(); FR.i.value = v.fire; }
      FR?.mark();
      LV.mark(); BV.mark();
    }
    box.addEventListener('input', (ev) => { if (ev.target !== LV.i && ev.target !== BV.i) recalc(); });
    box.addEventListener('change', (ev) => { if (ev.target !== LV.i && ev.target !== BV.i) recalc(); });
    queueMicrotask(recalc);
    row().append(sel('struct', '構造（保険） ', [['ro', '木造（H構造・地震保険ロ構造）'], ['i', '準耐火・省令準耐火・鉄骨・RC（地震保険イ構造）']]), sel('seismic', '　耐震 ', [['', 'わからない・なし'], ['g1', '耐震等級1'], ['g2', '耐震等級2'], ['g3', '耐震等級3'], ['menshin', '免震建築物']]));
    // 長期優良住宅：建て替えの目安を築75年に（劣化対策等級3＝3世代・おおむね75〜90年の下限）。手入力した年数はそのまま
    const CHOUKI_RB = 75, STD_RB = 50;
    { const lab = chk('chouki', '長期優良住宅（資料の上に大きく表示。建て替えの目安を築75年に）'); lab.querySelector('input').addEventListener('change', () => {
      if (v.chouki && v.rebuildAge === STD_RB) v.rebuildAge = CHOUKI_RB; else if (!v.chouki && v.rebuildAge === CHOUKI_RB) v.rebuildAge = STD_RB;
      const ri = box.querySelector('input[data-k="rebuildAge"]'); if (ri) ri.value = v.rebuildAge; syncRed(); }); row().append(lab); }
    // 新築の固定資産税の軽減（1/2）の年数：一般3年・3階建以上の準耐火/耐火5年、長期優良住宅はそれぞれ+2年（地方税法附則15条の6・15条の7）
    const redYears = () => (v.chouki ? 2 : 0) + (v.taika && floors >= 3 ? 5 : 3);
    const redWhy = () => [v.taika && floors >= 3 ? '3階建以上の準耐火' : '', v.chouki ? '長期優良住宅' : ''].filter(Boolean).join('・') || '一般の住宅';
    const redNote = el('div', 'heat-sub');
    const syncRed = () => { redNote.textContent = `新築の固定資産税の軽減（1/2）：${redYears()}年（${redWhy()}）${v.taika && floors < 3 ? `。準耐火でも${floors}階建ては軽減が延びません（3階建以上だけ）` : ''}。中古は軽減なし`; };
    { const lab = chk('taika', '準耐火建築物（耐火を含む）'); lab.querySelector('input').addEventListener('change', syncRed); row().append(lab); box.append(redNote); syncRed(); }
    row().append(chk('after1981', '1981年6月以降の新築（中古の建築年割引。新築はいつも対象）'), chk('shindan', '耐震診断・耐震基準適合証明書あり'));
    row().append(inp('fireAmt', '火災保険の保険金額 ', '万円（空欄・0は建物価格。地震保険はこの50%）'));
    FR = evRow('fire', '火災保険料 年 ', () => `自動＝延床面積${(env.fa || 0).toFixed(1)}㎡×${FIRE_RATE[v.struct === 'i' ? 'i' : 'ro'].toLocaleString()}円（${v.struct === 'i' ? 'T構造：準耐火・省令準耐火' : 'H構造：木造'}。東京都・木造戸建て・家財500万円・水災込み、5年契約を1年あたりにした相場。地震保険を除く）`, 'fireManual', '円');
    recalc();
    const mRow = row();
    const cyIn = (k, def) => { const i = el('input'); i.type = 'number'; i.min = '0'; i.max = '60'; i.className = 'heat-eta'; i.style.width = '50px'; i.value = v[k] > 0 || (k === 'cR' && v[k] === 0) ? v[k] : def; i.addEventListener('input', () => { v[k] = i.value === '' ? (k === 'cR' ? -1 : 0) : Number(i.value); }); return i; };
    const mSync = () => { const wm = WALL_MAT[v.wallMat], rm = ROOF_MAT[v.roofMat];
      const lw = el('label', 'inline', '　周期 '), lr = el('label', 'inline', '　周期 ');
      lw.append(cyIn('cW', wm.cyc), el('span', 'heat-unit', '年')); lr.append(cyIn('cR', rm.cyc), el('span', 'heat-unit', rm.paint ? '年' : '年（0＝塗装なし）'));
      const wS = sel('wallMat', '外壁材 ', Object.entries(WALL_MAT).map(([k, x]) => [k, x.name]), () => { v.cW = 0; mSync(); }), rS = sel('roofMat', '　屋根材 ', Object.entries(ROOF_MAT).map(([k, x]) => [k, x.name]), () => { v.cR = -1; mSync(); });
      const P = PRESETS[X.cfg.preset], d = presetDiff(X.cfg, v);
      wS.querySelector('select').classList.toggle('pre-diff', !!P && v.wallMat !== P.wallMat); rS.querySelector('select').classList.toggle('pre-diff', !!P && v.roofMat !== P.roofMat);
      preDiffEl.textContent = P ? (d.length ? `仕様から変えた項目：${d.join('・')}` : '仕様のとおり') : ''; if (preBack) preBack.hidden = !d.length;
      mRow.replaceChildren(wS, lw, rS, lr); };
    mSync();
    row().append(sel('renewMethod', '更新の工法 ', [['cover', 'カバー工法（重ね張り・重ね葺き）'], ['replace', '張り替え・葺き替え']]), inp('rRenewAge', '　化粧スレート屋根は築', '年で更新', '50px'), inp('wRenewAge', '　窯業系サイディングは築', '年で更新', '50px'));
    row().append(el('span', 'heat-sub', '周期は当社の目安です（材料・塗料のグレード・保証で変わります）。陸屋根は屋上の防水として、外壁と同じ周期で数えます。'));
    row().append(inp('toiletN', 'トイレの台数 ', '台', '50px'), (() => { const l = inp('rebuildAge', '建て替えの目安 築', '年', '60px'); l.querySelector('input').dataset.k = 'rebuildAge'; return l; })());
    box.append(el('div', 'heat-sub', '建て替えの目安は、グラフの線と文章に使います（長期優良住宅は築75年）。修繕・交換は、どの物件も購入から50年たつ前に時期が来るものをすべて入れます（50年後の工事は入れません）。'));
    row().append(chk('road', '道路使用許可'), inp('men', '　ガードマン ', '人', '50px'), chk('roofScaf', '屋根足場'));
    row().append(chk('hiSeal', '高耐久シーリング（KMEWシール30・40など。光セラで15年目のシーリング工事を入れない）'));
    // ホウ酸処理（高耐久仕様）：防蟻の再処理をしない（0円）。選んでいなければ、注文住宅はあり・建売と中古はなし
    const noAnt = () => (typeof v.housan === 'boolean' ? v.housan : v.kind === 'custom');
    { const lab = chk('housan', 'ホウ酸処理（防蟻の再処理は不要・0円。外すと5年ごとの防蟻処理を入れます）'); antBox = lab.querySelector('input'); antBox.checked = noAnt(); row().append(lab); }
    { // 設備の交換の金額：直すとすぐ保存し、どの物件でも使う
      const EQ = [['kitchen', 'キッチン'], ['bath', '浴室'], ['senmen', '洗面化粧台'], ['toilet', 'トイレ（1台）'], ['gas', 'ガス給湯器'], ['eco', 'エコキュート']];
      const r = row(); r.append(el('span', null, '設備の交換の金額（直すと、どの物件でも使います）'));
      const r2 = row();
      for (const [k, nm] of EQ) { const i = el('input'); i.type = 'number'; i.min = '0'; i.step = '0.1'; i.value = String(u[k] / 10000); i.className = 'heat-eta'; i.style.width = '6em'; i.addEventListener('change', () => { if (i.value !== '' && Number(i.value) >= 0) { u[k] = Math.round(Number(i.value) * 10000); unitSaved[k] = u[k]; if (u[k] === A3_UNIT[k]) delete unitSaved[k]; save(A3U_KEY, unitSaved); } else i.value = String(u[k] / 10000); }); const l = el('label', 'inline', `${nm} `); l.append(i, el('span', 'heat-unit', '万円')); r2.append(l); } // 金額は万円で入力（保存は円）
    }
    const EQK = new Set(['kitchen', 'bath', 'senmen', 'toilet', 'gas', 'eco']);
    const ud = el('details'); ud.append(el('summary', null, '単価（見積もりの単価。直すと、どの物件でも使います）'));
    const ug = el('div', 'row wrap heat-row');
    for (const [k, [nm, un]] of Object.entries(A3_UNIT_NAME)) { if (EQK.has(k)) continue; const i = el('input'); i.type = 'number'; i.value = u[k]; i.className = 'heat-eta'; i.style.width = '7.5em'; i.addEventListener('input', () => { if (i.value !== '' && Number(i.value) >= 0) u[k] = Number(i.value); }); const l = el('label', 'inline', `${nm} `); l.append(i, el('span', 'heat-unit', un)); ug.append(l); }
    const ur = el('button', 'mini', '見積もりの単価に戻す'); ur.type = 'button'; ur.addEventListener('click', () => { for (const k of Object.keys(u)) delete unitSaved[k]; save(A3U_KEY, {}); box.replaceChildren(); a3Form(box, X); });
    ud.append(ug, ur); box.append(ud);
    const go = el('button', 'a3-go', '計算する'); go.type = 'button'; go.title = 'A3資料を新しいタブで開きます';
    const msg = el('div', 'hint');
    box.append(go, msg);
    go.addEventListener('click', async () => {
      all[key] = v; save(A3_KEY, all);
      const diff = {}; for (const k of Object.keys(A3_UNIT)) if (u[k] !== A3_UNIT[k]) diff[k] = u[k]; save(A3U_KEY, diff);
      const wnd = window.open('', '_blank');
      if (!wnd) { msg.textContent = '新しいタブを開けませんでした（ポップアップを許可してください）'; return; }
      wnd.document.write('<p style="font-family:sans-serif">資料を作っています…</p>');
      msg.textContent = '作成中…';
      try {
        const { lat, lng } = S.target, yr = Number(S.ymd.slice(0, 4)), sp = seasonalPoints(yr);
        const md = (ymd) => { const [, mm, dd] = ymd.split('-').map(Number); return `${mm}月${dd}日`; };
        const days = [sp.winter.ymd, sp.spring.ymd, sp.summer.ymd];
        const A3_WIN_MAX = 6; // 南・南東・南西向き（壁の向き112.5〜247.5°）の窓だけ、日当たりのいい順に最大6か所（階は関係なし）
        // 並べる順：冬至の日照時間が長い順。同じなら春分・秋分、夏至の順。それも同じなら低い階・真南に近い順
        const wins = data.wins.filter((x) => x.g.normalAz >= 112.5 && x.g.normalAz <= 247.5).map((x) => { const pts = winSamples(x.g, winDims(x.w)); const dn = dirName(x.g.normalAz); return { name: `${winLabel(x.w)}${x.w.name.includes(dn) ? '' : ` ${dn}`}`, days: days.map((d2) => winDayA3(x.g, pts, d2, lat, lng)), z: x.g.z, off: Math.abs(x.g.normalAz - 180) }; })
          .sort((p2, q2) => q2.days[0].min - p2.days[0].min || q2.days[1].min - p2.days[1].min || q2.days[2].min - p2.days[2].min || p2.z - q2.z || p2.off - q2.off).slice(0, A3_WIN_MAX);
        const r1 = (n) => Math.round(n * 10) / 10;
        const envRows = [[`外壁（窓・ドアを除く）`, X.wallNet], ['窓', X.aWin - X.aInW], ['玄関ドア', X.aDoor - X.aInD], [env.roofIns ? '屋根（勾配）' : '天井（屋根の下）', env.top], ['下の階の屋上の天井', env.lowerRoof], ['床', env.floor], ['張り出した床（ポーチの上など）', env.ovh], [`${garKinds(b) || 'ガレージ'}との間の壁・床`, env.gWall + env.gCeil]].filter(([, a]) => a > 0.05);
        const LP = LS.parts, lossRows = [['外壁', LP.wall], ['窓', LP.win], ['玄関ドア', LP.door], [env.roofIns ? '屋根（勾配）' : '天井（屋根の下）', LP.top], ['下の階の屋上の天井', LP.lower], ['床', LP.floor], ['張り出した床', LP.ovh], [`${garKinds(b) || 'ガレージ'}との間`, LP.gWall + LP.gCeil], [tbName(cfg), LP.tb]].filter(([, w]) => w > 0.05);
        const sloped = env.sloped != null && !!b.roof && b.roof.type !== 'flat';
        const paint = Math.max(0, env.wallAll + (env.sloped != null ? env.gableA : 0) - X.aWin - X.aDoor);
        const roofA = env.sloped != null ? env.sloped : env.roofTopA;
        const balA = (S.attach?.[b.id] || []).filter((x) => x.kind === 'balcony').reduce((t, x) => t + balAreaOf(x), 0);
        const winPerim = [...data.wins, ...data.doors].reduce((t, x) => { const d2 = winDims(x.w); return t + 2 * (d2.w + d2.h); }, 0);
        const q = { perim: ringPerim(lv0.xy), eave: eaveH, floors, wall: paint, roof: roofA, sloped, bal: balA, lowerRoof: env.lowerRoof, winPerim, corner: lv0.xy.length * eaveH };
        const used = v.kind === 'used', M = 10000;
        const bm = /^(\d{4})[-\/.年]?(\d{1,2})?/.exec(String(v.built || '').trim()), nowD = new Date();
        const builtY = bm ? Number(bm[1]) : null, builtM = bm && bm[2] ? Number(bm[2]) : null;
        if (used && builtY) { v.age0 = Math.max(0, Math.floor(((nowD.getFullYear() - builtY) * 12 + (nowD.getMonth() + 1 - (builtM || 1))) / 12)); }
        const buy = v.kind === 'custom' ? [{ label: '土地', price: v.landP * M, fee: v.landF * M }, { label: '建物', price: v.bldP * M, fee: v.bldF * M }] : [{ label: '物件価格', price: v.propP * M, fee: v.propF * M }];
        const fireAmt = (v.fireAmt > 0 ? v.fireAmt : v.kind === 'custom' ? v.bldP : v.propP * 0.4) * M;
        const p = { noAnt: noAnt(), kind: v.kind, age0: v.age0, rebuildAge: v.rebuildAge, toiletN: v.toiletN, lastWet: v.lastWet, lastPaint: v.lastPaint, lastRoof: v.lastRoof, lastWater: v.lastWater, water: v.water, q, unit: u, opt: { road: v.road, men: v.men, roofScaf: v.roofScaf, hiSeal: v.hiSeal, wallMat: v.wallMat, roofMat: v.roofMat, cW: v.cW > 0 ? v.cW : undefined, cR: v.cR >= 0 ? v.cR : undefined, renewMethod: v.renewMethod, wRenewAge: v.wRenewAge > 0 ? v.wRenewAge : undefined, rRenewAge: v.rRenewAge > 0 ? v.rRenewAge : undefined }, landVal: v.landVal * M, landArea: v.landArea, rosenka: v.rosenka, fa: env.fa, bldVal: v.bldVal * M, newRed: used ? 0 : redYears(), fire: v.fire, fireAmt, struct: v.struct, seismic: v.seismic, after1981: v.after1981, shindan: v.shindan, elec: (X.YI || Y).cost, buy }; // 冷暖房費は間歇運転の電気代
        { const tot = buy.reduce((t, r) => t + r.price + r.fee, 0); p.loan = { amount: v.loanAmt > 0 ? v.loanAmt * M : Math.max(0, tot - v.down * M), rate: v.rate, years: v.years, cat: v.loanCat, kosodate: v.kosodate }; }
        const m = computeMoney(p);
        // 冬至12時の地図の画像（いまの視点のまま）
        const keep = { ymd: S.ymd, minutes: S.minutes };
        let img = '', alt = 0;
        const cam = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
        try { S.ymd = sp.winter.ymd; S.minutes = 720; C.refreshAll(); C.draw(); paintExtra(); img = await snapshotBuilding(b, 188 / 41); alt = sunPosition(jstDate(S.ymd, 720), lat, lng).altitude; } catch (e) { console.error(e); }
        try { map.jumpTo(cam); } catch { /* そのまま */ }
        S.ymd = keep.ymd; S.minutes = keep.minutes; C.refreshAll();
        const gName = GRADE_SPEC[cfg.spec]?.name;
        const today = new Date(), dt = `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日`;
        const planName = S.scenario ? `（検討プラン「${S.scenario.name}」）` : '';
        const d = {
          fileTitle: a3FileName(v.propName || S.target.name, v.customer),
          propTitle: v.propName || '', // 物件名（入れたときは題の上に大きく出す）
          sub: `${a3Place(v.propName, S.target.name, S.target.address)}${b.userItem?.name && b.userItem.name !== S.target.name ? ` ${b.userItem.name}` : ''}${planName}${used ? `（築${v.age0}年）` : ''}`.trim(),
          customer: v.customer, staff: v.staff, date: dt, img, imgCap: `冬至（${md(sp.winter.ymd)}）12:00　太陽高度 ${alt.toFixed(1)}°`,
          dayNames: [`冬至（${md(sp.winter.ymd)}）`, `春分・秋分（${md(sp.spring.ymd)}・${md(sp.autumn.ymd)}）`, `夏至（${md(sp.summer.ymd)}）`], wins,
          envTotal: env.total, loss: lossRows, lossTot: LS.tot, lossMax: Math.max(...lossRows.map((r) => r[1]), 1), monthly: X.monthly, rooms: X.rooms || null, opL: X.opL || '', cval: cfg.cval, ventName: cfg.vent === 1 ? `第一種換気${cfg.hx > 0 ? `（${cfg.hxT !== 0 ? '全熱交換' : '顕熱交換'}${cfg.hx}%）` : ''}` : '第三種換気', cvCosts: X.cvCosts || [], elec24: Y.cost, price: cfg.price, cond: { tH: season.tH, tC: season.tC, copH: cfg.copH, copC: cfg.copC, h1: season.h1, h2: season.h2, c1: season.c1, c2: season.c2 },
          badges: [v.seismic === 'menshin' ? '免震建築物' : v.seismic ? `耐震等級${v.seismic.slice(1)}` : '', v.chouki ? '長期優良住宅' : '', gName ? `断熱${gName}` : '', cfg.cval > 0 ? `C値${Number(cfg.cval).toFixed(1)}` : '', used ? `築${v.age0}年${builtY ? `（${builtY}年${builtM ? `${builtM}月` : ''}築）` : ''}` : ''].filter(Boolean), perfLine: `${PRESETS[cfg.preset] ? `${PRESETS[cfg.preset].name}${presetDiff(cfg, v).length ? `（${presetDiff(cfg, v).join('・')}を変更）` : ''}・` : ''}${floors}階建て・延床面積 約${Math.round(env.fa)}㎡`, gradeName: gName ? `断熱${gName}` : '断熱仕様（当社で設定）', ua: LS.ua,
          kind: v.kind, buy, landVal: p.landVal, bldVal: p.bldVal, newRed: p.newRed, redWhy: redWhy(), bldAuto: !v.bldValManual, landAuto: !v.landValManual, fireNote: v.fireManual ? '手入力：保険会社の見積もりなど' : `相場：${v.struct === 'i' ? 'T構造' : 'H構造'}・延床${Math.round(env.fa || 0)}㎡・家財・水災込み`, waterName: v.water === 'eco' ? 'エコキュート' : 'ガス給湯器',
          histNote: `外壁の修繕は${v.lastPaint ? `築${v.lastPaint}年に実施` : '未実施'}、屋根は${v.lastRoof ? `築${v.lastRoof}年に実施` : '未実施'}、給湯器は${v.lastWater ? `築${v.lastWater}年で交換済み` : '交換なし'}`,
          optNote: `${[v.road ? '' : '道路使用許可', v.men > 0 ? '' : 'ガードマン', v.roofScaf ? '' : '屋根足場'].filter(Boolean).join('・')}${!v.road || !(v.men > 0) || !v.roofScaf ? 'は、必要な物件だけ加えます。' : ''}`,
          q: { perim: r1(q.perim), eave: r1(q.eave), floors },
        };
        wnd.document.open(); wnd.document.write(buildA3Html(d, m)); wnd.document.close();
        msg.textContent = '新しいタブに資料を出しました。'; toast('新しいタブにA3資料を出しました'); // 途中の描き直しで入力欄が作り直されるため、画面下の知らせにも出す
      } catch (e) { console.error(e); msg.textContent = '資料を作れませんでした'; toast('A3資料を作れませんでした'); try { wnd.document.body.textContent = '資料を作れませんでした'; } catch { /* 閉じられた */ } }
    });
  }
  /** スライダーと数字を横に並べる */
  const posRow = (pos, posV) => { const r = el('span', 'pos-row'); r.append(pos, posV); return r; };
  // ---------- 窓を地図上で目立たせる（5秒） ----------
  let winFocusTimer = null;
  function focusWindow(w, g, card) {
    clearTimeout(winFocusTimer);
    document.querySelectorAll('.win-card.focus').forEach((c) => c.classList.remove('focus'));
    document.querySelectorAll('.win-marker.focus').forEach((m) => m.classList.remove('focus'));
    card.classList.add('focus');
    document.querySelector(`.win-marker[data-wid="${w.id}"]`)?.classList.add('focus');
    // 3D表示：窓の大きさの青い枠（壁のすぐ外側）
    const d = winDims(w), a = (g.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), tx = ny, ty = -nx;
    const seg = { p: [g.x - 0.3 * nx - tx * d.w / 2, g.y - 0.3 * ny - ty * d.w / 2], q: [g.x - 0.3 * nx + tx * d.w / 2, g.y - 0.3 * ny + ty * d.w / 2], nx, ny, z0: g.z - d.h / 2, z1: g.z + d.h / 2 };
    C.V?.setWallHighlight?.(seg);
    // 2D表示：窓の幅の青い線
    map.getSource('wall-hl')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [S.proj.toLL(...seg.p), S.proj.toLL(...seg.q)] } }] });
    // 画面の外なら、窓の位置まで地図を動かす
    const ll = S.proj.toLL(g.x, g.y);
    if (!LK && !map.getBounds().contains(ll)) map.easeTo({ center: ll, duration: 600 }); // 眺めている間は視点を動かさない
    winFocusTimer = setTimeout(() => {
      card.classList.remove('focus');
      document.querySelectorAll('.win-marker.focus').forEach((m) => m.classList.remove('focus'));
      showWallHl(); // 壁の青い表示を元に戻す
    }, 5000);
  }
  /** ほかの建物に付いている窓の一覧（地図で選べない建物の窓も、ここから選ぶ・消すことができる） */
  function renderOtherWindows(cur) {
    const box = $('winOthers'); box.replaceChildren();
    if (S.viewOnly) return;
    // いまの検討プランで地図に出ている建物（対象物件の周り）の窓だけ。遠い物件やほかの検討プランの建物の窓はここでは扱わない
    const items = Object.entries(S.windows || {}).filter(([id, ws]) => {
      const b = ws?.length && id !== cur?.id ? S.byId?.get(id) : null;
      return b && !b.deleted && Math.hypot(b.cx, b.cy) <= 300; // 3D表示で建物を立体にする範囲（半径300m）
    });
    if (!items.length) return;
    box.append(el('div', 'sub-h', 'ほかの建物に付いている窓'));
    for (const [id, ws] of items) {
      const b = S.byId.get(id);
      const name = `${b.userItem ? b.userItem.name : C.describe(b)}（対象地点から約${Math.round(Math.hypot(b.cx, b.cy))}m）`;
      const card = el('div', 'win-card'); const head = el('div', 'win-head');
      head.append(el('b', null, name));
      { const pick = el('button', 'mini', 'この建物を選ぶ'); pick.type = 'button'; pick.addEventListener('click', () => C.selectBuilding(id)); head.append(pick); }
      const del = el('button', 'mini', '窓をすべて削除'); del.type = 'button';
      del.addEventListener('click', () => { delete S.windows[id]; saveWin(); renderWindows(); C.scheduleDraw(); toast(`窓を${ws.length}か所削除しました（「1つ戻す」で戻せます）`); });
      head.append(del);
      card.append(head, el('div', 'win-sum', `窓${ws.length}か所：${ws.map((w) => w.name).join('、')}`));
      box.append(card);
    }
  }
  /** 登録済みの窓の変更欄。高さ・位置は動かしている間も3D表示に反映し、「完了」で日照時間を計算し直す */
  function windowEditor(w) {
    const orig = { name: w.name, t: w.t, h: w.h, pos: w.pos, ww: w.ww, wh: w.wh, az: w.az, edge: w.edge, gar: w.gar ? { ...w.gar } : undefined };
    const host = winHost();
    // 設置する壁：その高さの外周のすべての壁から選ぶ。選ぶと窓の向きも壁の向きに合わせる
    const wall = el('select');
    const hlWall = () => {
      if (!host) return;
      const pw = /^g/.test(wall.value) ? porchWalls(host, null).find((x) => x.v === wall.value) : null;
      if (pw) {
        const a = (pw.az * Math.PI) / 180, seg = { p: pw.e.p, q: pw.e.q, nx: Math.sin(a), ny: Math.cos(a), z0: host.base, z1: host.base + pw.G.h, inner: true };
        map.getSource('wall-hl')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [S.proj.toLL(...seg.p), S.proj.toLL(...seg.q)] } }] });
        C.V?.setWallHighlight?.(seg); return;
      }
      const ring = ringAt(host, w.h), i = Number(wall.value);
      const wi = wallList(ring).find((x) => x.i === i); if (!wi) return;
      const a = (wi.az * Math.PI) / 180, lv = host.levelParts?.find((x) => host.base + w.h >= x.base - 1e-6 && host.base + w.h < x.top);
      const seg = { p: ring[i], q: ring[(i + 1) % ring.length], nx: Math.sin(a), ny: Math.cos(a), z0: lv ? lv.base : host.base, z1: lv ? lv.top : host.top };
      map.getSource('wall-hl')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [S.proj.toLL(...seg.p), S.proj.toLL(...seg.q)] } }] });
      C.V?.setWallHighlight?.(seg);
    };
    const fillWall = () => {
      wall.replaceChildren();
      if (!host) return;
      const ring = ringAt(host, w.h), cur = host && windowGeom(host, w)?.edge;
      for (const x of wallList(ring).sort((p, q) => p.az - q.az)) { const o = el('option', null, `${dirName(x.az)}向きの壁（${x.az.toFixed(0)}°・長さ${x.len.toFixed(1)}m）`); o.value = String(x.i); wall.append(o); }
      for (const pw of porchWalls(host, w.h)) { const o = el('option', null, pw.label); o.value = pw.v; wall.append(o); }
      const gv = w.gar && `g${w.gar.gi}:${w.gar.ei}`;
      if (gv && [...wall.options].some((o) => o.value === gv)) wall.value = gv;
      else if (Number.isInteger(cur)) wall.value = String(cur);
    };
    fillWall();
    wall.addEventListener('change', () => {
      const pw = /^g/.test(wall.value) && host ? porchWalls(host, null).find((x) => x.v === wall.value) : null;
      if (pw) { setWinWall(w, wall.value); w.az = Math.round(pw.az); live(); hlWall(); return; }
      const i = Number(wall.value), wi = host && wallList(ringAt(host, w.h)).find((x) => x.i === i);
      if (!wi) return;
      delete w.gar; w.edge = i; w.az = Math.round(wi.az); live(); hlWall();
    });
    const box = el('div', 'win-edit');
    const name = el('input'); name.type = 'text'; name.maxLength = 20; name.value = w.name;
    const type = el('select');
    for (const [k, v] of Object.entries(WIN_TYPES)) { const o = el('option', null, `${v.name}（幅${v.w}m×高さ${v.h}m）`); o.value = k; type.append(o); }
    type.value = winType(w);
    // 窓の高さは「階」と「窓上の高さ（その階の床から）」で入れる。計算に使う中心の高さ w.h はそこから求める
    let fk = host ? floorIdxOf(host, w.h) : 0;
    const h = el('input'); h.type = 'number'; h.min = '0.3'; h.max = '6'; h.step = '0.01'; h.value = (host ? winTopOf(host, w) : 2).toFixed(2);
    const setCenter = () => { const t = Number(h.value), d = winDims(w); if (!(t >= 0.3 && t <= 6) || !host) return false; w.h = Math.round((flAt(host, fk) + t - d.h / 2) * 1000) / 1000; return true; };
    const dimIn = (v) => { const i = el('input'); i.type = 'number'; i.min = '0.2'; i.max = '10'; i.step = '0.01'; i.value = String(v); return i; };
    const d0 = winRaw(w), ww = dimIn(d0.w), wh = dimIn(d0.h);
    ww.addEventListener('input', () => { const v = Number(ww.value); if (okDim(v)) { w.ww = v; live(); } });
    wh.addEventListener('input', () => { const v = Number(wh.value); if (okDim(v)) { w.wh = v; setCenter(); live(); } }); // 窓上は動かさず、下側が伸び縮みする
    const floors = el('div', 'chips');
    const pos = el('input'); pos.type = 'range'; pos.min = '0'; pos.max = '100'; pos.value = String(w.pos ?? 50);
    const posV = el('span', 'win-posv', String(w.pos ?? 50));
    const live = () => { saveWin(); C.scheduleDraw(); };
    const nF = host ? nFloors(host) : 3;
    const fBtns = [];
    for (let f = 0; f < nF; f++) {
      const bt = el('button', null, `${f + 1}階`); bt.type = 'button'; fBtns.push(bt);
      bt.addEventListener('click', () => { fk = f; setCenter(); fBtns.forEach((x, i) => x.classList.toggle('on', i === fk)); live(); fillWall(); });
      floors.append(bt);
    }
    fBtns.forEach((x, i) => x.classList.toggle('on', i === fk));
    type.addEventListener('change', () => { w.t = type.value; w.ww = WIN_TYPES[w.t].w; w.wh = WIN_TYPES[w.t].h; ww.value = String(w.ww); wh.value = String(w.wh); h.value = topDefault(w.t).toFixed(2); setCenter(); live(); });
    h.addEventListener('input', () => { if (setCenter()) live(); });
    pos.addEventListener('input', () => { w.pos = Number(pos.value); posV.textContent = pos.value; live(); });
    const lab = (t, ...c) => { const l = el('label', 'inline', t); l.append(...c); return l; };
    const row = el('div', 'row edit-btns');
    const ok = el('button', 'primary', '完了'); ok.type = 'button';
    const cancel = el('button', null, 'やめる'); cancel.type = 'button';
    ok.addEventListener('click', () => {
      w.name = (name.value || '').trim().slice(0, 20) || orig.name;
      if (!(Number(h.value) >= 0.3 && Number(h.value) <= 6)) { toast('窓上の高さ（床から）は0.3〜6mで入力してください'); return; }
      if (!okDim(Number(ww.value)) || !okDim(Number(wh.value))) { toast('窓の幅・高さは0.2〜10mで入力してください'); return; }
      selWin = null; saveWin(); renderWindows(); C.scheduleDraw(); // 変更が終わったら、青い選択の表示も終える
    });
    cancel.addEventListener('click', () => { Object.assign(w, orig); for (const k of ['t', 'ww', 'wh', 'edge', 'gar']) if (orig[k] === undefined) delete w[k]; selWin = null; saveWin(); renderWindows(); C.scheduleDraw(); });
    row.append(ok, cancel);
    box.append(lab('名前', name), lab('設置する壁', wall), lab('窓の種類', type), lab('幅（m）', ww), lab('高さ（m）', wh), floors, lab('窓上の高さ（その階の床から・m）', h), lab('壁の上の位置（外から見て左端0〜右端100）', posRow(pos, posV)));
    row.classList.add('win-edit-btns'); box._btns = row; // 完了・やめるは、カードのいちばん下（窓の熱の出入りの欄の下）に置く
    return box;
  }
  /** 冷暖房負荷を出す建物を決める。選んでいる建物に窓がなければ、窓を付けた建物（対象地点にいちばん近いもの）を選び直す。
   *  返り値：'ok'（そのまま）・'switched'（選び直した）・'none'（窓のある建物がない） */
  function ensureLoadHost() {
    const h = winHost();
    if (h && (S.windows[h.id] || []).length) return 'ok';
    const ids = Object.keys(S.windows || {}).filter((k) => (S.windows[k] || []).length);
    const cand = ids.map((k) => S.buildings.find((b) => b.id === k && !b.deleted)).filter(Boolean);
    if (!cand.length) return 'none';
    const d2 = (b) => { const [a, c, e, f] = b.bbox; const x = (a + e) / 2, y = (c + f) / 2; return x * x + y * y; };
    cand.sort((p, q) => d2(p) - d2(q));
    C.selectBuilding(cand[0].id);
    return 'switched';
  }
  /** 3D表示・地図の印で押した窓：その建物を選び、窓のカードを開いて変更欄を出す */
  function openWindow(wid) {
    const bid = Object.keys(S.windows || {}).find((k) => (S.windows[k] || []).some((x) => x.id === wid)); if (!bid) return false;
    if (winHost()?.id !== bid) C.selectBuilding(bid);
    winOpen.add(wid); setSelWin(wid);
    C.openSheet?.(true);
    const wd = $('winDetails'); if (wd) wd.open = true; C.reveal(wd);
    requestAnimationFrame(() => {
      const card = document.querySelector(`#winList .win-card[data-wid="${wid}"]`); if (!card) return;
      card.classList.remove('folded');
      if (!card.querySelector('.win-edit')) card.querySelector('.win-head .mini')?.click(); // 「変更」
      card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    return true;
  }
  // すべての窓の「いま日が当たっているか」を3D表示と地図の印に反映する
  function allWindowsNow(sun) {
    lastWinSun = sun;
    migrateWinFloors();
    const list = [];
    for (const [bid, ws] of Object.entries(S.windows)) {
      const b = S.byId.get(bid); if (!b || b.deleted) continue;
      for (const w of ws) {
        const g = windowGeom(b, w); if (!g) continue;
        const d = winDims(w), cells = [], st = winLight(g, winSamples(g, d), sun, cells);
        const ac = accOf(w, g.normalAz);
        list.push({ id: w.id, bid, solid: isDoor(w) && !!b.mmodel, x: g.x, y: g.y, z: g.z, normalAz: g.normalAz, ww: d.w, wh: d.h, lit: st === 2, part: st === 1, cells: st === 1 ? cells : null, sel: w.id === selWin, inner: !!g.gar, manIn: !isDoor(w) && !!(w.manAcc?.day || w.manAcc?.night), manOut: !isDoor(w) && !!w.manAcc?.out, outK: ac.oOn ? ac.ok : 'none' });
      }
    }
    for (const it of list) { const mk = document.querySelector(`.win-marker[data-wid="${it.id}"]`); mk?.classList.toggle('lit', it.lit); mk?.classList.toggle('part', it.part); }
    C.V?.setWindows(list);
    // ビルトインガレージのシャッター側の開口
    const gl = [];
    for (const b of S.buildings || []) {
      if (b.deleted || !b.userItem?.garages?.length) continue;
      for (const G of garagesOf(b)) { const e = G.open; if (!e || G.gr.open === -1) continue; gl.push({ x: (e.p[0] + e.q[0]) / 2, y: (e.p[1] + e.q[1]) / 2, z: b.base + (G.h - 0.1) / 2, az: e.az, w: Math.max(0.5, e.L - 0.3), h: Math.max(0.5, G.h - 0.1), xy: G.xy, z0: b.base, z1: b.base + G.h, oi: e.i }); }
    }
    C.V?.setGarages?.(gl);
  }
  function windowsNow(sun) {
    allWindowsNow(sun);
    const b = winHost(); if (!b) return;
    for (const w of S.windows[b.id] || []) {
      const card = $('winList').querySelector(`[data-wid="${w.id}"]`); if (!card) continue;
      const g = windowGeom(b, w); if (!g) continue;
      let t = '';
      if (sun.altitude <= 0) t = 'いま：太陽が出ていません';
      else if (azDiff(sun.azimuth, g.normalAz) >= WIN_MAX_AZ) t = 'いま：太陽が壁の正面にありません（裏側か、壁とほぼ平行）';
      else { const st = winLight(g, winSamples(g, winDims(w)), sun); t = st === 2 ? 'いま：窓全体に日が当たっています' : st === 1 ? 'いま：窓の一部に日が当たっています' : 'いま：建物の影になっています'; }
      let now = card.querySelector('.win-now'); if (!now) { now = el('div', 'win-now'); card.append(now); }
      now.textContent = t;
      card.querySelector('.heat-box')?._renderW?.();
    }
    document.querySelector('#loadWrap .load-box')?._renderW?.();
  }


  // ---------- バルコニー・庇 ----------
  const ATT_FLOORS = { balcony: [[2, 3.5], [3, 6.5]], eave: [[1, 2.7], [2, 5.7], [3, 8.7]] };
  let attHostId = null;
  function fillAttWall() {
    const b = winHost(); const sel = $('attWall'); const prev = sel.value; sel.replaceChildren();
    const o0 = el('option', null, '向きに最も近い壁（自動）'); o0.value = ''; sel.append(o0);
    if (!b) { attHostId = null; return; }
    const az = Number($('attAz').value);
    for (const w of wallList(ringAt(b, Number($('attZ').value) || 0)).filter((w) => azDiff(w.az, az) <= 45).sort((p, q) => q.len - p.len)) {
      const o = el('option', null, `${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); sel.append(o);
    }
    if (b.id === attHostId && prev !== '' && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    attHostId = b.id;
  }
  function attKindChanged() {
    const k = $('attKind').value;
    $('attZLabel').textContent = k === 'eave' ? '庇の高さ（その階の床から、板の上面）' : '床からの高さ（その階の床から）';
    $('attRailRow').hidden = k !== 'balcony';
    $('attRailH').disabled = $('attRail').value !== '1';
    $('attD').value = k === 'eave' ? '0.45' : k === 'wing' ? '0.6' : k === 'shedroof' || k === 'parapet' ? '0.91' : '1.0';
    // 袖壁：バルコニーは左右の一面を高い壁に（なし・左・右・両側）、単独の袖壁は高さだけ。幅の欄は使わない（厚さ15cm）
    $('attWingRow').hidden = !['balcony', 'wing'].includes(k); $('attWingSideRow').hidden = k !== 'balcony';
    $('attShedRow').hidden = k !== 'shedroof'; $('attParaRow').hidden = k !== 'parapet';
    if (k === 'shedroof') $('attZLabel').textContent = '水上の高さ（壁際・その階の床から）';
    if (k === 'parapet') $('attZLabel').textContent = '屋上の高さ（その階の床から）';
    $('attW').closest('label').hidden = k === 'wing';
    $('attWingHLabel').textContent = k === 'wing' ? '袖壁の高さ（下端から）' : '袖壁の高さ（床から）';
    $('attWingH').value = k === 'wing' ? '2.7' : '2.4';
    if (k === 'wing') $('attZLabel').textContent = '下端の高さ（その階の床から）';
    // 最初の値：バルコニーは2階の床から0m、庇は1階の床から2.2m（窓上2.0mの少し上）、袖壁は地面から（1階の床の高さ分マイナス）
    attFk = ['balcony', 'shedroof', 'parapet'].includes(k) ? 1 : 0; $('attRel').value = k === 'eave' ? '2.2' : k === 'wing' ? String(-(winHost() ? flAt(winHost(), 0) : 0.45)) : k === 'shedroof' ? '0.8' : '0';
    fillAttFloors(); syncAttZ();
  }
  let attFk = 1; // バルコニー・庇を付ける階（0＝1階）
  /** 階のボタン（選んでいる建物の階の数だけ） */
  function fillAttFloors() {
    const fl = $('attFloors'); fl.replaceChildren();
    const n = winHost() ? nFloors(winHost()) : 3;
    for (let f = 0; f < n; f++) { const bt = el('button', f === attFk ? 'on' : null, `${f + 1}階`); bt.type = 'button'; bt.addEventListener('click', () => { attFk = f; fillAttFloors(); syncAttZ(); }); fl.append(bt); }
  }
  /** 地面からの高さ（計算に使う）＝その階の床＋床からの高さ */
  function syncAttZ() { const rel = Number($('attRel').value); if (Number.isFinite(rel)) $('attZ').value = String(Math.round((flAt(winHost(), attFk) + rel) * 1000) / 1000); }
  $('attKind').addEventListener('change', attKindChanged);
  $('attRail').addEventListener('change', () => { $('attRailH').disabled = $('attRail').value !== '1'; });
  $('attAz').addEventListener('change', fillAttWall);
  // バルコニー・庇を付ける壁を青く光らせる
  const attHl = () => { hlFrom = 'att'; showWallHl(); };
  $('attKind').addEventListener('change', () => { fillAttWall(); attHl(); });
  for (const id of ['attAz', 'attWall']) $(id).addEventListener('change', attHl);
  $('attRel').addEventListener('input', () => { syncAttZ(); fillAttWall(); attHl(); });
  $('attFloors').addEventListener('click', () => setTimeout(() => { fillAttWall(); attHl(); }, 0));
  $('attDetails').addEventListener('toggle', () => { hlFrom = $('attDetails').open ? 'att' : 'win'; showWallHl(); });
  attKindChanged();
  const attName = (a) => ({ eave: '庇', wing: '袖壁', shedroof: '下屋', parapet: 'パラペット' })[a.kind] || 'バルコニー';
  const WING_SIDE = { l: '左', r: '右', both: '両側' };
  const attRelOf = (a, b) => a.z - flAt(b || winHost(), attFloor(a, b) - 1); // その階の床からの高さ
  const attFloor = (a, b) => flIdx(lvOf(b || winHost()), a.z - (a.kind === 'eave' ? 2.2 : 0) + 0.3) + 1;
  $('attAdd').addEventListener('click', () => {
    const b = winHost();
    if (!b || b.kind === 'attach') { toast('先にバルコニー・庇を付ける建物（対象建物か計画建物）をクリックして選んでください'); return; }
    const kind = $('attKind').value, z = Number($('attZ').value), w = Number($('attW').value), d = Number($('attD').value);
    if (!(z >= 0 && z <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    if (kind !== 'wing' && !(w >= 0.3 && w <= 50)) { toast('幅は0.3〜50mで入力してください'); return; }
    if (!(d >= 0.1 && d <= 5)) { toast('出幅は0.1〜5mで入力してください'); return; }
    if (kind === 'eave' ? z > b.H + 0.5 : z >= b.H) { toast(kind === 'eave' ? `庇は、建物の高さ（${b.H}m）＋0.5mまでの位置にしてください` : `建物の高さ（${b.H}m）より低い位置にしてください`); return; } // 庇は屋根のすぐ上（軒の位置）にも付けられる
    const az = Number($('attAz').value), wallV = $('attWall').value;
    const edge = wallV !== '' ? Number(wallV) : placeWindow(ringAt(b, z), az, 0.5, null)?.edge;
    if (!Number.isInteger(edge)) { toast('付ける壁が見つかりませんでした'); return; }
    const wh = Number($('attWingH').value), ws = $('attWing').value;
    if ((kind === 'wing' || (kind === 'balcony' && ws)) && !(wh >= 0.3 && wh <= 10)) { toast('袖壁の高さは0.3〜10mで入力してください'); return; }
    if (kind === 'shedroof' && !(Number($('attPitch').value) >= 0.5 && Number($('attPitch').value) <= 20)) { toast('勾配は0.5〜20寸で入力してください'); return; }
    if (kind === 'parapet' && !(Number($('attParaH').value) >= 0.1 && Number($('attParaH').value) <= 3)) { toast('パラペットの高さは0.1〜3mで入力してください'); return; }
    const a = { id: uid('at'), kind, az, edge, pos: Number($('attPos').value), w: kind === 'wing' ? 0.15 : w, d, z, zfix: 1 };
    if (kind === 'shedroof') a.sun = Number($('attPitch').value);
    if (kind === 'parapet') a.h = Number($('attParaH').value);
    if (kind === 'wing') a.h = wh;
    if (kind === 'balcony' && ws) a.wing = { side: ws, h: wh };
    if (kind === 'balcony') {
      const rh = Number($('attRailH').value);
      if ($('attRail').value === '1' && !(rh >= 0.3 && rh <= 3)) { toast('手すりの高さは0.3〜3mで入力してください'); return; }
      a.rail = $('attRail').value === '1' ? rh : 0;
    }
    (S.attach[b.id] ||= []).push(a); saveAtt();
    C.applyHeights(); C.refreshAll();
    toast(`${attName(a)}（${attFloor(a)}階）を追加しました`);
  });
  // ---------- 既存マンションのバルコニー：奥行を入れると、壁がへこんで奥の壁に窓が付く ----------
  let mbHost = null, mbFloor = 1;
  /** 3D表示で、選んだ壁が裏側・真横にあるときは、正面寄りに見える向きへ地図を回す */
  function faceWall(b, i) {
    const w = wallList(b.xyOuter || b.xy).find((x) => x.i === i); if (!w || !S.view3d || LK) return;
    const want = (w.az + 180) % 360, diff = ((want - map.getBearing() + 540) % 360) - 180; if (Math.abs(diff) <= 50) return;
    map.easeTo({ center: S.proj.toLL(b.cx, b.cy), bearing: want - Math.sign(diff) * 20, pitch: Math.max(45, Math.min(65, map.getPitch())), padding: C.mapPadding(), duration: 700 });
  }
  /** 選んだ壁にもうバルコニーがあれば、その設定を入力欄に入れる（続けて窓を付けたとき、手すり・仕切り板が変わらないように） */
  function recessForm(b) {
    const ring = b.xyOuter || b.xy, run = wallRun(ring, Number($('mbWall').value)), a = recessOf(b.id).find((x) => run.includes(recessEdge(ring, x))); if (!a) return;
    $('mbD').value = String(a.d); $('mbRail').value = a.rail > 0 ? '1' : '0'; if (a.rail > 0) $('mbRailH').value = String(a.rail); $('mbRailH').disabled = !(a.rail > 0);
    $('mbU').value = a.unit > 0 ? String(a.unit) : ''; if (a.uh) $('mbUH').value = String(a.uh); $('mbUHRow').hidden = !(a.unit > 0);
  }
  // ---- 図面から作った形：置き換え・元に戻す・部屋番号で窓を付ける ----
  let mmF = null, mmNo = null;
  const mmType = (u) => (u.type === '非分譲' ? '間取り図なし' : `${u.type}タイプ`); // 分譲時に売り出されなかった住戸は、各階平面図だけにある
  function mmSet(b, on) {
    const old = mmItem(b.id); if (on === !!old) return;
    if (on) {
      const a = { id: uid('at'), kind: 'mmodel', m: MANSIONS[b.id], zfix: 1, prev: { win: S.windows[b.id] || [], att: S.attach[b.id] || [] } };
      S.attach[b.id] = [a]; delete S.windows[b.id];
    } else { const p = old.prev || {}; if (p.att?.length) S.attach[b.id] = p.att; else delete S.attach[b.id]; if (p.win?.length) S.windows[b.id] = p.win; else delete S.windows[b.id]; }
    if (FLS.last) delete FLS.last[b.id]; save(FLV_KEY, FLS);
    selWin = null; saveAtt(); saveWin(); C.applyHeights(); C.refreshAll();
    toast(on ? '図面の形に置き換えました。先に付けていた窓・バルコニーは控えてあり、「元の形に戻す」で戻ります' : '元の形に戻しました');
  }
  const mmNo2 = (k, un) => `${k}${String(un.no).padStart(2, '0')}`; // 階と部屋 → 部屋番号
  /** 図面の窓・玄関ドア1つ分の保存の形（k：階）。外壁が見つからなければ null */
  function mmWin(b, k, un, w, ring = b.levelParts[k - 1].xy) {
    const d = b.mmodel, c = mmXY(d)(w.p), g = wallAt(ring, c); if (!g || g.dist > 0.3) return null;
    const p = ring[g.edge], q = ring[(g.edge + 1) % ring.length], L2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2, t = ((c[0] - p[0]) * (q[0] - p[0]) + (c[1] - p[1]) * (q[1] - p[1])) / L2, h = w.h ?? d.winH[w.t], no = mmNo2(k, un);
    return { id: uid('w'), name: `${no} ${w.name}`.slice(0, 20), room: no, rv: MM_RV, t: w.t, h: Math.round((flAt(b, k - 1) + (un.dz || 0) + (w.top ?? d.winTop) - h / 2) * 1000) / 1000, az: Math.round(g.az * 10) / 10, pos: Math.round((polyArea(ring) > 0 ? t : 1 - t) * 10000) / 100, edge: g.edge, ww: Math.round(w.w * 100) / 100, wh: h, flv: 2 };
  }
  const MM_RV = 2; // 部屋の窓の版。2：玄関ドアと、抜けていた廊下側の窓を足した版
  /**
   * 前の版で付けた部屋の窓に、あとから図面のデータへ足した玄関ドア・窓を足す（「この部屋を見る」を押し直さなくてもよいように）。
   * 足すのは部屋ごとに1回だけ（印 rv）。手で直した窓はそのまま、そのあと消したドアは戻さない。返り値：変わったか
   */
  function mmUpgrade(b, list) {
    const old = new Set(list.filter((w) => w.room && w.rv !== MM_RV).map((w) => w.room)); if (!old.size) return false;
    for (const un of b.mmodel.units) for (let k = un.f[0]; k <= un.f[1]; k++) {
      const no = mmNo2(k, un); if (!old.has(no)) continue;
      const mine = list.filter((w) => w.room === no); let at = list.lastIndexOf(mine[mine.length - 1]) + 1;
      for (const w of un.win) {
        const nw = mmWin(b, k, un, w); if (!nw) continue;
        const has = mine.find((x) => x.name === nw.name);
        if (!has) { if (w.add) list.splice(at++, 0, nw); continue; } // add：あとからデータに足したもの。前からある窓を消していたら、消したまま
        const r0 = b.mmodel.levels[k - 1].was, o = (w.was || r0) && mmWin(b, k, un, { ...w, p: w.was || w.p }, r0 ? r0.map(mmXY(b.mmodel)) : undefined); // was：データを直す前の窓の位置・外周。動かしていない窓だけ、正しい位置へ移す
        if (o && o.edge === has.edge && Math.abs(o.pos - has.pos) < 0.2) { has.pos = nw.pos; has.edge = nw.edge; has.az = nw.az; }
      }
    }
    for (const w of list) if (old.has(w.room)) w.rv = MM_RV;
    return true;
  }
  /** 部屋の窓を付ける。only：ほかの部屋の窓は外す */
  function mmRoom(b, k, un, only) {
    const no = mmNo2(k, un), list = only ? (S.windows[b.id] || []).filter((w) => !w.room) : (S.windows[b.id] || []).filter((w) => w.room !== no);
    let miss = 0; for (const w of un.win) { const nw = mmWin(b, k, un, w); if (nw) list.push(nw); else miss++; }
    S.windows[b.id] = list; (FLS.last ||= {})[b.id] = lvOf(b).slice(); save(FLV_KEY, FLS); saveWin(); selWin = null; C.refreshAll(); C.scheduleDraw();
    toast(`${no}号室（${mmType(un)}）の窓${un.win.filter((w) => w.t !== 'door').length - miss}か所${un.win.some((w) => w.t === 'door') ? 'と玄関ドア' : ''}を付けました${un.door ? '（玄関ドアは建物の中の廊下側にあるため、室内の表示だけです）' : ''}${miss ? `（${miss}か所は壁が見つからず付けていません）` : ''}`);
  }
  let mmBusy = false;
  /** 一覧のマンションを開く：図面の形を入れた検討プランがあればそれを、なければ新しく作って開く */
  async function mmOpen(x) {
    if (mmBusy) return; mmBusy = true;
    try {
      if (LK) lookEnd(false, '別のマンションを開いた');
      if (!S.index) { toast('地図のデータを読み込んでいます。終わったら開きます'); for (let i = 0; i < 300 && !S.index; i++) await new Promise((r) => setTimeout(r, 200)); if (!S.index) { toast('地図のデータを読み込めませんでした。通信の状態を確かめて、読み込み直してください'); return; } } // 起動の途中で押したとき
      let sc = S.scenarios.find((s) => AS.all().scopes?.[s.id]?.[x.b]?.some((a) => a.kind === 'mmodel')) || S.scenarios.find((s) => s.mm === (x.mm || x.m)); const isNew = !sc;
      if (isNew) { sc = { id: uid('sc'), name: x.plan || x.name, created: new Date().toISOString(), target: { lat: x.at[0], lng: x.at[1], name: x.plan || x.name, address: x.address }, changes: {}, added: [], mansion: true, mm: x.mm || x.m }; S.scenarios.push(sc); saveScen(); }
      { const cur = S.scenario; if (cur && cur !== sc && cur.id === kindFlip && cur.added?.some((a) => !a.ex)) { cur.mansion = false; saveScen(); } kindFlip = null; } // 一覧を出すために「マンション」を押した一戸建てのプランは、元に戻す
      S.compare = false; S.scenario = sc; renderScenList(); toast(`${x.name}へ移動します`);
      const t = sc.target || { lat: x.at[0], lng: x.at[1], name: x.name }; await C.setTarget(t.lat, t.lng, { name: t.name, address: t.address });
      if (S.scenario !== sc) return; // 待っている間に別のプランを開いた
      S.ymd = seasonalPoints(new Date().getFullYear()).winter.ymd; S.minutes = 720; C.applyHeights(); C.refreshAll(); renderScenList();
      const b = S.byId.get(x.b); if (!b) { toast('建物のデータを読み込めませんでした。もう一度押してください'); return; }
      C.selectBuilding(x.b); for (const id of [...(x.also || []), x.b]) if (!mmItem(id) && S.byId.get(id)) mmSet(S.byId.get(id), true); // 前に途中で止まったプランにも入れる
      const m = $('mbDetails'); m.open = true; C.reveal(m); renderRecess(); C.openSheet?.(true); requestAnimationFrame(() => m.scrollIntoView({ block: 'start', behavior: 'smooth' }));
      toast(isNew ? `検討プラン「${sc.name}」を作りました。階と部屋番号を選んでください` : `検討プラン「${sc.name}」を開きました`);
    } finally { mmBusy = false; }
  }
  for (const x of MM_LIST) { const bt = el('button', null, x.name); bt.type = 'button'; bt.append(el('small', null, x.note), el('small', null, mmYm(x))); bt.addEventListener('click', () => mmOpen(x)); $('mmList').append(bt); }
  function renderModel(b) {
    const box = $('mbModel'), on = b && mmItem(b.id), name = b && MANSIONS[b.id]; box.replaceChildren(); box.hidden = !name; if (!name) return;
    mmLoad(name); const d = mmData[name];
    box.append(el('div', 'sub-h', `分譲時の図面から作った形${d ? `：${d.name}` : ''}`)); if (!d) { box.append(el('p', 'hint', '読み込んでいます…')); return; }
    const btn = (t, f, cls) => { const x = el('button', cls || null, t); x.type = 'button'; x.addEventListener('click', f); return x; };
    if (!on) { box.append(el('p', 'hint', `${d.source}の寸法で、各階の形・バルコニー・仕切り板・戸境壁・窓・玄関ドアを入れます。`), btn('図面の形に置き換える', () => mmSet(b, true), 'primary full')); return; }
    const n = d.levels.length, lo = Math.min(...d.units.map((u) => u.f[0])); mmF = Math.min(n, Math.max(lo, mmF ?? 2));
    const chips = el('div', 'chips'); for (let k = lo; k <= n; k++) chips.append(btn(`${k}階`, () => { mmF = k; renderModel(b); }, k === mmF ? 'on' : null));
    const us = d.units.filter((u) => u.f[0] <= mmF && mmF <= u.f[1]), sel = el('select', 'full'); if (!us.some((u) => u.no === mmNo)) mmNo = us[0].no;
    for (const u of us) { const o = el('option', null, `${mmF}${String(u.no).padStart(2, '0')}号室（${mmType(u)}）`); o.value = String(u.no); sel.append(o); } sel.value = String(mmNo); sel.setAttribute('aria-label', '部屋番号'); sel.addEventListener('change', () => { mmNo = Number(sel.value); });
    const go = (only) => mmRoom(S.byId.get(b.id), mmF, us.find((u) => u.no === mmNo), only), rw = el('div', 'row wrap'); rw.append(btn('この部屋を見る', () => go(true), 'primary'), btn('この部屋も足す', () => go(false)), btn('元の形に戻す', () => mmSet(b, false)));
    box.append(el('span', 'hint', '階と部屋番号'), chips, sel, rw, el('p', 'hint', `「この部屋を見る」は、ほかの部屋の窓を外して、選んだ部屋の窓だけにします。形は${d.source}の寸法です。${d.topText || `窓の高さは図面に数字がないため、${d.topNote || '梁の下の高さ'}（床から${d.winTop}m）を窓の上端としています。`}アルミの手すりは影を作らないものとしています。室内から眺めるときは、隣の住戸との戸境壁も出ます（間仕切り壁は入れていません）。完成した建物と違う所があるかもしれません。`));
rw.append(btn('この部屋の電気代・室温へ', () => { C.reveal($('mmCostSection')); C.openSheet?.(true); requestAnimationFrame(() => $('mmCostSection').scrollIntoView({ block: 'start', behavior: 'smooth' })); })); sel.addEventListener('change', () => mmTabs()); mmTabs();
  }

  let mmRun = 0;
  const mmRes = new Map(); // 部屋の形・日射の計算結果（周りの建物が変わったら捨てる）
  let mmResRef = null;
  /** マンションの「断熱性能」「電気代」のタブ：階・部屋番号と、その部屋の欄を出す。計算は「電気代」のタブが見えているときだけ */
  function mmTabs() {
    const ih = $('mmInsHost'), ch = $('mmCostHost'); if (!ih || !ch || S.viewOnly || !isMansion()) return;
    const w = winHost(), b = w?.mmodel ? w : S.byId.get(mmX()?.b), x = MM_LIST.find((q) => q.b === b?.id), d = b?.mmodel;
    if (!x || !d) { mmRun++; mmCloseFull(); for (const h of [ih, ch]) h.replaceChildren(el('p', 'hint', '図面を登録したマンションで使えます。「物件」のタブの一覧からマンションを選んでください。')); return; }
    const ks = [...new Set(d.units.flatMap((u) => Array.from({ length: u.f[1] - u.f[0] + 1 }, (_, i) => u.f[0] + i)))].sort((p, q) => p - q); if (!ks.includes(mmF)) mmF = ks.includes(2) ? 2 : ks[0];
    const us = d.units.filter((u) => u.f[0] <= mmF && mmF <= u.f[1]); if (!us.some((u) => u.no === mmNo)) mmNo = us[0].no; const un = us.find((u) => u.no === mmNo), ref = () => { MR.sel = null; MR.win = null; renderModel(winHost()); mmTabs(); };
    const pk = () => { const w2 = el('div', 'mm-pick'), mk = (list, v, f, t) => { const e = el('select'); e.setAttribute('aria-label', t); for (const [a, n] of list) { const o = el('option', null, n); o.value = String(a); e.append(o); } e.value = String(v); e.addEventListener('change', () => { f(Number(e.value)); ref(); }); return e; }; w2.append(el('b', null, x.name), mk(ks.map((v) => [v, `${v}階`]), mmF, (v) => { mmF = v; }, '階'), mk(us.map((u) => [u.no, `${mmF}${String(u.no).padStart(2, '0')}号室（${mmType(u)}）`]), mmNo, (v) => { mmNo = v; }, '部屋番号')); return w2; };
    const ib = el('div', 'mm-heat'), cb = el('div', 'mm-heat'); ih.replaceChildren(pk(), ib); ch.replaceChildren(pk(), cb); mmEnergy({ ib, cb }, x, b, mmF, un);
  }
  /** 部屋の断熱（UA値。ib）と冷暖房の電気代・室温（cb）の欄 */
  function mmEnergy(hosts, x, b, k, un) {
    const { ib, cb } = hosts;
    const no = mmNo2(k, un), d = b.mmodel, run = ++mmRun, q = mmSpec(x, no), sf = mmSurf(d, un, k), n = q.o.n || mmPeople(sf.A);
    const op = (sel, list, v) => { for (const [a, t] of list) { const o = el('option', null, t); o.value = a; sel.append(o); } sel.value = v; return sel; }, row = (t, s) => { const l = el('label', 'mm-row'); l.append(el('span', null, t), s); return l; }, redo = () => mmEnergy(hosts, x, S.byId.get(b.id), k, un), put = (o) => { mmSet1(no, o); redo(); renderWindows(); };
    const sE = op(el('select'), MM_ERA.filter((e, i) => i < MM_ERA.length - 1 || e === q.e0).map((e) => [e.k, `${e.name}（外壁U ${e.wall.toFixed(2)}）${e === q.e0 ? '＝築年月からの想定' : ''}`]), q.e.k);
    const wd = x.known.win || q.e0.win, sW = op(el('select'), Object.entries(MM_WIN).map(([a, w]) => [a, `${w.name}（U ${w.u.toFixed(2)}）${a === wd ? (x.known.win ? `＝${x.known.winBy}` : '＝築年月からの想定') : ''}`]), q.wk);
    const sA = op(el('select'), [['0', '損失0（隣も同じくらいの室温）＝初期値'], ['1', `少し逃げる（係数${MM_ADJ}。隣が空室など）`]], q.adj ? '1' : '0'), sN = op(el('select'), [1, 2, 3, 4, 5, 6].map((v) => [String(v), `${v}人${v === mmPeople(sf.A) ? '＝面積からの想定' : ''}`]), String(n));
    const rm = MM_RUN[q.o.run] ? q.o.run : 'std', sR = op(el('select'), Object.entries(MM_RUN).map(([a, t]) => [a, `${t}${a === 'std' ? '＝初期値' : ''}`]), rm); sR.addEventListener('change', () => put({ run: sR.value === 'std' ? null : sR.value }));
    sE.addEventListener('change', () => put({ era: sE.value === q.e0.k ? null : sE.value })); sW.addEventListener('change', () => put({ win: sW.value === wd ? null : sW.value }));
    sA.addEventListener('change', () => put({ adj: sA.value === '1' ? 1 : null }));
    sN.addEventListener('change', () => put({ n: Number(sN.value) === mmPeople(sf.A) ? null : Number(sN.value) }));
    const wins = un.win.filter((w) => w.t !== 'door'), aWin = wins.reduce((t, w) => t + w.w * (w.h ?? d.winH[w.t]), 0), dr = un.win.find((w) => w.t === 'door'), aDoor = dr ? dr.w * (dr.h || 2) : un.door ? Math.hypot(un.door[2] - un.door[0], un.door[3] - un.door[1]) * 2 : 0;
    const LA = [0, MM_ADJ].map((a) => mmLoss(sf, q.sp, a, aWin, aDoor, !dr)), L = LA[q.adj ? 1 : 0], inR = aWin > 0 ? un.win.reduce((t, w, i) => { if (w.t === 'door') return t; const iw = mmInw(no, q.o.va?.[i]?.w); return t + (w.w * (w.h ?? d.winH[w.t]) * inwU(q.w.u, iw)) / q.w.u; }, 0) / aWin : 1, inN = un.win.filter((w, i) => w.t !== 'door' && mmInw(no, q.o.va?.[i]?.w)).length, uaL = LA[q.a0 ? 0 : 1], ua1 = uaL.ua - (uaL.p.win * (1 - inR)) / sf.total, pos = [sf.up.ext > sf.A * 0.5 ? '最上階・上が屋上' : '', sf.dn.ext + sf.dn.com > sf.A * 0.5 ? '下が住戸でない' : '', sf.faces.filter((f) => f.L > 4).length > 2 ? '角・端の部屋' : ''].filter(Boolean).join('・') || '上下左右が住戸の部屋（中住戸）';
    const out = el('div', 'mm-out'), ua = el('div', 'mm-ua'); ua.append(el('b', null, `UA値 約${ua1.toFixed(2)}`), el('span', null, ` ${no}号室・${(un.area || sf.A).toFixed(1)}㎡・${pos}${inN ? `・内窓${inN}か所（なしなら ${uaL.ua.toFixed(2)}）` : ''}`));
    const own = Object.keys(q.o).filter((v) => !MM_RK.includes(v)).length, rs = el('button', 'mini', '↺ 想定に戻す'); rs.type = 'button'; rs.disabled = !own; rs.addEventListener('click', () => { mmSet1(no, Object.fromEntries(Object.keys(q.o).filter((v) => !MM_RK.includes(v)).map((v) => [v, null]))); redo(); renderWindows(); }); // エアコン・ドア・設定温度はそのまま
    out.append(el('p', 'hint', '電気代を計算しています…'));
    const rmHost = el('div', 'rm-box mm-rooms'); if (!mmHasPlan(d, un)) { mmCloseFull(); C.V?.setACs?.([]); }
    ib.replaceChildren(el('div', 'sub-h', `${no}号室の断熱性能（目安）`), ua, el('p', 'hint', `${mmYm(x)}。${x.known.roof ? `${x.known.roof}。` : ''}`), row('断熱材', sE), row('窓', sW), rs, el('p', 'hint', '内窓は、「電気代」のタブの間取り図で窓を押すと、1か所ずつ足せます。'),
      el('p', 'hint', `外壁・屋上のU値は、柱・梁・床の端など熱の逃げやすい所も含めた年代ごとの想定で、当社ブログの「マンション Q値・UA値 計算ツール」と同じ値です。図面集に断熱材の厚さは書かれていません。2009年までに建ったマンションの窓は、当時の普及率から単板ガラスとみなしています。UA値は、隣の住戸との壁・床・天井の面積も含めて割る決まりのため、中住戸は小さく出ます（戸建てのUA値とは比べられません）。${q.a0 ? '外壁と窓が仕様基準以上の想定なので、UA値は隣の住戸との損失を0として出しています。' : `外壁か窓が仕様基準に届かない想定なので、UA値には決まりどおり隣の住戸との損失（係数${MM_ADJ}）を入れています。`}`));
    const vaBox = el('div');
    cb.replaceChildren(rmHost, el('div', 'sub-h', '家全体を冷暖房したときの電気代（目安）'), row('上下左右の住戸へ逃げる熱', sA), row('住む人数', sN), row('運転時間', sR), vaBox, out, el('p', 'hint', `断熱材「${q.e.name}」・窓「${q.w.name}」で計算しています。「断熱性能」のタブで変えられます。`));
    if (mmHasPlan(d, un)) rmHost.append(el('div', 'sub-h', '部屋ごとの室温・エアコン・電気代（目安）'), el('p', 'hint', '計算しています…')); else rmHost.remove();
    if (!cb.offsetParent) return; // 見えていないときは、タブを開いたときに計算する
    (async () => {
      if (mmResRef !== S.buildings) { mmRes.clear(); mmResRef = S.buildings; }
      const st = nearestMetpv(S.target.lat, S.target.lng), key = `${b.id}|${no}`, alive = () => run === mmRun && cb.isConnected && S.buildings === mmResRef;
      let D = mmRes.get(key);
      if (!D) {
        const [temp, hum, sunH] = await Promise.all([loadTemp(st.code), loadHum(st.code), loadMetpv(st.code)]), W = [], P = mmXY(d), Z = P([0, 0]); let c = 0;
        for (const w of wins) { if (!alive()) return; const nw = mmWin(b, k, un, w), g = nw && windowGeom(b, nw); c++; if (!g) continue; const dm = winDims(nw); out.replaceChildren(el('p', 'hint', `窓の日射を計算中…（${c}/${wins.length}）`)); W.push({ i: un.win.indexOf(w), w: nw, az: g.normalAz, area: dm.w * dm.h, hr: heatGet(g, dm, st) || await heatRun(g, dm, st) }); }
        const face = []; // 外壁に当たる日射：同じ向きの窓があればその日射、なければ壁の真ん中で計算
        for (const f of sf.faces) {
          if (!alive()) return; const a = P([f.n[0], f.n[1]]), az = ((Math.atan2(a[0] - Z[0], a[1] - Z[1]) * 180) / Math.PI + 360) % 360, same = W.filter((v) => azDiff(v.az, az) < 20), o = new Float32Array(8760), add = (hr, r) => { for (let i = 0; i < 8760; i++) o[i] += (hr.dir[i] * hr.lit[i] + hr.dif[i]) * r; };
          if (f.L < 0.6) continue;
          if (same.length) { const t = same.reduce((s, v) => s + v.area, 0); for (const v of same) add(v.hr, v.area / t); } else { out.replaceChildren(el('p', 'hint', '外壁の日射を計算中…')); const m = P(f.m), n1 = [a[0] - Z[0], a[1] - Z[1]], g = { x: m[0] + n1[0] * 0.3, y: m[1] + n1[1] * 0.3, z: b.base + mmFl(d, k) + sf.h / 2, normalAz: az }, dm = { w: 2, h: 1.5 }; add(heatGet(g, dm, st) || await heatRun(g, dm, st), 1); }
          face.push({ f, o });
        }
        const FL = face.reduce((s, v) => s + v.f.L, 0), wall = new Float32Array(8760), roof = new Float32Array(8760); for (const v of face) for (let i = 0; i < 8760; i++) wall[i] += (v.o[i] * v.f.L) / FL;
        for (let i = 0; i < 8760; i++) roof[i] = ((sunH[i] + sunH[8760 + i]) / 100) * (1e6 / 3600);
        D = { temp, hum, sunH, W, wall, roof }; if (!alive()) return; mmRes.set(key, D);
      }
      if (!alive()) return; if (!mmHasPlan(d, un)) vaBox.append(mmVaBox(q.o, un, D.W, (ch) => put(mmSetVa(no, ch))));
      const cp = { copH: 4, copC: 4, price: 32 }, sol = new Float32Array(8760), cutK = new Float32Array(8760), at = D.W.reduce((s, v) => s + v.area, 0) || 1;
      const scOf = (o) => { const sol = new Float32Array(8760), cutK = new Float32Array(8760); for (const v of D.W) { const a = mmAcc(o, v); for (let i = 0; i < 8760; i++) { const sh = mmShF(o, v.i, i); sol[i] += hrGain(v.hr, i) * q.w.eta * solarF(v.hr, i, a) * sh.f * v.area; cutK[i] += (v.area / at) * (1 - uF(v.hr, i, a) * sh.u); } } return { sol, cutK }; }, SC = scOf(q.o); sol.set(SC.sol); cutK.set(SC.cutK);
      const V = sf.A * CEIL_H, ppl = briRow(BRI_PEOPLE, n), vap = briRow(BRI_COOK_VAPOR, n), app = briHouseGain(n, sf.A), inT = [season.tH, season.tC, (season.tH + season.tC) / 2], cv = q.e.cval;
      const calc = (l, rn, noSun, sc = SC) => {
        const kw = 0.034 * l.p.wall, kr = 0.034 * l.p.roof, opq = new Float32Array(8760); for (let i = 0; i < 8760; i++) opq[i] = kw * D.wall[i] + kr * D.roof[i];
        const y = mmYear({ H: l.tot, winH: l.p.win, cutK: sc.cutK, sol: noSun ? new Float32Array(8760) : sc.sol, opq, inS: inT.map((T) => ppl.map((p, h) => p * psnS(T) + app[h])), inL: inT.map((T) => ppl.map((p, h) => p * psnL(T) + (vap[h] * 2501) / 3600)), temp: D.temp, hum: D.hum, V, ach: 0.5,
          leak: (dT, mo) => (cv * sf.A * Math.pow(0.0144 * LEAK_CP * LEAK_WIND[mo - 1] ** 2 + 0.0049 * Math.abs(dT), 1 / 1.5)) / 0.83, C: MM_CAP * sf.A, month: (i) => DOY_MONTH[Math.floor(i / 24)], tr: roomTemp, cool: isCoolM, tH: season.tH, tC: season.tC, xC: xSat(season.tC, 60), on: (i, cool) => rn === 'all' || (rn === 'am' ? cool || (i % 24 >= 7 && i % 24 < 9) || (i % 24 >= 16 && i % 24 < 21) : opOn(bldSlots({ opStd: true }, cool, isHol(i)), i % 24)), tUp: 25 });
        const h = (y.heat / cp.copH) * cp.price, c = ((y.coolS + y.coolL) / cp.copC) * cp.price; return { h, c, t: h + c, mon: y.mon.map((v) => ({ h: v.h, cs: v.c, cl: 0 })) };
      };
      const yen = (v) => `約${(Math.round(v / 100) * 100).toLocaleString()}円`, MK = Object.keys(MM_RUN), R = LA.map((l) => MK.map((m) => calc(l, m))), sl = q.adj ? 1 : 0, now = R[sl][MK.indexOf(rm)], e1 = MM_ERA[MM_ERA.findIndex((v) => v.wall === q.e.wall) - 1], low = e1 ? calc(mmLoss(sf, { ...q.sp, wall: e1.wall, roof: e1.roof, base: e1.base }, q.adj, aWin, aDoor, !dr), rm) : null, big = el('div', 'mm-cost'); big.append(el('b', null, `1年の冷暖房費 ${yen(now.t)}${low ? `〜${yen(low.t).slice(1)}` : ''}`), el('span', null, `（暖房 ${yen(now.h)}・冷房 ${yen(now.c)}／${MM_RUN[rm]}${low ? `。高い方は、断熱が1段階低い「${e1.name}」だった場合の合計` : ''}）`));
      const tb = el('table', 'load-table'), hd = el('tr'); for (const t of ['上下左右の住戸', 'UA値', '間歇運転', '冷房24時間・暖房朝夕', '24時間運転']) hd.append(el('th', null, t)); tb.append(hd);
      LA.forEach((l, i) => { const tr = el('tr', i === sl ? 'sum' : null); for (const t of [i ? '少し逃げる' : '損失0', l.ua.toFixed(2), ...R[i].map((v) => yen(v.t))]) tr.append(el('td', null, t)); tb.append(tr); });
      const wr = el('div', 'load-table-wrap'); wr.append(tb);
      const pt = { ...L.p, win: L.p.win * inR }, ptT = L.tot - L.p.win * (1 - inR), sh = [['窓', pt.win], ['外壁', pt.wall], ['屋上', pt.roof], ['床（下が住戸でない所）', pt.floor], ['玄関ドア', pt.door], ['屋内の共用部', pt.com], ['隣の住戸', pt.adj]].filter((v) => v[1] > 0.5).sort((a, c) => c[1] - a[1]).map(([t, v]) => `${t} ${Math.round((v / ptT) * 100)}%`).join('・');
      out.replaceChildren(big, wr, mmMon(now.mon, cp, `${MM_RUN[rm]}・${q.adj ? '少し逃げる' : '損失0'}`, { sunIn: monSum([sol]), off: () => calc(LA[sl], rm, true).mon.map((M) => ({ h: M.h, c: M.cs })) }), ...(mmHasPlan(d, un) ? [] : [mmSaveTab(q.o, D.W, cp, (o2) => calc(LA[sl], rm, false, scOf(o2)).mon.map((M) => ({ h: M.h, c: M.cs + M.cl })), `${key}|${rm}|${sl}|${JSON.stringify([q.o, n, season])}`)]), el('p', 'hint', '「損失0」は隣も同じように冷暖房しているとき、「少し逃げる」は隣が空室・留守がちのときの目安です。家全体を冷暖房した場合の金額です。エアコンだけで冷暖房している実際の中住戸1戸の電気代（3年分）から推計した冷暖房費は、「損失0・間歇運転」の計算の約1.3倍で、特に冷房が多めでした。断熱材の想定、隣への熱の逃げ方、エアコンの実際の効率で変わるので、少なめに出る目安として見てください。'), el('p', 'hint', `熱の逃げる割合：${sh}（換気・すき間風は別）`), el('p', 'hint', `暖房${season.tH}℃・冷房${season.tC}℃、家全体をエアコンで冷暖房。間歇運転は ${stdTxt(STD_AC.main.h)}。暖房朝夕は7〜9時・16〜21時。エアコンの効率（COP）4、電気代32円/kWh、換気0.5回/h、C値${cv}（想定）、カーテン・シェード・内窓は、窓ごとの設定どおり。熱容量は床面積1㎡あたり${MM_CAP}kJ/K（想定）。気象は NEDO METPV-20「${st.name}」。床暖房・給湯などの光熱費は含みません。`));
      if (mmHasPlan(d, un)) { await breathe(); if (alive()) mmRooms(rmHost, { b, d, k, un, no, q, sf, n, D, W: D.W, L, cv, cp, st, key: `${key}|${JSON.stringify([q.o.era, q.o.win, q.o.adj, n])}`, }); }
    })().catch((e) => { if (e?.message === 'stale' || run !== mmRun) return; console.warn(e); out.replaceChildren(el('p', 'hint', '電気代を計算できませんでした。もう一度部屋を選んでください。')); });
  }
  // ---------- マンションの部屋ごとの室温とエアコン（間取りのデータがある部屋だけ。計算は一戸建てと同じ simulateRooms） ----------
  const MM_RK = ['va', 'ac', 'dr', 'ds', 'tN', 'nb', 'hu', 'ch', 'cc', 'yr', 'tH', 'tC']; // 部屋ごとの保存（mmTh）のうち、エアコン・ドア（dr：まとめて、ds：1か所ずつ）・隣の住戸の冬の室温・設定温度
  // 隣・上下の住戸から伝わる熱（部屋ごとの室温だけ）：戸境壁はコンクリート18cm（1÷(0.11＋0.18÷1.6＋0.11)）、床・天井は二重床・二重天井の想定。隣の室温は冬 tN（初期値20℃）、冷房の月27℃、そのほか23℃
  const MM_NB = { wall: 3.0, slab: 1.4, tN: 20, tC: 27, tM: 23 }, MR_NB = { all: { name: '全部の部屋で冷暖房', d: 0 }, cor: { name: '廊下側の部屋は冷暖房なし', d: 3 }, off: { name: '空室・留守がち', d: 5 } }, mrTN = (o) => (o.tN === 0 ? null : o.tN ?? MM_NB.tN); // 0：考えない。MR_NB：住戸ごとの使い方（冷暖房していない部屋は、冬は隣の室温より d℃低く、夏は2℃高いとみなす）
  const mmHasPlan = (d, un) => !!d?.plans?.[un.type];
  const MR = { doy: null, hour: 6, mode: 'op', full: false, edit: false, door: false, sun: true, list: false, nlist: false, vlist: false, win: null, sel: null, top: 0 }; let mrPlay = null, mrFull = null; const mrSim = new Map();
  function mmCloseFull() { if (mrPlay) { clearInterval(mrPlay); mrPlay = null; } mrFull?.remove(); mrFull = null; MR.full = false; }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && mrFull) { mmCloseFull(); mmTabs(); } });
  let mrDraw = null; addEventListener('resize', () => { if (mrFull) mrDraw?.(); }); // 画面の向き・大きさが変わったら描き直す
  // エアコンの運転時間の初期値。'603'：603号室の実際の稼働時間（室温と電気代を実績と照らし合わせるための仮の初期値。2026年12月30日）、'std'：省エネ基準の時間割。照らし合わせが済んだら 'std' に戻す
  const MR_DEF = '603', MR_DEFS = { std: () => ({ h: { m: 'std' }, c: { m: 'std' } }), 603: (r) => (r.name === 'LDK' ? { h: { m: 'cus', s: [[6, 9], [16, 22]] }, c: { m: 'all' } } : r.name === '寝室1' ? { h: { m: 'off' }, c: { m: 'cus', s: [[20, 9]] } } : r.name === '寝室2' ? { h: { m: 'cus', s: [[19, 22]] }, c: { m: 'off' } } : { h: { m: 'off' }, c: { m: 'off' } }) };
  /** その部屋のエアコンの設定。初期値は、居室に1台ずつ（位置は間取り図の表記）、時間は MR_DEF */
  const mrAC = (R, o, r) => { const a = o.ac?.[r.key] || {}, p = R.plan.ac?.[r.name]; return { on: a.on ?? isLiving(r.name), wall: a.wall || p?.[0], pos: a.pos ?? p?.[1], dw: a.dw, dep: a.dep, h: a.h || MR_DEFS[MR_DEF](r).h, c: a.c || MR_DEFS[MR_DEF](r).c }; };
  /** ドアの開け閉め：1か所ずつの設定 → まとめた設定（トイレ・収納を除く） → 自動 */
  const mrShut = (R, x) => [R.rooms[x.r1], R.rooms[x.r2]].some((r) => r.name === 'トイレ' || roomKind(r.name) === 'store');
  const mrSt = (R, o, x) => (DOOR_ST[o.ds?.[x.id]] ? o.ds[x.id] : o.dr && !mrShut(R, x) ? o.dr : 'auto');
  const mmNbKey = (u, un, up) => `${u.no}|${up}`; // 隣の住戸の設定の名前（up：1 上の階・-1 下の階・0 同じ階）
  const mrStd = (r) => STD_AC[r.name === '子供部屋' ? 'kid' : roomKind(r.name) === 'bed' ? 'bed' : 'main'];
  const mrOn = (r, v, h, cool, hol) => (v.m === 'std' ? mrStd(r)[cool ? 'c' : 'h'][hol ? 1 : 0][h] === '1' : v.m === 'all' ? true : v.m === 'off' ? false : opOn(v.s, h));
  const mrTxt = (r, v, cool, hol) => (v.m === 'all' ? '24時間' : v.m === 'off' ? '使わない' : opTxt(v.m === 'std' ? hmRuns(mrStd(r)[cool ? 'c' : 'h'][hol ? 1 : 0]) : v.s));
  /** 1時間ごとの熱（W）の表をまとめて、月ごとの kWh に */
  const monSum = (as) => { const m = new Array(12).fill(0); for (const a of as) for (let i = 0; i < 8760; i++) m[DOY_MONTH[Math.floor(i / 24)] - 1] += a[i] / 1000; return m; };
  /** 窓の日射の分（月ごと）：いまの計算と、窓の日射を0にした計算の差。sunIn：窓から入る熱、base：いまの {h,c}（kWh）、off()：日射なしの {h,c}。画面に見えたときに計算する（スマホで重くならないように） */
  function sunTab({ sunIn, base, off, cp, title }) {
    const w = el('div', 'sun-tab'), out = el('div'), kw = (v) => Math.round(v).toLocaleString(), sg = (v, t) => (Math.abs(v) < 0.5 ? `0${t}` : `${v > 0 ? '+' : '−'}${kw(Math.abs(v))}${t}`), yn = (v) => { const y = Math.round(v / 10) * 10; return y ? `${y > 0 ? '+' : '−'}${Math.abs(y).toLocaleString()}円` : '0円'; };
    out.append(el('p', 'hint', '日射の分を計算中…'));
    w.append(el('div', 'heat-sub', `窓の日射の分（${title}）`), out);
    const run = () => {
      const o = off(), tb = el('table', 'load-table'), hd = el('tr'), S2 = { h: [0, 0, 0], c: [0, 0, 0] }; for (const t of ['月', '冷暖房', '窓から入る熱', '負荷 kWh', '電気代']) hd.append(el('th', null, t)); tb.append(hd);
      for (let k = 0; k < 12; k++) { if (roomTemp(k + 1) == null) continue; const c = isCoolM(k + 1), q = c ? 'c' : 'h', dL = base[k][q] - o[k][q], dY = (dL / (c ? cp.copC : cp.copH)) * cp.price, tr = el('tr', q); S2[q][0] += sunIn[k]; S2[q][1] += dL; S2[q][2] += dY; for (const t of [`${k + 1}月`, c ? '冷房' : '暖房', kw(sunIn[k]), sg(dL, ''), yn(dY)]) tr.append(el('td', null, t)); tb.append(tr); }
      for (const [q, t] of [['h', '暖房'], ['c', '冷房']]) { const tr = el('tr', 'sum'); for (const x of ['計', t, kw(S2[q][0]), sg(S2[q][1], ''), yn(S2[q][2])]) tr.append(el('td', null, x)); tb.append(tr); }
      const wr = el('div', 'load-table-wrap'), sC = base.reduce((t, v, k) => t + (isCoolM(k + 1) ? v.c : 0), 0), sH = base.reduce((t, v, k) => t + (roomTemp(k + 1) != null && !isCoolM(k + 1) ? v.h : 0), 0); wr.append(tb);
      out.replaceChildren(wr, el('div', 'heat-sub', `いまの計算と、窓の日射を0にした計算の差です（上の表の金額には、もう入っています）。${sC > 0.5 ? `冷房の負荷（除湿の分を除く）のうち、窓の日射で増えた分は約${Math.round((S2.c[1] / sC) * 100)}%です。` : ''}${sH - S2.h[1] > 0.5 ? `暖房の負荷は、窓の日射で約${Math.round((-S2.h[1] / (sH - S2.h[1])) * 100)}%減っています。` : ''}窓から入る熱がそのまま負荷の差にならないのは、つけていない時間に入る熱や、窓を開けて逃がす熱があるためです。`));
    };
    let io = null; io = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; io.disconnect(); setTimeout(() => { try { if (w.isConnected) run(); } catch (e) { console.warn(e); out.replaceChildren(); } }, 60); }, { rootMargin: '150px' }); io.observe(w);
    return w;
  }
  /** 窓の対策（内窓・すだれ系・カーテン系）で減らせる負荷と電気代の表。groups：[{ name, none（その種類を何も付けない設定）, rows:[{ name, p（設定）, cur（いまこの設定か） }] }]、
   *  run(p)：全部の窓に設定 p を重ねて計算した1年の { h 暖房, c 冷房 }（kWh）。画面に見えたときに、1行ずつ計算する */
  function saveTab({ groups, run, cp, note }) {
    const w = el('div', 'save-tab'), tb = el('table', 'load-table save-table'), hd = el('tr'), kw = (v) => (Math.abs(v) < 0.5 ? '0' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v)).toLocaleString()}`), yn = (v) => { const y = Math.round(v / 100) * 100; return y ? `${y > 0 ? '+' : '−'}${Math.abs(y).toLocaleString()}円` : '±0円'; };
    for (const t of ['対策', '暖房 kWh', '冷房 kWh', '電気代']) hd.append(el('th', null, t)); tb.append(hd);
    const jobs = []; for (const g of groups) { const tr = el('tr', 'grp'), td = el('td', null, g.name); td.colSpan = 4; tr.append(td); tb.append(tr); const G = { g, rows: [] }; jobs.push(G); for (const r of g.rows) { const t2 = el('tr', r.cur ? 'cur' : null), cs = [el('td', null, r.cur ? `${r.name}（いまの設定）` : r.name), el('td', null, '…'), el('td', null, ''), el('td', null, '')]; t2.append(...cs); tb.append(t2); G.rows.push({ r, cs }); } }
    const wr = el('div', 'load-table-wrap'); wr.append(tb);
    w.append(el('div', 'sub-h', '窓の対策で減らせる負荷と電気代（1年）'), wr, el('p', 'heat-sub', `すべての窓（玄関ドアを除く）に付けたときと、その種類を何も付けないときの差です。ほかの種類は、いまの設定のままで計算しています。マイナスが減る分です。負荷はエアコンが部屋に出し入れする熱、電気代はその熱を効率（COP 暖房${cp.copH}・冷房${cp.copC}）で割った電気の分です。${note}いくつか一緒に付けたときの効果は、足し算どおりにはなりません。品物代・工事費は入っていません。`));
    const go = async () => { for (const { g, rows } of jobs) { await breathe(); if (!w.isConnected) return; const b0 = run(g.none); for (const { r, cs } of rows) { await breathe(); if (!w.isConnected) return; const a = run(r.p), dh = a.h - b0.h, dc = a.c - b0.c; cs[1].textContent = kw(dh); cs[2].textContent = kw(dc); cs[3].textContent = yn((dh / cp.copH + dc / cp.copC) * cp.price); } } };
    const io = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; io.disconnect(); setTimeout(() => go().catch((e) => { console.warn(e); for (const { rows } of jobs) for (const { cs } of rows) if (cs[1].textContent === '…') cs[1].textContent = '−'; }), 60); }, { rootMargin: '100px' }); io.observe(w);
    return w;
  }
  const SV_IN = [['lace', 'lace', 'レースカーテン（昼も夜も閉める）'], ['none', 'thick', '厚手カーテン（夜だけ閉める）'], ['none', 'honey', 'ハニカムシェード（夜だけ閉める）'], ['honey', 'honey', 'ハニカムシェード（昼も夜も閉める）']];
  const sumHC = (mon) => mon.reduce((t, M, k) => (roomTemp(k + 1) == null ? t : isCoolM(k + 1) ? { h: t.h, c: t.c + M.c } : { h: t.h + M.h, c: t.c }), { h: 0, c: 0 });
  /** マンション：calcO(o) は、部屋の設定 o での月ごとの { h, c } */
  function mmSaveTab(o, W, cp, calcO, key) {
    const no = W[0]?.w.room, now = W.map((v) => mmVaNow(o, v)), all = (f) => now.length > 0 && now.every(f), run = (p) => { const va = Object.fromEntries(W.map((v) => { const a = { ...mmVa(o, v.i), ...p }; if (p.o === 'none') { delete a.o; delete a.m; } else if (p.o) a.m = mmVa(o, v.i).m || [7, 10]; if (a.w === 'none') delete a.w; return [v.i, a]; })), id = `${key}|${JSON.stringify(va)}`; if (!svC.has(id)) { if (svC.size > 300) svC.clear(); svC.set(id, sumHC(calcO({ ...o, va }))); } return svC.get(id); };
    return saveTab({ cp, run, note: 'すだれ・外付けブラインドは、窓ごとに決めた「かける月」（初めは7〜10月）だけ、昼も夜もかけたままとしています。', groups: [
      { name: 'カーテン系', none: { d: 'none', n: 'none' }, rows: SV_IN.map(([d, n, name]) => ({ name, p: { d, n }, cur: all((v) => v.day === d && v.night === n) })) },
      { name: 'すだれ系（外側）', none: { o: 'none' }, rows: ['sudare', 'eblind'].map((k) => ({ name: MM_OUT[k], p: { o: k }, cur: all((v) => v.out === k) })) },
      ...(mmHasIn(no) ? [] : [{ name: '内窓（樹脂）', none: { w: 'none' }, rows: Object.keys(INW).filter((k) => k !== 'none').map((k) => ({ name: INW[k].name, p: { w: k }, cur: all((v) => v.inw === k) })) }])] });
  }
  const svC = new Map();
  /** 月ごとの冷暖房負荷と電気代（棒と表。戸建ての「月ごとの電気代」と同じ形）。mon：月ごとの { h 暖房, cs 冷房・顕熱, cl 冷房・潜熱 }（kWh） */
  function mmMon(mon, cp, title, sun) {
    const w = el('div', 'mm-mon'), kw = (v) => Math.round(v).toLocaleString(), yen = (v) => `約${(Math.round((v * cp.price) / 10) * 10).toLocaleString()}円`, mx = Math.max(0.001, ...mon.map((M) => Math.max(M.h, M.cs + M.cl))), bar = el('div', 'heat-bars2 load-mon'), tb = el('table', 'load-table'), hd = el('tr');
    mon.forEach((M, k) => { const c = el('div', 'hb'), up = el('div', 'up'), dn = el('div', 'dn'), s1 = el('div', 'stk'), s2 = el('div', 'stk dstk'), b = (cl, v) => { const x = el('i', cl); x.style.height = `${(v / mx) * 100}%`; return x; }; s1.append(b('cl', M.cl), b('cs', M.cs)); s2.append(b('hh', M.h)); up.append(s1); dn.append(s2); c.append(up, dn, el('span', null, String(k + 1))); bar.append(c); });
    for (const t of ['月', '冷暖房', '負荷 kWh', '電気 kWh', '電気代', '1日あたり']) hd.append(el('th', null, t)); tb.append(hd); let sL = 0, sE = 0;
    mon.forEach((M, k) => { if (roomTemp(k + 1) == null) return; const cool = isCoolM(k + 1), L = cool ? M.cs + M.cl : M.h, E = L / (cool ? cp.copC : cp.copH), dm = DOY_MONTH.filter((v) => v === k + 1).length, tr = el('tr', cool ? 'c' : 'h'); sL += L; sE += E; for (const t of [`${k + 1}月`, cool ? '冷房' : '暖房', kw(L), kw(E), yen(E), yen(E / dm)]) tr.append(el('td', null, t)); tb.append(tr); });
    const ft = el('tr', 'sum'); for (const t of ['合計', '', kw(sL), kw(sE), yen(sE), '']) ft.append(el('td', null, t)); tb.append(ft); const tw = el('div', 'load-table-wrap'); tw.append(tb);
    w.append(el('div', 'sub-h', '月ごとの冷暖房負荷と電気代'), el('div', 'heat-sub', `${title}。棒は冷暖房の量（上＝冷房、下＝暖房）`), bar, tw, el('div', 'heat-sub', `負荷はエアコンが部屋に出し入れする熱、電気はそれをCOPで割った量です。${mon.map((_, k) => k + 1).filter((m) => roomTemp(m) == null).map((m) => `${m}月`).join('・')}は冷暖房しない月としています。`)); if (sun) w.append(sunTab({ ...sun, cp, title, base: mon.map((M) => ({ h: M.h, c: M.cs })) })); return w;
  }
  // 気象の年：平年（NEDO METPV-20）の1時間ごとの気温を、東京の月平均気温（気象庁 ClimatView）に合わせてずらす。湿度は相対湿度を同じとして絶対湿度を直す。日射は平年のまま。値は1〜12月（11・12月は前の年）
  const MM_YR = { y25: { name: '2024年11月〜2025年10月（猛暑）', t: [6.6, 6.5, 10.7, 15.6, 19.2, 24.7, 28.4, 29.6, 26.5, 18.5, 13.7, 8.1] }, y26: { name: '2025年11月〜2026年10月', t: [6.1, 8.0, 11.0, 16.6, 20.4, 21.5, 27.2, 26.7, 22.7, 19.9, 12.8, 8.4] } }, mmYrC = new Map();
  function mmWeather(D, yr) {
    const Y = MM_YR[yr]; if (!Y) return D; let m = mmYrC.get(D); if (!m) mmYrC.set(D, m = {}); if (m[yr]) return m[yr];
    const sum = new Array(12).fill(0), cnt = new Array(12).fill(0), mo = (i) => DOY_MONTH[Math.floor(i / 24)] - 1; for (let i = 0; i < 8760; i++) { sum[mo(i)] += D.temp[i]; cnt[mo(i)]++; }
    const es = (T) => 10 ** ((7.5 * T) / (T + 237.3)), sh = Y.t.map((t, k) => t - sum[k] / cnt[k]), mv = (a) => { const o = new Float32Array(8760); for (let i = 0; i < 8760; i++) o[i] = a[i] + sh[mo(i)]; return o; }, temp = mv(D.temp), hum = new Float32Array(8760); if (D.temp.h24) temp.h24 = mv(D.temp.h24); for (let i = 0; i < 8760; i++) hum[i] = (D.hum[i] * es(temp[i])) / es(D.temp[i]);
    if (mmYrC.size > 12) { mmYrC.clear(); mmYrC.set(D, m); } return (m[yr] = { ...D, temp, hum });
  }
  /** 1年分の室温と電気代。X：mmEnergy からの値 */
  function mmSim(X, R, mode, noSun) { // noSun：窓の日射を0にした計算（日射の分を出すため）
    const { d, un, q, sf, n: np, D, W, L, cv, cp } = X, rooms = R.rooms, n = rooms.length, o = q.o, tH = o.tH ?? season.tH, tC = o.tC ?? season.tC, A = rooms.reduce((t, r) => t + r.area, 0) || 1, fA = rooms.map((r) => r.area / A);
    const ex = mmExtLen(R, un, sf.faces), rOf = new Map(); for (const r of rooms) for (const w of r.wins) rOf.set(w.i, r.id);
    const winUA = new Array(n).fill(0), winA = new Array(n).fill(0), doorUA = new Array(n).fill(0), at = W.reduce((t, v) => t + v.area, 0) || 1, sol = rooms.map(() => new Float32Array(8760)), opq = rooms.map(() => new Float32Array(8760)), cut = rooms.map(() => new Float32Array(8760));
    W.forEach((v, j) => { const r = rOf.get(v.i) ?? 0, u = (L.p.win * v.area) / at, a = mmAcc(o, v); winUA[r] += u; winA[r] += v.area; for (let i = 0; i < 8760; i++) { const sh = mmShF(o, v.i, i); if (!noSun) sol[r][i] += hrGain(v.hr, i) * q.w.eta * solarF(v.hr, i, a) * sh.f * v.area; cut[r][i] += u * (1 - uF(v.hr, i, a) * sh.u); } });
    un.win.forEach((w, i) => { if (w.t === 'door') { const r = rOf.get(i) ?? 0; doorUA[r] = L.p.door; winA[r] += w.w * (w.h || 2); } }); if (!doorUA.some((v) => v > 0)) { const r = rooms.find((v) => roomKind(v.name) === 'hall') || rooms[0]; doorUA[r.id] = L.p.door; }
    const wl = rooms.map((r, i) => Math.max(0, ex[i] * sf.h - winA[i])), ws = wl.reduce((t, v) => t + v, 0) || 1, wallUA = wl.map((v) => (L.p.wall * v) / ws), fE = wl.map((v, i) => v + winA[i]), eS = fE.reduce((t, v) => t + v, 0) || 1;
    for (let r = 0; r < n; r++) { const kw = 0.034 * wallUA[r], kr = 0.034 * L.p.roof * fA[r]; for (let i = 0; i < 8760; i++) opq[r][i] = kw * D.wall[i] + kr * D.roof[i]; }
    const UA = rooms.map((r, i) => winUA[i] + doorUA[i] + wallUA[i] + (L.p.roof + L.p.floor + L.p.com + (mrTN(o) == null ? L.p.adj : 0)) * fA[i]), tN = mrTN(o);
    // 隣・上下の住戸との熱の出入り（W/K）と、冬・夏の隣の室温の平均からのずれ（冷暖房していない部屋と接する分）
    const N = mmNbr(R, d, un, X.k), nbG = new Array(n).fill(0), nbW = new Array(n).fill(0), nbS = new Array(n).fill(0), addN = (u, up, arr, U) => { const m = MR_NB[o.nb?.[mmNbKey(u, un, up)]] ? o.nb[mmNbKey(u, un, up)] : 'all'; arr.forEach((v, r) => { const g = v * U, off = m === 'off' || (m === 'cor' && N.cor[r]); nbG[r] += g; if (off) { nbW[r] += g * MR_NB[m].d; nbS[r] += g * 2; } }); };
    if (tN != null) { for (const v of N.side) addN(v.u, 0, v.L.map((l) => l * sf.h), MM_NB.wall); for (const v of N.up) addN(v.u, 1, v.A, MM_NB.slab); for (const v of N.dn) addN(v.u, -1, v.A, MM_NB.slab); }
    for (let r = 0; r < n; r++) UA[r] += nbG[r]; // 隣との出入りは「外気との損失＋（隣の室温−外気温）分の熱」として入れる（足すと、隣の室温との差で伝わる熱になる）
    // 加湿：水の蒸発で奪われる熱（加湿器の電気の熱を引いた残り）。暖房する月に、1日中同じ量とみなす
    const hu = Object.entries(o.hu || {}).map(([key, v]) => ({ r: rooms.find((q) => q.key === key), L: v.L || 0, m: MM_HUM[v.m] || MM_HUM.eva })).filter((v) => v.r && v.L > 0), huW = new Array(n).fill(0); let huE = 0; for (const v of hu) { huW[v.r.id] += (v.L * (MM_VAP - v.m.e) * 1000) / 24; huE += v.L * v.m.e; }
    // 人・家電・照明の熱：一戸建てと同じ分け方（夜は寝室、ほかはLDK）
    const kOf = (r) => (roomKind(r.name) === 'main' ? 0 : roomKind(r.name) === 'bed' ? 1 : 2), aK = [0, 1, 2].map((k) => rooms.filter((r) => kOf(r) === k).reduce((t, r) => t + r.area, 0)), app = briRooms(BRI_APP, np), li = briRooms(BRI_LIGHT, np), ppl = briRow(BRI_PEOPLE, np), vap = briRow(BRI_COOK_VAPOR, np), beds = rooms.filter((r) => kOf(r) === 1), main = rooms.find((r) => kOf(r) === 0) || rooms[0];
    const inT = [tH, tC, (tH + tC) / 2].map((T) => rooms.map((r) => Array.from({ length: 24 }, (_, h) => { const k = kOf(r), p = ppl[h] * psnS(T), night = (h >= 23 || h < 6) && beds.length; return li[k][h] * r.area + (app[k][h] * r.area) / aK[k] + (night ? (beds.includes(r) ? p / beds.length : 0) : r === main ? p : 0); })));
    const ss = (i) => { const m = DOY_MONTH[Math.floor(i / 24)], t = roomTemp(m); return { heat: t != null && !isCoolM(m), cool: t != null && isCoolM(m) }; }, SS = Array.from({ length: 365 }, (_, i) => ss(i * 24)), sOf = (i) => SS[Math.floor(i / 24)];
    const links = R.links.map((v) => { const dw = R.doors.filter((x) => (x.r1 === v.a && x.r2 === v.b) || (x.r1 === v.b && x.r2 === v.a)).reduce((t, x) => t + x.w, 0); return { a: v.a, b: v.b, G: U_PART * Math.max(0, v.wallL - dw) * CEIL_H }; }).filter((v) => v.G > 0);
    const doors = R.doors.map((x) => ({ ...x, st: mrSt(R, o, x) })); doors.forEach((x) => links.push({ a: x.r1, b: x.r2, G: 0, door: { id: x.id, w: x.w } }));
    const V = A * CEIL_H, mv = (0.5 * V) / 0.83, vH = (mv * 1.006) / 3.6, vol = (f) => { const v = rooms.map((r) => (f(r) ? r.area : 0)), t = v.reduce((a, c) => a + c, 0); return t ? v.map((x) => x / t) : fA; }, leak = (dT, m) => (cv * A * Math.pow(0.0144 * LEAK_CP * LEAK_WIND[m - 1] ** 2 + 0.0049 * Math.abs(dT), 1 / 1.5)) / 0.83;
    const units = rooms.map((r) => ({ r, a: mrAC(R, o, r) })).filter((v) => v.a.on), size = (r) => acFor(r.area);
    // 熱をためる部分：コンクリートの躯体など（床・天井・壁の面から出入り）と家具。合計は床1㎡あたり MM_CAPR（603号室の室温の記録〈2025年1月〜〉と、夜から朝の下がり方が合う値）
    const mass = rooms.map((r) => { const cF = 12.6 * CEIL_H * 1000 * r.area, cS = MM_CAPR * 1000 * r.area - cF; return [{ C: cS, Kin: 12.5 * r.area, Kout: 0, sf: 0.5 }, { C: cF, Kin: 0.00022 * cF, Kout: 0, sf: 0.5 }]; });
    const M = { n, rooms, doors, UA, cut, C: rooms.map((r) => MM_CAPR * 1000 * r.area), vf: fA, links, temp: D.temp, whole: false, tH, tC, tUp: 25, tStart: tH, ventM: vH, ventT: vH, vfM: vol((r) => isLiving(r.name)), vfX: vol((r) => roomKind(r.name) === 'wet'), vfL: fE.map((v) => v / eS), leakH: (i, T) => (leak(T - D.temp[i], DOY_MONTH[Math.floor(i / 24)]) * 1.006) / 3.6,
      gain: (i, r) => { const s = sOf(i); return (tN == null ? 0 : nbG[r] * ((s.heat ? tN : s.cool ? MM_NB.tC : MM_NB.tM) - D.temp[i]) - (s.heat ? nbW[r] : s.cool ? -nbS[r] : 0)) - (s.heat ? huW[r] : 0) + opq[r][i] + inT[s.heat ? 0 : s.cool ? 1 : 2][r][i % 24]; }, solM: (i, r) => sol[r][i], season: sOf, shf: () => 0.8, mass, Cair: rooms.map((r) => r.area * CEIL_H * 1206), acK: AC_K, ac: units.map(({ r, a }) => { const s = size(r); return { r: r.id, capH: s[2] * 1000, capC: s[1] * 1000, slots: (h, cool, hol) => mrOn(r, cool ? a.c : a.h, h, cool, hol) }; }), mode };
    const y = simulateRooms(M), res = { T: y.T, units, doors, size }; if (mode !== 'op') return res;
    let h = 0, c = 0; const mon = Array.from({ length: 12 }, () => ({ h: 0, cs: 0, cl: 0 })), xC = xSat(tC, 60);
    for (let i = 0; i < 8760; i++) { const m = DOY_MONTH[Math.floor(i / 24)], M2 = mon[m - 1]; let cs = 0, hh = 0; for (let r = 0; r < n; r++) { const v = y.Q[r][i]; if (v > 0) hh += v; else cs -= v; } h += hh; M2.h += hh / 1000; if (cs > 0) { const cl = Math.max(0, ((mv + leak(tC - D.temp[i], m)) * 2501 * (D.hum[i] - xC)) / 3600 + ppl[i % 24] * psnL(tC) + (vap[i % 24] * 2501) / 3600); c += cs + cl; M2.cs += cs / 1000; M2.cl += cl / 1000; } }
    return { ...res, sunIn: monSum(sol), kH: h / 1000 / cp.copH, kC: c / 1000 / cp.copC, mon, kU: huE * SS.filter((v) => v.heat).length, huE };
  }
  const mrIdx = (d, h) => (d * 24 + h + 8760) % 8760, mrAt = (a, d, h) => { const f = Math.floor(h), x = a[mrIdx(d, f)]; return x + (a[mrIdx(d, f + 1)] - x) * (h - f); };
  const MR_C = ['#d9480f', '#1c7ed6', '#2b8a3e', '#9c36b5', '#8a6d1d'];
  /** 部屋ごとの室温の欄（間取り図・時刻・エアコンの設定・1日のグラフ） */
  function mmRooms(host, X0) {
    const X = { ...X0, D: mmWeather(X0.D, X0.q.o.yr), cp: { ...X0.cp, copH: X0.q.o.ch ?? 4, copC: X0.q.o.cc ?? 4 }, D0: X0.D }, { b, d, un, k, no, D, cp } = X, P = mmXY(d), R = mmPlanRooms(d, un, k, P, CEIL_H), o = X.q.o, rooms = R.rooms, F = R.floors[0]; F.z0 = b.base + mmFl(d, k) + (k === un.f[0] ? un.dz || 0 : 0); F.z1 = F.z0 + CEIL_H;
    const tH = o.tH ?? season.tH, tC = o.tC ?? season.tC, sk = (m) => `${X.key}|${m}|${JSON.stringify([o.va, m === 'op' ? o.ac : 0, o.dr, o.ds, o.tN, o.nb, o.hu, o.ch, o.cc, o.yr, tH, tC, season.h1, season.h2, season.c1, season.c2])}`, sim = (m) => { const id = sk(m); if (!mrSim.has(id)) { if (mrSim.size > 8) mrSim.clear(); mrSim.set(id, mmSim(X, R, m)); } return mrSim.get(id); };
    const h24 = D.temp.h24 || D.temp, dW = typicalDay(h24, 1, DOY_MONTH), dS = SUMMER_DAY[X.st.code] ? ymdDoy(`${HEAT_YEAR}-${SUMMER_DAY[X.st.code]}`) : typicalDay(h24, 8, DOY_MONTH); if (MR.doy == null) MR.doy = dW;
    const op = sim('op'), again = () => mmRooms(host, { ...X, D: X.D0, q: { ...X.q, o: mmOwn(no) } }), put = (v) => { mmSet1(no, v); again(); }, setAC = (r, v) => put({ ac: { ...(mmOwn(no).ac || {}), [r.key]: { ...(mmOwn(no).ac?.[r.key] || {}), ...v } } });
    const place = (u) => acPlace(R, { r: u.r }, u.a); C.V?.setACs?.(op.units.map(place).filter(Boolean));
    const btn = (t, f, on) => { const x = el('button', `mini${on ? ' on' : ''}`, t); x.type = 'button'; x.addEventListener('click', f); return x; }, pick = (list, v, f, lab) => { const s = el('select'); s.setAttribute('aria-label', lab); for (const [a, t] of list) { const e = el('option', null, t); e.value = String(a); s.append(e); } s.value = String(v); s.addEventListener('change', () => f(s.value)); return s; };
    const view = el('div', 'rm-view'), plan = el('div', 'rm-plans'), graph = el('div', 'rm-graph'), info = el('p', 'hint'), tIn = el('input'), tLab = el('b', 'rm-time'), dIn = el('input');
    dIn.type = 'date'; dIn.min = `${HEAT_YEAR}-01-01`; dIn.max = `${HEAT_YEAR}-12-31`; dIn.setAttribute('aria-label', '日付'); dIn.addEventListener('change', () => { if (dIn.value) { MR.doy = ymdDoy(dIn.value); draw(); } });
    tIn.type = 'range'; tIn.min = '0'; tIn.max = '23.5'; tIn.step = '0.5'; tIn.setAttribute('aria-label', '時刻'); tIn.addEventListener('input', () => { MR.hour = Number(tIn.value); draw(); });
    const shift = (v) => { const t = (MR.doy * 24 + MR.hour + v + 8760) % 8760; MR.doy = Math.floor(t / 24); MR.hour = t - MR.doy * 24; draw(); }, day = (t, v) => btn(t, () => { MR.doy = v; draw(); });
    const stop = () => { clearInterval(mrPlay); mrPlay = null; pl.textContent = '▶ 再生'; }, run = () => { pl.textContent = '❚❚ 一時停止'; mrPlay = setInterval(() => { if (!view.isConnected) return stop(); if (!document.hidden) shift(0.5); }, 400); }, pl = btn('▶ 再生', () => (mrPlay ? stop() : run())); if (mrPlay) { clearInterval(mrPlay); mrPlay = null; run(); }
    const mB = [['op', 'エアコンあり'], ['free', 'エアコンなし']].map(([m, t]) => { const x = btn(t, () => { MR.mode = m; draw(); }); x._m = m; return x; }), edB = btn('', () => { MR.edit = !MR.edit; MR.sel = null; MR.door = false; if (MR.edit) MR.mode = 'op'; draw(); }), drB = btn('', () => { MR.door = !MR.door; MR.edit = false; MR.sel = null; draw(); });
    const c1 = el('div', 'row wrap rm-ctl'), c2 = el('div', 'row wrap rm-ctl rm-tbar'), c3 = el('div', 'row wrap rm-ctl'), days = el('span', 'rm-days'); days.append(day('冬の代表日', dW), day('夏の代表日', dS)); c1.append(...mB, dIn, days); c2.append(tLab, btn('−30分', () => shift(-0.5)), btn('+30分', () => shift(0.5)), pl, tIn); c3.append(edB, drB); const sunRow = el('div', 'rm-sunrow'), sunB = btn('', () => { MR.sun = !MR.sun; draw(); }), sunTx = el('span', 'rm-suntx'), skyTag = el('span', 'rm-skytag'), msg = el('p', 'hint'), winMsg = el('div', 'rm-win'); sunRow.append(sunB, sunTx); c2.insertBefore(skyTag, tIn);
    for (const x of R.allDoors) x.st = mrSt(R, o, x); // 図の「開」「閉」の印
    const setDr = (x, v) => { const ds = { ...(mmOwn(no).ds || {}) }; if (v === (o.dr && !mrShut(R, x) ? o.dr : 'auto')) delete ds[x.id]; else ds[x.id] = v; put({ ds: Object.keys(ds).length ? ds : null }); };
    // 日差しが当たって止まる壁：間仕切り・ドア（閉まっているものとする。戸建てと同じ）・住戸の外周（光が出ていく側だけ。窓のある側は通す）
    const sunO = { wins: X.W.map((v) => v.w), k: F.k, walls: (dx, dy) => { const c = F.xy.reduce((t, q, i) => { const e = F.xy[(i + 1) % F.xy.length]; return t + q[0] * e[1] - e[0] * q[1]; }, 0) > 0 ? 1 : -1, W2 = F.xy.map((q, i) => [R.fromR(...q), R.fromR(...F.xy[(i + 1) % F.xy.length])]).filter(([p, q]) => c * (dx * (q[1] - p[1]) - dy * (q[0] - p[0])) > 0); return W2.concat(R.src.floors[0].parts.concat(R.src.floors[0].mdoors).map(([p, q]) => [R.fromR(...p), R.fromR(...q)])); } };
    const cost = el('div', 'rm-cost'), yen = (v) => `約${(Math.round((v * cp.price) / 100) * 100).toLocaleString()}円`; cost.append(el('span', 'rm-cost-l', '1年の冷暖房の電気代（下の部屋・時間・温度でエアコンを使うとき）'), el('b', null, yen(op.kH + op.kC)), el('span', 'heat-sub', `暖房 ${yen(op.kH)}（${Math.round(op.kH)}kWh）・冷房 ${yen(op.kC)}（${Math.round(op.kC)}kWh）${op.kU > 0 ? `。ほかに加湿器の電気 ${yen(op.kU)}（${Math.round(op.kU)}kWh）` : ''}。下の「家全体を冷暖房したときの電気代」とは、使い方が違うので金額が違います。`));
    /** 図で押したドアの開け閉めを変える */
    const doorAt = (x, y) => { const q = R.doors.reduce((p, v) => { const t = Math.hypot(v.m[0] - x, v.m[1] - y); return !p || t < p.t ? { t, v } : p; }, null); if (!q || q.t > 0.8) { toast('ドアの番号を押してください'); return; } const st = mrSt(R, o, q.v), nx = { auto: 'open', open: 'closed', closed: 'auto' }[st]; toast(`${q.v.n}．${rooms[q.v.r1].label}⇔${rooms[q.v.r2].label}：${nx === 'auto' ? `自動（${doorAutoText(q.v, rooms, false)}）` : DOOR_ST[nx]}`); setDr(q.v, nx); };
    /** 図の点にいちばん近い壁へ、エアコンを付ける・動かす（from：動かすエアコンの部屋） */
    const putAt = (x, y, id) => {
      const r = rooms[id]; if (!MR.edit) return; if (!r) { toast('部屋の中を押してください'); return; } if (roomKind(r.name) === 'store' || r.name === 'トイレ' || r.name === '浴室') { toast(`${r.label}にはエアコンを置けません`); return; }
      const hz = (e) => e.w === 'n' || e.w === 's', ds = (e) => { const [v, c] = hz(e) ? [x, y] : [y, x]; return Math.hypot(c - e.c, Math.max(0, e.a - v, v - e.b)); }, e = roomEdges(r).reduce((p, v) => (!p || ds(v) < ds(p) ? v : p), null); if (!e) return;
      const [x0, y0, x1, y1] = r.bbox, pc = (v, a, c) => Math.round(Math.max(0, Math.min(1, (v - a) / (c - a || 1))) * 1000) / 10, nw = { on: true, wall: e.w, pos: hz(e) ? pc(x, x0, x1) : pc(y, y0, y1), dw: e.w, dep: hz(e) ? pc(e.c, y0, y1) : pc(e.c, x0, x1) }, ac = { ...(mmOwn(no).ac || {}) }, has = op.units.some((u) => u.r === r), f = MR.sel != null && MR.sel !== r.id ? rooms[MR.sel] : null;
      if (f && has) { toast(`${r.label}にはもうエアコンがあります（1部屋に1台です）`); return; } if (f) { const a = mrAC(R, o, f); nw.h = a.h; nw.c = a.c; ac[f.key] = { ...(ac[f.key] || {}), on: false }; }
      ac[r.key] = { ...(ac[r.key] || {}), ...nw }; MR.sel = null; toast(f ? `${f.label}のエアコンを${r.label}へ移しました` : has ? `${r.label}のエアコンを動かしました` : `${r.label}にエアコンを足しました`); put({ ac });
    };
    const set = el('div', 'rm-vac'); set.append(el('b', 'rm-vac-h', 'エアコンの設定')); const line = (t, ...v) => { const w = el('div', 'rm-vac-row'); w.append(el('b', null, t), ...v); set.append(w); }, deg = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => [a + i, `${a + i}℃`]);
    line('設定温度', '暖房', pick(deg(16, 26).flatMap(([v]) => (v < 26 ? [[v, `${v}℃`], [v + 0.5, `${v + 0.5}℃`]] : [[v, `${v}℃`]])), tH, (v) => put({ tH: Number(v) === season.tH ? null : Number(v) }), '暖房の設定温度'), '冷房', pick(deg(22, 30), tC, (v) => put({ tC: Number(v) === season.tC ? null : Number(v) }), '冷房の設定温度'));
    { const cops = [[4, '4＝初期値'], [3.5, '3.5'], [3, '3'], [2.5, '2.5']], cs = (v) => (Number(v) === 4 ? null : Number(v));
      line('気温', pick([['', '平年（気象データのまま）＝初期値'], ...Object.entries(MM_YR).map(([a, y]) => [a, y.name])], o.yr || '', (v) => put({ yr: v || null }), '気温の年'));
      line('エアコンの効率（COP）', '暖房', pick(cops, o.ch ?? 4, (v) => put({ ch: cs(v) }), '暖房の効率'), '冷房', pick(cops, o.cc ?? 4, (v) => put({ cc: cs(v) }), '冷房の効率'));
      set.append(el('p', 'hint', '4は初期値の目安です。実際の中住戸1戸の電気代（2024年11月〜2025年10月）と比べたところ、暖房・冷房とも2.5で合いました。効率は機種と使い方で変わります。')); }
    line('隣・上下の住戸の冬の室温', pick([[20, '20℃＝初期値'], [22, '22℃'], [21, '21℃'], [18, '18℃'], [16, '16℃'], [0, '考えない（熱の出入りなし）']], o.tN ?? MM_NB.tN, (v) => put({ tN: Number(v) === MM_NB.tN ? null : Number(v) }), '隣の住戸の冬の室温'));
    if (mrTN(o) != null) { const N = mmNbr(R, d, un, k), dd = el('details', 'sub door-list'), ul = el('ul', 'rm-list'); dd.open = MR.nlist; dd.addEventListener('toggle', () => { MR.nlist = dd.open; });
      for (const [list, up, t] of [[N.side, 0, '隣'], [N.up, 1, '上'], [N.dn, -1, '下']]) for (const v of list) { if ((v.L || v.A).reduce((a, c) => a + c, 0) < 1) continue; const key = mmNbKey(v.u, un, up), li = el('li'); li.append(el('span', null, `${t}の${mmNo2(k + up, v.u)}号室 `), pick(Object.entries(MR_NB).map(([a, q]) => [a, `${q.name}${a === 'all' ? '＝初期値' : ''}`]), o.nb?.[key] || 'all', (m) => { const nb = { ...(mmOwn(no).nb || {}) }; if (m === 'all') delete nb[key]; else nb[key] = m; put({ nb: Object.keys(nb).length ? nb : null }); }, `${t}の${mmNo2(k + up, v.u)}号室の使い方`)); ul.append(li); }
      dd.append(el('summary', null, '隣・上下の住戸ごとの使い方（想定）'), ul, el('p', 'hint', `冷暖房していない部屋は、上の「隣・上下の住戸の冬の室温」より${MR_NB.cor.d}℃（空室は${MR_NB.off.d}℃）低いとみなします。`)); set.append(dd); }
    for (const r of rooms.filter((v) => v.name === 'LDK' || roomKind(v.name) === 'hall' || o.hu?.[v.key])) { const h = o.hu?.[r.key] || {}, sH = (v) => { const hu = { ...(mmOwn(no).hu || {}) }, w = { L: 0, m: 'eva', ...h, ...v }; if (w.L > 0) hu[r.key] = w; else delete hu[r.key]; put({ hu: Object.keys(hu).length ? hu : null }); }; line(`加湿（冬）：${r.label}`, pick([0, 1, 2, 3, 3.2, 3.6, 4, 5, 6, 8].concat([0, 1, 2, 3, 3.2, 3.6, 4, 5, 6, 8].includes(h.L || 0) ? [] : [h.L]).map((v) => [v, v ? `1日 ${v}L` : 'なし']), h.L || 0, (v) => sH({ L: Number(v) }), `${r.label}の加湿の量`), ...(h.L > 0 ? [pick(Object.entries(MM_HUM).map(([a, q]) => [a, q.name]), h.m || 'eva', (v) => sH({ m: v }), `${r.label}の加湿器の方式`)] : [])); }
    line('室内ドアをまとめて（トイレ・収納は閉める）', pick([['auto', 'エアコンを使う時間だけ閉める＝初期値'], ['open', 'いつも開けておく'], ['closed', 'いつも閉める']], o.dr || 'auto', (v) => put({ dr: v === 'auto' ? null : v, ds: null }), '室内ドア'));
    { const dd = el('details', 'sub door-list'), ul = el('ul', 'rm-list'); dd.open = MR.list; dd.addEventListener('toggle', () => { MR.list = dd.open; if (dd.open !== !!dd._o) { dd._o = dd.open; draw(); } }); dd._o = MR.list; dd.append(el('summary', null, `室内ドアを1か所ずつ設定（${R.doors.length}か所）`), ul);
      for (const x of R.doors) { const li = el('li'); li.append(el('span', null, `${x.n}．${rooms[x.r1].label}⇔${rooms[x.r2].label} `), pick(Object.entries(DOOR_ST).map(([v, t]) => [v, v === 'auto' ? `自動（${doorAutoText(x, rooms, false)}）` : t]), mrSt(R, o, x), (v) => setDr(x, v), `${x.n}番のドアの開け閉め`)); ul.append(li); } set.append(dd); }
    const times = (r, a, cool) => { const g = cool ? 'c' : 'h', v = a[g], w = [pick([['std', '省エネ基準の時間割'], ['cus', '時間を決める'], ['all', '24時間'], ['off', '使わない']], v.m, (m) => setAC(r, { [g]: m === 'cus' ? { m, s: cool ? [[20, 9]] : [[6, 9], [16, 22]] } : { m } }), `${r.label}の${cool ? '冷房' : '暖房'}`)]; if (v.m === 'cus') for (const i of [0, 1]) { const s = v.s[i] || [0, 0], hr = (j) => pick(Array.from({ length: 25 }, (_, h) => [h, `${h}時`]), s[j], (h) => { const m = [v.s[0] || [0, 0], v.s[1] || [0, 0]].map((q) => q.slice()); m[i][j] = Number(h); setAC(r, { [g]: { m: 'cus', s: m } }); }, `${r.label}の${cool ? '冷房' : '暖房'}${i + 1}つ目の${j ? '終わり' : '始まり'}`), t = el('span', 'rm-vac-t'); t.append(hr(0), '〜', hr(1)); w.push(t); } return w; };
    for (const r of rooms.filter((v) => isLiving(v.name) || op.units.some((u) => u.r === v))) { const a = mrAC(R, o, r); if (!a.on) { line(r.label, 'エアコンなし', btn('付ける', () => setAC(r, { on: true }))); continue; } line(`${r.label}（${op.size(r)[0]}畳用）`, '暖房', ...times(r, a, false), '冷房', ...times(r, a, true), btn('外す', () => setAC(r, { on: false }))); }
    if (MM_RK.some((v) => o[v] != null)) set.append(btn('↺ エアコン・ドア・温度を初期値に戻す', () => put(Object.fromEntries(MM_RK.map((v) => [v, null])))));
    const note = el('p', 'hint', `間取りは${R.plan.src}から写したものです。${un.type === 'C' || un.type === 'Cg' ? '洋室・LDKの広さは図面の畳数とほぼ合っています。' : ''}天井高は全室${CEIL_H}mとみなしています。隣・上下の住戸からは、冬は上で選んだ室温（冷房の月は${MM_NB.tC}℃）との差で熱が伝わるものとしています（戸境壁U ${MM_NB.wall.toFixed(1)}・床と天井U ${MM_NB.slab}の想定）。冷房は、室温が設定温度を上回るほど強く運転するものとしているため、日差しや外の暑さが強い時間は、つけていても設定温度より上がります（603号室のLDKの記録に合わせた値）。暖房は、能力の範囲で設定温度に保つものとしています。日差しは、ドアを閉めているものとして描いています。コンクリートなどの熱容量は床1㎡あたり${MM_CAPR}kJ/Kの想定です。人数は下の欄、断熱・窓は「断熱性能」のタブで選んだ値です。気象は${MM_YR[o.yr] ? `NEDO METPV-20「${X.st.name}」の気温を、${MM_YR[o.yr].name}の東京の月平均気温（気象庁）に合わせた値です（日射は平年のまま）` : `平年の値（NEDO METPV-20「${X.st.name}」）です`}。実際に測った室温と比べるときは、外の気温が近い日を選んでください。`);
    // 窓の設定を変えたときの、電気代の見比べと「最初に戻す」（一戸建ての viewAccRes と同じ形）
    const saveVa = (ch) => put(mmSetVa(no, ch)), vaK = `${b.id}|${no}`; if (MR.va0?.k !== vaK) MR.va0 = { k: vaK, v: JSON.stringify(o.va || null) };
    const vaRes = () => { if (JSON.stringify(o.va || null) === MR.va0.v) return null; const o0 = { ...o, va: JSON.parse(MR.va0.v) }, id = `${sk('op')}|前|${MR.va0.v}`; if (!mrSim.has(id)) mrSim.set(id, mmSim({ ...X, q: { ...X.q, o: o0 } }, R, 'op')); const s0 = mrSim.get(id), r = el('div', 'va-res'), bk = btn('↺ 窓の設定を最初に戻す', () => put({ va: JSON.parse(MR.va0.v) })); r.append(el('b', null, `1年の電気代 ${yen(op.kH + op.kC)}`), el('span', 'heat-sub', `窓を変える前 ${yen(s0.kH + s0.kC)}`), bk); return r; };
    const redrawW = () => (MR.full ? Math.min(760, innerWidth - 24) : 330);
    function draw() {
      const y = MR.mode === 'op' ? op : sim('free'), i = mrIdx(MR.doy, Math.floor(MR.hour)), m = DOY_MONTH[MR.doy], t0 = roomTemp(m), ssn = t0 == null ? null : isCoolM(m) ? 'cool' : 'heat', hol = isHol(i), on = new Uint8Array(rooms.length); if (MR.mode === 'op' && ssn) for (const u of op.units) if (mrOn(u.r, ssn === 'cool' ? u.a.c : u.a.h, i % 24, ssn === 'cool', hol)) on[u.r.id] = 1;
      const temps = new Map(rooms.map((r) => [r.id, mrAt(y.T[r.id], MR.doy, MR.hour)])), closed = new Map(op.doors.map((x) => [x.id, doorClosed(x, rooms, on, false)])), marks = op.units.map((u) => { const v = place(u); return v && { ...v, on: !!on[u.r.id], season: ssn }; }).filter(Boolean);
      let sunP = null; if (MR.sun) { try { const m1 = DOY_MONTH[MR.doy], w1 = X.W.filter((v) => !mmShOn(o, v.i, m1)).map((v) => v.w), shd = w1.length < X.W.length; sunP = sunOnPlan(b, R, MR.doy, MR.hour, closed, D.sunH, { ...sunO, wins: w1 }); if (shd && sunP) sunP = { ...sunP, text: `シェードをかけている窓は、日差しを描いていません。${sunP.any ? sunP.text : ''}` }; } catch (e) { console.warn(e); } } /* 小さい図では札が部屋名に重なるので、印の色だけで示す */ const acInfo = MR.mode === 'op' && MR.full && !MR.door ? new Map(op.units.map((u) => [u.r.id, { on: !!on[u.r.id], season: ssn, hours: ssn ? mrTxt(u.r, ssn === 'cool' ? u.a.c : u.a.h, ssn === 'cool', hol) : '' }])) : null;
      const fl = el('div', 'rm-floor'); plan.replaceChildren(fl); fl.append(planSvg(R, F.k, { temps, closed, wins: true, sun: sunP, nums: MR.door || MR.list, acMarks: marks, acSel: MR.sel, acInfo, w: redrawW(), h: MR.full ? Math.max(420, innerHeight * 0.72) : 520, ...(MR.edit ? { onAcMark: (id) => { MR.sel = MR.sel === id ? null : id; draw(); }, onPoint: putAt } : MR.door ? { onPoint: doorAt } : { onWin: (id) => { MR.win = MR.win === id ? null : id; draw(); if (MR.win) winMsg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, winSel: MR.win }) })); { // 図で押した窓の欄（一戸建てと同じ：図のすぐ下に出す）
        const v = !MR.edit && !MR.door && X.W.find((q) => `m${q.i}` === MR.win); winMsg.replaceChildren(); winMsg.hidden = MR.edit || MR.door; winMsg.classList.toggle('on', !!v); if (v) plan.after(winMsg); else sunRow.before(winMsg);
        if (!v) winMsg.append(el('span', 'heat-sub', '図の水色の線（窓）を押すと、その窓のカーテン・ハニカムシェード・外側シェード・内窓を変えられます。'));
        else { const hd = el('div', 'rm-win-h'); hd.append(el('b', null, `${mmWinName(un, v.i)}（${k}階）（${dirName(v.az)}向き）`), btn('閉じる', () => { MR.win = null; draw(); })); winMsg.append(hd, ...mmWinRows(o, un, v, saveVa), el('div', 'heat-sub', '変えると、室温と電気代を計算し直し、この窓の設定として保存します。')); const rs = vaRes(); if (rs) winMsg.append(rs); }
      }
      sunB.textContent = MR.sun ? '日差しを消す' : '日差しを出す'; sunB.classList.toggle('on', MR.sun); sunTx.replaceChildren(); if (sunP) { if (sunP.sky) sunTx.append(el('b', null, sunP.sky)); if (sunP.any) { const w = el('i', `rm-sunsw${sunP.dull ? ' dull' : ''}`); if (!sunP.dull) w.style.opacity = sunP.op.toFixed(2); sunTx.append(w); } sunTx.append(sunP.text); } { const t = sunP?.sky ? sunP.sky.slice(0, 2) : ''; skyTag.textContent = t; skyTag.hidden = !t; skyTag.className = `rm-skytag ${sunP?.dull ? 'dull' : ''}`; }
      drB.classList.toggle('on', MR.door); drB.textContent = MR.door ? '終える' : 'ドアを開け閉めする';
      tLab.replaceChildren(el('span', 'rm-md', `${doyYmd(MR.doy).slice(5).replace('-', '月').replace(/^0/, '')}日（${isHol(MR.doy * 24) ? '休日' : '平日'}） `), `${Math.floor(MR.hour)}:${MR.hour % 1 ? '30' : '00'}`); tIn.value = String(MR.hour); dIn.value = doyYmd(MR.doy); for (const x of mB) x.classList.toggle('on', x._m === MR.mode); edB.classList.toggle('on', MR.edit); edB.textContent = MR.edit ? '終える' : 'エアコンを足す・動かす'; msg.textContent = MR.door ? '図のドアの番号を押すと、「開」→「閉」→自動の順に変わります' : ''; if (MR.edit) msg.textContent = (MR.sel != null ? `${rooms[MR.sel].label}のエアコン（紫）を動かします。付けたい壁の近くを押してください` : 'エアコンを付けたい壁の近くを押してください。部屋を移すときは、先にエアコンを押して選びます');
      const main = rooms.find((r) => r.name === 'LDK') || rooms[0], T = (r, h) => mrAt(y.T[r.id], MR.doy, h).toFixed(1);
      info.textContent = `外の気温 ${mrAt(D.temp, MR.doy, MR.hour).toFixed(1)}℃。この日の${main.label}：7時 ${T(main, 7)}℃・21時 ${T(main, 21)}℃（翌朝7時 ${T(main, 31)}℃）`;
      const show = rooms.filter((r) => isLiving(r.name)).concat(rooms.filter((r) => roomKind(r.name) === 'hall')).slice(0, 5), S2 = show.map((r) => Array.from({ length: 25 }, (_, h) => y.T[r.id][mrIdx(MR.doy, h)])), O = Array.from({ length: 25 }, (_, h) => D.temp[mrIdx(MR.doy, h)]), all = S2.flat().concat(O), lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.max(lo + 5, Math.ceil(Math.max(...all) / 5) * 5), Wd = 340, Hd = 170, px = (h) => 28 + (h * (Wd - 36)) / 24, py = (t) => Hd - 20 - ((t - lo) * (Hd - 30)) / (hi - lo), ln = (a, c, w, da) => `<polyline points="${a.map((t, h) => `${px(h).toFixed(1)},${py(t).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}"${da ? ' stroke-dasharray="4 3"' : ''}/>`;
      let g = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Wd} ${Hd}" width="100%" style="max-width:520px;display:block;background:#fff" role="img" aria-label="1日の室温のグラフ">`; for (let t = lo; t <= hi; t += 5) g += `<line x1="28" x2="${Wd - 8}" y1="${py(t)}" y2="${py(t)}" stroke="#e3e3e3"/><text x="24" y="${py(t) + 3.5}" font-size="10" text-anchor="end" fill="#555">${t}</text>`; for (let h = 0; h <= 24; h += 6) g += `<text x="${px(h)}" y="${Hd - 6}" font-size="10" text-anchor="${h === 24 ? 'end' : 'middle'}" fill="#555">${h}時</text>`;
      g += ln(O, '#888', 1.5, true) + S2.map((a, j) => ln(a, MR_C[j], j ? 1.8 : 2.8)).join('') + `<line x1="${px(MR.hour)}" x2="${px(MR.hour)}" y1="8" y2="${Hd - 20}" stroke="#191919" stroke-width="1"/></svg>`; graph.innerHTML = g; const lg = el('div', 'rm-legend'); for (const [t, c, s] of [...show.map((r, j) => [r.label, MR_C[j], 'solid']), ['外の気温', '#888', 'dashed']]) { const x = el('span', 'rm-lg'), l = el('b'); l.style.borderTop = `3px ${s} ${c}`; x.append(l, t); lg.append(x); } graph.append(lg);
    }
    mrDraw = draw; view.append(c1, c2, sunRow, plan, winMsg, c3, msg, info, graph, cost, mmMon(op.mon, cp, '下の部屋・時間・温度でエアコンを使うとき', { sunIn: op.sunIn, off: () => { const id = `${sk('op')}|日射なし`; if (!mrSim.has(id)) mrSim.set(id, mmSim(X, R, 'op', true)); return mrSim.get(id).mon.map((M) => ({ h: M.h, c: M.cs })); } }), mmSaveTab(o, X.W, cp, (o2) => mmSim({ ...X, q: { ...X.q, o: o2 } }, R, 'op').mon.map((M) => ({ h: M.h, c: M.cs + M.cl })), sk('op')), set, note);
    const openF = () => { mrFull?.remove(); mrFull = el('div', 'rm-full'); mrFull.setAttribute('role', 'dialog'); mrFull.setAttribute('aria-label', `${no}号室の間取り図と室温`); const hd = el('div', 'rm-fullhead'), tp = MR.top; hd.append(el('b', null, `部屋ごとの室温（目安）${no}号室`), btn('× 閉じる', () => { mmCloseFull(); again(); })); mrFull.append(hd, view); document.body.append(mrFull); MR.full = true; draw(); mrFull.scrollTop = tp; mrFull.addEventListener('scroll', (e) => { MR.top = e.currentTarget.scrollTop; }, { passive: true }); };
    const big = btn('⛶ 間取り図を大きく見る・エアコンを配置する', () => { MR.top = 0; openF(); }); big.className = 'pe-open'; host.replaceChildren(el('div', 'sub-h', '部屋ごとの室温・エアコン・電気代（目安）'), big); if (MR.full) openF(); else { host.append(view); draw(); }
  }
  // 窓ごとのカーテンなど（o.va：窓の番号 → { d 昼の内側, n 夜の内側, o 外側（sudare・eblind）, m [外側をかける最初の月, 最後の月] }）。倍率は一戸建てと同じ INNER・OUTER。外側は、かけている月は昼も夜もかけたままとみなす。シャッターは使わない
  const mmVa = (o, i) => o.va?.[i] || {}, MM_OUT = { none: 'なし', sudare: 'シェード・すだれ・オーニング', eblind: '外付けブラインド' };
  const mmShOn = (o, i, m) => { const v = mmVa(o, i); return !!MM_OUT[v.o] && v.o !== 'none' && inMonths(m, ...(v.m || [7, 10])); };
  const mmShF = (o, i, h) => (mmShOn(o, i, DOY_MONTH[Math.floor(h / 24)]) ? OUTER[mmVa(o, i).o] : OUTER.none);
  const mmAcc = (o, v) => { const a = mmVa(o, v.i), w = { ...v.w, out: 'none' }; if (INNER[a.d]) w.innDay = a.d; if (INNER[a.n]) w.innNight = a.n; const iw = mmInw(v.w.room, a.w); if (iw) w.inw = a.w; const c = accOf(w, v.az); if (iw) { c.wF = iw.f; c.wU = inwU(winU0(v.w), iw) / winU0(v.w); } return c; };
  /** その部屋の窓に足す内窓（「断熱性能」で内窓つきの窓を選んでいるときは、二重に足さない） */
  const mmHasIn = (no) => { const x = mmX(); return !!x && /^in/.test(mmSpec(x, no).wk); }, mmInw = (no, w) => (w && w !== 'none' && INW[w] && !mmHasIn(no) ? INW[w] : null);
  const mmWinName = (un, i) => un.win[i].name;
  const MM_OUTN = Object.fromEntries(Object.keys(MM_OUT).map((k) => [k, { name: MM_OUT[k] }]));
  const mmVaNow = (o, v) => { const c = mmAcc(o, v), a = mmVa(o, v.i); return { day: c.dk, night: c.nk, out: a.o || 'none', m: a.m || [7, 10], inw: a.w || 'none' }; };
  /** 窓の設定を1項目変えた値（k：day・night・out・m） */
  const mmVaPut = (o, i, k, x) => { const a = { ...mmVa(o, i) }; if (k === 'day') a.d = x; else if (k === 'night') a.n = x; else if (k === 'm') a.m = x; else if (k === 'inw') { if (x === 'none') delete a.w; else a.w = x; } else if (x === 'none') { delete a.o; delete a.m; } else { a.o = x; a.m ||= [7, 10]; } return a; };
  /** 外側をかける月の欄 */
  const mmMonRow = (lab, m, f) => { const ms = Object.fromEntries(Array.from({ length: 12 }, (_, k) => [k + 1, `${k + 1}月`])), t = el('span', 'va-mon'); t.append(accSelect(`${lab}をかけ始める月`, ms, String(m[0]), ms, (k) => f([Number(k), m[1]])), '〜', accSelect(`${lab}を外す月`, ms, String(m[1]), ms, (k) => f([m[0], Number(k)]))); const l = el('div', 'va-row'); l.append(el('span', null, 'かける月'), t); return l; };
  /** 1つの窓の欄（昼・夜・外側・かける月）。一戸建ての accWinRows と同じ形 */
  function mmWinRows(o, un, v, save) {
    const c = mmVaNow(o, v), nm = mmWinName(un, v.i), set = (k) => (x) => save({ [v.i]: mmVaPut(o, v.i, k, x) });
    return [accRow('昼（内側）', accSelect(`${nm}の昼の内側`, accNames(INNER), c.day, INNER, set('day'))), accRow('夜（内側）', accSelect(`${nm}の夜の内側`, accNames(INNER), c.night, INNER, set('night'))), accRow('外側', accSelect(`${nm}の外側`, MM_OUT, c.out, MM_OUTN, set('out'))), ...(c.out !== 'none' ? [mmMonRow(`${nm}の外側`, c.m, set('m'))] : []), ...(mmHasIn(v.w.room) ? [] : [accRow('内窓（樹脂）', accSelect(`${nm}の内窓`, accNames(INW), c.inw, INW, set('inw')))])];
  }
  /** すべての窓をまとめて・窓ごとに変える欄。一戸建ての viewAccBox と同じ形 */
  function mmVaBox(o, un, W, save, res) {
    const box = el('div', 'rm-vac va-box'), same = (k) => { const q = new Set(W.map((v) => String(mmVaNow(o, v)[k]))); return q.size === 1 ? [...q][0] : null; }, all = (k) => (x) => save(Object.fromEntries(W.map((v) => [v.i, mmVaPut(o, v.i, k, x)])));
    box.append(el('b', 'rm-vac-h', 'カーテン・ハニカム・外側シェード・内窓'), el('b', 'va-sub', `すべての窓（${W.length}か所）をまとめて`), accRow('昼（内側）', accSelect('すべての窓の昼の内側', accNames(INNER), same('day'), INNER, all('day'))), accRow('夜（内側）', accSelect('すべての窓の夜の内側', accNames(INNER), same('night'), INNER, all('night'))), accRow('外側', accSelect('すべての窓の外側', MM_OUT, same('out'), MM_OUTN, all('out'))), ...(W.length && mmHasIn(W[0].w.room) ? [] : [accRow('内窓（樹脂）', accSelect('すべての窓の内窓', accNames(INW), same('inw'), INW, all('inw')))]));
    if (res) box.append(res); const det = el('details', 'va-each'); det.open = MR.vlist; det.addEventListener('toggle', () => { MR.vlist = det.open; }); det.append(el('summary', null, '窓ごとに変える'));
    for (const v of W) { const d = el('div', 'va-win'); d.append(el('b', null, `${mmWinName(un, v.i)}（${dirName(v.az)}向き・幅${un.win[v.i].w.toFixed(2)}m）`), ...mmWinRows(o, un, v, save)); det.append(d); }
    box.append(det, el('p', 'heat-sub', '変えると、室温と電気代を計算し直し、この部屋の設定として保存します。昼は日が出ている時間、夜はそれ以外です。外側のシェードは、かけている月は昼も夜もかけたままとして計算しています。')); return box;
  }
  /** 窓の設定をまとめて保存する値にする（ch：窓の番号→設定） */
  const mmSetVa = (no, ch) => { const va = { ...(mmOwn(no).va || {}) }; for (const [i, v] of Object.entries(ch)) { const q = Object.fromEntries(Object.entries(v).filter(([, x]) => x != null)); if (Object.keys(q).length) va[i] = q; else delete va[i]; } return { va: Object.keys(va).length ? va : null }; };
  const MM_RUN = { std: '間歇運転（省エネ基準の時間割）', am: '冷房24時間・暖房は朝夕（7〜9時・16〜21時）', all: '冷暖房とも24時間' };
  const MM_CAPR = 250; // 部屋ごとの室温に使う熱容量 kJ/(㎡K)
  const MM_CAP = 120; // 住戸の熱容量 kJ/(㎡K)：内断熱のコンクリート造で、床・天井・戸境壁のコンクリートの一部が効くとみなす
  function renderRecess() {
    if (S.viewOnly) return;
    renderModel(winHost()); const b = winHost(), ok = canRecess(b), sel = $('mbWall'), prev = sel.value;
    $('mbForm').hidden = !ok;
    $('mbNo').hidden = ok || !!b?.mmodel; $('mbNo').textContent = b ? '計画建物や階ごとに形を描いた建物では使えません。下の「バルコニー・庇・下屋・パラペットを付ける」を使ってください。' : 'マンションの建物をクリックして選んでください。';
    const far = ok && b !== S.targetBldg ? Math.round(Math.hypot(b.cx, b.cy)) : 0;
    $('mbFar').hidden = !(far > VIEW_WIN_RANGE); $('mbFar').textContent = `この建物は対象物件から約${far}m離れています。離れた建物の窓はお客様用URLに入りません。この建物をお客様に見せるときは、先に「1 物件」でこの建物の場所を対象物件に指定してください。`;
    const ul = $('mbList'); ul.replaceChildren(); if (!ok) return;
    const ring = b.xyOuter || b.xy, walls = wallList(ring).filter((w) => w.len >= 2).sort((p, q) => q.len - p.len), items = recessOf(b.id);
    sel.replaceChildren(...walls.map((w) => { const o = el('option', null, `${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); return o; }));
    const n = nFloors(b);
    if (mbHost !== b.id) { // 建物を選び直したとき：南に近い、いちばん長い壁
      mbHost = b.id; mbFloor = Math.min(1, n - 1);
      const s = walls.filter((w) => azDiff(w.az, 180) <= 45)[0] || walls[0]; sel.value = s ? String(s.i) : '';
      if (items.length && !items.some((a) => wallRun(ring, Number(sel.value)).includes(recessEdge(ring, a)))) sel.value = String(recessEdge(ring, items[0]));
    } else if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    mbFloor = Math.min(mbFloor, n - 1);
    $('mbFloors').replaceChildren(...Array.from({ length: n }, (_, f) => { const bt = el('button', f === mbFloor ? 'on' : null, `${f + 1}階`); bt.type = 'button'; bt.addEventListener('click', () => { mbFloor = f; [...$('mbFloors').children].forEach((x, i) => x.classList.toggle('on', i === f)); }); return bt; }));
    if (sel.value !== '') recessForm(b);
    for (const a of items) {
      const w = wallList(ring).find((x) => x.i === recessEdge(ring, a)), li = el('li', a.id === selAtt ? 'sel' : null); li.dataset.aid = a.id;
      const d = el('input', 'rail-h'); d.type = 'number'; d.min = '0.5'; d.max = '5'; d.step = '0.05'; d.value = String(a.d);
      const r = el('select'); for (const [v, t] of [['1', '手すり：壁・パネル'], ['0', '手すり：格子・ガラス']]) { const o = el('option', null, t); o.value = v; r.append(o); } r.value = a.rail > 0 ? '1' : '0';
      const del = el('button', 'mini', '削除'); del.type = 'button';
      d.addEventListener('change', () => { if (!recessSet(b, a.edge, { d: Number(d.value) })) d.value = String(a.d); });
      r.addEventListener('change', () => recessSet(b, a.edge, { rail: r.value === '1' ? 1.1 : 0 }));
      del.addEventListener('click', () => { recessChange(b, () => { S.attach[b.id] = S.attach[b.id].filter((x) => x.id !== a.id); if (!S.attach[b.id].length) delete S.attach[b.id]; }); toast('バルコニーを削除しました。窓は残り、元の外壁の面に戻ります（「1つ戻す」で戻せます）'); });
      const l = el('label', 'inline', '奥行'); l.append(d, 'm');
      const num = (t, v, min, max, step, ph) => { const i = el('input', 'rail-h'), q = el('label', 'inline', t); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = v; if (ph) i.placeholder = ph; q.append(i, 'm'); return [i, q]; };
      const [u, ul1] = num('住戸の幅', a.unit > 0 ? String(a.unit) : '', '2', '30', '0.1', 'なし'), [uh, ul2] = num('仕切り板の高さ', String(a.uh ?? 2), '0.5', '4', '0.05');
      u.addEventListener('change', () => { if (!recessSet(b, a.edge, { unit: u.value === '' ? 0 : Number(u.value) })) u.value = a.unit > 0 ? String(a.unit) : ''; });
      uh.addEventListener('change', () => { if (!recessSet(b, a.edge, { uh: Number(uh.value) })) uh.value = String(a.uh ?? 2); });
      const at = el('input'), atL = el('label', 'inline', '仕切り板の位置（住戸の真ん中。左端0〜右端100）'); at.type = 'range'; at.min = '0'; at.max = '100'; at.step = '0.5'; at.value = String(a.at ?? 50); atL.append(at);
      at.addEventListener('change', () => recessSet(b, a.edge, { at: Number(at.value) }));
      li.append(el('b', null, w ? `${dirName(w.az)}向きの壁` : '壁'), ' ', l, ' ', r, ' ', ul1, ...(a.unit > 0 ? [' ', ul2, ' ', atL] : []), ' ', del); ul.append(li);
    }
  }
  /** へこませ方を変える。となりの壁は長さが変わるので、そこの窓・付属物は地図の上の場所を保つ */
  function recessChange(b, fn) {
    const ring = b.xyOuter || b.xy, runs = () => new Set(recessOf(b.id).flatMap((a) => wallRun(ring, recessEdge(ring, a)))), before = runs(), snap = snapPlacements(b.id);
    fn(); const mv = new Set([...before, ...runs()]);
    if (snap) snap.rec = snap.rec.filter((r) => r.o.kind !== 'recess' && !mv.has(placeWindow(ring, r.az, 0.5, Number.isInteger(r.o.edge) ? r.o.edge : null)?.edge));
    C.applyHeights(); restorePlacements(snap); saveAtt(); saveWin(); C.applyHeights(); C.refreshAll();
  }
  /** 壁 edge のバルコニーの奥行・手すり・仕切り板を決める（なければ足す。v にない項目は今のまま）。形が作れなければ false */
  function recessSet(b, edge, v) {
    const ring = b.xyOuter || b.xy, run = wallRun(ring, edge), items = recessOf(b.id), old = items.find((a) => run.includes(recessEdge(ring, a))), { d, rail = 0, unit = 0, uh = 2, at = 50 } = { ...old, ...v };
    if (!(d >= 0.5 && d <= 5)) { toast('バルコニーの奥行は0.5〜5mで入力してください'); return false; }
    if (unit !== 0 && !(unit >= 2 && unit <= 30)) { toast('住戸の幅は2〜30mで入力してください（仕切り板を付けないときは空欄）'); return false; }
    if (unit && !(uh >= 0.5 && uh <= 4)) { toast('仕切り板の高さは0.5〜4mで入力してください'); return false; }
    const set = (o) => { o.d = d; o.rail = rail; if (unit) Object.assign(o, { unit, uh, at }); else { delete o.unit; delete o.uh; delete o.at; } return o; };
    if (!recessRing(ring, items.filter((a) => a !== old).map((a) => ({ edge: recessEdge(ring, a), d: a.d })).concat([{ edge, d }]))) { toast('建物の厚みに対して奥行が大きすぎるか、壁の形が細かいため、この壁にはバルコニーを作れません'); return false; }
    recessChange(b, () => { if (old) set(old); else (S.attach[b.id] ||= []).push(set({ id: uid('at'), kind: 'recess', edge, az: Math.round(wallList(ring).find((w) => w.i === edge).az * 10) / 10, zfix: 1 })); });
    return true;
  }
  $('mbAdd').addEventListener('click', () => {
    const b = winHost(); if (!canRecess(b)) { toast('マンションの建物をクリックして選んでください'); return; }
    if ($('mbWall').value === '') { toast('バルコニーのある壁を選んでください'); return; }
    const edge = Number($('mbWall').value), rh = Number($('mbRailH').value), wallRail = $('mbRail').value === '1', f = mbFloor;
    if ($('mbType').value === '1' && wallRail && !(rh >= 0.3 && rh <= 2)) { toast('手すりの高さは0.3〜2mで入力してください'); return; }
    const R0 = b.xyOuter || b.xy, run = wallRun(R0, edge), old = recessOf(b.id).find((a) => run.includes(recessEdge(R0, a))), unit = $('mbU').value === '' ? 0 : Number($('mbU').value);
    // 同じ壁に2か所目の窓を付けるとき、仕切り板の間隔が同じなら、板の位置は最初のまま（ずらすのは下の一覧で）
    const dw = $('mbType').value === '0'; // バルコニーなし（ダイレクトウインドウ）
    if (dw && old) { toast('この壁にはバルコニーが付いています。ダイレクトウインドウにするときは、先に下の一覧でバルコニーを削除してください'); return; }
    if (!dw && !recessSet(b, edge, { d: Number($('mbD').value), rail: wallRail ? rh : 0, unit, uh: Number($('mbUH').value), ...(old?.unit === unit && unit ? {} : { at: Number($('mbPos').value) }) })) return;
    const nb = S.byId.get(b.id), wt = dw ? 'direct' : 'haki', T = WIN_TYPES[wt], w = wallList(nb.xy).find((x) => x.i === edge), list = (S.windows[b.id] ||= []);
    if (list.some((x) => x.edge === edge && floorIdxOf(nb, x.h) === f && Math.abs(x.pos - Number($('mbPos').value)) < 0.5)) { mbHlOn = false; showWallHl(); toast(`${dw ? '' : 'バルコニーの設定を反映しました。'}同じ階・同じ位置にもう窓があるので、窓は増やしていません`); return; }
    const nw = { id: uid('w'), name: `${dirName(w.az)}${dw ? 'の窓' : 'バルコニーの窓'}${list.length + 1}`, t: wt, h: Math.round((flAt(nb, f) + topDefault(wt) - T.h / 2) * 1000) / 1000, az: Math.round(w.az * 10) / 10, pos: Number($('mbPos').value), edge, ww: T.w, wh: T.h, flv: 2 };
    list.push(nw); saveWin(); selWin = nw.id; mbHlOn = false; C.refreshAll(); C.scheduleDraw();
    toast(`${f + 1}階の${dw ? '外壁の面（ダイレクトウインドウ）' : 'バルコニーの奥'}に窓を付けました。大きさ・位置は窓の一覧の「変更」で直せます`);
  });
  $('mbRail').addEventListener('change', () => { $('mbRailH').disabled = $('mbRail').value !== '1'; });
  const mbKind = () => { const on = $('mbType').value === '1'; $('mbDRow').hidden = $('mbBal').hidden = !on; $('mbAdd').textContent = on ? 'バルコニーと奥の窓を付ける' : '窓を付ける（ダイレクトウインドウ）'; };
  $('mbType').addEventListener('change', mbKind);
  $('mbU').addEventListener('input', () => { $('mbUHRow').hidden = $('mbU').value === ''; });
  $('mbWall').addEventListener('change', () => { const b = winHost(); if (canRecess(b)) recessForm(b); hlFrom = 'mb'; mbHlOn = true; showWallHl(); if (canRecess(b)) faceWall(b, Number($('mbWall').value)); });
  $('mbDetails').addEventListener('toggle', () => { hlFrom = $('mbDetails').open ? 'mb' : 'win'; mbHlOn = $('mbDetails').open; if ($('mbDetails').open) renderRecess(); showWallHl(); });
  let selAtt = null; // 3Dでダブルクリックしたバルコニー・庇
  /** 3Dでダブルクリックしたバルコニー・庇：付いている建物を選び、その変更欄を開く */
  function openAttach(hostId, aid) {
    const list = S.attach?.[hostId]; if (!list?.some((x) => x.id === aid)) return false;
    if (list.find((x) => x.id === aid).kind === 'lroof') { // 下屋・パラペット：付いている建物を選んで、その欄を開く
      lrHit = aid; C.selectBuilding(hostId); C.openSheet?.(true); lrHit = aid;
      C.reveal($('annexBox')); setTimeout(() => ($('annexList').querySelector(`li[data-aid="${aid}"]`) || $('annexBox')).scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); // 建物の欄へ送る動きが終わってから
      return true;
    }
    if (list.find((x) => x.id === aid).kind === 'wing' && S.byId.get(hostId)?.kind === 'plan') { C.selectBuilding(hostId); return true; } // 計画建物の袖壁：3Dの下の操作欄（wingBar）で直す
    selAtt = aid;
    if (winHost()?.id !== hostId) C.selectBuilding(hostId); else renderAttach();
    C.openSheet?.(true);
    if (['recess', 'mmodel'].includes(list.find((x) => x.id === aid).kind)) { const m = $('mbDetails'); m.open = true; C.reveal(m); renderRecess(); requestAnimationFrame(() => m.scrollIntoView({ block: 'start', behavior: 'smooth' })); return true; }
    const d = $('attDetails'); if (d) d.open = true; C.reveal(d);
    requestAnimationFrame(() => {
      const li = document.querySelector(`#attList li[data-aid="${aid}"]`); if (!li) return;
      document.querySelectorAll('#attList li.sel').forEach((x) => x.classList.toggle('sel', x === li)); li.classList.add('sel');
      if (!li.querySelector('.att-edit')) [...li.querySelectorAll('button')].find((x) => x.textContent === '変更')?.click();
      li.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    return true;
  }
  function renderAttach() {
    fillAttWall(); renderRecess();
    const ul = $('attList'); ul.replaceChildren();
    const b = winHost();
    const nW = b?.kind === 'plan' ? (S.attach[b.id] || []).filter((x) => x.kind === 'wing').length : 0; if (nW) ul.append(el('li', 'hint', `袖壁${nW}枚は「3 間取り」の平面図で直せます`));
    const list = b ? (S.attach[b.id] || []).filter((x) => ['balcony', 'eave', 'wing', 'shedroof', 'parapet'].includes(x.kind) && !(nW && x.kind === 'wing')) : []; // 範囲を描いた下屋・パラペットはその欄に出す
    if (!list.length) { if (!nW) ul.append(el('li', 'hint', b ? 'この建物にはまだありません' : '建物が選ばれていません')); return; }
    for (const a of list) {
      const e = b.xy.length ? attachEdge(b, a) : -1;
      const wl = e >= 0 ? wallList(ringAt(b, a.z)).find((w) => w.i === e) : null;
      const li = el('li', a.id === selAtt ? 'sel' : null, `${attName(a)}（${attFloor(a)}階）：${wl ? `${dirName(wl.az)}向きの壁` : '壁'}・床から${attRelOf(a, b).toFixed(2)}m${a.kind === 'wing' ? `・高さ${a.h}m×出幅${a.d}m` : balRing(a) ? `・点で描いた形（${balRing(a).length}角・${balAreaOf(a).toFixed(2)}㎡）` : `・幅${a.w}m×出幅${a.d}m`}${a.kind === 'shedroof' ? `・勾配${sunTxt((a.sun || 3) / 10)}・軒は水上から${(((a.sun || 3) / 10) * a.d).toFixed(2)}m下` : a.kind === 'parapet' ? `・高さ${a.h}m` : ''}${a.kind === 'balcony' ? (a.rail ? `・手すり（壁）${a.rail}m` : '・手すり（格子・ガラス）') + (a.wing ? `・袖壁（${WING_SIDE[a.wing.side]}）${a.wing.h}m` : '') : ''}`);
      const edit = el('button', 'mini', '変更'); edit.type = 'button';
      const del = el('button', 'mini', '削除'); del.type = 'button';
      li.dataset.aid = a.id;
      edit.addEventListener('click', () => { if (!li.querySelector('.att-edit')) li.append(attEditor(b, a)); C.setSel3d?.({ host: b.id, aid: a.id }); }); // 3Dでも同じものを青く表示する
      del.addEventListener('click', () => { S.attach[b.id] = (S.attach[b.id] || []).filter((x) => x !== a); if (!S.attach[b.id].length) delete S.attach[b.id]; saveAtt(); C.applyHeights(); C.refreshAll(); });
      li.append(' ', edit, ' ', del);
      if (a.kind === 'balcony' && e >= 0) { // バルコニーの真ん中・床から1.5mの高さに立って、外を水平に見る
        const look = el('button', 'mini', 'ここから眺める'); look.type = 'button';
        look.addEventListener('click', () => {
          if (balRing(a)) { const xy = balRing(a).map((q) => S.proj.toXY(...q)), g0 = S.groundZ ?? 0, c = [xy.reduce((t, q) => t + q[0], 0) / xy.length, xy.reduce((t, q) => t + q[1], 0) / xy.length], az = wallAt(ringAt(b, a.z + 0.3), c).az; lookFrom(c[0], c[1], b.base - g0 + a.z + 1.5, az, `${attName(a)}（${attFloor(a)}階）`, b.id); return; } // 点で描いた形：形の真ん中から、近い壁の外向きに
          const pw = placeWindow(ringAt(b, a.z), a.az ?? 180, (a.pos ?? 50) / 100, e); if (!pw) return;
          const t = (pw.normalAz * Math.PI) / 180, k = Math.max(0, a.d / 2 - 0.3), g0 = S.groundZ ?? 0;
          lookFrom(pw.x + Math.sin(t) * k, pw.y + Math.cos(t) * k, b.base - g0 + a.z + 1.5, pw.normalAz, `${attName(a)}（${attFloor(a)}階）`, b.id);
        });
        li.append(' ', look);
      }
      ul.append(li);
    }
  }
  /** バルコニー・庇だけを作り直して、3D表示と地図の影にすぐ反映する（日照時間の計算は「完了」で） */
  function attachLive() {
    const base = S.buildings.filter((x) => x.kind !== 'attach');
    S.buildings = base.concat(attachBuildings(base));
    S.byId = new Map(S.buildings.map((x) => [x.id, x]));
    C.updateBuildingLayer(); C.scheduleDraw();
  }
  /** 追加したバルコニー・庇の変更欄。数字を変えるとすぐ3D表示に反映し、「完了」で計算し直す */
  function attEditor(b, a) {
    const orig = { ...a };
    const box = el('div', 'att-edit');
    const num = (v, min, max, step) => { const i = el('input'); i.type = 'number'; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(v); return i; };
    const lab = (t, ...c) => { const l = el('label', 'inline', t); l.append(...c); return l; };
    // 壁：今の壁と、ほかの壁（長い順）
    const wall = el('select');
    const cur = attachEdge(b, a);
    for (const w of wallList(ringAt(b, a.z)).sort((p, q) => q.len - p.len)) {
      const o = el('option', null, `${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); wall.append(o);
    }
    if ([...wall.options].some((o) => Number(o.value) === cur)) wall.value = String(cur);
    const z = num(a.z, 0, 300, 0.1), w = num(a.w, 0.3, 50, 0.1), d = num(a.d, 0.1, 5, 0.05);
    const z0 = a.z, zOk = (v) => v < b.H || (a.kind === 'eave' && v <= b.H + 0.5) || v <= z0 + 1e-6; // 高さの上限：庇は建物の高さ＋0.5mまで。今の高さより上げなければ、ほかの項目はそのまま直せる
    // 高さは「階」と「その階の床からの高さ」で入れる（z は計算に使う地面からの高さ）
    let fk = attFloor(a, b) - 1;
    const rel = num(Math.round(attRelOf(a, b) * 100) / 100, -1, 10, 0.01);
    const setZ = () => { const v = Number(rel.value); if (Number.isFinite(v)) z.value = String(Math.round((flAt(b, fk) + v) * 1000) / 1000); };
    const floors = el('div', 'chips');
    const pos = el('input'); pos.type = 'range'; pos.min = '0'; pos.max = '100'; pos.value = String(a.pos ?? 50);
    const posV = el('span', 'win-posv', String(a.pos ?? 50));
    // 入力に合わせて、すぐ3D表示・地図の影に反映する（範囲外の値の間は反映しない）
    const live = () => {
      const nz = Number(z.value), nw = Number(w.value), nd = Number(d.value);
      if (nz >= 0 && zOk(nz)) { a.z = nz; a.zfix = 1; }
      if (a.kind !== 'wing' && nw >= 0.3 && nw <= 50) a.w = nw;
      if (nd >= 0.1 && nd <= 5) a.d = nd;
      a.pos = Number(pos.value); posV.textContent = pos.value;
      a.edge = Number(wall.value);
      if (rail) { const rh = Number(railH.value); railH.disabled = rail.value !== '1'; if (rail.value !== '1') a.rail = 0; else if (rh >= 0.3 && rh <= 3) a.rail = rh; }
      if (pitch) { const v = Number(pitch.value); if (v >= 0.5 && v <= 20) a.sun = v; }
      if (paraH) { const v = Number(paraH.value); if (v >= 0.1 && v <= 3) a.h = v; }
      if (wingH) { const v = Number(wingH.value); if (a.kind === 'wing') { if (v >= 0.3 && v <= 10) a.h = v; } else if (!wingSel.value) delete a.wing; else if (v >= 0.3 && v <= 10) a.wing = { side: wingSel.value, h: v }; wingH.disabled = a.kind === 'balcony' && !wingSel.value; }
      attachLive();
    };
    const fbs = [];
    for (let f = 0; f < nFloors(b); f++) { const bt = el('button', f === fk ? 'on' : null, `${f + 1}階`); bt.type = 'button'; fbs.push(bt); bt.addEventListener('click', () => { fk = f; fbs.forEach((x, i) => x.classList.toggle('on', i === fk)); setZ(); live(); }); floors.append(bt); }
    rel.addEventListener('input', () => { setZ(); live(); });
    for (const i of [w, d, pos]) i.addEventListener('input', live);
    wall.addEventListener('change', live);
    let rail = null, railH = null, wingSel = null, wingH = null, pitch = null, paraH = null;
    if (a.kind === 'shedroof') { pitch = num(a.sun ?? 3, 0.5, 20, 0.1); pitch.className = 'rail-h'; pitch.addEventListener('input', () => live()); }
    if (a.kind === 'parapet') { paraH = num(a.h ?? 0.6, 0.1, 3, 0.05); paraH.className = 'rail-h'; paraH.addEventListener('input', () => live()); }
    if (a.kind === 'balcony' || a.kind === 'wing') { // 袖壁：バルコニーは左右のどちらを高い壁にするか、単独の袖壁は高さ
      wingH = el('input'); wingH.type = 'number'; wingH.min = '0.3'; wingH.max = '10'; wingH.step = '0.05'; wingH.className = 'rail-h';
      wingH.value = String(a.kind === 'wing' ? a.h : a.wing?.h ?? 2.4);
      if (a.kind === 'balcony') {
        wingSel = el('select');
        for (const [v, t] of [['', 'なし'], ['l', '左（外から見て）'], ['r', '右（外から見て）'], ['both', '両側']]) { const o = el('option', null, t); o.value = v; wingSel.append(o); }
        wingSel.value = a.wing?.side || ''; wingH.disabled = !a.wing;
        wingSel.addEventListener('change', () => live());
      }
      wingH.addEventListener('input', () => live());
    }
    if (a.kind === 'balcony') {
      rail = el('select');
      for (const [v, t] of [['1', '壁・パネル（影を作る）'], ['0', '格子・ガラスなど（影を作らない）']]) { const o = el('option', null, t); o.value = v; rail.append(o); }
      const r0 = a.rail ?? 1.1;
      rail.value = r0 > 0 ? '1' : '0';
      railH = el('input'); railH.type = 'number'; railH.min = '0.3'; railH.max = '3'; railH.step = '0.05'; railH.className = 'rail-h'; railH.value = String(r0 > 0 ? r0 : 1.1); railH.disabled = r0 <= 0;
      rail.addEventListener('change', live); railH.addEventListener('input', live);
    }
    const ok = el('button', 'primary', '完了'); ok.type = 'button';
    const cancel = el('button', null, 'やめる'); cancel.type = 'button';
    ok.addEventListener('click', () => {
      const nz = Number(z.value), nw = Number(w.value), nd = Number(d.value);
      if (!(nz >= 0 && nz <= 300)) { toast('高さは0〜300mで入力してください'); return; }
      if (!zOk(nz)) { toast(a.kind === 'eave' ? `庇は、建物の高さ（${b.H}m）＋0.5mまでの位置にしてください` : `建物の高さ（${b.H}m）より低い位置にしてください`); return; }
      if (a.kind !== 'wing' && !(nw >= 0.3 && nw <= 50)) { toast('幅は0.3〜50mで入力してください'); return; }
      if (!(nd >= 0.1 && nd <= 5)) { toast('出幅は0.1〜5mで入力してください'); return; }
      if (wingH && (a.kind === 'wing' || wingSel?.value) && !(Number(wingH.value) >= 0.3 && Number(wingH.value) <= 10)) { toast('袖壁の高さは0.3〜10mで入力してください'); return; }
      if (pitch && !(Number(pitch.value) >= 0.5 && Number(pitch.value) <= 20)) { toast('勾配は0.5〜20寸で入力してください'); return; }
      if (paraH && !(Number(paraH.value) >= 0.1 && Number(paraH.value) <= 3)) { toast('パラペットの高さは0.1〜3mで入力してください'); return; }
      a.edge = Number(wall.value);
      const wl = wallList(ringAt(b, a.z)).find((x) => x.i === a.edge); if (wl) a.az = Math.round(wl.az);
      if (rail && rail.value === '1' && !(Number(railH.value) >= 0.3 && Number(railH.value) <= 3)) { toast('手すりの高さは0.3〜3mで入力してください'); return; }
      a.z = nz; if (a.kind !== 'wing') a.w = nw; a.d = nd; a.pos = Number(pos.value);
      if (rail) a.rail = rail.value === '1' ? Number(railH.value) : 0;
      if (a.kind === 'wing') a.h = Number(wingH.value);
      if (pitch) a.sun = Number(pitch.value);
      if (paraH) a.h = Number(paraH.value);
      else if (wingSel) { if (wingSel.value) a.wing = { side: wingSel.value, h: Number(wingH.value) }; else delete a.wing; }
      saveAtt(); C.applyHeights(); C.refreshAll();
      toast(`${attName(a)}（${attFloor(a)}階）を変更しました`);
    });
    cancel.addEventListener('click', () => { Object.keys(a).forEach((k) => delete a[k]); Object.assign(a, orig); saveAtt(); C.applyHeights(); C.refreshAll(); });
    const row = el('div', 'row edit-btns'); row.append(ok, cancel);
    if (a.kind === 'balcony') { // デコボコの形：建物の壁の線に合わせて、点で形を描く
      const pr = el('div', 'row wrap'), dr = el('button', 'primary', balRing(a) ? '形を点で描き直す' : '形を点で描く（デコボコの形）'); dr.type = 'button';
      dr.addEventListener('click', () => {
        const cur = balShapeLL(b, a), host = ringLL(ringAt(b, a.z + 0.3)); startDraw('balring', b.id, null, { aid: a.id, ref: [host, ...(cur ? [cur] : [])] });
        if (cur) { const xy = cur.map((q) => S.proj.toXY(...q)), x0 = Math.min(...xy.map((q) => q[0])) - 3, x1 = Math.max(...xy.map((q) => q[0])) + 3, y0 = Math.min(...xy.map((q) => q[1])) - 3, y1 = Math.max(...xy.map((q) => q[1])) + 3; setTimeout(() => { if (S.drawMode?.kind === 'balring') fitDrawRing(ringLL([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])); }, 650); } // いまのバルコニーの周りに寄せる
      });
      pr.append(dr);
      if (balRing(a)) { const sq = el('button', 'mini', '四角に戻す'); sq.type = 'button'; sq.addEventListener('click', () => { delete a.ring; saveAtt(); C.applyHeights(); C.refreshAll(); toast(`${attName(a)}（${attFloor(a)}階）を四角の形に戻しました`); }); pr.append(sq); }
      box.append(pr, el('p', 'hint', balRing(a) ? '点で描いた形です。壁・幅・出幅・位置の欄は使いません（高さ・手すり・袖壁はそのまま使えます。袖壁は点で描いた形では付きません）。建物の壁に沿った辺には手すりを付けません。' : 'L字・段違いなど四角でないバルコニーは「形を点で描く」で角を順にクリックします。2つに分けて入れたバルコニーは、1つを点で描いて全体の形にし、もう1つは削除してください。'));
    }
    const hideRect = !!balRing(a);
    box.append(...(hideRect ? [] : [lab('壁', wall)]), floors, lab(a.kind === 'eave' ? '庇の高さ（その階の床から、板の上面・m）' : a.kind === 'wing' ? '下端の高さ（その階の床から・m）' : a.kind === 'shedroof' ? '水上の高さ（壁際・その階の床から・m）' : a.kind === 'parapet' ? '屋上の高さ（その階の床から・m）' : '床からの高さ（その階の床から・m）', rel), ...(a.kind === 'wing' || hideRect ? [] : [lab('幅（m）', w)]), ...(hideRect ? [] : [lab('出幅（m）', d), lab('壁の上の位置（外から見て左端0〜右端100、中心の位置）', posRow(pos, posV))]));
    if (rail) { const rr = el('div', 'row wrap'); const hl = lab('高さ', railH); hl.append('m'); rr.append(lab('手すり', rail), hl); box.append(rr); }
    if (pitch) { const rr = el('div', 'row wrap'); const l = lab('勾配', pitch); l.append('寸'); rr.append(l); box.append(rr); }
    if (paraH) { const rr = el('div', 'row wrap'); const l = lab('パラペットの高さ', paraH); l.append('m'); rr.append(l); box.append(rr); }
    if (wingH) { const rr = el('div', 'row wrap'); const hl = lab(a.kind === 'wing' ? '袖壁の高さ（下端から）' : '高さ（床から）', wingH); hl.append('m'); if (wingSel) rr.append(lab('袖壁', wingSel)); rr.append(hl); box.append(rr); }
    box.append(row);
    return box;
  }

  // ---------- 面ごと・階ごとの日照時間（立面の色分け図） ----------
  const ELEV_CLASSES = [
    { max: 0, color: '#9aa0a6', ink: '#fff' }, { max: 60, color: '#fde9b8', ink: '#5a4300' }, { max: 120, color: '#fbd27a', ink: '#5a4300' },
    { max: 180, color: '#f6b443', ink: '#4a2f00' }, { max: 240, color: '#ee9420', ink: '#fff' }, { max: Infinity, color: '#d9730d', ink: '#fff' },
  ];
  S.elevOn = false;
  $('elevRun').addEventListener('click', () => { S.elevOn = true; renderElevation(); });
  $('elevClose').addEventListener('click', () => { S.elevOn = false; $('elevBox').replaceChildren(); $('elevClose').hidden = true; });
  /** 部分に分けた建物の、点 (x, y) にいちばん近い部分の屋根の高さ（標高） */
  function topAt(b, x, y) {
    if (!b.parts) return b.top;
    const segD = (px, py, a, c) => { const dx = c[0] - a[0], dy = c[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L)) : 0; return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
    let best = null, bd = Infinity;
    for (const p of b.parts) {
      let d = pointInRing(x, y, p.xy) ? 0 : Infinity;
      if (d) for (let i = 0; i < p.xy.length; i++) d = Math.min(d, segD(x, y, p.xy[i], p.xy[(i + 1) % p.xy.length]));
      if (d < bd - 1e-3 || (Math.abs(d - bd) <= 1e-3 && p.top > best.top)) { bd = Math.min(bd, d); best = p; }
    }
    return best.top;
  }
  /** 面ごと・階ごとの日当たりで表示する階数：地上階数 → 屋根の軒の高さ÷3m → 高さ÷3m。登録した窓のいちばん上の階より少なくしない */
  function floorCount(b) {
    const hEdited = Number.isFinite(S.edits?.[b.id]?.H) || Number.isFinite(S.scenario?.changes?.[b.id]?.H); // 高さを手で直した建物は、データの地上階数を使わない
    const given = b.userItem ? b.userItem.floors : (hEdited ? null : b.r?.s);
    const eave = b.slope?.roof?.eave;
    let n = Number.isInteger(given) && given > 0 ? given : Number.isFinite(eave) && eave > 0 ? Math.round(eave / 3) : Math.round((b.flH ?? b.H) / 3);
    for (const w of S.windows?.[b.id] || []) n = Math.max(n, floorNoOf(w));
    return Math.max(1, Math.min(20, n));
  }
  function renderElevation() {
    const box = $('elevBox'); box.replaceChildren();
    $('elevClose').hidden = !S.elevOn;
    if (!S.elevOn) return;
    const b = winHost();
    if (!b) { box.append(el('p', 'hint', '対象建物か計画建物をクリックして選んでください。')); return; }
    if (!S.times || S.times.sunrise == null) return;
    const t0 = performance.now();
    const near = S.buildings.filter((x) => !x.deleted && Math.hypot(x.cx - b.cx, x.cy - b.cy) < 400);
    const lv = b.levelParts; // 階ごとに描いた建物は、各階の外周の壁で計算する
    const floors = lv ? lv.length : floorCount(b);
    const walls = wallList(b.xy).filter((w) => w.len >= 2);
    // 同じ向きの壁はまとめず、長い順に最大8面
    const cols = walls.sort((p, q) => q.len - p.len).slice(0, 8).sort((p, q) => p.az - q.az);
    const { lat, lng } = S.target;
    const step = 10;
    const suns = [];
    for (let m = S.times.sunrise; m < S.times.sunset; m += step) suns.push([Math.min(step, S.times.sunset - m), sunPosition(jstDate(S.ymd, m + step / 2), lat, lng)]);
    const grid = cols.map((w) => {
      const poss = w.len >= 6 ? [0.2, 0.5, 0.8] : [0.5];
      return Array.from({ length: floors }, (_, f) => {
        const h = lv ? lv[f].base - b.base + 1.5 : b.recess ? flAt(b, f) + 1.05 : f * 3 + 1.5; // バルコニーを付けたマンションは、その階の床から掃き出し窓の中心まで
        if (h >= b.top - b.base) return null;
        // 階ごとの建物：その階の外周で、この面と同じ向き（±30°）のいちばん長い壁
        let ring = b.xy, wi = w.i;
        if (lv) {
          ring = lv[f].xy;
          const cand = wallList(ring).filter((x) => x.len >= 1 && azDiff(x.az, w.az) <= 30).sort((p, q) => q.len - p.len)[0];
          if (!cand) return null;
          wi = cand.i;
        }
        let tot = 0, n = 0;
        for (const pos of poss) {
          const g = placeWindow(ring, w.az, pos, wi); if (!g) continue;
          if (!lv && h >= topAt(b, g.x, g.y) - b.base) continue; // 低くした部分・斜線で削った部分には、その階がない
          n++;
          const gz = { ...g, z: b.base + h };
          for (const [dt, sun] of suns) if (windowSunlit(gz, sun, near)) tot += dt;
        }
        return n ? tot / n : null;
      });
    });
    const tbl = el('table', 'elev');
    const head = el('tr'); head.append(el('th', null, ''));
    for (const w of cols) head.append(el('th', null, `${dirName(w.az)}面\n${w.az.toFixed(0)}°・${w.len.toFixed(1)}m`));
    tbl.append(head);
    for (let f = floors - 1; f >= 0; f--) {
      const tr = el('tr'); tr.append(el('th', null, `${f + 1}階`));
      cols.forEach((w, ci) => {
        const v = grid[ci][f];
        const td = el('td', null, v == null ? '' : v < 1 ? '0分' : hm(v).replace('時間', ':').replace('分', '').replace(/:(\d)$/, ':0$1'));
        if (v != null) { const c = ELEV_CLASSES.find((k) => v <= k.max); td.style.background = c.color; td.style.color = c.ink; td.title = `${dirName(w.az)}面 ${f + 1}階：${hm(v)}`; }
        tr.append(td);
      });
      tbl.append(tr);
    }
    const name = b.userItem ? b.userItem.name : b === S.targetBldg ? '対象建物' : C.describe(b);
    box.append(el('div', 'elev-title', `${name}：面ごと・階ごとの直射日光の時間（${S.ymd.slice(5).replace('-', '月')}日、窓の高さは掃き出し窓の中心として${lv ? '各階の床から1.5m' : b.recess ? '各階の床から1.05m' : '地面から1階1.5m・2階4.5m・3階7.5m…'}）`));
    const wrap = el('div', 'scroll'); wrap.append(tbl); box.append(wrap);
    const lg = el('div', 'legend elev-legend');
    [['0分', 0], ['1時間未満', 1], ['1〜2時間', 2], ['2〜3時間', 3], ['3〜4時間', 4], ['4時間以上', 5]].forEach(([t, i]) => { const sp = el('span'); const ic = el('i'); ic.style.background = ELEV_CLASSES[i].color; sp.append(ic, document.createTextNode(t)); lg.append(sp); });
    box.append(lg);
    box.append(el('p', 'hint', `${lv ? '各階の外周の壁際' : '階の高さは1階あたり3mとして、各面の壁際'}（長い面は3か所の平均）で、太陽が面の正面側にあり周辺建物にも建物自身にも遮られない時間を10分刻みで計算しています${S.viewOnly ? '' : `（計算${Math.round(performance.now() - t0)}ミリ秒）`}。庇・バルコニーは、付けたものを含みます。`));
  }

  // ---------- 影の原因の内訳 ----------
  // 日の出〜日の入りを5分刻みで調べ、影を落としている建物ごとの時間を集計する
  function causeList(blockerAt) {
    const box = el('div', 'cause');
    if (!S.times || S.times.sunrise == null) return box;
    const acc = new Map(); let back = 0;
    for (let m = S.times.sunrise; m < S.times.sunset; m += 5) {
      const step = Math.min(5, S.times.sunset - m);
      const b = blockerAt(m + step / 2);
      if (b === 'back') back += step;
      else if (b) acc.set(b, (acc.get(b) || 0) + step);
    }
    const list = [...acc].sort((p, q) => q[1] - p[1]);
    if (!list.length && !back) return box;
    box.append(el('div', 'cause-h', '日影の原因（5分刻み）'));
    for (const [b, mins] of list.slice(0, 5)) {
      const btn = el('button', 'cause-item', `${C.describe(b)}　${hm(mins)}`); btn.type = 'button';
      if (b.kind === 'extra') btn.classList.add('extra');
      btn.addEventListener('click', () => C.selectBuilding(b.host || b.id));
      box.append(btn);
    }
    if (list.length > 5) box.append(el('div', 'hint', `ほか${list.length - 5}棟`));
    if (back) box.append(el('div', 'hint', `太陽が壁の正面にない時間（裏側・ほぼ平行）　${hm(back)}`));
    return box;
  }
  function renderCauses() {
    const host = $('shadeCause'); host.replaceChildren();
    if (!S.target || $('timelineSection').hidden) return;
    const { lat, lng } = S.target, zz = C.z0(), ex = C.excludeId();
    host.append(causeList((m) => sunBlocker(0, 0, zz, sunPosition(jstDate(S.ymd, m), lat, lng), S.buildings, ex)));
  }

  // ---------- 現況との比較 ----------
  function renderCompare() {
    const box = $('compareSum');
    if (!S.compare || !S.scenario || !S.baseBuildings || !S.times || S.times.sunrise == null) { box.hidden = true; return; }
    const { lat, lng } = S.target, zz = C.z0(), ex = C.excludeId();
    const total = (list) => dayTimeline(S.times.sunrise, S.times.sunset, 5, (m) => sunPosition(jstDate(S.ymd, m), lat, lng), (sun) => isSunlit(0, 0, zz, sun, list, ex)).filter((x) => x.sun).reduce((s, x) => s + x.to - x.from, 0);
    const a = total(S.baseBuildings), b = total(S.buildings), d = b - a;
    box.hidden = false;
    box.replaceChildren(el('div', null, `この地点の日照時間（高さ${S.hm}m）`),
      el('div', 'cmp-row', `現況 ${hm(a)} → 「${S.scenario.name}」 ${hm(b)}`),
      el('div', d < 0 ? 'cmp-diff minus' : 'cmp-diff', d === 0 ? '変化なし' : `${d < 0 ? '−' : '＋'}${hm(Math.abs(d))}`));
  }

  // ---------- 累積日影図 ----------
  // 地図に重ねる追加描画（比較で新たに日影になる範囲・選んだ建物の影）
  function paintExtra(T) {
    const cw = map.getCanvas().clientWidth, ch = map.getCanvas().clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cumCanvas.width !== Math.round(cw * dpr) || cumCanvas.height !== Math.round(ch * dpr)) { cumCanvas.width = Math.round(cw * dpr); cumCanvas.height = Math.round(ch * dpr); cumCanvas.style.width = `${cw}px`; cumCanvas.style.height = `${ch}px`; }
    cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, cumCanvas.width, cumCanvas.height);
    if (!S.target || S.view3d || S.drawView) return;
    const tr = T || C.screenTransform();
    if (!tr) return;
    cctx.setTransform(tr.a * dpr, tr.b * dpr, tr.c * dpr, tr.d * dpr, tr.e * dpr, tr.f * dpr);
    if (S.compare && S.baseBuildings && C.lastSun && C.lastSun.altitude > 0) {
      // 新たに日影になる範囲＝検討プランの影 − 現況の影
      cumCanvas.style.opacity = '0.55';
      const sun = C.lastSun, zz = C.z0(), ex = C.excludeId();
      const pathOf = (list) => {
        cctx.beginPath();
        for (const b of list) {
          if (b.deleted || b.id === ex || Math.hypot(b.cx, b.cy) > 350) continue;
          const sh = buildingShadow(b, zz, sun); if (!sh) continue;
          for (const q of sh.polys) {
            cctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) cctx.lineTo(q[i][0], q[i][1]);
          }
        }
      };
      cctx.fillStyle = '#d9480f'; pathOf(S.buildings); cctx.fill('nonzero');
      cctx.globalCompositeOperation = 'destination-out'; pathOf(S.baseBuildings); cctx.fill('nonzero');
      cctx.beginPath(); for (const b of S.buildings) { if (b.deleted || b.road) continue; cctx.moveTo(b.xy[0][0], b.xy[0][1]); for (let i = 1; i < b.xy.length; i++) cctx.lineTo(b.xy[i][0], b.xy[i][1]); } cctx.fill('nonzero');
      cctx.globalCompositeOperation = 'source-over';
    }
    // 選んだ建物が落とす影を黄色で強調（どの建物の影かを説明するため）
    const sb = S.selected;
    if (sb && !sb.deleted && C.lastSun && C.lastSun.altitude > 0) {
      const sh = buildingShadow(sb, C.z0(), C.lastSun);
      if (sh) {
        if (!(S.compare && S.baseBuildings)) cumCanvas.style.opacity = '0.6';
        cctx.fillStyle = '#f2b705'; cctx.beginPath();
        for (const q of sh.polys) {
          cctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) cctx.lineTo(q[i][0], q[i][1]);
        }
        cctx.fill('nonzero');
        cctx.globalCompositeOperation = 'destination-out';
        cctx.beginPath(); for (const b of S.buildings) { if (b.deleted || b.road || Math.hypot(b.cx - sb.cx, b.cy - sb.cy) > 300) continue; cctx.moveTo(b.xy[0][0], b.xy[0][1]); for (let i = 1; i < b.xy.length; i++) cctx.lineTo(b.xy[i][0], b.xy[i][1]); } cctx.fill('nonzero');
        cctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  // ---------- 画像保存 ----------
  // 描画を待つ。資料のタブが前に出て元のタブが裏に回ると、Chromeは描画（requestAnimationFrame）を止めるため、
  // 裏のときはその場で1回描かせる（map.redraw）。表でも合図が来なければ3秒で先へ進む
  async function waitRender() {
    if (document.hidden) { try { map.redraw(); } catch { /* 描けない場合もそのまま進む */ } return; }
    const ok = await Promise.race([
      (async () => {
        await new Promise((r) => { map.once('render', r); map.triggerRepaint(); });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return true;
      })(),
      new Promise((r) => setTimeout(() => r(false), 3000)),
    ]);
    if (!ok) { try { map.redraw(); } catch { /* そのまま進む */ } }
  }
  function wrapText(ctx, text, maxW) {
    const lines = []; let cur = '';
    for (const ch of text) { if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch; }
    if (cur) lines.push(cur);
    return lines;
  }
  function dataYears() {
    const ys = {}; for (const b of S.buildings) if (b.r?.y && b.r.y !== '0001') ys[b.r.y] = (ys[b.r.y] || 0) + 1;
    const top = Object.entries(ys).sort((a, b) => b[1] - a[1])[0];
    return top ? `${top[0]}年調査（${S.index?.sources?.map((s) => `${s.name}${s.year}年度版`).join('・') || ''}）` : '不明';
  }
  /** いまの地図と影を1枚の画像（キャンバス）にする */
  /** 選んだ建物が全部入るように地図を寄せて撮り、資料の画像の縦横比（aspect＝横÷縦）で切り出す */
  async function snapshotBuilding(b, aspect) {
    const scale = Math.min(2, window.devicePixelRatio || 1), parts = b.levelParts || b.parts || [b];
    const ll = []; for (const pt of parts) for (const [x, y] of pt.xy || b.xy) ll.push(S.proj.toLL(x, y));
    for (const at of S.buildings) if (at.host === b.id || at.hostId === b.id) for (const [x, y] of at.xy || []) ll.push(S.proj.toLL(x, y));
    let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
    for (const [lg, la] of ll) { w = Math.min(w, lg); e = Math.max(e, lg); so = Math.min(so, la); n = Math.max(n, la); }
    const hM = Math.max(3, (b.top ?? 0) - (b.base ?? 0));
    const mc = map.getCanvas(), cw = mc.clientWidth, ch = mc.clientHeight, pad = C.mapPadding();
    const vl = pad.left || 0, vr = cw - (pad.right || 0), vt = pad.top || 0, vb = ch - (pad.bottom || 0);
    let box = null;
    for (let k = 0; k < 4; k++) {
      if (k === 0) map.fitBounds([[w, so], [e, n]], { padding: { top: vt + (vb - vt) * 0.4, bottom: (ch - vb) + (vb - vt) * 0.2, left: vl + (vr - vl) * 0.3, right: (cw - vr) + (vr - vl) * 0.3 }, maxZoom: 20, duration: 0, bearing: map.getBearing(), pitch: map.getPitch() });
      await waitRender();
      // 建物の画面上の範囲（地面の外周＋高さの分だけ上に）
      const pts = ll.map((q) => map.project(q));
      const c0 = map.unproject([cw / 2, ch / 2]), c1 = map.unproject([cw / 2 + 100, ch / 2]);
      const q0 = S.proj.toXY(c0.lng, c0.lat), q1 = S.proj.toXY(c1.lng, c1.lat), mPerPx = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) / 100 || 0.1; // 地図を回していても正しい長さになるよう、東西・南北の両方から求める
      const up = (hM / Math.abs(mPerPx)) * Math.sin((map.getPitch() * Math.PI) / 180) * 1.05;
      let x0 = Math.min(...pts.map((q) => q.x)), x1 = Math.max(...pts.map((q) => q.x)), y0 = Math.min(...pts.map((q) => q.y)) - up, y1 = Math.max(...pts.map((q) => q.y));
      const mx = (x1 - x0) * 0.45 + 30, my = (y1 - y0) * 0.25 + 20; x0 -= mx; x1 += mx; y0 -= my; y1 += my;
      let bw = x1 - x0, bh = y1 - y0; if (bw / bh < aspect) bw = bh * aspect; else bh = bw / aspect;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (bw <= vr - vl && bh <= vb - vt) { box = { x: Math.max(vl, Math.min(vr - bw, cx - bw / 2)), y: Math.max(vt, Math.min(vb - bh, cy - bh / 2)), w: bw, h: bh }; break; }
      const f = Math.max(bw / (vr - vl), bh / (vb - vt)) * 1.05;
      map.jumpTo({ zoom: map.getZoom() - Math.log2(f), center: map.unproject([cx, cy]) });
    }
    await waitRender();
    const full = snapshotPanel(scale);
    if (!box) return full.toDataURL('image/jpeg', 0.88);
    const out = document.createElement('canvas'); out.width = Math.round(box.w * scale); out.height = Math.round(box.h * scale);
    out.getContext('2d').drawImage(full, box.x * scale, box.y * scale, box.w * scale, box.h * scale, 0, 0, out.width, out.height);
    return out.toDataURL('image/jpeg', 0.9);
  }
  function snapshotPanel(scale) {
    const mc = map.getCanvas(); const cw = mc.clientWidth, ch = mc.clientHeight;
    const cv = document.createElement('canvas'); cv.width = Math.round(cw * scale); cv.height = Math.round(ch * scale);
    const x = cv.getContext('2d');
    x.drawImage(mc, 0, 0, cv.width, cv.height);
    x.globalAlpha = 0.42; x.drawImage(C.overlay, 0, 0, cv.width, cv.height);
    x.globalAlpha = Number(cumCanvas.style.opacity || 0.6); x.drawImage(cumCanvas, 0, 0, cv.width, cv.height);
    x.globalAlpha = 1;
    x.scale(scale, scale);
    // 対象物件
    const p = map.project([S.target.lng, S.target.lat]);
    x.fillStyle = '#c8102e'; x.strokeStyle = '#fff'; x.lineWidth = 3;
    x.beginPath(); x.arc(p.x, p.y, 8, 0, Math.PI * 2); x.fill(); x.stroke();
    // 方位
    x.save(); x.translate(34, 40); x.fillStyle = 'rgba(255,255,255,.95)'; x.fillRect(-22, -26, 44, 56);
    x.rotate((-map.getBearing() * Math.PI) / 180);
    x.fillStyle = '#1f2523'; x.beginPath(); x.moveTo(0, -14); x.lineTo(7, 12); x.lineTo(0, 7); x.lineTo(-7, 12); x.closePath(); x.fill();
    x.restore(); x.fillStyle = '#c8102e'; x.font = 'bold 12px sans-serif'; x.textAlign = 'center'; x.fillText('N', 34, 26);
    // 縮尺
    const c0 = map.unproject([cw / 2, ch / 2]), c1 = map.unproject([cw / 2 + 100, ch / 2]);
    const q0 = S.proj.toXY(c0.lng, c0.lat), q1 = S.proj.toXY(c1.lng, c1.lat), mPer100 = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) || 1; // 地図を回していても正しい長さになるように
    const nice = [5, 10, 20, 25, 50, 100, 200, 250, 500].find((v) => (v / mPer100) * 100 >= 70) || 500;
    const px = (nice / mPer100) * 100;
    x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(10, ch - 34, px + 20, 26);
    x.strokeStyle = '#1f2523'; x.lineWidth = 2; x.beginPath(); x.moveTo(20, ch - 14); x.lineTo(20 + px, ch - 14); x.moveTo(20, ch - 19); x.lineTo(20, ch - 14); x.moveTo(20 + px, ch - 19); x.lineTo(20 + px, ch - 14); x.stroke();
    x.fillStyle = '#1f2523'; x.font = '12px sans-serif'; x.textAlign = 'left'; x.fillText(`${nice} m`, 24, ch - 20);
    return cv;
  }
  function composeImage(panels, labels, opt) {
    const scale = opt.scale, pw = panels[0].width, ph = panels[0].height, gap = Math.round(8 * scale);
    const W = pw * panels.length + gap * (panels.length - 1), labH = labels ? Math.round(34 * scale) : 0;
    const out = document.createElement('canvas');
    const font = (w, px) => `${w} ${Math.round(px * scale)}px 'Noto Sans JP','Hiragino Sans','Yu Gothic',sans-serif`;
    const tmp = out.getContext('2d'); tmp.font = font(400, 13);
    const infoLines = opt.info.split('\n').flatMap((t) => wrapText(tmp, t.trim(), W - 32 * scale));
    const headH = Math.round((66 + infoLines.length * 19) * scale);
    tmp.font = font(400, 12);
    const notes = [
      '本資料は住宅購入検討用の参考資料であり、実際の日照や建築基準法上の日影規制への適合を保証するものではありません。天候・雲の影響は含みません。',
      '建物はPLATEAUのLOD1（箱型）で計算しています。勾配屋根・庇・バルコニー・屋上設備・樹木の影、データ整備後の新築・解体は反映されていません。',
    ];
    if (S.scenario) notes.push(`「${S.scenario.name}」は設定した仮定に基づくシミュレーションで、法令上建築可能な建物であることを保証するものではありません。`);
    const srcLine = `出典：国土交通省 Project PLATEAU 3D都市モデル（加工して作成）・国土地理院 地理院タイル　首都高の高架：東京都 区部点群データ（CC BY 4.0、加工して作成）　建物データ：${dataYears()}`;
    const lines = [srcLine, ...notes].flatMap((t) => wrapText(tmp, t, W - 32 * scale));
    const footH = Math.round((16 + lines.length * 18) * scale);
    out.width = W; out.height = headH + labH + ph + footH;
    const x = out.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height);
    x.fillStyle = '#2f5d50'; x.fillRect(0, 0, W, Math.round(6 * scale));
    x.fillStyle = '#2f5d50'; x.font = font(700, 13); x.fillText('株式会社富士屋不動産', 16 * scale, 26 * scale);
    x.fillStyle = '#1f2523'; x.font = font(700, 18); x.fillText(`日当たり・日影シミュレーション　${S.target.name || ''}`, 16 * scale, 50 * scale);
    x.font = font(400, 13); x.fillStyle = '#3d413f';
    infoLines.forEach((l, i) => x.fillText(l, 16 * scale, (74 + i * 19) * scale));
    panels.forEach((p, i) => {
      const ox = i * (pw + gap);
      if (labels) { x.fillStyle = '#f3efe6'; x.fillRect(ox, headH, pw, labH); x.fillStyle = '#1f2523'; x.font = font(700, 14); x.fillText(labels[i], ox + 12 * scale, headH + 23 * scale); }
      x.drawImage(p, ox, headH + labH);
    });
    x.font = font(400, 12); x.fillStyle = '#3d413f';
    lines.forEach((l, i) => x.fillText(l, 16 * scale, headH + labH + ph + (20 + i * 18) * scale));
    return out;
  }
  function download(canvas, name) {
    canvas.toBlob((blob) => {
      if (!blob) { toast('画像を作成できませんでした'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast('画像を保存しました');
    }, 'image/png');
  }
  const fileName = (suffix) => `日影_${(S.target.name || '物件').replace(/[\\/:*?"<>|\s]/g, '')}_${S.ymd}_${suffix}.png`;
  const sunText = (sun) => (sun.altitude > 0 ? `太陽高度${sun.altitude.toFixed(1)}°・方位角${sun.azimuth.toFixed(1)}°` : '日の出前・日没後');
  $('savePng').addEventListener('click', async () => {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    try {
      C.draw(); await waitRender();
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const sun = sunPosition(jstDate(S.ymd, S.minutes), S.target.lat, S.target.lng);
      const [, mo, d] = S.ymd.split('-').map(Number);
      const info = [S.target.address ? `所在地：${S.target.address}` : '', `${S.ymd.slice(0, 4)}年${mo}月${d}日 ${fmtTime(S.minutes)}（日本標準時）　測定面の高さ ${S.hm}m　${sunText(sun)}`,
        S.scenario ? `検討プラン：${S.scenario.name}` : ''].filter(Boolean).join('\n');
      download(composeImage([snapshotPanel(scale)], null, { scale, info }), fileName(fmtTime(S.minutes).replace(':', '')));
    } catch (e) { toast('画像を保存できませんでした（地図の画像が使えない状態です）'); console.error(e); }
  });
  $('saveCompare').addEventListener('click', async () => {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    const keep = { ymd: S.ymd, minutes: S.minutes };
    try {
      if ($('cmpWinter').checked) { S.ymd = seasonalPoints(Number(S.ymd.slice(0, 4))).winter.ymd; C.refreshAll(); }
      const scale = Math.min(1.5, window.devicePixelRatio || 1);
      const panels = [], labels = [];
      for (const m of [540, 720, 900]) {
        S.minutes = m; C.draw(); paintExtra(); await waitRender();
        const sun = sunPosition(jstDate(S.ymd, m), S.target.lat, S.target.lng);
        panels.push(snapshotPanel(scale)); labels.push(`${fmtTime(m)}　${sunText(sun)}`);
      }
      const [, mo, d] = S.ymd.split('-').map(Number);
      const info = [S.target.address ? `所在地：${S.target.address}` : '', `${S.ymd.slice(0, 4)}年${mo}月${d}日（日本標準時）　測定面の高さ ${S.hm}m　9時・12時・15時の比較`, S.scenario ? `検討プラン：${S.scenario.name}` : ''].filter(Boolean).join('\n');
      download(composeImage(panels, labels, { scale, info }), fileName('9時12時15時'));
    } catch (e) { toast('画像を保存できませんでした'); console.error(e); }
    S.ymd = keep.ymd; S.minutes = keep.minutes; C.refreshAll();
  });

  // ---------- 周辺の家から見る（向かいの家の窓の位置から、建て替え後の建物がどう見えるか） ----------
  // 周辺の家の窓の位置は建物データ（PLATEAU）にないので、当社が現地・写真で確かめた位置を置く。お客様用の画面は、置いた位置から見るだけ。
  // 検討プランごとに保存：{ 検討プランID（現況は ''）: [{ id, bid（その家）, e（壁の番号）, pos（外から見て壁の左端0〜右端100）, h（その家の地面からの目の高さ m）, name, n（壁の向き）, la, ln（置いたときの位置） }] }
  // この機能をやめるときは、この区画と「nbr」の付く行（このファイル、index.html の nbrSection・vNbr、style.css、view3d.js の setMarks、app.js の nv）を消す。
  const NBR_KEY = 'fujiya-sunlight-nbrviews-v1';
  const nbrStore = load(NBR_KEY, {});
  let nbrViewList = [], nbrOpen = null; // お客様用の画面の分（URLから）、変更欄を開いている位置
  const nbrList = () => (S.viewOnly ? nbrViewList : (nbrStore[S.scenario?.id || ''] ||= []));
  const saveNbr = () => { for (const k of Object.keys(nbrStore)) if (!nbrStore[k]?.length) delete nbrStore[k]; save(NBR_KEY, nbrStore); };
  /** 読み込んだ値・URLの値を確かめて、使う項目だけにする（おかしければ null） */
  function cleanNbr(v) {
    if (!v || typeof v !== 'object' || typeof v.bid !== 'string' || !/^[\w.#-]{1,80}$/.test(v.bid) || !Number.isFinite(v.h) || v.h < 0.3 || v.h > 100) return null;
    const o = { id: typeof v.id === 'string' && /^[\w-]{1,40}$/.test(v.id) ? v.id : uid('nv'), bid: v.bid, e: Number.isInteger(v.e) && v.e >= 0 && v.e < 1000 ? v.e : null, pos: Number.isFinite(v.pos) ? Math.min(100, Math.max(0, v.pos)) : 50, h: Math.round(v.h * 100) / 100,
      name: (typeof v.name === 'string' ? v.name.replace(/[\u0000-\u001f<>]/g, '').slice(0, 30) : '') || '周辺の建物の窓', n: Number.isFinite(v.n) ? ((v.n % 360) + 360) % 360 : 180 };
    if (Number.isFinite(v.la) && Number.isFinite(v.ln) && Math.abs(v.la) <= 90 && Math.abs(v.ln) <= 180) { o.la = v.la; o.ln = v.ln; }
    if (Number.isInteger(v.fl) && v.fl >= 1 && v.fl <= 60) o.fl = v.fl;
    return o;
  }
  /** 見られる側の建物：検討プランの計画建物。なければ対象建物 */
  const nbrGoals = () => { const p = (S.buildings || []).filter((b) => !b.deleted && b.kind === 'plan' && b.xy?.length >= 3); return p.length ? p : S.targetBldg && !S.targetBldg.deleted && S.targetBldg.xy?.length >= 3 ? [S.targetBldg] : []; };
  const nbrGoalName = (t) => (t.kind === 'plan' ? '建て替え後の建物' : '対象の建物');
  /** その建物の階数と、階ごとの窓の高さ（地面からの目の高さ）。戸建て（3階まで）は1階分3m、4階以上は建物の高さ÷階数（2.6〜3.6m）で、各階の床から1.5m */
  function nbrFloors(b) {
    const H = bodyH(b), s = Number(b.r?.s) || Number(b.userItem?.floors) || 0;
    const n = Math.min(60, Math.max(1, Number.isInteger(s) && s >= 1 ? s : Math.round(H / 3)));
    const per = n >= 4 ? Math.min(3.6, Math.max(2.6, H / n)) : 3, list = [];
    for (let k = 1; k <= n; k++) { const h = Math.round(((k - 1) * per + 1.5) * 10) / 10; if (h <= H - 0.3 || k === 1) list.push({ fl: k, h: Math.min(h, Math.max(0.3, Math.round((H - 0.3) * 10) / 10)) }); }
    return list;
  }
  /** 壁のその位置（x, y は壁の0.3m外、n は壁の向き）の建物の高さ（地面から）。一部の高さを変えた建物は、その部分の高さ */
  function nbrTopAt(b, x, y, n) {
    const k = (n * Math.PI) / 180, px = x - Math.sin(k) * 0.8, py = y - Math.cos(k) * 0.8; // 壁の0.5m内側
    const tops = (b.parts || []).filter((p) => p.bbox[0] <= px && p.bbox[2] >= px && p.bbox[1] <= py && p.bbox[3] >= py && pointInRing(px, py, p.xy)).map((p) => p.top);
    return (tops.length ? Math.max(...tops) : b.top) - b.base;
  }
  /** その位置の高さに収まらない階なら、収まるいちばん上の階へ下げる（下げたら true） */
  function nbrFit(v) {
    const g = nbrGeom(v); if (!g?.b) return false;
    const top = nbrTopAt(g.b, g.x, g.y, g.n); if (v.h <= top - 0.3 + 1e-6) return false;
    const fls = nbrFloors(g.b).filter((f) => f.h <= top - 0.3 + 1e-6), f = fls[fls.length - 1] || { fl: 1, h: Math.max(0.3, Math.round((top - 0.3) * 10) / 10) }, cur = nbrFlOf(v, g.b);
    v.name = v.name.replace(`${cur}階の窓`, `${f.fl}階の窓`); v.fl = f.fl; v.h = f.h;
    toast(`この部分は高さ${top.toFixed(1)}mなので、${f.fl}階の窓にしました`);
    return true;
  }
  const nbrFlOf = (v, b) => v.fl || (b ? nbrFloors(b).reduce((p, f) => (Math.abs(f.h - v.h) < Math.abs(p.h - v.h) ? f : p)).fl : v.h < 3 ? 1 : v.h < 6 ? 2 : Math.floor(v.h / 3) + 1);
  const nbrNoun = (b) => ([412, 414].includes(Number(b?.r?.u)) ? 'マンション' : [411, 413, 415].includes(Number(b?.r?.u)) ? '家' : '建物');
  const ringMid = (xy) => { let x = 0, y = 0; for (const p of xy) { x += p[0]; y += p[1]; } return [x / xy.length, y / xy.length]; };
  const azTo = (x0, y0, x1, y1) => ((Math.atan2(x1 - x0, y1 - y0) * 180) / Math.PI + 360) % 360;
  /** 置いた位置の今の座標：{ x, y（壁の0.3m外）, z（対象地点の地面からの目の高さ）, n（壁の向き）, e（壁の番号）, b（その家） }。家が見つからなければ置いたときの位置 */
  function nbrGeom(v) {
    const g0 = S.groundZ ?? 0, b = S.byId?.get(v.bid);
    if (b && !b.deleted && b.kind !== 'attach' && b.xy?.length >= 3) {
      const ring = ringAt(b, v.h), pw = placeWindow(ring, v.n, v.pos / 100, v.e != null && v.e < ring.length ? v.e : null);
      if (pw) return { x: pw.x, y: pw.y, z: b.base - g0 + v.h, n: pw.normalAz, e: pw.edge, b };
    }
    if (S.proj && Number.isFinite(v.la)) { const [x, y] = S.proj.toXY(v.ln, v.la); return { x, y, z: v.h, n: v.n, e: null, b: null }; }
    return null;
  }
  /** 見る先：いちばん近い見られる側の建物。{ t, d（壁からその建物までの水平距離）, az（その建物の中心への向き） } */
  function nbrAim(g) {
    let best = null;
    for (const t of nbrGoals()) { if (t === g.b) continue; const d = ringDistance(t.xy, [g.x, g.y]); if (!best || d < best.d) best = { t, d }; }
    if (!best) return null;
    const c = ringMid(best.t.xy);
    return { t: best.t, d: best.d + 0.3, az: azTo(g.x, g.y, c[0], c[1]) };
  }
  const nbrDesc = (v, g, a) => (g ? `${dirName(g.n)}向きの壁・地面から${v.h.toFixed(1)}m${a ? `・${nbrGoalName(a.t)}まで約${a.d.toFixed(1)}m` : ''}` : 'この家が建物データに見つかりません');
  /** 周辺の建物から眺めている間、見られる側の建物（プランの家）の窓を、室内が見える描き方にする：階ごとの床・天井の高さとその階の外周を渡す */
  function peekUpdate() {
    if (!C.V?.setPeek) return;
    if (!LK?.nbr) { C.V.setPeek(null); return; }
    C.V.setPeek(nbrGoals().map((b) => ({ id: b.id, ...roomLevels(b) })));
  }
  /** 建物の各階の室内の形：floors [{ z0（床）, z1（天井）。対象地点の地面から, xy（その階の外周）, fh（床にあいた吹き抜けの外周）, ch（天井にあいた吹き抜けの外周） }]、rims [{ xy, z0, z1 }]（吹き抜けのふちの立ち上がり） */
  /** 階 k の天井：{ h（床から）, set（天井高を入れてあるか）, drop（勾配天井なら、屋根の面から天井まで。なければ null） } */
  function ceilInfo(b, k) {
    const lvs = b?.userItem?.levels, lv = b?.levelParts && lvs?.length > 1 ? lvs[k] : null, st = flAt(b, k + 1) - flAt(b, k), last = !!lv && k === lvs.length - 1;
    const set = Number.isFinite(lv?.ceil) && lv.ceil >= 1.8 && lv.ceil <= 6;
    return { h: set ? (last ? lv.ceil : Math.min(lv.ceil, st - 0.05)) : st - CEIL_GAP, set, drop: last && b.roof && Number.isFinite(lv.cs) ? lv.cs : null };
  }
  function roomLevels(b, raw = false) { // raw：部屋の切り分け用（「仕切らない」のドアの壁も残す）。ふだんは室内の表示用に、その壁を抜く
    const g0 = S.groundZ ?? 0, H = b.top - b.base, floors = [], rims = [], vr = new Map(), V = (k) => { if (!vr.has(k)) vr.set(k, raw ? voidRings(b, k) : openRings(b, k)); return vr.get(k); };
    for (let k = 0, kn = b.mmodel ? b.mmodel.levels.length : 12; k < kn; k++) { // 床：階の高さ。天井：次の階の床−天井のふところ0.4m（屋根より上にはしない）
      const f = flAt(b, k); if (!(f + 1.8 <= H)) break;
      const ci = ceilInfo(b, k); let c = Math.min(flAt(b, k + 1) - 0.4, H - 0.15);
      if (ci.drop != null) c = Math.min(b.roof.ridge - ci.drop, ci.set ? f + ci.h : Infinity); else if (ci.set) c = Math.min(f + ci.h, H - 0.05); // 勾配天井：いちばん高い所。低い所は3Dで屋根に合わせて下げる
      const ring = ringAt(b, f + 1.0);
      if (!(ring?.length >= 3) || !(c - f > 1.5)) continue;
      floors.push({ k, z0: b.base - g0 + f, z1: b.base - g0 + c, ...(ci.drop != null ? { drop: ci.drop } : {}), xy: ring, fh: k > 0 ? V(k) : [], ch: V(k + 1), parts: raw ? partsXY(b, k) : openParts(b, k, partsXY(b, k)), doors: raw ? [] : doorsXY(b, k) });
      for (const xy of V(k + 1)) rims.push({ xy, z0: b.base - g0 + c, z1: b.base - g0 + flAt(b, k + 1) + 0.02 }); // 天井から上の階の床まで
    }
    return { floors, rims };
  }
  const nbrWhat = (v, a) => `${v.name}${a ? `（${nbrGoalName(a.t)}まで約${a.d.toFixed(1)}m）` : ''}`;
  /** 眺めている途中で窓の位置を直したとき：向きはそのままで、目の位置だけ移す */
  function nbrMove(v) {
    const g = nbrGeom(v); if (!g || !LK) return;
    const k = (g.n * Math.PI) / 180;
    const a = nbrAim(g);
    LK.x = g.x + Math.sin(k) * 0.2; LK.y = g.y + Math.cos(k) * 0.2; LK.z = g.z; LK.floor = g.z - 1.5; LK.what = nbrWhat(v, a);
    if (azDiff(LK.az, g.n) > 80) { LK.az = a && azDiff(a.az, g.n) <= 85 ? a.az : g.n; LK.az0 = LK.az; } // 隣の壁へ移って建物の中を向いてしまうときは、見る向きを合わせ直す
    lookApply();
  }
  /** 眺めている窓の位置を動かす（操作盤のボタン）。df：階（＋1 上の階、−1 下の階）、ds：壁に沿って（m。室内から外を見て右が＋） */
  function nbrShift(df, ds) {
    const v = LK?.nbr && nbrList().find((x) => x.id === LK.nbr), g = v && nbrGeom(v);
    if (!g?.b) { if (v) toast('この位置の建物が見つからないため、動かせません'); return; }
    if (df) {
      const fls = nbrFloors(g.b), cur = nbrFlOf(v, g.b), nx = fls.find((f) => f.fl === cur + df);
      if (!nx) { toast(df > 0 ? 'いちばん上の階です' : '1階です'); return; }
      const top = nbrTopAt(g.b, g.x, g.y, g.n);
      if (df > 0 && nx.h > top - 0.3 + 1e-6) { toast(`この部分の高さは${top.toFixed(1)}mなので、これより上の階はありません（左右へ動かすと、高い部分の壁へ移れます）`); return; }
      v.name = v.name.replace(`${cur}階の窓`, `${nx.fl}階の窓`); v.fl = nx.fl; v.h = nx.h;
      const g2 = nbrGeom(v); if (g2) { v.e = g2.e; v.n = Math.round(g2.n * 10) / 10; } // 階で外周が変わる建物（上の階が小さいなど）は、同じ向きの壁に付け直す
    }
    if (ds) {
      // 外から見て右へが＋なので、室内から見て右へは逆向き。10cmずつ進み、壁の端か、建物がこの階より低くなる所（マンションの端など）で止まる
      const ring = ringAt(g.b, v.h), step = -Math.sign(ds) * 0.1, n = Math.round(Math.abs(ds) / 0.1);
      let cur = null, why = '';
      const lowNow = v.h > nbrTopAt(g.b, g.x, g.y, g.n) - 0.3 + 1e-6; // 今の位置がすでに低い部分なら、高さでは止めない（高い部分へ戻れるように）
      for (let k = 0; k < n; k++) {
        const w = walkWall(ring, cur ? cur.edge : g.e, cur ? cur.pos : v.pos / 100, step, 0.3, true);
        if (!w || w.end) { why = 'end'; break; }
        const pw = placeWindow(ring, w.normalAz, w.pos, w.edge), top = pw ? nbrTopAt(g.b, pw.x, pw.y, w.normalAz) : 0;
        if (!pw || (!lowNow && v.h > top - 0.3 + 1e-6)) { why = 'low'; break; }
        cur = w;
      }
      if (!cur) { toast(why === 'low' ? `ここが建物の${ds < 0 ? '左' : '右'}端です（この先は${nbrFlOf(v, g.b)}階まで届かない低い部分です）` : `この壁の${ds < 0 ? '左' : '右'}端です（ほかの壁へ移るときは、地図で窓の位置を置き直してください）`); return; }
      v.e = cur.edge; v.pos = Math.round(cur.pos * 10000) / 100; v.n = Math.round(cur.normalAz * 10) / 10;
    }
    const g3 = nbrGeom(v);
    if (g3?.b && S.proj) { const k = (g3.n * Math.PI) / 180, [ln, la] = S.proj.toLL(g3.x - Math.sin(k) * 0.3, g3.y - Math.cos(k) * 0.3); v.la = +la.toFixed(7); v.ln = +ln.toFixed(7); }
    saveNbr(); renderNbr(); nbrMove(v);
  }
  const mvShift = (df, ds) => (LK?.nbr ? nbrShift(df, ds) : winShift(df, ds)); // 周辺の建物の窓の位置か、眺めている窓そのものか
  { // 操作盤の「窓の位置」のボタン（周辺の建物から眺めているとき・窓から眺めているときに出す）
    const wrap = el('div', 'look-btns'); wrap.id = 'lookNbr'; wrap.hidden = true;
    const grp = el('span', 'look-grp'), lab = el('span', 'look-lab'); lab.append(el('span', 't-long', '窓の位置を動かす'), el('span', 't-short', '窓の位置'));
    const mk = (lg, sh, title, fn) => { const b = el('button', 'mini'); b.type = 'button'; b.title = title; b.append(el('span', 't-long', lg), el('span', 't-short', sh)); b.addEventListener('click', fn); return b; };
    grp.append(lab, mk('▲ 上の階', '▲階', '1つ上の階の窓へ', () => mvShift(1, 0)), mk('▼ 下の階', '▼階', '1つ下の階の窓へ', () => mvShift(-1, 0)), mk('◀ 左へ', '◀窓', '窓の位置を、外を見て左へ0.5m', () => mvShift(0, -0.5)), mk('右へ ▶', '窓▶', '窓の位置を、外を見て右へ0.5m', () => mvShift(0, 0.5)));
    wrap.append(grp); $('lookBack').before(wrap);
  }
  /** 置いた位置から、見られる側の建物の方を見る */
  function nbrLook(v) {
    const g = nbrGeom(v); if (!g) { toast('この位置の建物が見つかりませんでした'); return; }
    const a = nbrAim(g), k = (g.n * Math.PI) / 180;
    const away = a && azDiff(a.az, g.n) > 85; // この壁からは見えない向き（壁の裏側）
    if (!a) toast('見る先の建物（計画建物・対象建物）がないので、壁の正面を向きます');
    else if (away) toast(`この壁は${nbrGoalName(a.t)}の方を向いていません。壁の正面を向きます`);
    lookFrom(g.x + Math.sin(k) * 0.2, g.y + Math.cos(k) * 0.2, g.z, a && !away ? a.az : g.n, nbrWhat(v, a), g.b?.id, g.z - 1.5);
    if (LK) { LK.nbr = v.id; lookInfo(); peekUpdate(); sunPatches(C.lastSun); lookLines(false); } // 建物の外周線は隠す（建物に重なって見えるため。眺め終えたら戻る） // この位置から眺めている印（操作盤に「窓の位置」のボタンを出す。位置を直したら景色も合わせる）
    if (S.viewOnly) document.dispatchEvent(new CustomEvent('fs-viewlog', { detail: { type: '周辺から眺める', detail: v.name } })); // お客様用画面の閲覧記録
  }
  /** 選んでいる家に、窓の位置を置く（見られる側の建物の方を向いた、いちばん近い壁） */
  function nbrAdd() {
    const b = S.selected, goals = nbrGoals();
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    if (!goals.length) { toast('見られる側の建物がありません。検討プランに計画建物を入れるか、対象の建物がある場所を指定してください'); return; }
    if (!b || b.deleted || b.kind === 'attach' || !(b.xy?.length >= 3)) { toast('先に、周辺の建物を選んでください（3D表示はダブルクリック）'); return; }
    if (goals.includes(b)) { toast('それは見られる側の建物です。周辺の建物を選んでください'); return; }
    const fls = nbrFloors(b), F0 = fls.find((f) => f.fl === Number($('nbrFloor').value)) || fls[0], h = F0.h, fl = F0.fl;
    if (nbrList().length >= 30) { toast('置ける位置は1つの検討プランに30か所までです'); return; }
    const bc = ringMid(b.xy), goal = goals.reduce((p, t) => (ringDistance(t.xy, bc) < ringDistance(p.xy, bc) ? t : p)), gc = ringMid(goal.xy);
    const ring0 = ringAt(b, h), wv = $('nbrWall')?.value ?? '', we = wv !== '' ? Number(wv) : null;
    const f = we != null && we < ring0.length ? nbrOnWall(ring0, we, gc) // 「壁」の欄で選んだ壁：その壁の上で、見られる建物にいちばん近い所
      : facingWall(ring0, gc, 0.6, (x, y, az) => nbrTopAt(b, x + Math.sin((az * Math.PI) / 180) * 0.3, y + Math.cos((az * Math.PI) / 180) * 0.3, az) >= h + 0.3 - 1e-6) || facingWall(ring0, gc); // 自動：選んだ階の高さがある部分の壁を優先（なければ、近い壁に置いて階を下げる）
    if (!f) { toast(we != null ? '選んだ壁が見つかりませんでした。「壁」の欄を選び直してください' : `この建物には、${nbrGoalName(goal)}の方を向いた壁が見つかりませんでした`); return; }
    const base = `${dirName(azTo(gc[0], gc[1], bc[0], bc[1]))}側の${nbrNoun(b)}・${fl}階の窓`;
    let name = base; for (let k = 2; nbrList().some((x) => x.name === name); k++) name = `${base}${k}`;
    const [ln, la] = S.proj.toLL(f.x, f.y);
    const v = { id: uid('nv'), bid: b.id, e: f.edge, pos: Math.round(f.pos * 100), h, fl, name, n: Math.round(f.normalAz * 10) / 10, la: +la.toFixed(7), ln: +ln.toFixed(7) };
    const low = nbrFit(v);
    nbrList().push(v); saveNbr(); nbrOpen = null; nbrHlOn = false; nbrWallHl(); renderNbr();
    if (!low) toast(`「${v.name}」を置きました。眺めながら「窓の位置を動かす」で階と左右を直せます`);
    nbrLook(v);
  }
  /** 壁 e（辺の番号）の上で、点 c にいちばん近い位置（壁の端から0.6m離す）。facingWall と同じ形で返す */
  function nbrOnWall(ring, e, c) {
    const az = wallList(ring).find((w) => w.i === e)?.az; if (az == null) return null;
    const L = placeWindow(ring, az, 0, e), R = placeWindow(ring, az, 1, e); if (!L || !R) return null;
    const ex = R.x - L.x, ey = R.y - L.y, len2 = ex * ex + ey * ey, m = Math.min(0.5, 0.6 / Math.sqrt(len2 || 1));
    const t = Math.max(m, Math.min(1 - m, len2 ? ((c[0] - L.x) * ex + (c[1] - L.y) * ey) / len2 : 0.5));
    const k = (L.normalAz * Math.PI) / 180;
    return { edge: e, pos: t, normalAz: L.normalAz, x: L.x + ex * t - Math.sin(k) * 0.3, y: L.y + ey * t - Math.cos(k) * 0.3 }; // x, y は壁面上（placeWindow は0.3m外なので戻す）
  }
  /** 「壁」の欄で選んでいる壁を、地図と3Dで青く光らせる（欄を操作したときだけ。窓の位置を置いたら消す） */
  let nbrHlOn = false;
  function nbrWallHl() {
    const b = S.selected, sel = $('nbrWall');
    let seg = null;
    if (nbrHlOn && !S.viewOnly && b && b.kind !== 'attach' && b.xy?.length >= 3 && sel && sel.value !== '') {
      const fl = nbrFloors(b).find((f) => f.fl === Number($('nbrFloor').value)) || nbrFloors(b)[0], ring = ringAt(b, fl.h), i = Number(sel.value);
      const w = wallList(ring).find((x) => x.i === i);
      if (w) { const a = (w.az * Math.PI) / 180; seg = { p: ring[i], q: ring[(i + 1) % ring.length], nx: Math.sin(a), ny: Math.cos(a), z0: b.base, z1: b.top }; }
    }
    if (!seg && !nbrHlOn && !nbrHlWas) return; // 光らせていないときは、窓・バルコニーの欄の青い表示を消さない
    nbrHlWas = !!seg;
    map.getSource('wall-hl')?.setData({ type: 'FeatureCollection', features: seg ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [S.proj.toLL(...seg.p), S.proj.toLL(...seg.q)] } }] : [] });
    C.V?.setWallHighlight?.(seg);
  }
  let nbrHlWas = false;
  /** 「壁」の欄の選択肢：選んでいる建物の、選んだ階の高さの壁。見られる建物の方を向いた壁を上に（★建物側） */
  function fillNbrWall(b, ok, goals) {
    const sel = $('nbrWall'); if (!sel) return;
    const fl = ok ? (nbrFloors(b).find((f) => f.fl === Number($('nbrFloor').value)) || nbrFloors(b)[0]) : null;
    const ring = ok ? ringAt(b, fl.h) : null, key = ok ? `${b.id}|${fl.h}|${ring.length}|${goals.map((t) => t.id).join(',')}` : '';
    if (sel.dataset.key === key) return;
    const keep = sel.dataset.key?.split('|')[0] === (ok ? b.id : '') ? sel.value : '';
    const o0 = el('option', null, '壁：自動（見られる建物の方を向いた壁）'); o0.value = '';
    const opts = [o0];
    if (ok) {
      const bc = ringMid(b.xy), goal = goals.length ? goals.reduce((p, t) => (ringDistance(t.xy, bc) < ringDistance(p.xy, bc) ? t : p)) : null, gc = goal && ringMid(goal.xy);
      const ws = wallList(ring).map((w) => { // 壁の中央から見て、見られる建物の中心が壁の表側にあれば「建物側」
        const p = ring[w.i], q = ring[(w.i + 1) % ring.length], a = (w.az * Math.PI) / 180;
        return { ...w, face: !!gc && (gc[0] - (p[0] + q[0]) / 2) * Math.sin(a) + (gc[1] - (p[1] + q[1]) / 2) * Math.cos(a) > 0.01 };
      });
      ws.sort((p, q) => (q.face - p.face) || q.len - p.len);
      for (const w of ws) { const o = el('option', null, `${w.face ? '★建物側　' : ''}${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); opts.push(o); }
    }
    sel.replaceChildren(...opts); sel.disabled = !ok;
    sel.value = keep !== '' && opts.some((o) => o.value === keep) ? keep : '';
    sel.dataset.key = key;
  }
  $('nbrWall')?.addEventListener('change', () => { nbrHlOn = true; nbrWallHl(); });
  $('nbrFloor')?.addEventListener('change', () => { renderNbr(); if (nbrHlOn) nbrWallHl(); });
  /** 一覧（当社用は変更・削除つき、お客様用は見るだけ）と、3Dの壁の印 */
  function renderNbr() {
    const box = $('nbrList'); if (!box) return;
    const list = nbrList(), goals = nbrGoals();
    if (S.viewOnly) { const vn = $('vNbr'); if (vn) { vn.hidden = !list.length; if (list.length && box.parentElement !== vn) vn.append(box); } }
    else {
      const b = S.selected, hs = $('nbrHost'), ok = b && b.kind !== 'attach' && !goals.includes(b) && b.xy?.length >= 3;
      if (hs) hs.textContent = !b || b.kind === 'attach' ? '選ばれていません（周辺の建物を選んでください。3D表示はダブルクリック）' : goals.includes(b) ? '見られる側の建物を選んでいます（周辺の建物を選んでください）' : C.describe(b);
      // 階の選択肢は、選んでいる建物の階数に合わせる（選んでいないときは1〜3階）
      const sel = $('nbrFloor'), fls = ok ? nbrFloors(b) : [{ fl: 1, h: 1.5 }, { fl: 2, h: 4.5 }, { fl: 3, h: 7.5 }], key = `${ok ? b.id : ''}|${fls.map((f) => f.h).join(',')}`;
      if (sel && sel.dataset.key !== key) {
        const keep = Number(sel.value) || 1;
        sel.replaceChildren(...fls.map((f) => { const o = el('option', null, `${f.fl}階の窓（地面から${f.h.toFixed(1)}m）`); o.value = String(f.fl); return o; }));
        sel.value = String(fls.some((f) => f.fl === keep) ? keep : 1); sel.dataset.key = key;
      }
      fillNbrWall(b, ok, goals); if (nbrHlOn) nbrWallHl(); // 窓を置く壁の選択肢（建物・階に合わせる）
    }
    box.replaceChildren();
    const marks = [];
    for (const v of list) {
      const g = nbrGeom(v), a = g && nbrAim(g);
      if (g?.b) marks.push({ id: v.id, bid: g.b.id, x: g.x, y: g.y, z: g.z, normalAz: g.n });
      const card = el('div', 'nbr-card');
      card.append(el('div', 'nbr-name', v.name), el('div', 'hint nbr-desc', nbrDesc(v, g, a)));
      const row = el('div', 'row wrap nbr-btns');
      const look = el('button', 'mini nbr-look', 'ここから見る'); look.type = 'button'; look.disabled = !g;
      look.addEventListener('click', () => nbrLook(v));
      row.append(look);
      if (!S.viewOnly) {
        const edit = el('button', 'mini', nbrOpen === v.id ? '閉じる' : '変更'); edit.type = 'button';
        edit.addEventListener('click', () => { nbrOpen = nbrOpen === v.id ? null : v.id; renderNbr(); });
        const del = el('button', 'mini', '削除'); del.type = 'button';
        del.addEventListener('click', () => { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); if (LK?.nbr === v.id) lookEnd(true); saveNbr(); renderNbr(); });
        row.append(edit, del);
      }
      card.append(row);
      if (!S.viewOnly && nbrOpen === v.id) card.append(nbrEditor(v, g));
      box.append(card);
    }
    if (!S.viewOnly && !list.length) box.append(el('p', 'hint', 'まだ置いていません。周辺の建物を選んで「この建物に窓の位置を置く」を押してください。'));
    C.V?.setMarks?.(marks);
    if (LK?.nbr) peekUpdate(); // 眺めている途中で建物が変わったら、室内の形も合わせる
  }
  /** 置いた位置の変更欄：名前・壁・壁の上の位置・高さ */
  function nbrEditor(v, g) {
    const box = el('div', 'nbr-edit');
    const done = () => { // 変更を保存して、印と（眺めている途中なら）景色を合わせる
      const g2 = nbrGeom(v);
      if (g2?.b) { v.n = Math.round(g2.n * 10) / 10; v.e = g2.e; const [ln, la] = S.proj.toLL(g2.x - Math.sin((g2.n * Math.PI) / 180) * 0.3, g2.y - Math.cos((g2.n * Math.PI) / 180) * 0.3); v.la = +la.toFixed(7); v.ln = +ln.toFixed(7); }
      saveNbr(); renderNbr(); if (LK?.nbr === v.id) nbrMove(v);
    };
    const field = (label, input) => { const l = el('label', 'nbr-f'); l.append(label, input); input.addEventListener('keydown', (e) => e.stopPropagation()); return l; };
    const nm = el('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = v.name;
    nm.addEventListener('change', () => { v.name = nm.value.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30) || v.name; done(); });
    box.append(field('名前', nm));
    if (g?.b) {
      const ws = wallList(ringAt(g.b, v.h)), sel = el('select');
      for (const w of ws) { const o = el('option', null, `${dirName(w.az)}向きの壁（長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); o.selected = w.i === g.e; sel.append(o); }
      sel.addEventListener('change', () => { const w = ws.find((x) => x.i === Number(sel.value)); if (!w) return; v.e = w.i; v.n = w.az; v.pos = 50; nbrFit(v); done(); });
      box.append(field('壁', sel));
      const pos = el('input'); pos.type = 'range'; pos.min = '0'; pos.max = '100'; pos.step = '1'; pos.value = String(v.pos);
      pos.addEventListener('change', () => { v.pos = Math.min(100, Math.max(0, Number(pos.value) || 0)); nbrFit(v); done(); });
      box.append(field('壁の上の位置（外から見て左端0〜右端100）', pos));
      const hi = el('input'); hi.type = 'number'; hi.min = '0.3'; hi.step = '0.1'; hi.max = String(Math.max(0.3, Math.floor((g.b.top - g.b.base - 0.3) * 10) / 10)); hi.value = String(v.h);
      hi.addEventListener('change', () => { const x = Number(hi.value); if (x >= 0.3 && x <= g.b.top - g.b.base - 0.3) { v.h = Math.round(x * 100) / 100; delete v.fl; done(); } else { toast(`高さは0.3m〜${hi.max}m（この建物の高さまで）で入力してください`); hi.value = String(v.h); } });
      box.append(field(`地面からの高さ（m。${nbrFloors(g.b).slice(0, 6).map((f) => `${f.fl}階${f.h.toFixed(1)}`).join('・')}${nbrFloors(g.b).length > 6 ? '…' : ''}が目安）`, hi));
    }
    return box;
  }
  $('nbrAdd')?.addEventListener('click', nbrAdd);

  // ---------- 吹き抜け（計画建物）：上の階の床がない範囲を、地図に描いて指定する ----------
  // 保存：計画建物の項目に voids: [{ ring（[経度,緯度]の外周）, fl（床をなくす階。0始まり＝1なら2階の床） }]。
  // 使うところ：室内から眺める・周辺の建物から眺めるときの床と天井の穴、日だまり（吹き抜けを通って下の階へ）、冷暖房負荷の気積。
  // この機能をやめるときは、この区画と「void」「吹き抜け」の付く行（index.html の voidBox、view3d.js の holes・rims）を消す。
  const okVoid = (v) => v && typeof v === 'object' && Number.isInteger(v.fl) && v.fl >= 1 && v.fl <= 11 && Array.isArray(v.ring) && v.ring.length >= 3 && v.ring.length <= 60 && v.ring.every((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]));
  const voidsOf = (b) => (Array.isArray(b?.userItem?.voids) ? b.userItem.voids.filter(okVoid) : []);
  /** 階の数（計画建物）：階ごとの形があればその数。なければ入力した階数（高さ3mごとに1階） */
  const voidFloorsN = (b) => { const a = b.userItem; return Math.min(12, Math.max(1, a?.levels?.length || Math.round(a?.floors || (b.top - b.base) / 3) || 1)); };
  /** 外周 ring の上で、点 c にいちばん近い点 */
  function nearestOnRing(ring, c) {
    let best = null, bd = Infinity;
    for (let i = 0, n = ring.length; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L2 = ex * ex + ey * ey;
      const t = L2 ? Math.max(0, Math.min(1, ((c[0] - p[0]) * ex + (c[1] - p[1]) * ey) / L2)) : 0, x = p[0] + ex * t, y = p[1] + ey * t, d = Math.hypot(c[0] - x, c[1] - y);
      if (d < bd) { bd = d; best = [x, y]; }
    }
    return best || c;
  }
  /** 階 fl（0始まり）の床にあいている吹き抜けの外周（平面座標）。その階の外周からはみ出した角は外周の上へ戻し、全体を2cm内側へ寄せる（床の板に穴をあけるとき、ふちが重ならないように） */
  function voidRings(b, fl) {
    const vs = voidsOf(b).filter((v) => v.fl === fl); if (!vs.length || !S.proj) return [];
    return fitHoles(b, fl, vs.map((v) => v.ring.map((q) => S.proj.toXY(q[0], q[1]))));
  }
  /** 室内を眺めるときの、階 fl の床の穴（＝下の階の天井の穴）：吹き抜けと、下の階の「階段」の範囲。いちばん上の階の天井はあけない */
  function openRings(b, fl) {
    const vs = voidRings(b, fl); if (b?.kind !== 'plan' || fl < 1 || !(flAt(b, fl) + 1.8 <= b.top - b.base)) return vs;
    try {
      const R = partsOf(b).length ? roomsOf(b) : null, f = R?.src.floors.find((q) => q.k === fl - 1); if (!f) return vs;
      const rs = ((R.stairs ||= {})[fl] ||= stairRings(f, R.src.names).map((r) => r.map(([x, y]) => R.fromR(x, y))));
      const lower = ringAt(b, flAt(b, fl - 1) + 1.0), hit = (p, q) => p.some(([x, y]) => pointInRing(x, y, q)) || q.some(([x, y]) => pointInRing(x, y, p));
      // 下の階の外周の中に収めてから、上の階の外周にも合わせる。吹き抜けと重なる所は、吹き抜けの穴だけにする
      return vs.concat(fitHoles(b, fl, rs.map((r) => r.map(([x, y]) => (pointInRing(x, y, lower) ? [x, y] : nearestOnRing(lower, [x, y])))).filter((r) => !vs.some((v) => hit(r, v)))));
    } catch (e) { console.warn(e); return vs; }
  }
  /** 床の穴の外周（平面座標）を、その階の外周の中に収める */
  function fitHoles(b, fl, list) {
    const ring = ringAt(b, flAt(b, fl) + 1.0), out = []; if (!(ring?.length >= 3)) return [];
    for (const v of list) {
      let xy = v.map(([x, y]) => (pointInRing(x, y, ring) ? [x, y] : nearestOnRing(ring, [x, y])));
      const cx = xy.reduce((t, q) => t + q[0], 0) / xy.length, cy = xy.reduce((t, q) => t + q[1], 0) / xy.length;
      xy = xy.map(([x, y]) => { const dd = Math.hypot(x - cx, y - cy) || 1, kk = Math.max(0, (dd - 0.02) / dd); return [cx + (x - cx) * kk, cy + (y - cy) * kk]; });
      if (ringArea(xy) > 0.2) out.push(xy);
    }
    return out;
  }
  /** 吹き抜けの面積の合計（㎡） */
  function voidAreaOf(b) { let t = 0; try { for (const fl of new Set(voidsOf(b).map((v) => v.fl))) for (const r of voidRings(b, fl)) t += ringArea(r); } catch (e) { console.warn(e); } return t; }
  /** 「選択した建物」の欄：吹き抜けの一覧と、描くボタン */
  function renderVoids(b) {
    const box = $('voidBox'); if (!box) return;
    const a = b?.userItem, n = a && b.kind === 'plan' ? voidFloorsN(b) : 0;
    box.hidden = !(n >= 2);
    if (box.hidden) return;
    const sel = $('voidFloor'), prev = sel.value; sel.replaceChildren();
    for (let i = 1; i < n; i++) { const o = el('option', null, `${i}階から${i + 1}階（${i + 1}階の床をなくす）`); o.value = String(i); sel.append(o); }
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    const ul = $('voidList'); ul.replaceChildren();
    (a.voids || []).forEach((v, i) => {
      if (!okVoid(v)) return;
      const xy = v.ring.map((q) => S.proj.toXY(q[0], q[1])), mr = minRect(xy), li = el('li');
      li.append(el('b', null, `${v.fl}階から${v.fl + 1}階`), el('span', 'lv-info', ` 約${mr.w.toFixed(2)}m×${mr.d.toFixed(2)}m・約${ringArea(xy).toFixed(1)}㎡ `));
      const del = el('button', 'mini', '削除'); del.type = 'button';
      del.addEventListener('click', () => { a.voids.splice(i, 1); if (!a.voids.length) delete a.voids; persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); });
      li.append(del); ul.append(li);
    });
  }
  $('voidDraw')?.addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem || b.kind !== 'plan') return;
    const fl = Number($('voidFloor').value); if (!(fl >= 1 && fl < voidFloorsN(b))) { toast('吹き抜けにする階を選んでください'); return; }
    if ((b.userItem.voids || []).length >= 10) { toast('吹き抜けは1つの建物に10か所までです'); return; }
    const rings = (b.levelParts || [{ xy: b.xy }]).map((p) => p.xy.map(([x, y]) => S.proj.toLL(x, y))); // 各階の外周の角・線に合わせられるように
    for (const v of voidsOf(b)) rings.push(v.ring); // ほかの吹き抜けにも合わせられる（上下の階で同じ範囲を描くとき）
    startDraw('void', b.id, null, { li: fl, ref: rings });
  });

  // ---------- デッドスペース（計画建物）：部屋にしない範囲を、地図に描いて指定する ----------
  // 保存：計画建物の項目に deads: [{ ring（[経度,緯度]の外周）, fl（階。0始まり） }]。まわりの壁は partsXY で間仕切りと一緒に返す。
  // 部屋ごとの室温では「断熱の内側・エアコンなし」の空間。建物全体の床面積・気積・外皮は変えない。
  const okDead = (v) => !!v && okVoid({ ...v, fl: v.fl + 1 }) && v.fl >= 0;
  /** 階 k のデッドスペースの外周（平面座標）。その階の外周からはみ出した角は、外周の上へ戻す */
  function deadRings(b, k, list = b?.userItem?.deads) {
    if (b?.kind !== 'plan' || !Array.isArray(list) || !S.proj) return [];
    const vs = list.filter((v) => okDead(v) && v.fl === k), ring = vs.length ? ringAt(b, flAt(b, k) + 1.0) : null; if (!(ring?.length >= 3)) return [];
    return vs.map((v) => v.ring.map((q) => { const [x, y] = S.proj.toXY(q[0], q[1]); return pointInRing(x, y, ring) ? [x, y] : nearestOnRing(ring, [x, y]); })).filter((r) => ringArea(r) > 0.3);
  }
  /** 間取り図の×印の線（部屋の切り分けの座標）：外形の対角線のうち、範囲の中にある所 */
  function deadCross(r) {
    const [x0, y0, x1, y1] = r.bbox, out = [];
    for (const [p, q] of [[[x0, y0], [x1, y1]], [[x0, y1], [x1, y0]]]) { let a = null; for (let i = 0; i <= 60; i++) { const z = [p[0] + ((q[0] - p[0]) * i) / 60, p[1] + ((q[1] - p[1]) * i) / 60], inn = i > 0 && i < 60 && pointInRing(z[0], z[1], r.outline); if (inn && !a) a = [z, z]; if (inn) a[1] = z; if ((!inn || i === 60) && a) { out.push(a); a = null; } } }
    return out;
  }
  function delDead(b, v) { const a = b.userItem; a.deads = (a.deads || []).filter((q) => q !== v); if (!a.deads.length) delete a.deads; persist(b); C.applyHeights(); C.refreshAll(); C.selectBuilding(b.id); partsRecalc(); toast('デッドスペースを消しました（「1つ戻す」で戻せます）'); }
  function renderDeads(b) {
    const box = $('deadBox'); if (!box) return;
    const a = b?.userItem, n = a && b.kind === 'plan' ? voidFloorsN(b) : 0; box.hidden = !n; if (!n) return;
    const sel = $('deadFloor'), prev = sel.value; sel.replaceChildren();
    for (let i = 0; i < n; i++) { const o = el('option', null, `${i + 1}階`); o.value = String(i); sel.append(o); }
    sel.value = [...sel.options].some((o) => o.value === prev) ? prev : String(n - 1);
    const ul = $('deadList'); ul.replaceChildren();
    for (const v of a.deads || []) {
      if (!okDead(v)) continue;
      const xy = v.ring.map((q) => S.proj.toXY(q[0], q[1])), mr = minRect(xy), li = el('li'), del = el('button', 'mini', '削除'); del.type = 'button'; del.addEventListener('click', () => delDead(b, v));
      li.append(el('b', null, `${v.fl + 1}階`), el('span', 'lv-info', ` 約${mr.w.toFixed(2)}m×${mr.d.toFixed(2)}m・約${ringArea(xy).toFixed(1)}㎡${deadRings(b, v.fl, [v]).length ? '' : '（この階の外周の外のため、使っていません）'} `), del); ul.append(li);
    }
  }
  $('deadDraw')?.addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem || b.kind !== 'plan') return;
    const fl = Number($('deadFloor').value); if (!(fl >= 0 && fl < voidFloorsN(b))) { toast('階を選んでください'); return; }
    if ((b.userItem.deads || []).length >= 10) { toast('デッドスペースは1つの建物に10か所までです'); return; }
    const rings = (b.levelParts || [{ xy: b.xy }]).map((p) => p.xy.map(([x, y]) => S.proj.toLL(x, y))).concat(voidsOf(b).map((v) => v.ring), (b.userItem.deads || []).filter(okDead).map((v) => v.ring), partsOf(b).filter((v) => v.fl === fl).map((v) => [v.a, v.b]));
    startDraw('void', b.id, null, { li: fl, dead: true, ref: rings });
  });

  // ---------- 間仕切り（計画建物）：部屋を分ける壁を、地図に線で描いて指定する ----------
  // 保存：計画建物の項目に parts: [{ fl（階。0始まり）, a, b（両端の[経度,緯度]） }]。床から天井までの壁。ドアの所は線を切る（扉なしの開口）。
  // 使うところ：室内から眺める・周辺の建物から眺めるときの室内の壁、日だまり（間仕切りで止まる）。チラシの間取り図からも読み取る。地図（2D）には出さない。
  // この機能をやめるときは、この区画と「parts」「pline」「間仕切り」の付く行（index.html の partBox、shadow.js の readPartitions、view3d.js の parts）を消す。
  const PART_MAX = 150, MDOOR_CAP = 40; // 手で描くドアの上限（1つの建物）
  const okLL = (q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]);
  const okPart = (v) => v && typeof v === 'object' && Number.isInteger(v.fl) && v.fl >= 0 && v.fl <= 11 && okLL(v.a) && okLL(v.b);
  const partsOf = (b) => (Array.isArray(b?.userItem?.parts) ? b.userItem.parts.filter(okPart) : []);
  /** 階 k（0始まり）の間仕切り（平面座標の線 [[x,y],[x,y]]） */
  /**
   * 室内の表示用の間仕切り：「仕切らない」にしたドアと同じ線の上の間仕切りから、1つの部屋になった範囲の中の部分を抜く
   * （両側が同じ部屋の部分。ホールと階段の間など、壁がなく奥まで見通せるように）
   */
  /** 続いた壁の上に描いたドア（開き戸・引き戸・開口・仕切らない）の幅だけ、壁を抜く */
  function cutDoors(R, k, parts) {
    const md = R.allDoors.filter((d) => d.k === k && d.man); if (!md.length) return parts;
    const out = [];
    for (const seg of parts) {
      const [p, q] = seg, P = R.toR(p[0], p[1]), Q = R.toR(q[0], q[1]), L = Math.hypot(Q[0] - P[0], Q[1] - P[1]); if (L < 0.05) { out.push(seg); continue; }
      const ux = (Q[0] - P[0]) / L, uy = (Q[1] - P[1]) / L, off = (z) => Math.abs((z[0] - P[0]) * uy - (z[1] - P[1]) * ux), T = (z) => (z[0] - P[0]) * ux + (z[1] - P[1]) * uy;
      const cut = md.filter((d) => off(d.a) < 0.1 && off(d.b) < 0.1).map((d) => [T(d.a), T(d.b)].sort((x, y) => x - y)).filter(([x, y]) => y > 0.02 && x < L - 0.02).sort((x, y) => x[0] - y[0]);
      if (!cut.length) { out.push(seg); continue; }
      const add = (t0, t1) => { if (t1 - t0 < 0.05) return; const at = (t) => [p[0] + ((q[0] - p[0]) * t) / L, p[1] + ((q[1] - p[1]) * t) / L], pc = [at(t0), at(t1)]; pc.i = seg.i; out.push(pc); };
      let t = 0; for (const [x, y] of cut) { add(t, Math.min(x, L)); t = Math.max(t, y); } add(t, L);
    }
    return out;
  }
  function openParts(b, k, parts) {
    let R = null; try { R = b?.kind === 'plan' && parts.length ? roomsOf(b) : null; } catch (e) { R = null; }
    if (R) parts = cutDoors(R, k, parts);
    const ds = (R?.allDoors || []).filter((d) => d.k === k && d.t === 'none' && !d.man); // 手で描いたドアは cutDoors で幅だけ抜いてある（同じ線の先に続く壁まで消さない）
    if (!ds.length) return parts;
    const toRxy = (x, y) => R.toR(x, y);
    const lines = ds.map((d) => { const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1; return { a: d.a, b: d.b, ux: (d.b[0] - d.a[0]) / L, uy: (d.b[1] - d.a[1]) / L }; });
    const out = [];
    for (const seg of parts) {
      const [p, q] = seg, P = toRxy(p[0], p[1]), Q = toRxy(q[0], q[1]), L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      if (L < 0.05) { out.push(seg); continue; }
      const ux = (Q[0] - P[0]) / L, uy = (Q[1] - P[1]) / L;
      // 「仕切らない」のドアと同じ線の上（平行で、線どうしの距離が10cm以内）にある間仕切りだけを見る
      const hit = lines.some((l) => Math.abs(ux * l.uy - uy * l.ux) < 0.05 && Math.abs((P[0] - l.a[0]) * l.uy - (P[1] - l.a[1]) * l.ux) < 0.1);
      if (!hit) { out.push(seg); continue; }
      const n = Math.max(2, Math.ceil(L / 0.05)), keep = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = P[0] + (Q[0] - P[0]) * t, y = P[1] + (Q[1] - P[1]) * t;
        const r1 = roomAtPoint(R, k, x - uy * 0.3, y + ux * 0.3), r2 = roomAtPoint(R, k, x + uy * 0.3, y - ux * 0.3);
        keep.push(!(r1 != null && r1 >= 0 && r1 === r2)); // 両側が同じ部屋なら、その部分の壁は描かない
      }
      let i0 = -1;
      for (let i = 0; i <= n + 1; i++) {
        const on = i <= n && keep[i];
        if (on && i0 < 0) i0 = i;
        if (!on && i0 >= 0) { const t0 = i0 / n, t1 = (i - 1) / n; if ((t1 - t0) * L > 0.05) { const pc = [[p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0], [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1]]; pc.i = seg.i; out.push(pc); } i0 = -1; }
      }
    }
    return out;
  }
  /**
   * 室内ドア（開き戸・引き戸）の板：その階のドアの切れ目（地図の座標）と、いま（画面の日付・時刻）閉めているか。
   * 開け閉めは「部屋とドア」の設定（自動は部屋ごとの室温と同じ決まり：その時間にエアコンを使っているか）
   */
  function doorsXY(b, k) {
    if (b?.mmodel) return S.proj ? mmDoors(b, k) : [];
    let R = null; try { R = b?.kind === 'plan' && partsOf(b).length ? roomsOf(b) : null; } catch (e) { R = null; }
    const ds = (R?.allDoors || []).filter((d) => d.k === k && (d.t === 'swing' || d.t === 'slide' || d.t === 'open')); // 開口は垂れ壁だけ描く
    if (!ds.length) return [];
    let acOn = new Uint8Array(R.rooms.length), whole = false;
    try {
      const cfg = loadCfg(b), rc = rmCfg(cfg); whole = rc.mode === 'whole';
      const mo = Number(String(S.ymd || '').slice(5, 7)) || 1, h = Math.floor((S.minutes || 0) / 60) % 24, tr = roomTemp(mo), cool = isCoolM(mo);
      if (tr != null) for (const u of acUnits(R, rc)) {
        const on = acOnAt(u, cfg, h, cool, isHol(ymdDoy(S.ymd) * 24));
        if (on) acOn[u.r.id] = 1;
      }
    } catch (e) { console.warn(e); }
    return ds.map((d) => ({ p: R.fromR(d.a[0], d.a[1]), q: R.fromR(d.b[0], d.b[1]), t: d.t, closed: d.st === 'closed' || (d.st !== 'open' && d.r1 >= 0 && d.r2 >= 0 && d.r1 !== d.r2 && doorClosed(d, R.rooms, acOn, whole)) }));
  }
  let doorSigLast = '';
  /** 図面から作ったマンションの戸境壁（階 k、0始まり）。データの party：[{ f：[何階から, 何階まで], s：[[u1,v1,u2,v2]…] }]。間仕切り壁は入れない */
  function mmWalls(b, k) {
    const d = b.mmodel, P = mmXY(d), out = [];
    for (const p of d.party || []) if (p.f[0] <= k + 1 && k + 1 <= p.f[1]) for (const v of p.s) out.push([P([v[0], v[1]]), P([v[2], v[3]])]);
    return out;
  }
  /** 共用部の中にある玄関ドア（外壁の上にないので、窓の一覧ではなく室内の壁のドアとして出す） */
  const mmDoors = (b, k) => { const P = mmXY(b.mmodel); return b.mmodel.units.filter((u) => u.door && u.f[0] <= k + 1 && k + 1 <= u.f[1]).map((u) => ({ p: P([u.door[0], u.door[1]]), q: P([u.door[2], u.door[3]]), t: 'swing', closed: true })); };
  function partsXY(b, k) {
    if (b?.mmodel) return S.proj ? mmWalls(b, k) : [];
    const all0 = b?.userItem?.parts, dead = deadRings(b, k).flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]])); if (!S.proj || (!Array.isArray(all0) && !dead.length)) return [];
    const all = (Array.isArray(all0) ? all0 : []).concat(dead.map((xy) => ({ xy }))); // dead：デッドスペースのまわりの壁（保存の番号 i は付けない）
    const out = [], ring = ringAt(b, flAt(b, k) + 1.0) || [];
    // 外壁と重なる線（外壁の線から15cm以内に沿っている）は描かない。同じ面が2枚重なると、ちらついてぎざぎざに見えるため
    // 外壁の線の上から引き始めて室内へ続く線は、重なる分だけ切り取って残りを使う
    const offOuter = (p, q) => {
      for (let j = 0; j < ring.length; j++) {
        const a = ring[j], c = ring[(j + 1) % ring.length], ex = c[0] - a[0], ey = c[1] - a[1], L = Math.hypot(ex, ey); if (L < 0.1) continue;
        const d = (r) => Math.abs((r[0] - a[0]) * ey - (r[1] - a[1]) * ex) / L, t = (r) => ((r[0] - a[0]) * ex + (r[1] - a[1]) * ey) / (L * L), tp = t(p), tq = t(q);
        if (!(d(p) < 0.15 && d(q) < 0.15 && Math.max(tp, tq) > 0.02 && Math.min(tp, tq) < 0.98)) continue;
        const lo = Math.min(tp, tq), hi = Math.max(tp, tq), at = (v) => { const u = (v - tp) / (tq - tp); return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]; }, rest = [[lo, Math.min(hi, 0)], [Math.max(lo, 1), hi]].filter(([u, v]) => (v - u) * L >= 0.2).sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
        return rest ? offOuter(at(rest[0]), at(rest[1])) : null;
      }
      return [p, q];
    };
    all.forEach((v, i) => { if (!v?.xy && (!okPart(v) || v.fl !== k)) return; const s0 = v.xy ? v.xy.map((q) => q.slice()) : [S.proj.toXY(v.a[0], v.a[1]), S.proj.toXY(v.b[0], v.b[1])]; if (Math.hypot(s0[1][0] - s0[0][0], s0[1][1] - s0[0][1]) < 0.1) return; const sg = offOuter(s0[0], s0[1]); if (!sg) return;
      // 同じ線の上に重ねて描いた間仕切りは1本にまとめる（重なった面がちらつかないように）
      const same = out.find((o) => { const ex = o[1][0] - o[0][0], ey = o[1][1] - o[0][1], L = Math.hypot(ex, ey), d = (r) => Math.abs((r[0] - o[0][0]) * ey - (r[1] - o[0][1]) * ex) / L, t = (r) => ((r[0] - o[0][0]) * ex + (r[1] - o[0][1]) * ey) / (L * L); return d(sg[0]) < 0.05 && d(sg[1]) < 0.05 && Math.max(t(sg[0]), t(sg[1])) > -0.01 && Math.min(t(sg[0]), t(sg[1])) < 1.01; });
      if (same) { const ex = same[1][0] - same[0][0], ey = same[1][1] - same[0][1], L2 = ex * ex + ey * ey, ts = [0, 1, ...sg.map((r) => ((r[0] - same[0][0]) * ex + (r[1] - same[0][1]) * ey) / L2)], lo = Math.min(...ts), hi = Math.max(...ts), o = same[0].slice(); same[0] = [o[0] + ex * lo, o[1] + ey * lo]; same[1] = [o[0] + ex * hi, o[1] + ey * hi]; return; }
      if (!v.xy) sg.i = i; out.push(sg); }); // i：保存の並びの番号（選んで消すときに使う）
    return out;
  }
  /** 描くときに合わせる線：その階の外周と、その階の間仕切り */
  function partRefs(b, k) {
    const ring = ringAt(b, flAt(b, k) + 1.0), out = ring?.length >= 3 ? [ring.map(([x, y]) => S.proj.toLL(x, y))] : [];
    for (const v of partsOf(b)) if (v.fl === k) out.push([v.a, v.b]);
    return out;
  }
  /** 描いた2点を間仕切りとして足し、続けて次の線を描けるようにする */
  function addPartLine(dm) {
    const b = S.byId.get(dm.bid), a = b?.userItem; if (!a) { dm.pts = []; return; }
    if ((a.parts || []).length >= PART_MAX) { toast(`間仕切りは1つの建物に${PART_MAX}本までです`); dm.pts = []; return; }
    (a.parts ||= []).push({ fl: dm.li, a: dm.pts[0].slice(), b: dm.pts[1].slice() });
    persist(b); dm.pts = []; dm.ref = partRefs(b, dm.li); renderParts(b); partsRecalc();
    toast(`間仕切りを足しました（${dm.li + 1}階 ${partsOf(b).filter((q) => q.fl === dm.li).length}本）。続けて描けます`);
  }
  // 今回「ドアを描く」で足したドア { bid, list: [{ fl, m（緯度経度の真ん中） }] }（一覧と地図で目立たせる。次に「ドアを描く」を始めるまで）
  let newDoors = null, doorListOpen = false; // doorListOpen：左のドアの一覧を開いているか
  const isNewDoor = (b, R, d) => !!(d.man && b && newDoors?.bid === b.id && newDoors.list.some((q) => { if (q.fl !== d.k) return false; const [x, y] = R.toRLL(q.m); return Math.hypot(x - d.m[0], y - d.m[1]) < 0.1; }));
  /** 描いた2点を室内ドアとして足す（a.mdoors。部屋の切り分けで、自動で読んだ切れ目と同じように扱う） */
  function addDoorLine(dm) {
    const b = S.byId.get(dm.bid), pts = dm.pts; dm.pts = [];
    if (b && pushDoor(b, dm.li, pts[0], pts[1])) { dm.added = (dm.added || 0) + 1; renderParts(b); toast(`${dm.li + 1}階にドアを足しました（幅${segLen(pts[0], pts[1]).toFixed(2)}m）。続けて描けます。終わったら「完了」`); }
  }
  /** ドアを1つ足す（緯度経度の2点）。同じ場所にすでに描いたドアがあれば足さない */
  function pushDoor(b, k, p, q) {
    const a = b?.userItem; if (!a) return false;
    if ((a.mdoors || []).length >= MDOOR_CAP) { toast(`手で描くドアは1つの建物に${MDOOR_CAP}か所までです`); return false; }
    const X = (v) => S.proj.toXY(v[0], v[1]), mid = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2], m = mid(X(p), X(q)), w = segLen(p, q);
    if ((a.mdoors || []).some((v) => okPart(v) && v.fl === k && sameDoor(mid(X(v.a), X(v.b)), segLen(v.a, v.b), m, w))) { toast('同じ場所に、すでにドアがあります'); return false; }
    (a.mdoors ||= []).push({ fl: k, a: p.slice(), b: q.slice() });
    if (newDoors?.bid !== b.id) newDoors = { bid: b.id, list: [] };
    newDoors.list.push({ fl: k, m: mid(p, q) });
    persist(b); partsRecalc(); return true;
  }
  /** 手で描いたドアの記録の番号（同じ場所に重なっているものはまとめて） */
  function mdoorIdx(b, R, d) {
    const out = []; (b?.userItem?.mdoors || []).forEach((v, i) => { if (!okPart(v) || v.fl !== d.k) return; const p = R.toRLL(v.a), q = R.toRLL(v.b); if (sameDoor([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], Math.hypot(p[0] - q[0], p[1] - q[1]), d.m, d.w)) out.push(i); });
    return out;
  }
  /** 手で描いたドアを消す（その場所のドアの設定も消す） */
  function deleteDoorLine(b, R, d) {
    const a = b?.userItem; if (!a?.mdoors) return;
    const ix = mdoorIdx(b, R, d); if (!ix.length) return;
    a.mdoors = a.mdoors.filter((v, i) => !ix.includes(i)); if (!a.mdoors.length) delete a.mdoors; // 重なっているものもまとめて消す
    const ds = (a.doors || []).filter(okDoorRec).filter((q) => { if (q.fl !== d.k) return true; const [x, y] = R.toRLL(q.at); return Math.hypot(x - d.m[0], y - d.m[1]) >= 0.4; });
    if (ds.length) a.doors = ds; else delete a.doors;
    persist(b); roomsChanged(b); toast('描いたドアを消しました');
  }
  /** 間仕切りの向き：建物のいちばん長い辺に対して（建物が傾いていても分かるように） */
  function partDir(b, p, q) {
    const th = longestAngle(b.xy || []), a = Math.atan2(q[1] - p[1], q[0] - p[0]), d = Math.abs((((a - th) % Math.PI) + Math.PI) % Math.PI); // 0〜π
    return d < Math.PI / 8 || d > (7 * Math.PI) / 8 ? '長い辺の向き' : Math.abs(d - Math.PI / 2) < Math.PI / 8 ? '短い辺の向き' : '斜め';
  }
  // 選んでいる間仕切り { bid, i }（一覧の行・3Dの室内・地図で描いている間に選ぶ）
  let partSel = null;
  /** 間仕切りを選ぶ（i：保存の並びの番号。null で外す）。一覧・室内の赤い表示・地図の青い線をそろえる */
  function selectPart(b, i) {
    partSel = i == null || !b ? null : { bid: b.id, i };
    C.V?.setPartSel?.(partSel && LK?.in === partSel.bid ? partSel.i : null);
    if (S.drawMode?.kind === 'pline') updateDraft();
    else partMapSel();
    lookPartBtn();
    if (PE && b?.id === PE.bid && i != null) { const c = peCtx(), v = c && peWalls(c).find((w) => wallIdx(c, w).includes(i)); PE.tool = 'sel'; PE.p1 = PE.hov = null; PE.sel = v ? { w: v.i } : null; }
    if (S.selected?.id === b?.id) renderParts(b);
  }
  /** 描いていないとき：選んだ間仕切りを地図に青い線で一時的に出す（ふだんの地図には間仕切りは出さない） */
  function partMapSel() {
    const src = map.getSource('draft'); if (!src || S.drawMode || LK) return;
    const v = partSel && S.byId.get(partSel.bid)?.userItem?.parts?.[partSel.i];
    src.setData({ type: 'FeatureCollection', features: v && okPart(v) ? [{ type: 'Feature', properties: { sel: 1 }, geometry: { type: 'LineString', coordinates: [v.a, v.b] } }] : [] });
  }
  /** 間仕切りを消す（一覧の削除・室内で選んで削除・地図で選んで削除） */
  function deletePart(b, i) {
    const a = b?.userItem; if (!a?.parts?.[i]) return;
    a.parts.splice(i, 1); if (!a.parts.length) delete a.parts; persist(b); partsRecalc();
    partSel = null; C.V?.setPartSel?.(null); lookPartBtn();
    if (S.drawMode?.kind === 'pline' && S.drawMode.bid === b.id) { S.drawMode.ref = partRefs(b, S.drawMode.li); updateDraft(); } else partMapSel();
    if (LK?.in === b.id) { C.V?.setInside?.(b.id, { z: LK.floor, zc: LK.floor + LK.ceil, xy: LK.inXY, room: roomLevels(b) }); sunPatches(C.lastSun); } // 室内の壁と日だまりを描き直す
    if (LK?.nbr) { peekUpdate(); sunPatches(C.lastSun); }
    if (S.selected?.id === b.id) renderParts(b);
    toast('間仕切りを消しました');
  }
  /** 眺めている間の操作盤：「選んだ間仕切りを削除」ボタン（当社用。選んでいるときだけ） */
  function lookPartBtn() {
    const bar = $('lookBar'); if (!bar) return;
    let bt = $('lookPartDel');
    if (!bt) { bt = el('button', 'look-part-del', '選んだ間仕切りを削除'); bt.id = 'lookPartDel'; bt.type = 'button'; bt.addEventListener('click', () => { const b = partSel && S.byId.get(partSel.bid); if (b) deletePart(b, partSel.i); }); bar.insertBefore(bt, $('lookBack')); }
    bt.hidden = !(partSel && LK && !S.viewOnly);
  }
  /** 室内から眺めている間に押した所：間仕切りなら選ぶ（当社用）。選んだら true */
  function pickPart(e) {
    if (S.viewOnly || !LK?.in) return false;
    const i = C.V?.pickPart?.(e.point), b = S.byId.get(LK.in);
    if (i == null || !b?.userItem) { if (partSel) { selectPart(b, null); return true; } return false; }
    selectPart(b, partSel?.i === i ? null : i);
    if (partSel) toast('間仕切りを選びました。消すときは操作盤の「選んだ間仕切りを削除」を押してください');
    return true;
  }
  /** 「選択した建物」の欄：間仕切りの階ごとの一覧と、描くボタン */
  function renderParts(b) { renderParts0(b); try { renderRoomBox(b); } catch (e) { console.warn(e); } }
  /** 間仕切り・ドアを足したり消したりしたら、冷暖房負荷（部屋ごとの室温）を少し待って計算し直す（続けて描くときに毎回計算しないように） */
  let partRecalcT = 0;
  const partsRecalc = () => { clearTimeout(partRecalcT); partRecalcT = setTimeout(() => document.querySelector('#loadWrap .load-box')?._recalc?.(), 600); };
  function renderParts0(b) {
    const box = $('wallBox'); if (!box) return;
    const a = b?.userItem, n = a && b.kind === 'plan' ? voidFloorsN(b) : 0;
    box.hidden = !(n >= 1);
    if (box.hidden) return;
    const sel = $('partFloor'), prev = sel.value; sel.replaceChildren();
    for (let i = 0; i < n; i++) { const c = partsOf(b).filter((v) => v.fl === i).length, o = el('option', null, `${i + 1}階（${c}本）`); o.value = String(i); sel.append(o); }
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    const k = Number(sel.value), ul = $('partList'); ul.replaceChildren(); let cnt = 0;
    (a.parts || []).forEach((v, i) => {
      if (!okPart(v) || v.fl !== k) return;
      const p = S.proj.toXY(v.a[0], v.a[1]), q = S.proj.toXY(v.b[0], v.b[1]), li = el('li');
      const no = ++cnt, on = partSel?.bid === b.id && partSel.i === i;
      li.classList.toggle('part-on', on);
      const nm = el('button', 'mini part-name', `${no}．長さ 約${Math.hypot(q[0] - p[0], q[1] - p[1]).toFixed(2)}m（${partDir(b, p, q)}）`); nm.type = 'button'; nm.title = 'この線を地図・3Dで光らせる';
      nm.addEventListener('click', () => selectPart(b, on ? null : i));
      const del = el('button', 'mini', '削除'); del.type = 'button';
      del.addEventListener('click', () => deletePart(b, i));
      li.append(nm, del); ul.append(li);
    });
    const all = $('partClear'); all.hidden = !partsOf(b).some((v) => v.fl === k);
  }
  $('partFloor')?.addEventListener('change', () => { if (S.selected) renderParts(S.selected); });
  $('wallDraw')?.addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem || b.kind !== 'plan') return;
    const k = Number($('partFloor').value); if (!(k >= 0 && k < voidFloorsN(b))) { toast('間仕切りを描く階を選んでください'); return; }
    openPlanEd(b, k, partsOf(b).some((v) => v.fl === k) ? 'sel' : 'wall');
  });
  $('winPlan')?.addEventListener('click', () => { // 「4 窓」から平面図の画面を開く
    const b = winHost(); if (b?.kind !== 'plan' || !b.userItem) return; if (S.selected?.id !== b.id) C.selectBuilding(b.id);
    const ps = $('partFloor'), k = ps && winFloor < ps.options.length ? winFloor : 0; if (ps) ps.value = String(k);
    openPlanEd(b, k, 'sel');
  });
  $('partDrawMap')?.addEventListener('click', () => { // 地図の上で描く（今までの方法。航空写真・重ねたチラシを見ながら描くとき）
    const b = S.selected; if (!b?.userItem || b.kind !== 'plan') return;
    const k = Number($('partFloor').value); if (!(k >= 0 && k < voidFloorsN(b))) { toast('間仕切りを描く階を選んでください'); return; }
    startDraw('pline', b.id, null, { li: k, ref: partRefs(b, k) });
  });
  $('partClear')?.addEventListener('click', () => {
    const b = S.selected, a = b?.userItem; if (!a?.parts) return;
    const k = Number($('partFloor').value), c = partsOf(b).filter((v) => v.fl === k).length; if (!c || !confirm(`${k + 1}階の間仕切り${c}本をすべて消します。よろしいですか。`)) return;
    a.parts = a.parts.filter((v) => v.fl !== k); if (!a.parts.length) delete a.parts; persist(b); partsRecalc(); partSel = null; partMapSel(); renderParts(b); C.refreshAll();
  });

  // ---------- 部屋ごとの室温（目安）：部屋の切り分け・部屋名・室内ドア・エアコン ----------
  // この機能をやめるときは、この区画と rooms.js、index.html の roomBox、loadPanel の roomSection の行、fprPages・addFloor・fprData・fpBuild の部屋名（labels・lab）の行、
  // a3report.js の roomPlans、view3d.js の setACs を消す。
  const DOOR_T = { swing: '開き戸', slide: '引き戸', open: '開口（建具なし）', none: '仕切らない（同じ部屋にする）' };
  const DOOR_ST = { auto: '自動', open: 'いつも開ける', closed: 'いつも閉める' };
  const okRoomRec = (r) => r && Number.isInteger(r.fl) && Array.isArray(r.at) && r.at.length === 2 && r.at.every(Number.isFinite) && typeof r.name === 'string';
  /** 図のドアの番号の横に出す字：いつも閉める＝閉、いつも開ける＝開（自動・建具のない開口は出さない） */
  const doorMark = (d) => (d.t !== 'swing' && d.t !== 'slide' ? '' : d.st === 'closed' ? '閉' : d.st === 'open' ? '開' : '');
  /** その字の札（左上 x, y・大きさ z）。閉：濃い灰色で塗る、開：白地に緑の枠 */
  const doorMarkSvg = (t, x, y, z, at = '') => `<rect ${at} x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${z}" height="${z}" rx="3" fill="${t === '閉' ? '#444' : '#fff'}" stroke="${t === '閉' ? '#fff' : '#0a8f4a'}" stroke-width="1.5"/><text ${at} x="${(x + z / 2).toFixed(1)}" y="${(y + z * 0.79).toFixed(1)}" font-size="${(z * 0.76).toFixed(1)}" font-weight="700" text-anchor="middle" fill="${t === '閉' ? '#fff' : '#0a7d3c'}">${t}</text>`;
  const FAN_TM = { ac: 'エアコンと同じ', all: '24時間', hm: '時間を決める' };
  const fanTxt = (f) => (f.off ? '止めている' : f.tm === 'hm' ? `${f.op[0]}〜${f.op[1]}時` : f.tm === 'all' ? '24時間' : 'エアコンと同じ時間');
  const okDoorRec = (d) => d && Number.isInteger(d.fl) && Array.isArray(d.at) && d.at.length === 2 && d.at.every(Number.isFinite) && DOOR_T[d.t] && DOOR_ST[d.st];
  const roomCache = new Map();
  /** 窓の高さ（建物の下端から）がどの階か */
  const flIdxOf = (b, h) => { let k = 0; for (let i = 1; i < 12; i++) { if (flAt(b, i) <= h + 0.01) k = i; else break; } return k; };
  /** 計画建物の部屋（外周と間仕切りから切り分ける）。部屋名・ドアの設定・窓の位置も入れる */
  function roomsOf(b) {
    const a = b?.userItem; if (!a || b.kind !== 'plan' || !S.proj) return null;
    const RL = roomLevels(b, true); if (!RL.floors.length) return null;
    const g0 = S.groundZ ?? 0, gars = garagesOf(b).map((G) => G.xy);
    // 建物の向き（いちばん長い辺）に合わせて回した座標で切り分ける（斜めの建物でも、部屋の形がぎざぎざにならないように）
    const th = longestAngle(b.xy || RL.floors[0].xy), c = Math.cos(th), sn = Math.sin(th);
    const toR = (x, y) => [x * c + y * sn, -x * sn + y * c], fromR = (x, y) => [x * c - y * sn, x * sn + y * c], RR = (pts) => pts.map((p) => toR(p[0], p[1]));
    const toXY = (ll) => { const v = S.proj.toXY(ll[0], ll[1]); return toR(v[0], v[1]); };
    const md = (a.mdoors || []).filter(okPart);
    const floors = RL.floors.map((f) => ({ k: f.k, xy: RR(f.xy), parts: f.parts.map((q) => RR([q[0], q[1]])), mdoors: md.filter((d) => d.fl === f.k).map((d) => [toXY(d.a), toXY(d.b)]), h: Math.max(2, ceilInfo(b, f.k).set ? ceilInfo(b, f.k).h + CEIL_GAP : flAt(b, f.k + 1) - flAt(b, f.k)), holes: (f.fh || []).map(RR), gars: f.k === 0 ? gars.map(RR) : [], deads: deadRings(b, f.k).map(RR), z0: f.z0, z1: f.drop != null ? Math.min(f.z1, f.z0 + 2.4) : f.z1 }));
    const names = (a.rooms || []).filter(okRoomRec).map((r) => { const [x, y] = toXY(r.at); return { k: r.fl, x, y, name: r.name, label: !!r.label }; });
    const doors = (a.doors || []).filter(okDoorRec).map((d) => { const [x, y] = toXY(d.at); return { k: d.fl, x, y, t: d.t, st: d.st, fan: okFan(d.fan) }; });
    const wins = [];
    for (const w of S.windows[b.id] || []) { const g = windowGeom(b, w); if (!g || g.gar || inGarage(b, g)) continue; const az = (g.normalAz * Math.PI) / 180, [x, y] = toR(g.x, g.y), [ax, ay] = toR(-Math.sin(az), -Math.cos(az)); wins.push({ id: w.id, k: flIdxOf(b, w.h), x, y, ax, ay, door: isDoor(w), wd: winDims(w).w || 1 }); }
    const r2 = (v) => Math.round(v * 100) / 100;
    const sig = JSON.stringify([g0, Math.round(th * 1e4), floors.map((f) => [f.k, f.xy.map((p) => p.map(r2)), f.parts.map((s) => s.map((p) => p.map(r2))), f.mdoors.map((s) => s.map((p) => p.map(r2))), r2(f.h), f.holes.map((s) => s.map((p) => p.map(r2))), f.gars.map((s) => s.map((p) => p.map(r2))), f.deads.map((s) => s.map((p) => p.map(r2))), r2(f.z0), r2(f.z1)]), names.map((n) => [n.k, r2(n.x), r2(n.y), n.name, n.label]), doors.map((d) => [d.k, r2(d.x), r2(d.y), d.t, d.st, d.fan]), wins.map((w) => [w.id, w.k, r2(w.x), r2(w.y), r2(w.wd), w.door])]); // 吹き抜け・ガレージは数だけでなく形も入れる（位置や形を直したとき、直す前の結果を使わないように）
    if (roomCache.has(sig)) return roomCache.get(sig);
    const R = detectRooms(floors, { names, doors, wins });
    R.src = { floors, names }; // 階段の範囲を出すのに使う
    R.toR = toR; R.fromR = fromR; R.toRLL = toXY; // R の座標は建物の向きに回したもの（地図の座標へは fromR）
    if (roomCache.size > 20) roomCache.clear();
    roomCache.set(sig, R); return R;
  }
  /**
   * 「仕切らない」で1つにした部屋の名前の場所：壁で囲まれた範囲（「仕切らない」のドアも壁とみたもの）ごとに、その真ん中へ。
   * 階段などの名前はその名前がある範囲、部屋の名前は残りでいちばん広い範囲。分けられないときは、これまでどおり（名前を置いた所）
   */
  function roomLab(R, k, r) {
    const subR = () => { R._subs ||= {}; if (!(k in R._subs)) { try { const f = R.src?.floors.find((q) => q.k === k); R._subs[k] = f ? detectRooms([{ ...f, holes: [] }], { names: [], doors: [], wins: [] }) : null; } catch (e) { R._subs[k] = null; } } return R._subs[k]; };
    const ms = r.marks || [], d = { x: r.lx, y: r.ly, ms: ms.map((m) => ({ name: m.name, x: m.x, y: m.y })) }; if (!ms.length) return d;
    const SR = subR(); if (!SR) return d;
    const mine = SR.rooms.filter((q) => q.k === k && roomAtPoint(R, k, q.lx, q.ly) === r.id); if (mine.length < 2) return d;
    const taken = new Set(), out = ms.map((m) => { const q = SR.rooms[roomAtPoint(SR, k, m.x, m.y)]; if (q && mine.includes(q) && !taken.has(q.id)) { taken.add(q.id); return { name: m.name, x: q.lx, y: q.ly }; } return { name: m.name, x: m.x, y: m.y }; });
    const main = mine.filter((q) => !taken.has(q.id)).sort((p, q) => q.area - p.area)[0];
    return { x: main ? main.lx : r.lx, y: main ? main.ly : r.ly, ms: out };
  }
  const llOf = (x, y) => { const v = S.proj.toLL(x, y); return [Math.round(v[0] * 1e8) / 1e8, Math.round(v[1] * 1e8) / 1e8]; };
  /** 北の矢印（矢印の先に「北」の字）。cx・cy：矢印と字を合わせた真ん中、z：大きさの倍率 */
  function northMark(R, cx, cy, z) {
    const [nx, ny] = R.toR(0, 1), L = Math.hypot(nx, ny) || 1, ux = nx / L, uy = -ny / L, p = (t, w = 0) => `${(cx + (ux * t - uy * w) * z).toFixed(1)},${(cy + (uy * t + ux * w) * z).toFixed(1)}`; // t：北へ、w：横へ
    const [x1, y1] = p(-14).split(','), [x2, y2] = p(-1).split(','), [tx, ty] = p(11).split(',');
    return `<g aria-label="北" pointer-events="none"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#c0392b" stroke-width="${2 * z}"/><polygon points="${p(4)} ${p(-4, 4)} ${p(-4, -4)}" fill="#c0392b"/><text x="${tx}" y="${(Number(ty) + 3.6 * z).toFixed(1)}" font-size="${10 * z}" font-weight="700" text-anchor="middle" fill="#c0392b">北</text></g>`;
  }
  /** 部屋の名前を変える（その部屋に入っている名前の記録を1つにまとめる）。推定の名前は、直した時点でそのまま記録する */
  function setRoomName(b, R, r, name) {
    const a = b.userItem; let list = (a.rooms || []).filter(okRoomRec);
    if (!list.length) for (const q of R.rooms) if (q !== r && q.name && q.guessed) list.push({ fl: q.k, at: llOf(...R.fromR(q.lx, q.ly)), name: q.name });
    list = list.filter((rec) => { const [x, y] = R.toRLL(rec.at); return roomAtPoint(R, rec.fl, x, y) !== r.id || (r.merged && rec.name && rec.name !== r.name && rec.name !== name && rec.name !== '洋室') || /* 1つになった部屋の、ほかの場所の名前は残す */ (rec.name === '階段' && r.name !== '階段' && name !== '階段'); }); // ホールなどと1つになった階段の記録は残す
    list.unshift({ fl: r.k, at: llOf(...R.fromR(r.lx, r.ly)), name: name || '' });
    a.rooms = list; persist(b); roomsChanged(b);
  }
  /** 建物だけが動いて壁からずれたドア（以前の版で建物を移動・回転したもの）を調べる */
  function doorShift(b, R) {
    const a = b?.userItem, md = (a?.mdoors || []).filter(okPart); if (!md.length || !R) return null;
    const walls = {}; for (const f of R.floors) walls[f.k] = f.xy.map((p, i) => [p, f.xy[(i + 1) % f.xy.length]]);
    for (const q of a.parts || []) if (okPart(q)) (walls[q.fl] ||= []).push([R.toRLL(q.a), R.toRLL(q.b)]);
    const r = fitDoors(walls, md.map((d) => ({ k: d.fl, a: R.toRLL(d.a), b: R.toRLL(d.b) }))); return r && { ...r, md };
  }
  /** ずれたドアと、その種類・部屋の名前を、壁に合う位置へ戻す */
  function fixDoorShift(b, R) {
    const r = doorShift(b, R), a = b.userItem; if (!r?.fn) return;
    const mv = (ll) => llOf(...R.fromR(...r.fn(R.toRLL(ll)))), moved = r.off.map((i) => r.md[i]), all = moved.length === r.md.length;
    const keep = R.allDoors.filter((d) => !d.man || !moved.some((q) => { const p = R.toRLL(q.a), z = R.toRLL(q.b); return Math.hypot((p[0] + z[0]) / 2 - d.m[0], (p[1] + z[1]) / 2 - d.m[1]) < 0.05; }));
    for (const q of a.doors || []) { if (!Array.isArray(q.at)) continue; const p = R.toRLL(q.at); if (!keep.some((d) => d.k === q.fl && Math.hypot(d.m[0] - p[0], d.m[1] - p[1]) < 0.15)) q.at = mv(q.at); }
    if (all) for (const q of a.rooms || []) if (Array.isArray(q.at)) q.at = mv(q.at);
    for (const q of moved) { q.a = mv(q.a); q.b = mv(q.b); }
    if (PE) PE.sel = null; peSaved(b); toast(`ドア${moved.length}か所を壁に合わせ直しました（「1つ戻す」で戻せます）`);
  }
  function shiftWarn(b, R) {
    const r = doorShift(b, R); if (!r) return null;
    const w = el('div', 'ac-msg door-shift'); w.append(el('b', null, `端が壁に付いていないドア・開口が${r.off.length}か所あります`));
    if (r.fn) { const x = el('button', 'mini', 'ドアを壁に合わせ直す'); x.type = 'button'; x.addEventListener('click', () => fixDoorShift(b, R)); w.append(x); } else w.append(el('span', null, '番号を押して選び、白い丸を壁の端や角まで引っぱってください（いらないものは削除）'));
    return w;
  }
  /** 「仕切らない」で1つになった部屋の中の、押した所の名前（at：部屋の切り分けの座標）。name が空なら消す。部屋全体の名前（いちばん初めの記録）は変えない */
  function setSpotName(b, R, r, at, name) {
    const a = b.userItem, list = (a.rooms || []).filter(okRoomRec), inR = (q) => { const [x, y] = R.toRLL(q.at); return q.fl === r.k && roomAtPoint(R, q.fl, x, y) === r.id; }, main = list.findIndex((q) => inR(q) && q.name === r.name);
    if (main < 0 && r.name) list.unshift({ fl: r.k, at: llOf(...R.fromR(r.lx, r.ly)), name: r.name }); // 推定の名前は、ここで記録する
    const m0 = list.findIndex((q) => inR(q) && q.name === r.name);
    let hit = -1, bd = 1.2; list.forEach((q, i) => { if (i === m0 || !inR(q)) return; const [x, y] = R.toRLL(q.at), d = Math.hypot(x - at[0], y - at[1]); if (d < bd) { bd = d; hit = i; } });
    if (hit >= 0) list.splice(hit, 1);
    if (name) list.push({ fl: r.k, at: llOf(...R.fromR(at[0], at[1])), name });
    a.rooms = list; persist(b); roomsChanged(b);
  }
  /** ドアの種類・開け閉めを変える */
  function setDoor(b, R, d, patch) {
    const a = b.userItem, list = (a.doors || []).filter(okDoorRec).filter((q) => { if (q.fl !== d.k) return true; const [x, y] = R.toRLL(q.at); return Math.hypot(x - d.m[0], y - d.m[1]) >= 0.4; });
    const v = { fl: d.k, at: llOf(...R.fromR(d.m[0], d.m[1])), t: d.t, st: d.st, fan: d.fan, ...patch }; if (!v.fan || v.t === 'none') delete v.fan;
    if (v.t !== 'swing' || v.st !== 'auto' || v.fan) list.push(v);
    if (list.length) a.doors = list; else delete a.doors;
    persist(b); roomsChanged(b);
  }
  const roomsChanged = (b) => { if (S.selected?.id === b.id) renderRoomBox(b); document.querySelector('#loadWrap .load-box')?._recalc?.(); };

  // 温度の色：寒い（青）〜22℃（灰色）〜暑い（オレンジ）
  const tColor = (t) => {
    const stops = [[4, [23, 87, 172]], [12, [81, 156, 237]], [17, [182, 213, 248]], [22, [239, 239, 239]], [26, [251, 198, 166]], [30, [244, 114, 48]], [35, [184, 71, 15]]];
    if (!Number.isFinite(t)) return '#fff';
    if (t <= stops[0][0]) return `rgb(${stops[0][1]})`;
    for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], k = (t - t0) / (t1 - t0); return `rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * k)).join(',')})`; }
    return `rgb(${stops[stops.length - 1][1]})`;
  };
  const tInk = (t) => (Number.isFinite(t) && (t <= 9 || t >= 32) ? '#fff' : '#191919');
  const xmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SUMMER_DAY = { 44132: '08-11', 44071: '08-15' }; // 夏の代表日：9〜15時がよく晴れ、気温が8月の平均に近い日（東京・練馬。平均気温だけで選ぶと、どちらも昼が曇りの8月23日になるため）
  let sunSvgNo = 0; const SUN_C = '#ffe600', SUN_EDGE = '#5c3a00'; // 日なたの黄色と縁取り（こげ茶）
  /**
   * 1つの階の間取り図（SVG）。opt：{ temps: 部屋番号→℃, sel: 部屋番号, closed: ドアの番号→閉めているか, nums: ドアに番号を付ける, acs: [部屋番号], sun: 床の日なた（sunOnPlan の結果。間仕切りで切り抜く）, w: 幅px, print: A3資料用（北の印・推定の印を入れない） }
   */
  function planSvg(R, k, opt = {}) {
    const F = R.floors.find((f) => f.k === k); if (!F) return el('div');
    const turn = R.toR ? peNorthUp(R) : 0, spin = (p) => peSpin(p, turn); // 北がいちばん上に近い向きに、90°きざみで回して描く（壁は水平・垂直のまま）
    let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity; for (const fl of R.floors) for (const [x, y] of fl.xy.map(spin)) { xa = Math.min(xa, x); ya = Math.min(ya, y); xb = Math.max(xb, x); yb = Math.max(yb, y); }
    const pad = 0.4, Wm = xb - xa + 2 * pad, Hm = yb - ya + 2 * pad, Wpx = opt.w || 300, s = Hm > Wm ? Math.min(Wpx / Wm, (opt.h || Wpx * 1.35) / Hm) : Wpx / Wm, ox = (Wpx - Wm * s) / 2, top = R.toR && !opt.print ? 36 : 0, Hpx = Hm * s + top; // s：縦長の図は高さが opt.h までに収まる大きさ。ox：左右の真ん中に置く余白。top：北の矢印の余白
    const P = (x, y) => { const v = spin([x, y]); return `${((v[0] - xa + pad) * s + ox).toFixed(1)},${((yb - v[1] + pad) * s + top).toFixed(1)}`; };
    const unP = (x, y) => peSpin([(x - ox) / s + xa - pad, yb + pad - (y - top) / s], (4 - turn) % 4); // 図の位置 → 部屋の切り分けの座標
    let h = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Wpx.toFixed(0)} ${Hpx.toFixed(0)}" width="100%" style="${opt.print ? (Hm > Wm ? 'max-height:72mm;' : '') : `max-width:${Wpx}px;`}display:block" role="img" aria-label="${k + 1}階の間取り">`;
    const fillOf = (r) => (opt.temps ? tColor(opt.temps.get(r.id)) : roomKind(r.name) ? '#f3f1ea' : '#fff7e0'), wl = opt.temps ? '#fff' : '#a39c8c', ww = opt.temps ? 4 : 2.5; // wl・ww：間仕切りの線の色・太さ
    for (const r of R.rooms.filter((q) => q.k === k)) {
      if (r.dead) { h += `<polygon points="${r.outline.map(([x, y]) => P(x, y)).join(' ')}" fill="#d9d5cb"/>`; for (const [p, q] of deadCross(r)) { const [x1, y1] = P(...p).split(','), [x2, y2] = P(...q).split(','); h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8a8475" stroke-width="1.2"/>`; } continue; } // デッドスペース：灰色に×印
      const fill = fillOf(r);
      h += `<polygon data-r="${r.id}" points="${r.outline.map(([x, y]) => P(x, y)).join(' ')}" fill="${fill}" stroke="none" style="cursor:pointer"/>`;
    }
    const wayQ = opt.sun?.dull ? null : opt.sun?.quads?.ways?.get(k), sunW = opt.sun?.quads?.walls?.get(k), sunQ = opt.sun?.quads?.get(k); // 床の日なた（黄色。気象データが曇りの時刻は斜線）
    const arQ = (q) => q.reduce((t, a, i) => { const c = q[(i + 1) % q.length]; return t + a[0] * c[1] - c[0] * a[1]; }, 0), hasSun = !!(sunQ?.length || sunW?.length);
    const polyD = (qs) => qs.map((q) => `M${(arQ(q) < 0 ? q.slice().reverse() : q).map(([x, y]) => P(x, y)).join('L')}Z`).join(''); // 向きをそろえて1つの形にする（重なった所が濃くならないように）
    if (wayQ?.length) h += `<path class="rm-sunway" d="${polyD(wayQ)}" fill="none" stroke="#4a3a10" stroke-width="1" stroke-linejoin="round" opacity="0.5" pointer-events="none"/>`; // 窓からの光の通り道（床より上を通る光）：薄い枠線だけ
    if (sunQ?.length) { // 室温の色（青・オレンジ）が透けて混ざらないよう、こげ茶の縁取り→白→黄色の順に重ねる。日射が弱い時刻は、白に近い薄い黄色
      const id = `rmsun${k}-${++sunSvgNo}`, d = polyD(sunQ), cp = 'pointer-events="none"';
      if (opt.sun.dull) h += `<defs><pattern id="${id}p" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.2" height="7" fill="${SUN_EDGE}"/></pattern></defs><path d="${d}" ${cp} fill="#fff" stroke="${SUN_EDGE}" stroke-width="1.6" opacity="0.6"/><path class="rm-sunp" d="${d}" ${cp} fill="url(#${id}p)" fill-opacity="0.85"/>`;
      else h += `<path d="${d}" ${cp} fill="#fff" stroke="${SUN_EDGE}" stroke-width="2.6"/><path class="rm-sunp" d="${d}" ${cp} fill="${SUN_C}" opacity="${opt.sun.op.toFixed(2)}"/>`;
    }
    const halo = (c) => (hasSun ? ` stroke="${c === '#fff' ? '#333' : '#fff'}" stroke-width="2.5" paint-order="stroke"` : ''); // 日なたに重なっても字が読めるように
    const ln = (p, q, c0, w) => { const [x1, y1] = P(...p).split(','), [x2, y2] = P(...q).split(','); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c0}" stroke-width="${w}" pointer-events="none"/>`; };
    for (const [p, q] of R.src?.floors.find((f) => f.k === k)?.parts || []) h += ln(p, q, wl, ww); // 間仕切り
    for (const d of R.allDoors.filter((q) => q.k === k)) if (d.t === 'none') { const r1 = R.rooms[d.r1] || R.rooms[d.r2]; if (r1) h += ln(d.a, d.b, fillOf(r1), ww + 1.5); } else h += ln(d.a, d.b, wl, ww); // 「仕切らない」所は壁を消し、点線だけにする
    if (sunW?.length) { // 日が当たる壁：縁取りのある黄色の太線（曇りは茶色の点線）
      const d = sunW.map(([p, q]) => `M${P(...p)}L${P(...q)}`).join('');
      h += opt.sun.dull ? `<path class="rm-sunwall" d="${d}" stroke="${SUN_EDGE}" stroke-width="4" stroke-dasharray="3 3" fill="none" pointer-events="none"/>` : `<path d="${d}" stroke="${SUN_EDGE}" stroke-width="9" fill="none" pointer-events="none"/><path class="rm-sunwall" d="${d}" stroke="${SUN_C}" stroke-width="5.6" fill="none" pointer-events="none"/>`;
    }
    if (opt.sel != null) { const r = R.rooms[opt.sel]; if (r && r.k === k) h += `<polygon points="${r.outline.map(([x, y]) => P(x, y)).join(' ')}" fill="none" stroke="#1e7bd6" stroke-width="3" pointer-events="none"/>`; }
    h += `<polygon points="${F.xy.map(([x, y]) => P(x, y)).join(' ')}" fill="none" stroke="#333" stroke-width="3"/>`;
    for (const d of R.allDoors.filter((q) => q.k === k)) {
      const cl = opt.closed?.get(d.id), gone = d.t === 'none' || d.t === 'open', col = d.t === 'none' ? (opt.temps ? '#fff' : '#bbb') : opt.nums ? '#0a8f4a' : cl ? '#333' : '#1e7bd6';
      h += `<line x1="${P(...d.a).split(',')[0]}" y1="${P(...d.a).split(',')[1]}" x2="${P(...d.b).split(',')[0]}" y2="${P(...d.b).split(',')[1]}" stroke="${col}" stroke-width="${cl ? 4 : opt.nums && !gone ? 3 : 2}"${cl || (opt.nums && !gone) ? '' : ' stroke-dasharray="3 3"'}/>`;
      if (opt.nums) { const [cx, cy] = P(...d.m).split(',').map(Number); h += `<circle cx="${cx}" cy="${cy}" r="8" fill="#0a8f4a" stroke="#fff"/><text x="${cx}" y="${cy + 3.5}" font-size="10" text-anchor="middle" fill="#fff">${d.n}</text>${doorMark(d) ? doorMarkSvg(doorMark(d), cx + 8, cy - 8, 16) : ''}`; }
    }
    let winTap = '';
    if (opt.wins) for (const r of R.rooms.filter((q) => q.k === k)) for (const w of r.wins) { // 窓（外壁の上の水色の線）・玄関ドア（茶色）。エアコンの印は、この上に重ねて描く
      let best = null; for (let i = 0; i < F.xy.length; i++) { // いちばん近い外壁の線の上に寄せる（窓の位置は外壁の外側の面にあるため）
        const p = F.xy[i], q = F.xy[(i + 1) % F.xy.length], ex = q[0] - p[0], ey = q[1] - p[1], LL = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((w.x - p[0]) * ex + (w.y - p[1]) * ey) / LL)), x = p[0] + ex * t, y = p[1] + ey * t, dd = Math.hypot(w.x - x, w.y - y);
        if (!best || dd < best[0]) best = [dd, x, y, ex / Math.sqrt(LL), ey / Math.sqrt(LL)];
      }
      const [, wx, wy, tx, ty] = best, hw = (w.wd || 1) / 2, [x1, y1] = P(wx - tx * hw, wy - ty * hw).split(','), [x2, y2] = P(wx + tx * hw, wy + ty * hw).split(',');
      h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${w.door ? '#8a5a2b' : '#29b6f6'}" stroke-width="${Math.max(5, 0.16 * s).toFixed(1)}" stroke-linecap="butt" pointer-events="none"><title>${w.door ? '玄関ドア' : '窓'}</title></line>`;
      if (opt.onWin && !w.door) { if (opt.winSel === w.id) h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1e7bd6" stroke-width="${Math.max(9, 0.26 * s).toFixed(1)}" pointer-events="none"/>`; winTap += `<line data-win="${xmlEsc(w.id)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="30" style="cursor:pointer"/>`; }
    }
    for (const m of (opt.acMarks || []).filter((q) => q.k === k)) { // エアコン（壁ぎわの横長の四角。ONは暖房オレンジ・冷房青で塗る）
      const [cx, cy] = P(m.rx, m.ry).split(',').map(Number), L = 0.8 * s, T2 = Math.max(4, 0.24 * s), horiz = (Math.abs(m.rny) > Math.abs(m.rnx)) !== (turn % 2 === 1);
      const w2 = horiz ? L : T2, h2 = horiz ? T2 : L, sl = opt.acSel != null && opt.acSel === m.rid, col = sl ? '#8e24aa' : m.season === 'heat' ? '#e8661c' : m.season === 'cool' ? '#1e6fd0' : '#555';
      h += `<rect x="${(cx - w2 / 2).toFixed(1)}" y="${(cy - h2 / 2).toFixed(1)}" width="${w2.toFixed(1)}" height="${h2.toFixed(1)}" rx="2" fill="${m.on || sl ? col : '#fff'}" stroke="${col}" stroke-width="1.5" pointer-events="none"><title>エアコン</title></rect>`;
      if (sl) h += `<rect x="${(cx - w2 / 2 - 4).toFixed(1)}" y="${(cy - h2 / 2 - 4).toFixed(1)}" width="${(w2 + 8).toFixed(1)}" height="${(h2 + 8).toFixed(1)}" rx="4" fill="none" stroke="#8e24aa" stroke-width="2" stroke-dasharray="4 2" pointer-events="none"/>`; // 選んでいるエアコン（紫）
      if (opt.onAcMark) h += `<rect data-acm="${m.rid}" x="${(cx - w2 / 2 - 7).toFixed(1)}" y="${(cy - h2 / 2 - 7).toFixed(1)}" width="${(w2 + 14).toFixed(1)}" height="${(h2 + 14).toFixed(1)}" fill="transparent" style="cursor:pointer"/>`; // 押しやすいように広めに
    }
    for (const x of (opt.fans || []).filter((q) => q.d.k === k)) { // パイプファン（丸に矢印。矢印は送る向き）
      const [cx, cy] = P(...x.d.m).split(',').map(Number), L = x.d.w || 1, [nx, ny] = spin([-(x.d.b[1] - x.d.a[1]) / L, (x.d.b[0] - x.d.a[0]) / L]), g = x.to === x.d.r1 ? 1 : -1, ux = nx * g, uy = -ny * g, col = x.on ? (x.season === 'cool' ? '#1e6fd0' : '#e8661c') : '#8a8a8a', q = (t, v = 0) => `${(cx + ux * t - uy * v).toFixed(1)},${(cy + uy * t + ux * v).toFixed(1)}`;
      h += `<g pointer-events="none"><title>パイプファン</title><circle cx="${cx}" cy="${cy}" r="7.5" fill="${x.on ? col : '#fff'}" stroke="${col}" stroke-width="1.5"/><polygon points="${q(5)} ${q(-3, 4)} ${q(-3, -4)}" fill="${x.on ? '#fff' : col}"/></g>`;
    }
    const LAB = new Map(R.rooms.filter((q) => q.k === k).map((q) => [q.id, roomLab(R, k, q)]));
    // エアコンの札が部屋の名前・室温に重ならないように、先に字の場所を控えておく（[左, 上, 右, 下]）
    const used = [], putBox = (x, y, name, sm) => { const w = Math.max((name || '').length * (sm ? 9 : 11), 26) / 2; used.push([x - w, y - 12, x + w, y + (opt.temps ? 13 : 3)]); };
    if (opt.acInfo) for (const r of R.rooms.filter((q) => q.k === k && !q.dead)) { const L0 = LAB.get(r.id), [x, y] = P(L0.x, L0.y).split(',').map(Number); putBox(x, y, r.name ? r.label : '？', r.area < 3); for (const m of L0.ms) { const [mx, my] = P(m.x, m.y).split(',').map(Number); putBox(mx, my, m.name); } }
    if (opt.acInfo) for (const m of (opt.acMarks || []).filter((q) => q.k === k)) { const [x, y] = P(m.rx, m.ry).split(',').map(Number), hz = (Math.abs(m.rny) > Math.abs(m.rnx)) !== (turn % 2 === 1), u = 0.4 * s, v = 0.12 * s; used.push(hz ? [x - u, y - v, x + u, y + v] : [x - v, y - u, x + v, y + u]); } // エアコンの印にも重ねない
    if (opt.acInfo) for (const x of (opt.fans || []).filter((q) => q.d.k === k)) { const [cx, cy] = P(...x.d.m).split(',').map(Number); used.push([cx - 9, cy - 9, cx + 9, cy + 9]); } // パイプファンの印にも
    /** 札（幅 bw・上 up・下 dn）の真ん中を決める。いつもの所（名前の下）から近く、字に重ならず、その部屋の中にある所 */
    const placeAc = (r, x0, y0, bw, up, dn) => {
      const mk = `${k}|${r.id}|${Wpx.toFixed(0)}|${Hpx.toFixed(0)}|${[x0, y0, bw, up, dn].map((v) => v.toFixed(1))}|${used.map((q) => q.map(Math.round)).join(';')}`, M0 = (R._acAt ||= new Map()), got = M0.get(mk); if (got) { used.push([got[0] - bw / 2, got[1] - up, got[0] + bw / 2, got[1] + dn]); return got; }
      const hit = (x, y) => used.reduce((t, q) => t + Math.max(0, Math.min(x + bw / 2, q[2]) - Math.max(x - bw / 2, q[0])) * Math.max(0, Math.min(y + dn, q[3]) - Math.max(y - up, q[1])), 0);
      const inR = (x, y) => roomAtPoint(R, k, ...unP(x, y)) === r.id;
      let best = null; for (let dy = -100; dy <= 60; dy += 4) for (let dx = -72; dx <= 72; dx += 6) {
        const x = x0 + dx, y = y0 + dy; if (dx || dy) { if (x - bw / 2 < 2 || x + bw / 2 > Wpx - 2 || y - up < top || y + dn > Hpx - 1 || !inR(x, y - 4)) continue; }
        let out = 0; for (const u of [-0.45, -0.2, 0.2, 0.45]) for (const v of [-up + 2, 4]) if (!inR(x + u * bw, y + v)) out++; // 札がほかの部屋へはみ出す量
        const c = hit(x, y) + out * 12 + Math.hypot(dx, dy); if (!best || c < best[0]) best = [c, x, y];
      }
      if (M0.size > 400) M0.clear(); M0.set(mk, [best[1], best[2]]);
      used.push([best[1] - bw / 2, best[2] - up, best[1] + bw / 2, best[2] + dn]); return [best[1], best[2]];
    };
    for (const r of R.rooms.filter((q) => q.k === k && !q.dead)) {
      const L0 = LAB.get(r.id), tv = opt.temps?.get(r.id), tTx = Number.isFinite(tv) ? `${tv.toFixed(1)}${opt.print ? '<tspan font-size="65%">℃</tspan>' : ''}` : '−', [cx, cy] = P(L0.x, L0.y).split(',').map(Number), t = opt.temps?.get(r.id), ink = opt.temps ? tInk(t) : '#191919', small = r.area < 3 || (!!opt.print && (turn % 2 ? r.bbox[3] - r.bbox[1] : r.bbox[2] - r.bbox[0]) * s < 72), fz = opt.print ? [small ? 11 : 14, small ? 14 : 20] : [small ? 9 : 11, small ? 10 : 13]; if (opt.print && Hm > Wm) { const rw = (turn % 2 ? r.bbox[3] - r.bbox[1] : r.bbox[2] - r.bbox[0]) * s; fz[1] = Math.min(fz[1], Math.max(8, rw / 3.2)); fz[0] = Math.min(fz[0], Math.max(7, rw / Math.max(3, (r.label || '').length + 0.6))); }; // fz：名前・室温の字の大きさ（A3資料は印刷で読めるように大きく）
      if (opt.marks && !r.name) { // 名前のない部屋：記号（一覧の行と同じ）
        h += `<text data-r="${r.id}" x="${cx}" y="${cy + 5}" font-size="16" font-weight="700" text-anchor="middle" fill="#c0392b" stroke="#fff" stroke-width="3" paint-order="stroke" style="cursor:pointer">${opt.marks.get(r.id) || '？'}</text>`; continue;
      }
      h += `<text data-r="${r.id}" x="${cx}" y="${cy - (opt.temps ? 2 : 0)}" font-size="${fz[0]}" text-anchor="middle" fill="${ink}"${halo(ink)} style="cursor:pointer">${xmlEsc(r.name ? r.label : S.viewOnly || opt.print ? '' : '？')}${r.guessed && !S.viewOnly && !opt.print ? '*' : ''}</text>`;
      if (opt.temps) h += `<text data-r="${r.id}" x="${cx}" y="${cy + (opt.print ? fz[1] * 0.85 : small ? 9 : 12)}" font-size="${fz[1]}" font-weight="700" text-anchor="middle" fill="${ink}"${halo(ink)} style="cursor:pointer">${tTx}</text>`;
      for (const m of L0.ms) { const [mx, my] = P(m.x, m.y).split(',').map(Number); h += `<text data-r="${r.id}" x="${mx}" y="${opt.temps ? my - 2 : my + 4}" font-size="${opt.print ? 14 : 11}" text-anchor="middle" fill="${ink}"${halo(ink)} style="cursor:pointer">${xmlEsc(m.name)}</text>`; if (opt.temps) h += `<text data-r="${r.id}" x="${mx}" y="${my + (opt.print ? 17 : 12)}" font-size="${opt.print ? 20 : 13}" font-weight="700" text-anchor="middle" fill="${ink}"${halo(ink)} style="cursor:pointer">${tTx}</text>`; } // 1つになった部屋の中の階段・ホール（室温は部屋全体で同じ）
      const ai = opt.acInfo?.get(r.id);
      if (ai) { // エアコンのON・OFF（スライダーの時刻）と稼働時間
        // 枠：暖房の月はオレンジ、冷房の月は青、冷暖房しない月は灰色。ONは塗りつぶし（白い文字）、OFFは白地に枠
        const fs = small ? 9 : 11, hw = Math.max(fs * 5.9 + 10, String(ai.hours || '').length * (small ? 6 : 6.8)), [ax, y0] = placeAc(r, cx, cy + (small ? 21 : 28), hw, fs + 1, small ? 13 : 15), col = ai.season === 'heat' ? '#e8661c' : ai.season === 'cool' ? '#1e6fd0' : '#8a8a8a', on = ai.on && ai.season;
        const txt = `エアコン${ai.on ? 'ON' : 'OFF'}`, bw = fs * (4 + 0.62 * (ai.on ? 2 : 3)) + 10, bh = fs + 6;
        const tap = opt.onAc ? ` data-ac="${r.id}" style="cursor:pointer"` : '';
        h += `<rect${tap} x="${(ax - bw / 2).toFixed(1)}" y="${(y0 - fs - 1).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="4" fill="${on ? col : '#fff'}" stroke="${col}" stroke-width="1.5"/>`;
        h += `<text${tap} x="${ax.toFixed(1)}" y="${(y0 + 1).toFixed(1)}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="${on ? '#fff' : col}">${txt}</text>`;
        h += `<text x="${ax.toFixed(1)}" y="${(y0 + (small ? 13 : 15)).toFixed(1)}" font-size="${small ? 8 : 9}" text-anchor="middle" fill="#191919" stroke="#fff" stroke-width="2.5" paint-order="stroke">${xmlEsc(ai.hours)}</text>`;
      } else if (opt.acs?.includes(r.id)) h += `<text x="${cx}" y="${cy + (opt.temps ? (small ? 19 : 24) : 12)}" font-size="9" text-anchor="middle" fill="${ink}">エアコン</text>`;
    }
    h += winTap; // 窓を押す所は、いちばん上に置く
    if (R.toR && !opt.print) h += northMark(northR(R, turn), Wpx - 19, 18, 1); // 北の向き（間取り図は建物の向きに合わせて回してある）
    h += '</svg>';
    const wrap = el('div', 'rm-plan'); wrap.innerHTML = h;
    if (opt.onAc) wrap.addEventListener('click', (e) => { const a = e.target?.getAttribute?.('data-ac'); if (a != null) { e.stopImmediatePropagation(); opt.onAc(Number(a)); } }, true); // エアコンON／OFFの札
    if (opt.onAcMark) wrap.addEventListener('click', (e) => { const a = e.target?.getAttribute?.('data-acm'); if (a != null) { e.stopImmediatePropagation(); opt.onAcMark(Number(a)); } }, true); // エアコンの印を選ぶ
    if (opt.onWin) wrap.addEventListener('click', (e) => { const a = e.target?.getAttribute?.('data-win'); if (a != null) { e.stopImmediatePropagation(); opt.onWin(a); } }, true); // 窓
    if (opt.onPoint) wrap.addEventListener('click', (e) => { // 押した所（部屋の切り分けの座標）と部屋
      const svg = wrap.querySelector('svg'), rc0 = svg?.getBoundingClientRect(); if (!rc0?.width) return;
      const px = ((e.clientX - rc0.left) * Wpx) / rc0.width, py = ((e.clientY - rc0.top) * Hpx) / rc0.height, id = e.target?.getAttribute?.('data-r');
      opt.onPoint(...unP(px, py), id != null ? Number(id) : null);
    });
    else if (opt.onPick) wrap.addEventListener('click', (e) => { const id = e.target?.getAttribute?.('data-r'); if (id != null) opt.onPick(Number(id)); });
    return wrap;
  }
  // 図で選んでいる部屋 { bid, k, at }（at：部屋の切り分けの座標）。名前のボタンを図のすぐ下に出す
  let roomSel = null;
  const pickRoom = (b, r) => { roomSel = r ? { bid: b.id, k: r.k, at: [r.lx, r.ly] } : null; };
  /** 「選択した建物」の欄：部屋とドア（間仕切りのある計画建物、当社用） */
  function renderRoomBox(b) {
    const box = $('roomBox'); if (!box) return;
    let R = null; try { R = b?.kind === 'plan' && partsOf(b).length ? roomsOf(b) : null; } catch (e) { console.warn(e); }
    box.replaceChildren(); box.hidden = !R || S.viewOnly;
    if (PE && (PE.bid !== b?.id || b.kind !== 'plan' || S.viewOnly)) closePlanEd();
    if (box.hidden) { if (PE) { PE.k = Number($('partFloor')?.value) || 0; drawPlanEd(); } return; }
    const k = Number($('partFloor')?.value) || 0, whole = rmCfg(loadCfg(b)).mode === 'whole';
    box.append(el('h3', 'sub-h', `部屋とドア（${k + 1}階）`), el('p', 'hint', '外周と間仕切りで囲まれた範囲を部屋にしています（部屋ごとの室温に使います）。間仕切りの切れ目（幅0.5〜1.3m）を室内ドアとして読み取り（切れ目のない所は「平面図で追加・修正する」で足せます）、図の番号で種類と開け閉めを選べます。部屋の名前はチラシの文字から入れます。名前がない・違っているときは、図の部屋を押して選んでください（＊は広さと窓からの推定）。階は上の「間仕切り」の階の選択で切り替わります。'));
    { const w = shiftWarn(b, R); if (w) box.append(w); }
    const rs = R.rooms.filter((q) => q.k === k), marks = new Map(rs.map((q, i) => [q.id, i < 26 ? String.fromCharCode(65 + i) : String(i + 1)])), left = rs.filter((q) => !q.name);
    const selId = roomSel?.bid === b.id && roomSel.k === k ? roomAtPoint(R, k, ...roomSel.at) : -1, cur = R.rooms[selId];
    box.append(el('p', left.length ? 'rm-left' : 'hint', left.length ? `名前のない部屋：あと${left.length}か所（図の赤い記号）。図の部屋を押すと、名前を選べます` : '図の部屋を押すと、名前を変えられます'));
    box.append(planSvg(R, k, { nums: true, w: 330, marks, sel: selId, onPick: (id) => { pickRoom(b, id === selId ? null : R.rooms[id]); renderRoomBox(b); } }));
    if (cur) { // 選んだ部屋の名前のボタン。名前のない部屋に付けたら、次の名前のない部屋へ進む
      const pk = el('div', 'rm-pick'), row1 = el('div', 'rm-pick-btns');
      pk.append(el('b', null, `${cur.name ? cur.label : `${marks.get(cur.id)}の部屋`}（${cur.area.toFixed(1)}㎡・${(cur.area / TATAMI).toFixed(1)}畳）の名前`));
      for (const n of [...ROOM_NAMES, ...(cur.name ? [''] : [])]) {
        const bt = el('button', `mini${n && n === cur.name ? ' on' : ''}`, n || '名前を消す'); bt.type = 'button';
        bt.addEventListener('click', () => { const i = left.indexOf(cur); pickRoom(b, i >= 0 && n ? left[i + 1] || left.find((q) => q !== cur) || null : cur); setRoomName(b, R, cur, n); });
        row1.append(bt);
      }
      const cl = el('button', 'mini', '閉じる'); cl.type = 'button'; cl.addEventListener('click', () => { pickRoom(b, null); renderRoomBox(b); });
      row1.append(cl); pk.append(row1); box.append(pk);
    }
    { const bg = el('button', 'pe-open', '⛶ 平面図で追加・修正する'); bg.type = 'button'; bg.addEventListener('click', () => openPlanEd(b, k)); box.querySelector('.rm-plan').before(bg); }
    const ul = el('ul', 'att-list level-list rm-list');
    for (const r of R.rooms.filter((q) => q.k === k && !q.dead)) {
      const li = el('li'), sel = el('select'); sel.setAttribute('aria-label', '部屋の名前');
      for (const n of ['', ...ROOM_NAMES]) { const o = el('option', null, n || (r.void ? '吹き抜け（自動）' : '（未設定）')); o.value = n; sel.append(o); }
      sel.value = r.void ? '' : r.name || '';
      sel.addEventListener('change', () => setRoomName(b, R, r, sel.value));
      if (!r.name) { const mk = el('button', 'rm-mark', marks.get(r.id)); mk.type = 'button'; mk.title = '図でこの部屋を光らせる'; mk.addEventListener('click', () => { pickRoom(b, r); renderRoomBox(b); box.querySelector('.rm-plan')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }); li.append(mk); }
      li.classList.toggle('rm-on', r.id === selId);
      li.append(sel, el('span', 'heat-sub', ` ${r.area.toFixed(1)}㎡${r.void ? '' : `（${(r.area / TATAMI).toFixed(1)}畳）`}${r.guessed ? '・推定' : ''}${r.marks?.length ? `・${r.marks.map((m) => m.name).join('・')}を含む` : ''}${r.wins.filter((w) => !w.door).length ? `・窓${r.wins.filter((w) => !w.door).length}` : ''}`));
      ul.append(li);
    }
    box.append(ul);
    const rn = (q) => (q.name ? q.label : `${marks.get(q.id)}の部屋`); // 名前のない部屋は図と同じ記号
    const ds = R.allDoors.filter((q) => q.k === k);
    if (ds.length) {
      const ul2 = el('ul', 'att-list level-list rm-list');
      for (const d of ds) {
        const li = el('li'), A = R.rooms[d.r1], B = R.rooms[d.r2];
        const ts = el('select'); ts.setAttribute('aria-label', 'ドアの種類'); for (const [v, n] of Object.entries(DOOR_T)) { const o = el('option', null, n); o.value = v; ts.append(o); } ts.value = d.t;
        ts.addEventListener('change', () => setDoor(b, R, d, { t: ts.value }));
        const ss = el('select'); ss.setAttribute('aria-label', 'ドアの開け閉め'); for (const [v, n] of Object.entries(DOOR_ST)) { const o = el('option', null, v === 'auto' && d.t !== 'none' && A && B && A !== B ? `自動（${doorAutoText(d, R.rooms, whole)}）` : n); o.value = v; ss.append(o); } ss.value = d.st;
        ss.addEventListener('change', () => setDoor(b, R, d, { st: ss.value })); ss.hidden = d.t === 'open' || d.t === 'none';
        if (isNewDoor(b, R, d)) { li.classList.add('door-new'); li.append(el('b', 'door-badge', '追加')); }
        const dl = el('span', null, `${d.n}．${A && B && A !== B ? `${rn(A)}⇔${rn(B)}` : d.t === 'none' ? '（同じ部屋）' : '（外とのすき間）'}・幅${d.w.toFixed(2)}m${d.man ? '（手で描いたドア）' : ''} `); dl.style.cursor = 'pointer'; dl.title = '平面図でこのドアを選ぶ'; dl.addEventListener('click', () => { openPlanEd(b, k); PE.sel = { d: d.m.slice() }; renderRoomBox(b); }); li.append(dl, ts, ss);
        if (d.over?.length) li.append(el('span', 'door-over', `${d.over.join('・')}番のドアと重なっています`));
        if (PE && PE.sel?.d && Math.hypot(PE.sel.d[0] - d.m[0], PE.sel.d[1] - d.m[1]) < 0.05) li.classList.add('rm-on');
        if (d.man) { const del = el('button', 'mini', '削除'); del.type = 'button'; del.addEventListener('click', () => deleteDoorLine(b, R, d)); li.append(del); }
        ul2.append(li);
      }
      const dd = el('details', 'sub door-list'); dd.open = doorListOpen; dd.addEventListener('toggle', () => { doorListOpen = dd.open; }); dd.append(el('summary', null, `室内ドアの一覧（${ds.length}か所）`), el('p', 'hint', '種類・開け閉め・位置・幅は、平面図でドアの番号を押しても直せます。'), ul2); box.append(dd);
    }
    if (!R.rooms.some((r) => r.name === '階段' || r.stair) && R.floors.length > 1) box.append(el('p', 'hint', '「階段」の部屋がないため、上下の階は床・天井を伝わる熱だけでつながっています。階段の部屋に「階段」を選ぶと、階段を通る空気の行き来も計算します。'));
    showACs(b, R);
    if (PE) { PE.k = k; drawPlanEd(); }
  }

  // ---------- 平面図を大きく出して直す（右側の地図・3Dの上に重ねる。当社用） ----------
  // PE：{ bid, k, s（1mのpx）, ox, oy, tool: 'sel'|'wall'|'door', sel: { r: [x,y] }・{ d: [x,y] }・{ w: 間仕切りの保存の番号 }, p1（線の1点目）, prev（動かしている途中のドア）, root }
  // turn：画面での向き（右回りに90°を何回回したか 0〜3）。peTurn に覚えていない建物は、北がいちばん上に近い向きにする
  let PE = null; const peTurn = new Map();
  /** 部屋の切り分けの座標 → 画面の向きに回した座標（y が上）。n：右回りの回数（元へ戻すときは 4−n） */
  const peSpin = ([x, y], n = PE.turn || 0) => (n === 1 ? [y, -x] : n === 2 ? [-x, -y] : n === 3 ? [-y, x] : [x, y]);
  const peNorthUp = (R) => { const n = R.toR(0, 1); let q = 0; for (let i = 1; i < 4; i++) if (peSpin(n, i)[1] > peSpin(n, q)[1] + 1e-6) q = i; return q; };
  /** 図を回した向きでの北の印（northMark に渡す） */
  const northR = (R, n = peNorthUp(R)) => ({ toR: (x, y) => peSpin(R.toR(x, y), n) });
  function closePlanEd() { if (!PE) return; PE.root.remove(); PE.ro?.disconnect(); PE = null; }
  function openPlanEd(b, k, tool = 'sel') {
    if (PE?.bid === b.id && PE.k === k) { PE.tool = tool; PE.sel = PE.p1 = PE.hov = PE.prev = null; drawPlanEd(); return; }
    closePlanEd(); const root = el('div', 'pe'); root.id = 'planEd';
    PE = { bid: b.id, k, tool, sel: null, p1: null, prev: null, root, s: 0, ox: 0, oy: 0 };
    const bar = el('div', 'pe-bar'), cv = el('div', 'pe-cv'), card = el('div', 'pe-card'); PE.bar = bar; PE.cv = cv; PE.card = card;
    root.append(bar, cv, card); document.getElementById('mapWrap').append(root); C.openSheet(false);
    peEvents(cv); PE.ro = new ResizeObserver(() => { if (PE) { PE.s = 0; drawPlanEd(); } }); PE.ro.observe(cv); drawPlanEd();
  }
  const peCtx = () => { const b = PE && S.byId.get(PE.bid); let R = null; try { R = b ? roomsOf(b) : null; } catch (e) { console.warn(e); } return R?.floors.some((f) => f.k === PE.k) ? { b, R, F: R.floors.find((f) => f.k === PE.k) } : null; };
  /** その階の壁の線（間仕切り。部屋の切り分けの座標） */
  const peWalls = ({ b, R }) => partsXY(b, PE.k).map((v) => { const o = [R.toR(...v[0]), R.toR(...v[1])]; o.i = v.i; return o; });
  const peWall = (c) => (PE.sel?.w != null ? peWalls(c).find((v) => v.i === PE.sel.w) : null);
  const peDoor = ({ R }) => (PE.sel?.d ? R.allDoors.filter((d) => d.k === PE.k).find((d) => Math.hypot(d.m[0] - PE.sel.d[0], d.m[1] - PE.sel.d[1]) < 0.05) : null);
  function peFit(F, more = []) { // more：外周の外に出ているもの（袖壁）の点
    const W = PE.cv.clientWidth, H = PE.cv.clientHeight, V = F.xy.concat(more).map((p) => peSpin(p)), xs = V.map((p) => p[0]), ys = V.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    PE.s = Math.max(10, Math.min((W - 60) / (x1 - x0), (H - 245) / (y1 - y0))); PE.ox = W / 2 - ((x0 + x1) / 2) * PE.s; PE.oy = 40 + ((y1 - y0) * PE.s) / 2 + ((y0 + y1) / 2) * PE.s; // 下は、名前・種類を選ぶ枠のために空ける
  }
  // ---- 平面図の画面：窓・玄関ドア（外壁の上）。保存の形は「4 窓」と同じ（壁の番号 edge・壁の上の位置 pos・向き az） ----
  const isPeWin = (b, w) => flIdxOf(b, w.h) === PE.k;
  /** その階の窓：{ w, g, c（中心）, a・e（両端）, L（幅）}。座標は部屋の切り分けのもの。動かしている途中の窓（PE.mw）は動かした位置で返す */
  function peWins({ b, R }) {
    const out = [];
    for (const w0 of S.windows[b.id] || []) {
      if (!isPeWin(b, w0)) continue; const w = PE.mw?.id === w0.id ? { ...w0, ...PE.mw.p } : w0, g = windowGeom(b, w); if (!g) continue;
      const k = (g.normalAz * Math.PI) / 180, nx = Math.sin(k), ny = Math.cos(k), off = g.gar ? 0 : 0.3, x = g.x - nx * off, y = g.y - ny * off, L = winDims(w).w, f = (t) => R.toR(x + ny * t, y - nx * t);
      out.push({ w: w0, now: w, g, c: f(0), a: f(-L / 2), e: f(L / 2), L });
    }
    return out;
  }
  const peWin = (c) => (PE.sel?.v ? peWins(c).find((q) => q.w.id === PE.sel.v) : null);
  /** 点（部屋の切り分けの座標）にいちばん近い外壁：{ ring, i（辺の番号）, len, t（辺の始点からの距離 m）, d（離れ m）, sg } */
  function peOuter({ b, R }, x, y, h) {
    const ring = ringAt(b, h), [px, py] = R.fromR(x, y); let ar = 0, best = null;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; ar += p[0] * q[1] - q[0] * p[1]; const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey); if (len < 0.5) return; const t = Math.max(0, Math.min(len, ((px - p[0]) * ex + (py - p[1]) * ey) / len)), d = Math.hypot(p[0] + (ex * t) / len - px, p[1] + (ey * t) / len - py); if (!best || d < best.d) best = { ring, i, len, t, d, p, ux: ex / len, uy: ey / len }; });
    if (best) best.sg = ar > 0 ? 1 : -1; return best;
  }
  /** 窓の真ん中を方眼（45.5cmの半分）に合わせ、壁の端からはみ出さない所にする */
  function peWinT({ R, F }, o, t, w) {
    const p = R.toR(...o.p), u = R.toR(o.ux, o.uy), h = Math.abs(u[0]) >= Math.abs(u[1]) ? 0 : 1, v = p[h] + u[h] * t, st = PEG / 2, g = F.xy[0][h] + Math.round((v - F.xy[0][h]) / st) * st;
    if (Math.abs(g - v) < Math.min(0.1, 9 / PE.s)) t = (g - p[h]) / u[h];
    const lo = w / 2 + 0.03; return lo * 2 > o.len ? o.len / 2 : Math.max(lo, Math.min(o.len - lo, t));
  }
  const peWinPatch = (o, t) => { const pos = o.sg > 0 ? t / o.len : 1 - t / o.len, pw = placeWindow(o.ring, 0, pos, o.i); return { edge: o.i, pos: Math.round(pos * 10000) / 100, az: Math.round((pw?.normalAz ?? 0) * 10) / 10 }; };
  /** 窓・エアコンを変えたあとの保存と描き直し */
  function peWinSaved(b) { saveWin(); renderWindows(); C.scheduleDraw(); peRedraw(b); }
  function peRedraw(b) { if (S.selected?.id === b.id && !$('roomBox').hidden) renderRoomBox(b); else drawPlanEd(); }
  function peWinSet(b, w, p) {
    if (Number.isFinite(p.az)) { const d0 = dirName(windowGeom(b, w)?.normalAz ?? w.az), d1 = dirName(p.az); if (d0 !== d1 && w.name?.startsWith(`${d0}の`)) p = { ...p, name: `${d1}${w.name.slice(d0.length)}`.slice(0, 20) }; } // 自動の名前（南の掃き出し窓1など）は、移した壁の向きに
    Object.assign(w, p); if ('edge' in p) delete w.gar; peWinSaved(b); }
  function peAddWin(c, x, y) {
    const { b } = c, t = PE.wt in WIN_TYPES ? PE.wt : 'haki', T = WIN_TYPES[t], h = Math.round((flAt(b, PE.k) + topDefault(t) - T.h / 2) * 1000) / 1000, o = peOuter(c, x, y, h);
    if (!o || o.d > Math.max(0.5, Math.min(1, 30 / PE.s))) { toast('外壁（黒い太線）の近くを押してください'); return; }
    if (o.len < 0.4) { toast(`この壁は短くて${T.door ? '玄関ドア' : '窓'}を付けられません`); return; }
    const list = S.windows[b.id] || (S.windows[b.id] = []), p = peWinPatch(o, peWinT(c, o, o.t, T.w)), nw = { id: uid('w'), name: `${dirName(p.az)}の${T.name}${list.length + 1}`, t, h, ...p, ww: T.w, wh: T.h, flv: 2 };
    // 階ごとの建物に最初の窓を付けるとき：今の床の高さを覚える（「4 窓」で追加するときと同じ）
    if (b.levelParts?.length && !Object.values(WS.all().scopes || {}).some((sc) => sc?.[b.id]?.length)) { (FLS.last ||= {})[b.id] = lvOf(b).slice(); save(FLV_KEY, FLS); }
    list.push(nw); PE.sel = { v: nw.id }; peWinSaved(b); toast(`${PE.k + 1}階に${T.name}を足しました（${dirName(p.az)}の壁）`);
  }
  /** 選んだ窓の欄 */
  function peWinCard(c, q, kd, btn) {
    const { b } = c, w = q.w, d = winRaw(w), top = Math.round(winTopOf(b, w) * 100) / 100, num = (v, lo, hi, f, tl) => { const i = el('input'); i.type = 'number'; i.min = String(lo); i.max = String(hi); i.step = '0.01'; i.value = String(v); i.addEventListener('change', () => { const n = Number(i.value); if (i.value === '' || !(n >= lo && n <= hi)) { i.value = String(v); toast(`${lo}〜${hi}mで入力してください`); return; } f(n); }); const l = el('label', 'inline'); l.append(el('span', null, tl), i, el('span', null, 'm')); return l; };
    const hOf = (tp, wh) => Math.round((flAt(b, PE.k) + tp - wh / 2) * 1000) / 1000;
    kd.append(el('b', null, `${w.name}（${dirName(q.g.normalAz)}の壁・幅${q.L.toFixed(2)}m）`));
    const near = peWins(c).filter((z) => z.w.id !== w.id && z.g.edge === q.g.edge && !z.g.gar === !q.g.gar && Math.hypot(z.c[0] - q.c[0], z.c[1] - q.c[1]) < (z.L + q.L) / 2 - 0.02); if (near.length) kd.append(el('span', 'door-over', `${near.map((z) => z.w.name).join('・')}と重なっています`));
    const r1 = el('div', 'rm-pick-btns'), ts = el('select'); ts.setAttribute('aria-label', isDoor(w) ? '玄関ドアの種類' : '窓の種類'); for (const [k, v] of Object.entries(WIN_TYPES)) { const o = el('option', null, v.name); o.value = k; ts.append(o); } ts.value = winType(w);
    ts.addEventListener('change', () => { const T = WIN_TYPES[ts.value]; peWinSet(b, w, { t: ts.value, ww: T.w, wh: T.h, h: hOf(topDefault(ts.value), T.h) }); });
    r1.append(ts, num(d.w, 0.2, 10, (n) => peWinSet(b, w, { ww: n }), '幅'), num(d.h, 0.2, 10, (n) => peWinSet(b, w, { wh: n, h: hOf(top, n) }), '高さ'), num(top, 0.3, 6, (n) => peWinSet(b, w, { h: hOf(n, d.h) }), '窓上 床から'));
    const r2 = el('div', 'rm-pick-btns'); r2.append(btn(isDoor(w) ? 'この玄関ドアを削除' : 'この窓を削除', () => { S.windows[b.id] = (S.windows[b.id] || []).filter((z) => z.id !== w.id); PE.sel = null; peWinSaved(b); toast(`${w.name}を消しました（「1つ戻す」で戻せます）`); }, false, 'pe-del'), btn('ガラスなど（4 窓）', () => { closePlanEd(); openWindow(w.id); }),
      el('span', 'heat-sub', q.g.gar ? 'ポーチ・ガレージの壁の窓です。位置は「4 窓」で直します' : '窓を引っぱると壁に沿って動きます（ほかの外壁へも移せます）。白い丸は幅'));
    kd.append(r1); if (!isDoor(w)) { const r3 = el('div', 'pe-acc'); r3.append(...accWinRows(q, () => peWinSaved(b))); kd.append(r3); }
    kd.append(r2); if (q.g.fit) kd.append(el('div', 'heat-sub', String(q.g.fit)));
  }
  // ---- 平面図の画面：袖壁（外壁から直角に出る厚さ15cmの壁）。保存はバルコニー・庇と同じ所（S.attach、kind: 'wing'） ----
  /** その階の袖壁：{ a（保存の中身）, now（動かしている途中の値）, xy（四角の4つの角）, b0・b1（根元と先の真ん中） }。座標は部屋の切り分けのもの */
  function peWings({ b, R }) {
    const out = [];
    for (const a of S.attach?.[b.id] || []) {
      if (a.kind !== 'wing' || attFloor(a, b) - 1 !== PE.k) continue; const now = PE.mg?.id === a.id ? { ...a, ...PE.mg.p } : a;
      const pc = attachPieces(ringAt(b, now.z), attachEdge(b, now), (now.pos ?? 50) / 100, now.w, now.d, 'wing', now.z, 0, { h: now.h })[0]; if (!pc) continue;
      const xy = pc.xy.map((p) => R.toR(...p)), mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; out.push({ a, now, xy, b0: mid(xy[0], xy[1]), b1: mid(xy[2], xy[3]) });
    }
    return out;
  }
  const peWing = (c) => (PE.sel?.g ? peWings(c).find((q) => q.a.id === PE.sel.g) : null);
  /** 押した所にいちばん近い外壁に付ける位置。壁の端の近くは端にそろえ、ほかは方眼に合わせる */
  function peWingAt(c, x, y, z, w = 0.15) {
    const o = peOuter(c, x, y, z); if (!o) return null; const lo = w / 2, hi = o.len - w / 2, tol = Math.min(0.25, 14 / PE.s); let t = Math.max(lo, Math.min(hi, o.t));
    if (t - lo < tol) t = lo; else if (hi - t < tol) t = hi; else t = Math.max(lo, Math.min(hi, peWinT(c, o, t, w)));
    return { o, p: peWinPatch(o, t) };
  }
  function peWingSaved(b) { if (!S.attach[b.id]?.length) delete S.attach[b.id]; saveAtt(); C.applyHeights(); C.refreshAll(); const nb = S.byId.get(b.id); if (nb) peRedraw(nb); }
  function peAddWing(c, x, y) {
    const { b } = c, z = PE.k ? Math.round(flAt(b, PE.k) * 1000) / 1000 : 0, q = peWingAt(c, x, y, z);
    if (!q || q.o.d > Math.max(0.6, Math.min(1.2, 30 / PE.s))) { toast('外壁（黒い太線）の近くを押してください'); return; }
    const a = { id: uid('at'), kind: 'wing', ...q.p, w: 0.15, d: 0.6, z, h: PE.k ? 2.4 : 2.7, zfix: 1 };
    (S.attach[b.id] ||= []).push(a); PE.sel = { g: a.id }; PE.s = 0; peWingSaved(b); toast(`${PE.k + 1}階に袖壁を足しました（${dirName(a.az)}の壁・出幅0.6m）`);
  }
  function peWingCard(c, q, kd, btn) {
    const { b } = c, a = q.a, set = (p) => { Object.assign(a, p); peWingSaved(b); }, zLo = PE.k ? Math.round((flAt(b, PE.k) - 0.25) * 100) / 100 : 0, zHi = Math.round((flAt(b, PE.k + 1) - 0.4) * 100) / 100;
    const num = (v, lo, hi, f, tl) => { const i = el('input'); i.type = 'number'; i.min = String(lo); i.max = String(hi); i.step = '0.01'; i.value = String(Math.round(v * 100) / 100); i.addEventListener('change', () => { const n = Number(i.value); if (i.value === '' || !(n >= lo && n <= hi)) { i.value = String(v); toast(`${lo}〜${hi}mで入力してください`); return; } f(n); }); const l = el('label', 'inline'); l.append(el('span', null, tl), i, el('span', null, 'm')); return l; };
    const r1 = el('div', 'rm-pick-btns'), r2 = el('div', 'rm-pick-btns');
    r1.append(num(a.d, 0.1, 5, (n) => set({ d: n }), '出幅'), num(a.h, 0.3, 10, (n) => set({ h: n }), '高さ（下端から）'), num(a.z, zLo, zHi, (n) => set({ z: n }), '下端 地面から'));
    r2.append(btn('この袖壁を削除', () => { S.attach[b.id] = (S.attach[b.id] || []).filter((x) => x.id !== a.id); PE.sel = null; peWingSaved(b); toast('袖壁を消しました（「1つ戻す」で戻せます）'); }, false, 'pe-del'), el('span', 'heat-sub', '引っぱると壁に沿って動きます（ほかの外壁へも移せます）。白い丸は出幅'));
    kd.append(el('b', null, `袖壁（${dirName(a.az)}の壁・上端は地面から${(a.z + a.h).toFixed(2)}m）`), r1, r2);
  }
  // ---- 平面図の画面：エアコン（設定は「部屋ごとの室温」と同じもの） ----
  function peAcs({ b, R }) { const cfg = loadCfg(b), rc = rmCfg(cfg); return { cfg, rc, us: acUnits(R, rc).map((u) => ({ u, p: acPlace(R, u, (rc.mode === 'whole' ? rc.wpos?.[u.r.key] : rc.ac[u.r.key]) || {}) })).filter((q) => q.p && q.p.k === PE.k) }; }
  function peAcSaved(b, R) { if (rmView) rmView.mode = 'op'; renderWindows(); showACs(b, R); peRedraw(b); }
  function peAcCard(c, q, A, kd, btn) {
    const { b, R } = c, { u } = q, { cfg, rc } = A, r1 = el('div', 'rm-pick-btns'), sz = el('select'); sz.setAttribute('aria-label', 'エアコンの能力');
    for (const z of AC_SIZES) { const o = el('option', null, `${z[0]}畳用（冷房${z[1]}・暖房${z[2]}kW）`); o.value = String(z[1]); sz.append(o); } sz.value = String(u.s[1]);
    sz.addEventListener('change', () => { const v = Number(sz.value); if (rc.mode === 'whole') rc.wkw[u.r.key] = v; else rc.ac[u.r.key] = { ...(rc.ac[u.r.key] || {}), on: true, kw: v }; saveLoadCfg(b, cfg); peAcSaved(b, R); });
    kd.append(el('b', null, `${u.r.label}のエアコン`)); r1.append(sz, btn('このエアコンを外す', () => { acOff(b, cfg, R, u.r); PE.sel = null; peAcSaved(b, R); }, false, 'pe-del'));
    kd.append(r1, el('span', 'heat-sub', '引っぱると、近くの壁へ動きます（エアコンのない部屋へも移せます）。運転する時間は「7 電気代・修繕」の「部屋ごとの室温」で変えられます'));
  }
  function peZoom(f, cx = PE.cv.clientWidth / 2, cy = PE.cv.clientHeight / 2) { const s = Math.max(10, Math.min(600, PE.s * f)), g = s / PE.s; PE.ox = cx - (cx - PE.ox) * g; PE.oy = cy - (cy - PE.oy) * g; PE.s = s; drawPlanEd(true); }
  function drawPlanEd(svgOnly) {
    if (!PE) return; const c = peCtx(); if (!c) { closePlanEd(); return; }
    const { b, R, F } = c, turn = peTurn.get(b.id) ?? peNorthUp(R); if (turn !== PE.turn) { PE.turn = turn; PE.s = 0; } if (!PE.s) peFit(F, peWings(c).flatMap((q) => q.xy));
    const W = PE.cv.clientWidth, H = PE.cv.clientHeight, at = (p) => { const v = peSpin(p); return [PE.ox + v[0] * PE.s, PE.oy - v[1] * PE.s]; }, X = (p) => at(p)[0].toFixed(1), Y = (p, dy = 0) => (at(p)[1] + dy).toFixed(1), P = (p) => `${X(p)},${Y(p)}`; // at：画面の位置
    const rs = R.rooms.filter((q) => q.k === PE.k), mk = (r) => { const i = rs.indexOf(r); return i < 26 ? String.fromCharCode(65 + i) : String(i + 1); }, nm = (r) => (r.name ? r.label : `${mk(r)}の部屋`);
    const selR = PE.sel?.r ? roomAtPoint(R, PE.k, ...PE.sel.r) : -1, selD = peDoor(c), selW = peWall(c), selV = peWin(c), selG = peWing(c), AC = peAcs(c), selC = PE.sel?.c ? AC.us.find((q) => q.u.r.key === PE.sel.c) : null, line = (p, q, a) => `<line x1="${X(p)}" y1="${Y(p)}" x2="${X(q)}" y2="${Y(q)}" ${a}/>`;
    let h = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" role="img" aria-label="${PE.k + 1}階の平面図"><polygon points="${F.xy.map(P).join(' ')}" fill="#e4dfd3"/>`; // 下地のグレーは、吹き抜けなど部屋でない所だけに見える
    for (const r of rs) h += `<polygon data-r="${r.id}" points="${r.outline.map(P).join(' ')}" fill="${r.id === selR ? '#d6e8fb' : r.dead ? '#d9d5cb' : r.name ? '#faf8f2' : '#fff0c9'}"/>`;
    if ((PE.tool !== 'sel' || PE.sel?.d || PE.sel?.v || PE.sel?.g || PE.sel?.w != null) && PE.s > 18) { // 45.5cmの方眼（間仕切り・ドアを描くとき、選んで直すとき）
      const [gx, gy] = F.xy[0], xs = F.xy.map((p) => p[0]), ys = F.xy.map((p) => p[1]), gm = PE.tool === 'out' ? PEG * 8 : 0, x0 = Math.min(...xs) - gm, x1 = Math.max(...xs) + gm, y0 = Math.min(...ys) - gm, y1 = Math.max(...ys) + gm; // 外形を直すときは、外へ広げる分の方眼も出す
      for (let i = Math.ceil((x0 - gx) / PEG); gx + i * PEG <= x1; i++) h += line([gx + i * PEG, y0], [gx + i * PEG, y1], `stroke="#9db4c9" stroke-width="${i % 2 ? 0.5 : 1}" pointer-events="none"`);
      for (let i = Math.ceil((y0 - gy) / PEG); gy + i * PEG <= y1; i++) h += line([x0, gy + i * PEG], [x1, gy + i * PEG], `stroke="#9db4c9" stroke-width="${i % 2 ? 0.5 : 1}" pointer-events="none"`);
    }
    for (const r of rs) if (r.dead) for (const [p, q] of deadCross(r)) h += line(p, q, 'stroke="#8a8475" stroke-width="1.5" pointer-events="none"'); // デッドスペースの×印
    for (const [p, q] of peWalls(c)) h += line(p, q, 'stroke="#c9c3b5" stroke-width="2" stroke-dasharray="4 4" pointer-events="none"'); // 「仕切らない」で消えた壁は点線だけ残る
    for (const [p, q] of openParts(b, PE.k, partsXY(b, PE.k))) h += line(R.toR(...p), R.toR(...q), 'stroke="#6b6558" stroke-width="7" stroke-linecap="square" pointer-events="none"');
    h += `<polygon points="${F.xy.map(P).join(' ')}" fill="none" stroke="#222" stroke-width="8" pointer-events="none"/>`;
    if (PE.tool === 'out') for (const f of R.floors) if (f.k !== PE.k) h += `<polygon points="${f.xy.map(P).join(' ')}" fill="none" stroke="#7a56c2" stroke-width="2" stroke-dasharray="7 5" pointer-events="none"/>`; // ほかの階の外形（合わせる目安）
    for (const q of AC.us) { // エアコン（壁ぎわの四角）
      const on = q === selC, mv = on && PE.mc, hz = (Math.abs(q.p.rny) > Math.abs(q.p.rnx)) !== (turn % 2 === 1), w2 = (hz ? 0.8 : 0.26) * PE.s, h2 = (hz ? 0.26 : 0.8) * PE.s, [cx, cy] = at(mv || [q.p.rx, q.p.ry]);
      h += `<g data-c="${q.u.r.id}" style="cursor:grab"><title>エアコン（${xmlEsc(q.u.r.label)}）</title><rect data-c="${q.u.r.id}" x="${(cx - w2 / 2 - 7).toFixed(1)}" y="${(cy - h2 / 2 - 7).toFixed(1)}" width="${(w2 + 14).toFixed(1)}" height="${(h2 + 14).toFixed(1)}" fill="transparent"/><rect data-c="${q.u.r.id}" x="${(cx - w2 / 2).toFixed(1)}" y="${(cy - h2 / 2).toFixed(1)}" width="${w2.toFixed(1)}" height="${h2.toFixed(1)}" rx="3" fill="${on ? '#8e24aa' : '#ffd9b8'}" stroke="${on ? '#fff' : '#c2570c'}" stroke-width="2"${mv ? ' opacity=".75"' : ''}/></g>`;
    }
    for (const q of peWings(c)) { const on = q.a.id === PE.sel?.g; h += `<polygon points="${q.xy.map(P).join(' ')}" fill="${on ? '#1e7bd6' : '#222'}" stroke="${on ? '#1e7bd6' : '#222'}" stroke-width="2" pointer-events="none"/>` + line(q.b0, q.b1, `data-g="${xmlEsc(q.a.id)}" stroke="transparent" stroke-width="26" stroke-linecap="round" style="cursor:pointer"`); } // 袖壁
    for (const v of peWalls(c)) if (v.i != null) h += line(v[0], v[1], `data-w="${v.i}" stroke="transparent" stroke-width="18" style="cursor:pointer"`); // 間仕切りを押して選ぶ
    for (const q of peWins(c)) { // 窓（水色）・玄関ドア（茶色）
      const on = q.w.id === PE.sel?.v; h += line(q.a, q.e, `stroke="#fff" stroke-width="${on ? 16 : 12}" pointer-events="none"`) + line(q.a, q.e, `stroke="${on ? '#1e7bd6' : isDoor(q.w) ? '#8a5a2b' : '#29b6f6'}" stroke-width="${on ? 11 : 8}" pointer-events="none"`) + line(q.a, q.e, `data-v="${xmlEsc(q.w.id)}" stroke="transparent" stroke-width="28" style="cursor:pointer"`);
    }
    if (PE.mv) { const { ch, d } = PE.mv, sh = (v) => [v[0] + ch.nx * d, v[1] + ch.ny * d]; for (const [p, q] of ch.lines) h += line(sh(p), sh(q), 'stroke="#1e7bd6" stroke-width="10" pointer-events="none"'); const m = sh(ch.lines[0].reduce((u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2])); h += `<text x="${X(m)}" y="${Y(m, -14)}" class="pe-len">${Math.abs(d).toFixed(2)}m 移動</text>`; }
    else if (selW) { const [p, q] = PE.prev || selW; for (const [a, e] of PE.one ? [] : peChain(c, selW).lines) h += line(a, e, 'stroke="#9cc4ec" stroke-width="12" pointer-events="none"'); h += line(p, q, 'stroke="#1e7bd6" stroke-width="10" pointer-events="none"'); }
    for (const r of rs) { if (r.dead) continue; const t = r.name ? r.label : mk(r), L0 = roomLab(R, PE.k, r); h += `<text x="${X([L0.x, L0.y])}" y="${Y([L0.x, L0.y])}" class="${r.name ? 'pe-rn' : 'pe-rm'}">${xmlEsc(t)}</text>`; if (r.area * PE.s * PE.s > 9000) h += `<text x="${X([L0.x, L0.y])}" y="${Y([L0.x, L0.y], 17)}" class="pe-ra">${r.area.toFixed(1)}㎡${r.void ? '' : `（${(r.area / TATAMI).toFixed(1)}畳）`}</text>`; for (const m of r.marks || []) h += `<text x="${X([m.x, m.y])}" y="${Y([m.x, m.y])}" class="pe-rn">${xmlEsc(m.name)}</text>`; }
    if (PE.sel?.at && R.rooms[selR]?.merged) h += `<circle cx="${X(PE.sel.at)}" cy="${Y(PE.sel.at)}" r="5" fill="#c8102e" stroke="#fff" stroke-width="2" pointer-events="none"/>`; // 押した所
    const ds = R.allDoors.filter((d) => d.k === PE.k), put = []; let nums = '';
    for (const d of ds) { // ドア：線（押しやすいように透明の太い線も）と番号。番号が重なるときは、壁の横へずらす
      const on = d === selD, col = on ? '#1e7bd6' : '#0a8f4a', a = on && PE.prev ? PE.prev[0] : d.a, e = on && PE.prev ? PE.prev[1] : d.b;
      h += line(a, e, `stroke="#fff" stroke-width="11" pointer-events="none"`) + line(a, e, `stroke="${col}" stroke-width="${on ? 7 : d.t === 'swing' || d.t === 'slide' ? 3 : 5}"${d.t === 'none' || d.t === 'open' ? ' stroke-dasharray="5 4"' : ''} pointer-events="none"`) + line(a, e, `data-d="${d.n}" stroke="transparent" stroke-width="24" style="cursor:pointer"`);
      { // 図面の記号：開き戸は扉と円弧、引き戸はずらした2枚の線
        const w = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, vx = (e[0] - a[0]) / w, vy = (e[1] - a[1]) / w, mx = -vy, my = vx, st = `stroke="${col}" stroke-width="2" fill="none" pointer-events="none"`;
        if (d.t === 'swing') { const half = w > 1.05, R1 = half ? w / 2 : w, leaf = (o, s2) => { const tip = [o[0] + mx * R1, o[1] + my * R1], end = [o[0] + vx * R1 * s2, o[1] + vy * R1 * s2]; return line(o, tip, st) + `<path d="M${P(tip)} A${(R1 * PE.s).toFixed(1)},${(R1 * PE.s).toFixed(1)} 0 0 ${s2 > 0 ? 1 : 0} ${P(end)}" ${st} stroke-dasharray="3 3"/>`; }; h += leaf(a, 1) + (half ? leaf(e, -1) : ''); } // 幅1.05mを超えるものは両開き
        else if (d.t === 'slide') { const o1 = 5 / PE.s, at = (t, s2) => [a[0] + vx * w * t + mx * o1 * s2, a[1] + vy * w * t + my * o1 * s2]; h += line(at(0, 1), at(0.55, 1), st) + line(at(0.45, -1), at(1, -1), st); }
      }
      const L = d.w || 1, [dx, dy] = peSpin([d.b[0] - d.a[0], d.b[1] - d.a[1]]), nx = -dy / L, ny = -dx / L; let [cx, cy] = at([(a[0] + e[0]) / 2, (a[1] + e[1]) / 2]);
      for (let i = 0; i < 8 && put.some((q) => Math.hypot(q[0] - cx, q[1] - cy) < 23); i++) { cx += nx * 24; cy += ny * 24; }
      put.push([cx, cy]);
      nums += `<g data-d="${d.n}" data-n="1" style="cursor:pointer"><circle data-d="${d.n}" data-n="1" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" fill="${col}" stroke="#fff" stroke-width="2"/><text data-d="${d.n}" data-n="1" x="${cx.toFixed(1)}" y="${(cy + 4.5).toFixed(1)}" class="pe-dn" fill="#fff">${d.n}</text>${doorMark(d) ? doorMarkSvg(doorMark(d), cx + 12, cy - 11, 22, `data-d="${d.n}" data-n="1"`) : ''}${d.fan ? `<text data-d="${d.n}" data-n="1" x="${cx.toFixed(1)}" y="${(cy + 24).toFixed(1)}" class="pe-fan">ファン</text>` : ''}</g>`;
    }
    h += nums; // 番号は線より上に
    if (selV && !selV.g.gar && !PE.p1) { // 窓の両端のつまみと幅
      [selV.a, selV.e].forEach((p, i) => { h += `<circle data-h="${i}" cx="${X(p)}" cy="${Y(p)}" r="9" fill="#fff" stroke="#1e7bd6" stroke-width="3" style="cursor:grab"/>`; });
      if (PE.mw) h += `<text x="${X(selV.c)}" y="${Y(selV.c, -18)}" class="pe-len">幅${selV.L.toFixed(2)}m</text>`;
    }
    if (selG && !PE.p1) { const u = Math.hypot(selG.b1[0] - selG.b0[0], selG.b1[1] - selG.b0[1]) || 1, hp = [0, 1].map((i) => selG.b1[i] + ((selG.b1[i] - selG.b0[i]) / u) * (16 / PE.s)); // つまみは、袖壁に重ならないように先の少し外へ
      h += `<circle data-h="0" cx="${X(hp)}" cy="${Y(hp)}" r="9" fill="#fff" stroke="#1e7bd6" stroke-width="3" style="cursor:grab"/>${PE.mg ? `<text x="${X(selG.b1)}" y="${Y(selG.b1, -18)}" class="pe-len">出幅${selG.now.d.toFixed(2)}m</text>` : ''}`; } // 袖壁の先のつまみ
    if ((selD?.man || selW) && !PE.mv && !PE.p1 && PE.tool !== 'wall') (PE.prev || (selW ? [selW[0], selW[1]] : [selD.a, selD.b])).forEach((p, i) => { h += `<circle data-h="${i}" cx="${X(p)}" cy="${Y(p)}" r="9" fill="#fff" stroke="#1e7bd6" stroke-width="3" style="cursor:grab"/>`; }); // 両端のつまみ
    if (PE.p1) { h += `<circle cx="${X(PE.p1.p)}" cy="${Y(PE.p1.p)}" r="7" fill="#c8102e" stroke="#fff" stroke-width="2" pointer-events="none"/>`; if (PE.hov) h += line(PE.p1.p, PE.hov, 'stroke="#c8102e" stroke-width="6" pointer-events="none"') + `<text x="${X(PE.hov)}" y="${Y(PE.hov, -14)}" class="pe-len">${Math.hypot(PE.hov[0] - PE.p1.p[0], PE.hov[1] - PE.p1.p[1]).toFixed(2)}m</text>`; }
    if (PE.tool === 'out') h += peOutSvg(c, at); // 外形の辺・角のつまみ（ほかのものより上に）
    { const ax = 40, ay = H - 52; h += `<g pointer-events="none"><circle cx="${ax}" cy="${ay}" r="29" fill="#fff" opacity=".92"/>${northMark(northR(R, turn), ax, ay, 1.5)}</g>`; }
    PE.cv.innerHTML = h + '</svg>';
    if (svgOnly) return;
    // 上の帯：階・道具・拡大
    const btn = (t, f, on, cls = '') => { const x = el('button', `mini ${cls}${on ? ' on' : ''}`, t); x.type = 'button'; x.addEventListener('click', f); return x; };
    PE.bar.replaceChildren(...R.floors.map((f) => btn(`${f.k + 1}階`, () => { const ps = $('partFloor'); ps.value = String(f.k); PE.k = f.k; PE.sel = PE.p1 = PE.prev = PE.os = null; PE.s = 0; renderParts(b); }, f.k === PE.k)), el('i', 'pe-sp'),
      btn('選ぶ・直す', () => { PE.tool = 'sel'; PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'sel'), btn('外形を直す', () => { PE.tool = 'out'; PE.sel = PE.p1 = PE.hov = PE.os = PE.mo = null; drawPlanEd(); }, PE.tool === 'out'), btn('＋間仕切りを描く', () => { PE.tool = 'wall'; PE.sel = PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'wall'), btn('＋ドア・開口を足す', () => { PE.tool = 'door'; PE.sel = PE.p1 = PE.hov = null; newDoors = null; drawPlanEd(); }, PE.tool === 'door'), btn('＋窓を足す', () => { PE.tool = 'win'; if (WIN_TYPES[PE.wt]?.door) PE.wt = 'haki'; PE.sel = PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'win' && !WIN_TYPES[PE.wt]?.door), btn('＋玄関ドアを足す', () => { PE.tool = 'win'; if (!WIN_TYPES[PE.wt]?.door) PE.wt = 'door'; PE.sel = PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'win' && !!WIN_TYPES[PE.wt]?.door), btn('＋袖壁を足す', () => { PE.tool = 'wing'; PE.sel = PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'wing'), btn('＋エアコンを足す', () => { PE.tool = 'ac'; PE.sel = PE.p1 = PE.hov = null; drawPlanEd(); }, PE.tool === 'ac'), el('i', 'pe-sp'),
      btn('−', () => peZoom(1 / 1.4)), btn('＋', () => peZoom(1.4)), btn('全体', () => { PE.s = 0; drawPlanEd(true); }), btn('↻ 90°回す', () => { peTurn.set(b.id, (PE.turn + 1) % 4); PE.hov = null; drawPlanEd(true); }), btn('北を上', () => { peTurn.delete(b.id); PE.hov = null; PE.s = 0; drawPlanEd(true); }), btn('× 閉じる', closePlanEd, false, 'pe-x'));
    // 下の枠：選んだ部屋・ドア
    const kd = PE.card; kd.replaceChildren(); const row = el('div', 'rm-pick-btns'), room = R.rooms[selR], left = rs.filter((q) => !q.name);
    if (PE.tool === 'wall') { kd.append(el('b', null, PE.p1 ? '間仕切りのもう一方の端を押してください' : '間仕切りの端を押してください'), el('span', 'heat-sub', ' 縦・横にそろい、壁と45.5cmの方眼に合います（Shiftで斜め）。続けて描けます。ドアは「＋ドア・開口を足す」に切り替えて、そのまま入れられます')); if (PE.p1) { const r0 = el('div', 'rm-pick-btns'); r0.append(btn('1点目を取り消す', () => { PE.p1 = PE.hov = null; drawPlanEd(); })); kd.append(r0); } }
    else if (PE.tool === 'win') {
      const dr = !!WIN_TYPES[PE.wt]?.door, ts = el('select'); ts.setAttribute('aria-label', dr ? '足す玄関ドアの種類' : '足す窓の種類'); for (const [k, v] of Object.entries(WIN_TYPES)) { if (!!v.door !== dr) continue; // 窓と玄関ドアは、上のボタンで分ける
        const o = el('option', null, `${v.name}（幅${v.w}×高さ${v.h}m）`); o.value = k; ts.append(o); } ts.value = PE.wt in WIN_TYPES ? PE.wt : 'haki'; PE.wt = ts.value; ts.addEventListener('change', () => { PE.wt = ts.value; });
      kd.append(el('b', null, dr ? '玄関ドアを付ける外壁を押してください' : '種類を選んで、窓を付ける外壁を押してください'), el('span', 'heat-sub', ' 続けて足せます')); row.append(ts, ...(selV ? [btn(`足した「${selV.w.name}」の大きさ・高さを直す`, () => { PE.tool = 'sel'; drawPlanEd(); })] : [])); kd.append(row);
    } else if (PE.tool === 'ac') {
      kd.append(el('b', null, 'エアコンを付ける壁の近くを、部屋の中で押してください'), el('span', 'heat-sub', ' 1部屋に1台です。エアコンのある部屋を押すと、その壁へ動きます')); row.append(el('span', 'heat-sub', '置き方'));
      for (const [v, t] of [['room', '部屋ごとに1台ずつ'], ['whole', '家全体（少ない台数で）']]) row.append(btn(t, () => { if (AC.rc.mode === v) return; AC.rc.mode = v; saveLoadCfg(b, AC.cfg); PE.sel = null; peAcSaved(b, R); }, AC.rc.mode === v)); kd.append(row);
      if (!partsOf(b).length) kd.append(el('div', 'heat-sub', '間仕切りがない建物では、エアコンは3Dの表示だけです（部屋ごとの室温は計算しません）'));
      if (selC) row.append(btn(`${selC.u.r.label}のエアコンの大きさを直す`, () => { PE.tool = 'sel'; drawPlanEd(); }));
    } else if (PE.tool === 'wing') {
      kd.append(el('b', null, '袖壁を付ける外壁を押してください'), el('span', 'heat-sub', ' 押した所から外へ直角に出ます（厚さ15cm・出幅0.6m）。続けて足せます')); if (selG) { row.append(btn('足した袖壁の出幅・高さを直す', () => { PE.tool = 'sel'; drawPlanEd(); })); kd.append(row); }
    } else if (PE.tool === 'out') peOutCard(c, kd, btn);
    else if (selV) peWinCard(c, selV, kd, btn);
    else if (selG) peWingCard(c, selG, kd, btn);
    else if (selC) peAcCard(c, selC, AC, kd, btn);
    else if (selW) {
      const L = Math.hypot(selW[1][0] - selW[0][0], selW[1][1] - selW[0][1]);
      kd.append(el('b', null, `間仕切り・長さ${L.toFixed(2)}m`)); row.append(btn('この間仕切りを削除', () => peDelWall(c, selW), false, 'pe-del'), el('span', 'heat-sub', '線を引っぱると横へずらせます（ドアも一緒に動きます）。白い丸は長さ')); kd.append(row);
      const r4 = el('div', 'rm-pick-btns'); r4.append(el('span', 'heat-sub', 'ずらす範囲'), btn('つながった壁ごと', () => { PE.one = false; drawPlanEd(); }, !PE.one), btn('この1本だけ', () => { PE.one = true; drawPlanEd(); }, !!PE.one)); kd.append(r4);
    } else if (PE.tool === 'door' && (PE.p1 || !selD)) kd.append(el('b', null, PE.p1 ? 'ドアのもう一方の端を押してください' : 'ドア・開口の端を、壁の上か角で押してください'), el('span', 'heat-sub', ` 幅${MDOOR_MIN}〜${MDOOR_MAX}m。間仕切りがない所でも、壁の端や角どうしをつなげます。続けて足せます。終わったら「選ぶ・直す」`));
    else if (selD) {
      const A = R.rooms[selD.r1], B = R.rooms[selD.r2];
      if (PE.tool === 'door') kd.append(el('div', 'heat-sub', '足したドアの種類を選んでください。続けて次のドアの端を押すと、もう1つ足せます'));
      kd.append(el('b', null, `ドア${selD.n}：${A && B && A !== B ? `${nm(A)}⇔${nm(B)}` : selD.t === 'none' ? '同じ部屋の中' : '外とのすき間'}・幅${selD.w.toFixed(2)}m`));
      if (selD.over?.length) kd.append(el('span', 'door-over', `${selD.over.join('・')}番のドアと重なっています`));
      for (const [v, n] of Object.entries(DOOR_T)) row.append(btn(n, () => setDoor(b, R, selD, { t: v }), selD.t === v));
      kd.append(row);
      if (selD.t !== 'open' && selD.t !== 'none') { const r2 = el('div', 'rm-pick-btns'); for (const [v, n] of Object.entries(DOOR_ST)) r2.append(btn(n, () => setDoor(b, R, selD, { st: v }), selD.st === v)); kd.append(r2); }
      if (selD.t !== 'none' && A && B && A !== B) kd.append(fanCard(b, R, selD, btn));
      if (selD.man) { const r3 = el('div', 'rm-pick-btns'); r3.append(btn('このドアを削除', () => { PE.sel = null; const n0 = rs.length; deleteDoorLine(b, R, selD); renderParts(b); const c2 = peCtx(); if (c2 && c2.R.rooms.filter((q) => q.k === PE.k).length < n0) toast('ドアを消しました。壁の切れ目が残り、両側が1つの部屋になっています（左上の「1つ戻す」で戻せます）'); }, false, 'pe-del'), el('span', 'heat-sub', '白い丸を引っぱると、位置と幅を直せます')); kd.append(r3); }
      else kd.append(el('div', 'heat-sub', '間仕切りの切れ目から読み取ったドアです（位置は間仕切りの線で決まります）'));
    } else if (room?.dead) {
      const dv = (b.userItem.deads || []).find((v) => v.fl === PE.k && deadRings(b, PE.k, [v]).some((q) => pointInRing(...R.fromR(room.lx, room.ly), q)));
      kd.append(el('b', null, `デッドスペース（${room.area.toFixed(1)}㎡）`), el('span', 'heat-sub', ' 部屋の名前・室温・エアコンの対象にしません')); if (dv) row.append(btn('このデッドスペースを削除', () => { PE.sel = null; delDead(b, dv); }, false, 'pe-del')); kd.append(row);
    } else if (room) {
      kd.append(el('b', null, `${nm(room)}（${room.area.toFixed(1)}㎡・${(room.area / TATAMI).toFixed(1)}畳）の名前${room.merged ? '（部屋全体）' : ''}`));
      for (const n of [...ROOM_NAMES, ...(room.name && !room.void ? [''] : [])]) row.append(btn(n || '名前を消す', () => { const i = left.indexOf(room), nx = i >= 0 && n ? left[i + 1] || left.find((q) => q !== room) : null; if (nx) PE.sel = { r: [nx.lx, nx.ly] }; setRoomName(b, R, room, n); }, n && n === room.name));
      kd.append(row);
      if (room.merged && PE.sel.at) { // 「仕切らない」で1つになった部屋：押した所だけの名前
        const at = PE.sel.at, near = (room.marks || []).filter((m) => Math.hypot(m.x - at[0], m.y - at[1]) < 1.2)[0], r5 = el('div', 'rm-pick-btns');
        kd.append(el('b', 'pe-spot-h', '押した所の名前（赤い点。図に出す名前だけで、計算は部屋全体で1つのまま）'));
        for (const n of ROOM_NAMES) if (n !== room.name) r5.append(btn(n, () => setSpotName(b, R, room, near ? [near.x, near.y] : at, n), near?.name === n));
        if (near) r5.append(btn(`「${near.name}」を消す`, () => setSpotName(b, R, room, [near.x, near.y], ''), false, 'pe-del'));
        kd.append(r5);
      }
    } else kd.append(el('b', null, left.length ? `名前のない部屋：あと${left.length}か所` : '部屋・ドア・窓・エアコンを押してください'), el('span', 'heat-sub', ' 部屋を押すと名前、番号でドア、壁で間仕切り、水色の線で窓、茶色の線で玄関ドア、外へ出た黒い線で袖壁、四角でエアコンを直せます。引っぱると移動、ホイール・2本指で拡大'));
    { const w = shiftWarn(b, R); if (w) kd.prepend(w); }
  }
  /** 押した所に近い壁の線に合わせる。on：1点目の壁（2点目は同じ線の上に置く）。壁の端・交わる所には15px（最大0.25m）以内で吸い付く */
  /**
   * ドア・開口の端：間仕切りの線の上（これまでどおり）のほか、壁の端・角・外壁からも引ける（下に間仕切りがなくてもよい）。
   * p1：1点目。返り値 { p, l（間仕切りの線）, free（間仕切りの線から離れて引いた）, ok（端が壁に付いている） }
   */
  function peDoorPt(c, x, y, p1, slant) {
    const on = (p) => { const F = c.F.xy; return peWalls(c).concat(F.map((q, i) => [q, F[(i + 1) % F.length]]), c.R.allDoors.filter((d) => d.k === PE.k).map((d) => [d.a, d.b])).some(([a, b]) => { const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)) : 0; return Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]) < 0.06; }); };
    if (!p1) { const s = peSnap(c, x, y); if (s) return { ...s, ok: true }; const p = pePoint(c, x, y); return on(p) ? { p, ok: true } : null; }
    if (p1.l && Math.abs((x - p1.l.o[0]) * p1.l.uy - (y - p1.l.o[1]) * p1.l.ux) < Math.max(0.2, 18 / PE.s)) return { ...peSnap(c, x, y, p1.l), ok: true };
    const p = pePoint(c, x, y, p1.p, slant); return { p, free: true, ok: on(p) };
  }
  function peSnap(c, x, y, on) {
    const segs = peWalls(c).concat(c.R.allDoors.filter((d) => d.k === PE.k && !d.man).map((d) => [d.a, d.b])); let l = on, best = Math.max(0.15, Math.min(0.5, 26 / PE.s));
    if (!l) for (const [p, q] of segs) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.05) continue; const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, t = Math.max(0, Math.min(L, (x - p[0]) * ux + (y - p[1]) * uy)), d = Math.hypot(p[0] + ux * t - x, p[1] + uy * t - y); if (d < best) { best = d; l = { o: p, ux, uy }; } }
    if (!l) return null;
    let t = (x - l.o[0]) * l.ux + (y - l.o[1]) * l.uy, bd = Math.min(0.25, 15 / PE.s); const t0 = t;
    const ring = c.F.xy, ends = segs.concat(ring.map((p, i) => [p, ring[(i + 1) % ring.length]]));
    for (const [p, q] of ends) for (const tt of [p, q].map((e) => [(e[0] - l.o[0]) * l.ux + (e[1] - l.o[1]) * l.uy, Math.abs((e[0] - l.o[0]) * l.uy - (e[1] - l.o[1]) * l.ux)])) if (tt[1] < 0.12 && Math.abs(tt[0] - t0) < bd) { bd = Math.abs(tt[0] - t0); t = tt[0]; }
    if (t === t0) { const h = Math.abs(l.ux) >= Math.abs(l.uy) ? 0 : 1, u = h ? l.uy : l.ux, v = l.o[h] + u * t0, w = ring[0][h] + Math.round((v - ring[0][h]) / PEG) * PEG; if (Math.abs(w - v) < Math.min(0.16, 14 / PE.s)) t = (w - l.o[h]) / u; } // 方眼
    return { p: [l.o[0] + l.ux * t, l.o[1] + l.uy * t], l };
  }
  const PEG = 0.455; // 方眼（m）
  /** 間仕切りの点を合わせる：壁の端・交わる所 → 壁の線の上 → 方眼。p1 があれば縦・横にそろえる（free：斜め） */
  function pePoint(c, x, y, p1, free) {
    const ring = c.F.xy, segs = peWalls(c).map((v) => [v[0], v[1]]).concat(ring.map((p, i) => [p, ring[(i + 1) % ring.length]])), tol = Math.min(0.3, 14 / PE.s), gt = Math.min(0.12, 9 / PE.s), g = (v, o) => { const w = o + Math.round((v - o) / PEG) * PEG; return Math.abs(w - v) < gt ? w : v; }, g0 = ring[0];
    if (p1 && !free) {
      const h = Math.abs(x - p1[0]) >= Math.abs(y - p1[1]) ? 0 : 1, v = h ? y : x, o = p1[1 - h]; // h：0 横・1 縦。v：動く方の座標
      let best = null, bd = tol; const tryV = (w, t) => { const d = Math.abs(w - v); if (d < Math.min(bd, t)) { bd = d; best = w; } };
      for (const [a, b] of segs) { const da = a[1 - h] - o, db = b[1 - h] - o; if (Math.abs(da - db) > 0.02 && Math.min(da, db) < 0.03 && Math.max(da, db) > -0.03) tryV(a[h] + (b[h] - a[h]) * Math.max(0, Math.min(1, da / (da - db))), tol); } // 線が壁に当たる所
      if (best == null) for (const e of segs.flat()) tryV(e[h], tol * 0.7); // ほかの壁の端にそろう所
      if (best == null) best = g(v, g0[h]);
      return h ? [o, best] : [best, o];
    }
    let e0 = null, bd = tol; for (const e of segs.flat()) { const d = Math.hypot(e[0] - x, e[1] - y); if (d < bd) { bd = d; e0 = e; } } if (e0) return e0.slice();
    let on = null; bd = tol; for (const [a, b] of segs) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, t = Math.max(0, Math.min(L, (x - a[0]) * ux + (y - a[1]) * uy)), d = Math.hypot(a[0] + ux * t - x, a[1] + uy * t - y); if (d < bd) { bd = d; on = { a, ux, uy, L, t }; } }
    if (on) { const h = Math.abs(on.ux) >= Math.abs(on.uy) ? 0 : 1, u = h ? on.uy : on.ux, w = g(on.a[h] + u * on.t, g0[h]), t = Math.max(0, Math.min(on.L, (w - on.a[h]) / u)); return [on.a[0] + on.ux * t, on.a[1] + on.uy * t]; }
    return [g(x, g0[0]), g(y, g0[1])];
  }
  /** 平面図の1本の間仕切りにまとまっている、保存の番号（同じ線の上に重ねて描いたもの） */
  function wallIdx({ b, R }, v) {
    const L = Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]) || 1, ux = (v[1][0] - v[0][0]) / L, uy = (v[1][1] - v[0][1]) / L, off = (z) => Math.abs((z[0] - v[0][0]) * uy - (z[1] - v[0][1]) * ux), T = (z) => (z[0] - v[0][0]) * ux + (z[1] - v[0][1]) * uy, out = [];
    (b.userItem.parts || []).forEach((q, i) => { if (!okPart(q) || q.fl !== PE.k) return; const m = [R.toRLL(q.a), R.toRLL(q.b)]; if (i === v.i || m.every((z) => off(z) < 0.06 && T(z) > -0.05 && T(z) < L + 0.05)) out.push(i); });
    return out;
  }
  /** 横へずらすまとまり：選んだ間仕切りと、同じ線の上でつながった間仕切り・ドア（PE.one のときは選んだ1本とその上のドアだけ） */
  function peChain(c, v) {
    const { b, R } = c, L = Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]) || 1, ux = (v[1][0] - v[0][0]) / L, uy = (v[1][1] - v[0][1]) / L, o = v[0], off = (z) => Math.abs((z[0] - o[0]) * uy - (z[1] - o[1]) * ux), T = (z) => (z[0] - o[0]) * ux + (z[1] - o[1]) * uy;
    const items = []; (b.userItem.parts || []).forEach((q, i) => { if (okPart(q) && q.fl === PE.k) items.push({ i, s: [R.toRLL(q.a), R.toRLL(q.b)] }); }); for (const d of R.allDoors) if (d.k === PE.k) items.push({ d, s: [d.a, d.b] });
    const same = items.filter((t) => t.s.every((z) => off(z) < 0.08)).map((t) => ({ ...t, t0: Math.min(...t.s.map(T)), t1: Math.max(...t.s.map(T)) })), ix = wallIdx(c, v); let lo = 0, hi = L, set = new Set(same.filter((t) => (t.d ? t.t0 > -0.05 && t.t1 < L + 0.05 : ix.includes(t.i))));
    if (!PE.one) for (let more = true; more;) { more = false; for (const t of same) if (!set.has(t) && t.t1 > lo - 0.1 && t.t0 < hi + 0.1) { set.add(t); lo = Math.min(lo, t.t0); hi = Math.max(hi, t.t1); more = true; } }
    const all = [...set]; return { ix: all.filter((t) => t.i != null).map((t) => t.i), ds: all.filter((t) => t.d).map((t) => t.d), lines: [[v[0], v[1]], ...all.map((t) => t.s)], o, ux, uy, nx: -uy, ny: ux, lo, hi };
  }
  /** ずらす幅：ほかの壁の端・方眼に合わせる */
  function peSlide(c, ch, d) {
    const h = Math.abs(ch.nx) >= Math.abs(ch.ny) ? 0 : 1, u = h ? ch.ny : ch.nx, v = ch.o[h] + u * d, g0 = c.F.xy[0][h]; let w = null, bd = Math.min(0.2, 9 / PE.s);
    for (const e of [...peWalls(c).filter((z) => !ch.ix.includes(z.i)).flatMap((z) => [z[0], z[1]]), ...c.F.xy]) if (Math.abs((e[0] - ch.o[0]) * ch.nx + (e[1] - ch.o[1]) * ch.ny) > 0.05 && Math.abs(e[h] - v) < bd) { const T = (e[0] - ch.o[0]) * ch.ux + (e[1] - ch.o[1]) * ch.uy; if (T > ch.lo - 0.1 && T < ch.hi + 0.1) continue; bd = Math.abs(e[h] - v); w = e[h]; }
    if (w == null) { const g = g0 + Math.round((v - g0) / PEG) * PEG; if (Math.abs(g - v) < Math.min(0.12, 9 / PE.s)) w = g; }
    return w == null ? Math.round(d * 100) / 100 : (w - ch.o[h]) / u;
  }
  function peMoveChain(c, ch, d) {
    const { b, R } = c, a = b.userItem, ll = (z) => llOf(...R.fromR(z[0], z[1])), sh = (z) => [z[0] + ch.nx * d, z[1] + ch.ny * d], off = (z) => Math.abs((z[0] - ch.o[0]) * ch.uy - (z[1] - ch.o[1]) * ch.ux), T = (z) => (z[0] - ch.o[0]) * ch.ux + (z[1] - ch.o[1]) * ch.uy, mv = (q) => ({ ...q, a: ll(sh(R.toRLL(q.a))), b: ll(sh(R.toRLL(q.b))) });
    const di = new Set(ch.ds.filter((t) => t.man).flatMap((t) => mdoorIdx(b, R, t))), parts = [], doors = [];
    // この壁に直角に突き当たっている壁・ドアの端も、一緒に伸び縮みさせる
    const follow = (q, min, max) => { const e = [R.toRLL(q.a), R.toRLL(q.b)], L = Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) || 1; if (Math.abs(((e[1][0] - e[0][0]) * ch.nx + (e[1][1] - e[0][1]) * ch.ny) / L) < 0.95) return q; const i = e.findIndex((z) => off(z) < 0.08 && T(z) > ch.lo - 0.08 && T(z) < ch.hi + 0.08); if (i < 0) return q; const z = sh(e[i]), w = e[1 - i], s0 = (e[i][0] - w[0]) * ch.nx + (e[i][1] - w[1]) * ch.ny, s1 = (z[0] - w[0]) * ch.nx + (z[1] - w[1]) * ch.ny; if (s0 * s1 <= 0 || Math.abs(s1) < min || Math.abs(s1) > max) return null; const o = { ...q }; o[i ? 'b' : 'a'] = ll(z); return o; };
    let bad = false; (a.parts || []).forEach((q, i) => { if (!okPart(q) || q.fl !== PE.k) { parts.push(q); return; } if (ch.ix.includes(i)) { parts.push(mv(q)); return; } const n = follow(q, 0.1, 99); if (!n) bad = true; parts.push(n); });
    const recs = (a.doors || []).slice(), mid = (q) => { const p = R.toRLL(q.a), z = R.toRLL(q.b); return [(p[0] + z[0]) / 2, (p[1] + z[1]) / 2]; }, rec = (m0, m1) => { recs.forEach((q, i) => { if (!okDoorRec(q) || q.fl !== PE.k) return; const [x, y] = R.toRLL(q.at); if (Math.hypot(x - m0[0], y - m0[1]) < 0.15) recs[i] = { ...q, at: ll(m1) }; }); };
    (a.mdoors || []).forEach((q, i) => { if (!okPart(q) || q.fl !== PE.k) { doors.push(q); return; } const n = di.has(i) ? mv(q) : follow(q, MDOOR_MIN, MDOOR_MAX); if (!n) { bad = true; return; } if (n !== q) rec(mid(q), mid(n)); doors.push(n); });
    if (bad) { toast('そこまでずらすと、突き当たっている壁やドアが入りきりません。先にその壁・ドアを直してください'); drawPlanEd(); return; }
    for (const t of ch.ds) if (!t.man) rec(t.m, sh(t.m)); // 切れ目から読んだドアの設定
    a.parts = parts; if (doors.length) a.mdoors = doors; if (recs.length) a.doors = recs; peSaved(b); toast(`間仕切りを${Math.abs(d).toFixed(2)}mずらしました（「1つ戻す」で戻せます）`);
  }
  const peSaved = (b) => { partSel = null; C.V?.setPartSel?.(null); persist(b); partsRecalc(); renderParts(b); };
  function peAddWall(c, p, q) {
    const { b, R } = c, a = b.userItem; if ((a.parts || []).length >= PART_MAX) { toast(`間仕切りは1つの建物に${PART_MAX}本までです`); return; }
    const ll = (v) => llOf(...R.fromR(v[0], v[1])); (a.parts ||= []).push({ fl: PE.k, a: ll(p), b: ll(q) }); peSaved(b);
    toast(`${PE.k + 1}階に間仕切りを足しました（${Math.hypot(q[0] - p[0], q[1] - p[1]).toFixed(2)}m）`);
  }
  function peMoveWall(c, v, p, q) {
    const { b, R } = c, a = b.userItem, ix = wallIdx(c, v), ll = (z) => llOf(...R.fromR(z[0], z[1])); if (!ix.length) return;
    a.parts[ix[0]] = { fl: PE.k, a: ll(p), b: ll(q) }; a.parts = a.parts.filter((z, i) => i === ix[0] || !ix.includes(i)); PE.sel = { w: ix[0] }; peSaved(b);
  }
  /** 間仕切りを消す。その壁の途中に描いたドアも一緒に消す（ドアだけが残らないように） */
  function peDelWall(c, v) {
    const { b, R } = c, a = b.userItem, ix = wallIdx(c, v), L = Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]) || 1, ux = (v[1][0] - v[0][0]) / L, uy = (v[1][1] - v[0][1]) / L;
    const on = R.allDoors.filter((d) => { const t = (d.m[0] - v[0][0]) * ux + (d.m[1] - v[0][1]) * uy; return d.man && d.k === PE.k && Math.abs((d.m[0] - v[0][0]) * uy - (d.m[1] - v[0][1]) * ux) < 0.1 && t > 0 && t < L; });
    const di = on.flatMap((d) => mdoorIdx(b, R, d));
    a.parts = a.parts.filter((z, i) => !ix.includes(i)); if (!a.parts.length) delete a.parts;
    if (di.length) { a.mdoors = a.mdoors.filter((z, i) => !di.includes(i)); if (!a.mdoors.length) delete a.mdoors; }
    if (on.length && a.doors) { a.doors = a.doors.filter((q) => { if (!okDoorRec(q) || q.fl !== PE.k) return true; const [x, y] = R.toRLL(q.at); return !on.some((d) => Math.hypot(x - d.m[0], y - d.m[1]) < 0.15); }); if (!a.doors.length) delete a.doors; }
    PE.sel = null; peSaved(b); toast(on.length ? `間仕切りと、その壁に描いたドア${on.length}か所を消しました（「1つ戻す」で戻せます）` : '間仕切りを消しました（「1つ戻す」で戻せます）');
  }
  /** 選んだドアのパイプファンの設定（風量・消費電力・動かす時間） */
  function fanCard(b, R, d, btn) {
    const f = d.fan, w = el('div', 'fan-card'), set = (p) => setDoor(b, R, d, { fan: { ...FAN_DEF, ...f, ...p } }), r1 = el('div', 'rm-pick-btns');
    r1.append(el('b', null, 'ドアの上のパイプファン'), btn('なし', () => { if (f) setDoor(b, R, d, { fan: null }); }, !f), btn('あり', () => { if (!f) set({}); }, !!f)); w.append(r1);
    if (!f) return w;
    const num = (k, lo, hi, u) => { const i = el('input'); i.type = 'number'; i.min = String(lo); i.max = String(hi); i.step = k === 'q' ? '5' : '0.5'; i.value = String(f[k]); i.addEventListener('change', () => { const v = Number(i.value); if (v >= lo && v <= hi && i.value !== '') set({ [k]: v }); else { i.value = String(f[k]); toast(`${lo}〜${hi}で入力してください`); } }); const l = el('label', 'inline'); l.append(el('span', null, k === 'q' ? '風量' : '消費電力'), i, el('span', null, u)); return l; };
    const r2 = el('div', 'rm-pick-btns'); r2.append(num('q', 10, 500, '㎥/h'), num('w', 0, 100, 'W')); w.append(r2);
    const r3 = el('div', 'rm-pick-btns'); r3.append(el('span', 'heat-sub', '動かす時間')); for (const [v, t] of Object.entries(FAN_TM)) r3.append(btn(t, () => set({ tm: v }), f.tm === v));
    if (f.tm === 'hm') { const hs = (k) => { const x = el('select'); x.setAttribute('aria-label', k ? 'ファンを止める時刻' : 'ファンを動かす時刻'); for (let h = 0; h <= 24; h++) { const o = el('option', null, `${h}時`); o.value = String(h); x.append(o); } x.value = String(f.op[k]); x.addEventListener('change', () => { const op = f.op.slice(); op[k] = Number(x.value); set({ op }); }); return x; }; r3.append(hs(0), el('span', null, '〜'), hs(1)); }
    w.append(r3);
    const kids = R.allDoors.filter((q) => q.k === d.k && q !== d && q.t !== 'none' && q.r1 >= 0 && q.r2 >= 0 && q.r1 !== q.r2 && [q.r1, q.r2].some((i) => R.rooms[i].name === '子供部屋'));
    if (kids.length) { const r4 = el('div', 'rm-pick-btns'); r4.append(btn(`同じ階の子供部屋のドア（ほか${kids.length}か所）にも同じ設定で付ける`, () => { // 1回の保存にまとめる
      const a = b.userItem, at = (q) => llOf(...R.fromR(q.m[0], q.m[1])); for (const q of kids) { a.doors = (a.doors || []).filter(okDoorRec).filter((z) => { if (z.fl !== q.k) return true; const [x, y] = R.toRLL(z.at); return Math.hypot(x - q.m[0], y - q.m[1]) >= 0.4; }); a.doors.push({ fl: q.k, at: at(q), t: q.t, st: q.st, fan: { ...f, op: f.op.slice() } }); }
      persist(b); roomsChanged(b); drawPlanEd(); toast(`${kids.length}か所にもパイプファンを付けました`); })); w.append(r4); }
    w.append(el('div', 'heat-sub', '部屋の温度と間歇運転の電気代に反映します（冷暖房の季節だけ）。カタログの風量は、配管や器具で少なくなることがあります'));
    return w;
  }
  /** ドアの両端を動かして保存する（種類・開け閉めの設定も移す） */
  function moveDoor(b, R, d, p, q) {
    const a = b.userItem, ix = mdoorIdx(b, R, d); if (!ix.length) return;
    const far = (rec) => { if (rec.fl !== d.k) return true; const [x, y] = R.toRLL(rec.at); return Math.hypot(x - d.m[0], y - d.m[1]) >= 0.4; }, ll = (v) => llOf(...R.fromR(v[0], v[1])), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    a.mdoors[ix[0]] = { fl: d.k, a: ll(p), b: ll(q) }; a.mdoors = a.mdoors.filter((v, i) => i === ix[0] || !ix.includes(i));
    const list = (a.doors || []).filter(okDoorRec).filter(far); if (d.t !== 'swing' || d.st !== 'auto' || d.fan) list.push({ fl: d.k, at: ll(m), t: d.t, st: d.st, ...(d.fan ? { fan: d.fan } : {}) });
    if (list.length) a.doors = list; else delete a.doors;
    { // 広い切れ目のドアを縮めた・ずらした分は、間仕切りの壁にする（切れ目が残って、両側が1つの部屋にならないように）
      const ux = (d.b[0] - d.a[0]) / d.w, uy = (d.b[1] - d.a[1]) / d.w, T = (v) => (v[0] - d.a[0]) * ux + (v[1] - d.a[1]) * uy, off = (v) => Math.abs((v[0] - d.a[0]) * uy - (v[1] - d.a[1]) * ux);
      const cov = [[T(p), T(q)], ...partsXY(b, d.k).map((v) => v.map((z) => R.toR(...z))).filter((v) => off(v[0]) < 0.1 && off(v[1]) < 0.1).map((v) => [T(v[0]), T(v[1])])].map((v) => [Math.min(...v), Math.max(...v)]).sort((x, y) => x[0] - y[0]);
      let t = 0; const add = (t0, t1) => { if (t1 - t0 >= 0.1 && (a.parts || []).length < PART_MAX) (a.parts ||= []).push({ fl: d.k, a: ll([d.a[0] + ux * t0, d.a[1] + uy * t0]), b: ll([d.a[0] + ux * t1, d.a[1] + uy * t1]) }); };
      for (const [x, y] of cov) { if (x > t) add(t, Math.min(x, d.w)); t = Math.max(t, y); if (t >= d.w) break; }
      if (t < d.w) add(t, d.w);
    }
    PE.sel = { d: m }; persist(b); partsRecalc(); renderParts(b);
  }
  /** 間仕切りの端のつまみ：もとの線の上で、ほかの壁に当たる所・方眼に合わせる */
  function peWallEnd(c, x, y, dn) {
    const { o, ux, uy } = dn.l, t0 = (x - o[0]) * ux + (y - o[1]) * uy, ring = c.F.xy, wi = dn.wl.i, segs = peWalls(c).filter((v) => v.i !== wi).map((v) => [v[0], v[1]]).concat(ring.map((p, i) => [p, ring[(i + 1) % ring.length]])); let t = null, bd = Math.min(0.3, 14 / PE.s);
    for (const [a, b] of segs) { const n = (z) => (z[0] - o[0]) * uy - (z[1] - o[1]) * ux, T = (z) => (z[0] - o[0]) * ux + (z[1] - o[1]) * uy, na = n(a), nb = n(b); let ts = []; if (Math.abs(na - nb) > 0.02) { if (Math.min(na, nb) < 0.03 && Math.max(na, nb) > -0.03) ts = [T(a) + (T(b) - T(a)) * Math.max(0, Math.min(1, na / (na - nb)))]; } else if (Math.abs(na) < 0.1) ts = [T(a), T(b)]; for (const v of ts) if (Math.abs(v - t0) < bd) { bd = Math.abs(v - t0); t = v; } }
    if (t == null) { const h = Math.abs(ux) >= Math.abs(uy) ? 0 : 1, u = h ? uy : ux, v = o[h] + u * t0, w = ring[0][h] + Math.round((v - ring[0][h]) / PEG) * PEG; t = Math.abs(w - v) < Math.min(0.12, 9 / PE.s) ? (w - o[h]) / u : t0; }
    return [o[0] + ux * t, o[1] + uy * t];
  }
  /** 押した所（引っぱって放した所）の部屋の、近い壁にエアコンを付ける */
  function peAcAt(c, [x, y], from) {
    const { b, R } = c, id = roomAtPoint(R, PE.k, x, y), r = R.rooms[id]; if (!r) { toast('部屋の中を押してください'); drawPlanEd(); return; }
    if (acPut(b, loadCfg(b), R, r, x, y, from)) { PE.sel = { c: r.key }; peAcSaved(b, R); } else drawPlanEd();
  }
  // ---- 平面図の画面：外形を直す（その階の外周の辺・角を引っぱる。保存は「2 敷地・建物」の「形を直す」と同じ所） ----
  // PE.os：選んだ辺・角 { t: 'e'|'v', i }、PE.mo：引っぱっている途中の形 { ring, ok, lab, at, moved, mv }、PE.oOne：総2階などの建物で、この階だけ直す
  const OUT_BAD = '外形の線が交わるか、小さすぎる形になるため、直せませんでした';
  const peOutSg = (ring) => (polyArea(ring) > 0 ? 1 : -1);
  const peOutOk = (ring) => ring.length >= 3 && Math.abs(polyArea(ring)) >= 1 && !selfCross(ring);
  /** 辺 i を外へ d（m。内へはマイナス）平行に動かした外周。両隣の辺は伸び縮みさせ、隣の辺が同じ向きに続いている所は段（角2つ）にする */
  function peOutEdge(ring, i, d, sg) {
    const n = ring.length, a = ring[i], b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (sg * (b[1] - a[1])) / L, ny = (-sg * (b[0] - a[0])) / L;
    const end = (p, o) => { // p：動かす辺の端、o：その隣の角。返り値：[残す角, 動いた角] か [動いた角]
      const ex = p[0] - o[0], ey = p[1] - o[1], l = Math.hypot(ex, ey) || 1, k = (ex * nx + ey * ny) / l;
      if (Math.abs(k) < 0.2) return [p.slice(), [p[0] + nx * d, p[1] + ny * d]];
      return [[p[0] + ((ex / l) * d) / k, p[1] + ((ey / l) * d) / k]];
    };
    const A = end(a, ring[(i - 1 + n) % n]), B = end(b, ring[(i + 2) % n]).reverse(), out = [];
    for (let j = 0; j < n; j++) { if (j === i) out.push(...A); else if (j === (i + 1) % n) out.push(...B); else out.push(ring[j].slice()); }
    return out;
  }
  /** 重なった角と、動かしてできた一直線の上の角を除く。base：動かす前の外周（もとから一直線の上にある角＝足した角は残す）、keep：ほかに残す角 */
  function peOutClean(ring, base = [], keep = []) {
    const col = (p, a, b) => { const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]); return l1 < 0.02 || l2 < 0.02 || Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) / (l1 * l2) < 0.003; };
    const kp = keep.concat(base.filter((p, i) => col(p, base[(i - 1 + base.length) % base.length], base[(i + 1) % base.length]))), out = ring.map((p) => p.slice());
    for (let more = true; more && out.length > 3;) { more = false;
      for (let i = 0; i < out.length && out.length > 3; i++) { const p = out[i], a = out[(i - 1 + out.length) % out.length], b = out[(i + 1) % out.length];
        if (Math.hypot(b[0] - p[0], b[1] - p[1]) < 0.02 || (col(p, a, b) && !kp.some((z) => Math.hypot(z[0] - p[0], z[1] - p[1]) < 0.002))) { out.splice(i, 1); i--; more = true; } } }
    return out;
  }
  /** 合わせる相手：ほかの角・間仕切りの端・ほかの階の外形の角 */
  const peOutRefs = (c, ring, skip) => [...ring.filter((_, j) => !skip.includes(j)), ...peWalls(c).flatMap((z) => [z[0], z[1]]), ...c.R.floors.filter((f) => f.k !== PE.k).flatMap((f) => f.xy)];
  /** 辺を動かす幅：ほかの角・間仕切りの端・ほかの階の外形 → 方眼 に合わせる（free：合わせない） */
  function peOutSlide(c, ring, i, d, sg, free) {
    const n = ring.length, a = ring[i], b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (sg * (b[1] - a[1])) / L, ny = (-sg * (b[0] - a[0])) / L, h = Math.abs(nx) >= Math.abs(ny) ? 0 : 1, u = h ? ny : nx;
    if (free || Math.abs(u) < 0.985) return Math.round(d * 100) / 100; // 斜めの辺は1cm刻み
    const v = a[h] + u * d; let w = null, bd = Math.min(0.2, 10 / PE.s);
    for (const e of peOutRefs(c, ring, [i, (i + 1) % n])) { if (Math.abs(e[h] - a[h]) < 0.02) continue; const k = Math.abs(e[h] - v); if (k < bd) { bd = k; w = e[h]; } }
    if (w == null) { const g = ring[0][h] + Math.round((v - ring[0][h]) / PEG) * PEG; if (Math.abs(g - v) < Math.min(0.15, 10 / PE.s)) w = g; }
    return w == null ? Math.round(d * 100) / 100 : (w - a[h]) / u;
  }
  /** 角 i を (x, y) へ動かした外周。縦・横それぞれ、ほかの角などの位置 → 方眼 に合わせる */
  function peOutVert(c, ring, i, x, y, free) {
    const p = [x, y];
    if (!free) { const refs = peOutRefs(c, ring, [i]); for (const h of [0, 1]) { let w = null, bd = Math.min(0.2, 10 / PE.s); for (const e of refs) { const k = Math.abs(e[h] - p[h]); if (k < bd) { bd = k; w = e[h]; } }
      if (w == null) { const g = ring[0][h] + Math.round((p[h] - ring[0][h]) / PEG) * PEG; if (Math.abs(g - p[h]) < Math.min(0.15, 10 / PE.s)) w = g; } if (w != null) p[h] = w; } }
    const out = ring.map((q) => q.slice()); out[i] = p; return out;
  }
  /** 引っぱり始め（o：'e3'・'v0' など、w：押した所） */
  function peOutStart(c, o, w) { const ring = c.F.xy.map((p) => p.slice()), i = Number(o.slice(1)); return i >= 0 && i < ring.length ? { t: o[0], i, ring, sg: peOutSg(ring), at: w } : null; }
  /** 引っぱっている途中の形 */
  function peOutMove(c, q, w, free) {
    const r0 = q.ring, n = r0.length, a = r0[q.i];
    if (q.t === 'v') { const r1 = peOutVert(c, r0, q.i, a[0] + w[0] - q.at[0], a[1] + w[1] - q.at[1], free), p = r1[q.i], ring = peOutClean(r1, r0, [p]); return { ring, ok: peOutOk(ring), lab: '', at: p, moved: Math.hypot(p[0] - a[0], p[1] - a[1]) > 0.005 }; }
    const b = r0[(q.i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (q.sg * (b[1] - a[1])) / L, ny = (-q.sg * (b[0] - a[0])) / L, d = peOutSlide(c, r0, q.i, (w[0] - q.at[0]) * nx + (w[1] - q.at[1]) * ny, q.sg, free), ring = peOutClean(peOutEdge(r0, q.i, d, q.sg), r0);
    return { ring, ok: peOutOk(ring), lab: `${Math.abs(d).toFixed(2)}m ${d >= 0 ? '外へ' : '内へ'}`, at: [(a[0] + b[0]) / 2 + nx * d, (a[1] + b[1]) / 2 + ny * d], moved: Math.abs(d) >= 0.005, mv: { a, b, nx, ny, d } };
  }
  /** 外形のつまみ（辺：○と辺の線、角：□）と辺の長さ。引っぱっている途中は、動かした後の形 */
  function peOutSvg({ F }, at) {
    const mo = PE.mo, ring = mo?.ring || F.xy, n = ring.length, sg = peOutSg(ring), f1 = (v) => v.toFixed(1), os = PE.os; let h = '', hv = '';
    if (mo) h += `<polygon points="${ring.map((p) => at(p).map(f1).join(',')).join(' ')}" fill="${mo.ok ? 'rgba(30,123,214,.14)' : 'rgba(200,16,46,.14)'}" stroke="${mo.ok ? '#1e7bd6' : '#c8102e'}" stroke-width="4" pointer-events="none"/>`;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, [x1, y1] = at(p), [x2, y2] = at(q), px = Math.hypot(x2 - x1, y2 - y1), ln = `x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"`;
      if (px > 34) { const k = 20 / PE.s, [lx, ly] = at([(p[0] + q[0]) / 2 + ((sg * (q[1] - p[1])) / L) * k, (p[1] + q[1]) / 2 - ((sg * (q[0] - p[0])) / L) * k]); h += `<text x="${f1(lx)}" y="${f1(ly + 4.5)}" class="pe-ol">${L.toFixed(2)}</text>`; } // 辺の長さ（外側に）
      if (mo) return;
      const on = os?.t === 'e' && os.i === i, von = os?.t === 'v' && os.i === i;
      if (on) h += `<line ${ln} stroke="#1e7bd6" stroke-width="10" pointer-events="none"/>`;
      h += `<line data-o="e${i}" ${ln} stroke="transparent" stroke-width="22" style="cursor:move"/>`;
      if (px > 22) h += `<circle data-o="e${i}" cx="${f1((x1 + x2) / 2)}" cy="${f1((y1 + y2) / 2)}" r="8" fill="${on ? '#1e7bd6' : '#fff'}" stroke="${on ? '#fff' : '#1e7bd6'}" stroke-width="3" style="cursor:move"/>`;
      hv += `<circle data-o="v${i}" cx="${f1(x1)}" cy="${f1(y1)}" r="15" fill="transparent" style="cursor:grab"/><rect data-o="v${i}" x="${f1(x1 - 7)}" y="${f1(y1 - 7)}" width="14" height="14" fill="${von ? '#1e7bd6' : '#fff'}" stroke="${von ? '#fff' : '#1e7bd6'}" stroke-width="3" style="cursor:grab"/>`;
    });
    if (mo?.lab) { const [x, y] = at(mo.at); h += `<text x="${f1(x)}" y="${f1(y - 16)}" class="pe-len">${mo.lab}</text>`; }
    return h + hv; // 角は辺より上に
  }
  /**
   * 直した外形（部屋の切り分けの座標）を保存する。階ごとの形の建物はその階だけ、ほかは建物全体（PE.oOne のときは階ごとに分けてからその階だけ）。
   * mv：辺を平行に動かしたとき { a, b（もとの辺の両端）, nx, ny, d }。その辺に突き当たっている間仕切りの端も一緒に伸び縮みさせる
   */
  function peSetOutline(c, ringR, msg, mv) {
    const { b, R } = c;
    if (!peOutOk(ringR)) { toast(OUT_BAD); drawPlanEd(); return false; }
    const nF = voidFloorsN(b);
    if (!(b.userItem.levels?.length > 1) && nF >= 2 && PE.oOne && !splitLevels(b, nF)) { drawPlanEd(); return false; }
    const b1 = S.byId.get(b.id) || b, a = b1.userItem, one = a.levels?.length > 1; if (one && !a.levels[PE.k]) { drawPlanEd(); return false; }
    const ring = ringR.map((p) => llOf(...R.fromR(p[0], p[1]))), snap = snapPlacements(b.id), u0 = R.toR(1, 0); // 窓・バルコニーは、同じ壁の同じ位置のまま
    if (mv) { const L = Math.hypot(mv.b[0] - mv.a[0], mv.b[1] - mv.a[1]) || 1, ux = (mv.b[0] - mv.a[0]) / L, uy = (mv.b[1] - mv.a[1]) / L;
      for (const q of a.parts || []) { if (!okPart(q) || (one && q.fl !== PE.k)) continue; const e = [R.toRLL(q.a), R.toRLL(q.b)], l = Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1]) || 1; if (Math.abs(((e[1][0] - e[0][0]) * mv.nx + (e[1][1] - e[0][1]) * mv.ny) / l) < 0.95) continue;
        e.forEach((z, j) => { const off = (z[0] - mv.a[0]) * mv.nx + (z[1] - mv.a[1]) * mv.ny, t = (z[0] - mv.a[0]) * ux + (z[1] - mv.a[1]) * uy; if (Math.abs(off) > 0.08 || t < -0.05 || t > L + 0.05) return;
          const w = e[1 - j], s0 = (z[0] - w[0]) * mv.nx + (z[1] - w[1]) * mv.ny, s1 = s0 + mv.d; if (s0 * s1 > 0 && Math.abs(s1) >= 0.1) q[j ? 'b' : 'a'] = llOf(...R.fromR(z[0] + mv.nx * mv.d, z[1] + mv.ny * mv.d)); }); } }
    if (one) { a.levels[PE.k].ring = ring; const h0 = a.H; syncLevelItem(a); shiftRoof(a, a.H - h0); persist(b1); C.applyHeights(); C.refreshAll(); } else editBuilding(b1, { ring });
    restorePlacements(snap); C.refreshAll(); partsRecalc();
    const nb = S.byId.get(b.id); if (!nb) { closePlanEd(); return true; }
    if (PE) { let u1 = null; try { u1 = roomsOf(nb)?.toR(1, 0); } catch (e) { console.warn(e); } if (!u1 || Math.hypot(u1[0] - u0[0], u1[1] - u0[1]) > 1e-6) PE.s = 0; } // いちばん長い辺が替わって図の向きが変わったら、全体を出し直す
    renderParts(nb); if (PE && $('roomBox').hidden) drawPlanEd(); if (msg) toast(msg); return true;
  }
  /** 「外形を直す」の下の枠：選んだ辺（数字で動かす・角を足す）・角（消す）、直す範囲 */
  function peOutCard(c, kd, btn) {
    const { b, R, F } = c, a = b.userItem, ring = F.xy, n = ring.length, nF = voidFloorsN(b), split = a.levels?.length > 1, os = PE.os && PE.os.i < n ? PE.os : null, sg = peOutSg(ring);
    const who = split || (nF >= 2 && PE.oOne) ? `${PE.k + 1}階` : nF >= 2 ? '建物全体' : '建物', back = '（「1つ戻す」で戻せます）', row = el('div', 'rm-pick-btns');
    if (os?.t === 'e') {
      const i = os.i, p = ring[i], q = ring[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (sg * (q[1] - p[1])) / L, ny = (-sg * (q[0] - p[0])) / L, [mx, my] = R.fromR(nx, ny), az = ((Math.atan2(mx, my) * 180) / Math.PI + 360) % 360;
      const inp = el('input'); inp.type = 'number'; inp.min = '0.01'; inp.max = '20'; inp.step = '0.005'; inp.value = String(PE.od || PEG); const lb = el('label', 'inline'); lb.append(el('span', null, '動かす距離'), inp, el('span', null, 'm'));
      const go = (s) => { const d = Number(inp.value); if (inp.value === '' || !(d >= 0.01 && d <= 20)) { toast('0.01〜20mで入力してください'); return; } PE.od = d; const r2 = peOutClean(peOutEdge(ring, i, s * d, sg), ring); if (!peOutOk(r2)) { toast(OUT_BAD); return; } PE.os = null; peSetOutline(c, r2, `${who}の外形の${dirName(az)}の辺を、${d.toFixed(2)}m${s > 0 ? '外へ' : '内へ'}動かしました${back}`, { a: p, b: q, nx, ny, d: s * d }); };
      kd.append(el('b', null, `${who}の外形：${dirName(az)}の辺・長さ${L.toFixed(2)}m`));
      row.append(lb, btn('外へ動かす', () => go(1)), btn('内へ動かす', () => go(-1)), btn('この辺に角を足す', () => {
        if (L < 0.4) { toast('この辺は短くて、角を足せません'); return; }
        const h = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]) ? 0 : 1, u = (q[h] - p[h]) / L; let t = L / 2; { const g = ring[0][h] + Math.round((p[h] + u * t - ring[0][h]) / PEG) * PEG, tg = (g - p[h]) / u; if (Math.abs(u) > 0.985 && tg > 0.15 && tg < L - 0.15) t = tg; } // 真ん中に近い方眼の線の上
        const r2 = ring.map((z) => z.slice()); r2.splice(i + 1, 0, [p[0] + ((q[0] - p[0]) / L) * t, p[1] + ((q[1] - p[1]) / L) * t]); PE.os = { t: 'v', i: i + 1 };
        peSetOutline(c, r2, `辺の途中に角を足しました。分かれた辺を引っぱると、片方だけを出したり引っこめたりできます（角を引っぱると、分かれ目を動かせます）${back}`);
      }));
      kd.append(row, el('span', 'heat-sub', '辺を引っぱっても動かせます（両隣の辺が伸び縮みします）。突き当たっている間仕切りも一緒に伸び縮みします'));
    } else if (os?.t === 'v') {
      kd.append(el('b', null, `${who}の外形：角`));
      row.append(btn('この角を消す', () => { if (n <= 3) { toast('角は3つより少なくできません'); return; } const r2 = ring.filter((_, j) => j !== os.i); if (!peOutOk(r2)) { toast(OUT_BAD); return; } PE.os = null; peSetOutline(c, r2, `角を1つ消しました${back}`); }, false, 'pe-del'), el('span', 'heat-sub', '角を引っぱると動きます。両隣の角と一直線にすると、その角はなくなります'));
      kd.append(row);
    } else kd.append(el('b', null, `${who}の外形（黒い太線）の辺や、角の□を引っぱって直します`), el('span', 'heat-sub', ' 辺は外・内へ平行に動き、両隣の辺が伸び縮みします。45.5cmの方眼と、ほかの角・間仕切りの端・ほかの階の外形（紫の点線）に合います（Shiftを押している間は合わせません）。辺や角を押すと、数字で動かす・角を足す・角を消すができます。窓・ドア・バルコニーは同じ壁に付いたまま動きます'));
    const r2 = el('div', 'rm-pick-btns');
    if (split) r2.append(el('span', 'heat-sub', `階ごとの形の建物です。${PE.k + 1}階だけを直します（ほかの階は、上の「〇階」で切り替えます）`));
    else if (nF >= 2) r2.append(el('span', 'heat-sub', '直す範囲'), btn('建物全体（全部の階）', () => { PE.oOne = false; drawPlanEd(); }, !PE.oOne), btn(`${PE.k + 1}階だけ`, () => { PE.oOne = true; drawPlanEd(); }, !!PE.oOne), ...(PE.oOne ? [el('span', 'heat-sub', '直したときに、階ごとの形の建物に分けます')] : []));
    if (r2.childNodes.length) kd.append(r2);
  }
  function peEvents(cv) {
    const ps = new Map(); let dn = null, pin = null;
    const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, W = ([x, y]) => peSpin([(x - PE.ox) / PE.s, (PE.oy - y) / PE.s], (4 - PE.turn) % 4);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); if (PE) peZoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.002), ...at(e)); }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      if (!PE || e.button > 0) return; e.preventDefault(); const p = at(e); ps.set(e.pointerId, p); try { cv.setPointerCapture(e.pointerId); } catch { /* 古いブラウザ */ }
      if (ps.size === 2) { const [a, b] = [...ps.values()]; pin = Math.hypot(a[0] - b[0], a[1] - b[1]); dn = null; PE.prev = PE.mv = PE.mw = PE.mc = PE.mg = PE.mo = null; return; }
      const g = (k) => e.target?.getAttribute?.(k); dn = { p, last: p, moved: false, r: g('data-r'), d: g('data-d'), h: g('data-h'), w: g('data-w'), n: g('data-n'), v: g('data-v'), c: g('data-c'), g: g('data-g') };
      if (PE.tool === 'out') { const o = g('data-o'), c = o && peCtx(); dn = { p, last: p, moved: false, out: true, oq: c ? peOutStart(c, o, W(p)) : null }; return; } // 外形を直す：辺・角のつまみだけを受ける（ほかは図の移動）
      { // 窓・エアコンを引っぱる準備
        const c = peCtx(); if (!c) return;
        if (dn.h != null && PE.sel?.g) { dn.gq = peWing(c); dn.tip = true; dn.at = W(p); if (dn.gq) return; }
        if (dn.g != null && ['sel', 'wing'].includes(PE.tool)) { dn.gq = peWings(c).find((z) => z.a.id === dn.g); return; }
        if (dn.h != null && PE.sel?.v) { const q = peWin(c); if (q && !q.g.gar) { dn.wq = q; dn.end = Number(dn.h); return; } }
        if (dn.v != null && ['sel', 'win'].includes(PE.tool)) { const q = peWins(c).find((z) => z.w.id === dn.v); if (q && !q.g.gar) { const o = peOuter(c, ...q.c, q.w.h), o2 = peOuter(c, ...W(p), q.w.h); dn.wq = q; dn.end = null; dn.wi = o?.i; dn.wo = o && o2 && o.i === o2.i ? o.t - o2.t : 0; } return; }
        if (dn.c != null && ['sel', 'ac'].includes(PE.tool)) { const r = c.R.rooms[Number(dn.c)]; dn.ac = peAcs(c).us.find((z) => z.u.r.key === r?.key); if (dn.ac) { const w = W(p); dn.ao = [dn.ac.p.rx - w[0], dn.ac.p.ry - w[1]]; } return; }
      }
      if (dn.w != null && PE.tool === 'sel' && Number(dn.w) === PE.sel?.w) { const c = peCtx(), v = c && peWall(c); if (v) { dn.ch = peChain(c, v); dn.at = W(p); } } // 選んだ間仕切りを引っぱる：横へずらす
      if (dn.h != null) { const c = peCtx(), wl = c && peWall(c), d = wl ? { a: wl[0], b: wl[1] } : c && peDoor(c); if (d) { dn.wl = wl; const o = dn.h === '0' ? d.b : d.a, m = dn.h === '0' ? d.a : d.b, L = Math.hypot(m[0] - o[0], m[1] - o[1]) || 1; dn.o = o; dn.l = { o, ux: (m[0] - o[0]) / L, uy: (m[1] - o[1]) / L }; } else dn.h = null; }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!PE) return; const p = at(e);
      if (!ps.has(e.pointerId)) { if (PE.p1) { const c = peCtx(); PE.hov = c && (PE.tool === 'wall' ? pePoint(c, ...W(p), PE.p1.p, e.shiftKey) : peDoorPt(c, ...W(p), PE.p1, e.shiftKey)?.p); drawPlanEd(true); } return; }
      ps.set(e.pointerId, p);
      if (ps.size === 2 && pin) { const [a, b] = [...ps.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d > 5) { peZoom(d / pin, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pin = d; } return; }
      if (!dn) return;
      if (!dn.moved && Math.hypot(p[0] - dn.p[0], p[1] - dn.p[1]) < 5) return; dn.moved = true;
      if (dn.oq) { const c = peCtx(); if (!c) return; PE.mo = peOutMove(c, dn.oq, W(p), e.shiftKey); // 外形の辺・角
      } else if (dn.wq) { // 窓：つまみは幅、本体は位置（近い外壁へ）
        const c = peCtx(); if (!c) return; const w = dn.wq.w; PE.sel = { v: w.id };
        if (dn.end != null) {
          const o = peOuter(c, ...dn.wq.c, w.h), f = peOuter(c, ...(dn.end ? dn.wq.a : dn.wq.e), w.h), [px, py] = c.R.fromR(...W(p)); if (!o || !f || o.i !== f.i) return;
          const sd = f.t < o.t ? 1 : -1, t = (px - o.p[0]) * o.ux + (py - o.p[1]) * o.uy, L = Math.max(0.2, Math.min(10, sd > 0 ? o.len - 0.03 - f.t : f.t - 0.03, Math.round((t - f.t) * sd * 100) / 100)), ww = Math.floor(L * 100 + 1e-6) / 100;
          PE.mw = { id: w.id, p: { ww, ...peWinPatch(o, f.t + (sd * ww) / 2) } };
        } else { const o = peOuter(c, ...W(p), w.h); if (!o) return; PE.mw = { id: w.id, p: peWinPatch(o, peWinT(c, o, o.t + (o.i === dn.wi ? dn.wo : 0), winRaw(w).w)) }; }
      } else if (dn.gq) { // 袖壁：先のつまみは出幅、本体は位置（近い外壁へ）
        const c = peCtx(); if (!c) return; const { a, b0, b1 } = dn.gq, w = W(p); PE.sel = { g: a.id };
        if (dn.tip) { const L = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) || 1, v = a.d + ((w[0] - dn.at[0]) * (b1[0] - b0[0]) + (w[1] - dn.at[1]) * (b1[1] - b0[1])) / L; PE.mg = { id: a.id, p: { d: Math.max(0.1, Math.min(5, Math.round(v * 20) / 20)) } }; }
        else { const q = peWingAt(c, w[0], w[1], a.z, a.w); if (q) PE.mg = { id: a.id, p: q.p }; }
      } else if (dn.ac) { const w = W(p); PE.sel = { c: dn.ac.u.r.key }; PE.mc = [w[0] + dn.ao[0], w[1] + dn.ao[1]];
      } else if (dn.h != null) { // つまみ：もとの壁の線の上だけを動かす
        const c = peCtx(); if (!c) return; const q = dn.wl ? peWallEnd(c, ...W(p), dn) : peSnap(c, ...W(p), dn.l).p, t = (q[0] - dn.o[0]) * dn.l.ux + (q[1] - dn.o[1]) * dn.l.uy, tt = dn.wl ? Math.max(0.2, t) : Math.max(MDOOR_MIN, Math.min(MDOOR_MAX, t)), z = [dn.o[0] + dn.l.ux * tt, dn.o[1] + dn.l.uy * tt];
        PE.prev = dn.h === '0' ? [z, dn.o] : [dn.o, z];
      } else if (dn.ch) { const w = W(p); PE.mv = { ch: dn.ch, d: peSlide(peCtx(), dn.ch, (w[0] - dn.at[0]) * dn.ch.nx + (w[1] - dn.at[1]) * dn.ch.ny) };
      } else { PE.ox += p[0] - dn.last[0]; PE.oy += p[1] - dn.last[1]; }
      dn.last = p; drawPlanEd(true);
    });
    const up = (e) => {
      if (!ps.delete(e.pointerId) || !PE) return; if (ps.size < 2) pin = null; const q = dn; if (ps.size) return; dn = null; if (!q) { drawPlanEd(true); return; }
      const c = peCtx(); if (!c || e.type === 'pointercancel') { PE.prev = PE.mv = PE.mw = PE.mc = PE.mg = PE.mo = null; drawPlanEd(true); return; }
      if (q.out) { // 外形を直す：引っぱったら保存、押しただけなら選ぶ
        const m = PE.mo; PE.mo = null;
        if (q.oq && q.moved) { if (m?.moved && m.ok) { PE.os = null; const a = c.b.userItem, who = a.levels?.length > 1 || (voidFloorsN(c.b) >= 2 && PE.oOne) ? `${PE.k + 1}階` : voidFloorsN(c.b) >= 2 ? '建物全体' : '建物'; peSetOutline(c, m.ring, `${who}の外形を直しました${m.lab ? `（辺を${m.lab}）` : ''}（「1つ戻す」で戻せます）`, m.mv); } else { if (m && !m.ok) toast(OUT_BAD); drawPlanEd(); } return; }
        if (!q.moved) { PE.os = q.oq ? { t: q.oq.t, i: q.oq.i } : null; drawPlanEd(); }
        return;
      }
      if (q.moved && q.gq) { const m = PE.mg; PE.mg = null; const a = m && (S.attach[c.b.id] || []).find((z) => z.id === m.id); if (a) { Object.assign(a, m.p); peWingSaved(c.b); } else drawPlanEd(); return; }
      if (q.moved && q.wq) { const m = PE.mw; PE.mw = null; const w = m && (S.windows[c.b.id] || []).find((z) => z.id === m.id); if (w) peWinSet(c.b, w, m.p); else drawPlanEd(); return; }
      if (q.moved && q.ac) { PE.mc = null; peAcAt(c, W(e.type === 'pointerup' ? at(e) : q.last), q.ac.u); return; }
      if (q.moved && q.ch) { const mv = PE.mv; PE.mv = null; if (mv && Math.abs(mv.d) >= 0.005) peMoveChain(c, mv.ch, mv.d); else drawPlanEd(true); return; }
      if (q.moved) { if (q.h != null && PE.prev) { const wl = peWall(c), d = peDoor(c), pv = PE.prev; PE.prev = null; if (wl) peMoveWall(c, wl, ...pv); else if (d) moveDoor(c.b, c.R, d, ...pv); } return; }
      if (q.n != null && !PE.p1) PE.tool = 'sel'; // 追加の途中でも、番号を押したドアは直せる
      if (q.g != null && ['sel', 'win', 'ac', 'wing'].includes(PE.tool)) { PE.tool = 'sel'; PE.sel = { g: q.g }; drawPlanEd(); return; }
      if (PE.tool === 'wing') { peAddWing(c, ...W(q.p)); return; }
      if (['sel', 'win', 'ac'].includes(PE.tool)) {
        if (q.v != null) { PE.tool = 'sel'; PE.sel = { v: q.v }; drawPlanEd(); return; }
        if (q.c != null) { const r = c.R.rooms[Number(q.c)]; PE.tool = 'sel'; PE.sel = r ? { c: r.key } : null; drawPlanEd(); return; }
        if (PE.tool === 'win' && q.h == null) { peAddWin(c, ...W(q.p)); return; }
        if (PE.tool === 'ac') { peAcAt(c, W(q.p), null); return; }
      }
      if (PE.tool === 'wall') {
        const p = pePoint(c, ...W(q.p), PE.p1?.p, e.shiftKey); if (!PE.p1) { PE.p1 = { p }; drawPlanEd(); return; }
        if (Math.hypot(p[0] - PE.p1.p[0], p[1] - PE.p1.p[1]) < 0.2) { toast('短すぎます。もう一方の端を押してください'); return; }
        const p1 = PE.p1.p; PE.p1 = PE.hov = null; peAddWall(c, p1, p); return;
      }
      if (PE.tool === 'door') {
        const sn = peDoorPt(c, ...W(q.p), PE.p1, e.shiftKey); if (!sn) { toast('間仕切りの線か、壁の端・角の近くを押してください'); return; }
        if (!PE.p1) { PE.p1 = sn; drawPlanEd(); return; }
        const L = Math.hypot(sn.p[0] - PE.p1.p[0], sn.p[1] - PE.p1.p[1]); if (!(L >= MDOOR_MIN && L <= MDOOR_MAX)) { toast(`ドアの幅は${MDOOR_MIN}〜${MDOOR_MAX}mで描いてください（いま${L.toFixed(2)}m）`); return; }
        const mid = [(PE.p1.p[0] + sn.p[0]) / 2, (PE.p1.p[1] + sn.p[1]) / 2], dMid = (a, b) => { const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = l2 ? Math.max(0, Math.min(1, ((mid[0] - a[0]) * (b[0] - a[0]) + (mid[1] - a[1]) * (b[1] - a[1])) / l2)) : 0; return Math.hypot(a[0] + (b[0] - a[0]) * t - mid[0], a[1] + (b[1] - a[1]) * t - mid[1]); };
        if (sn.free && !sn.ok) { toast('もう一方の端も、壁の上か角で押してください'); return; }
        if (c.F.xy.some((v, i) => dMid(v, c.F.xy[(i + 1) % c.F.xy.length]) < 0.1)) { toast('外壁には「＋窓を足す」「＋玄関ドアを足す」を使ってください'); return; }
        const bare = sn.free && !peWalls(c).some(([a, b]) => dMid(a, b) < 0.1); // 下に間仕切りがない所：建具のない境目（仕切らない）を最初の種類にする
        const p1 = PE.p1.p; PE.p1 = PE.hov = null; PE.sel = null; if (pushDoor(c.b, PE.k, llOf(...c.R.fromR(...p1)), llOf(...c.R.fromR(...sn.p)))) PE.sel = { d: [(p1[0] + sn.p[0]) / 2, (p1[1] + sn.p[1]) / 2] }, toast(bare ? `${PE.k + 1}階に境目の点線を足しました（幅${L.toFixed(2)}m）。ドアや開口にするときは、下で種類を選んでください` : `${PE.k + 1}階にドアを足しました（幅${L.toFixed(2)}m）`); if (bare && PE.sel?.d) { const c2 = peCtx(), d = c2 && peDoor(c2); if (d) setDoor(c.b, c2.R, d, { t: 'none' }); } renderParts(c.b); return;
      }
      if (q.h != null) return;
      if (q.d != null) { const d = c.R.allDoors.find((v) => v.k === PE.k && v.n === Number(q.d)); PE.sel = d ? { d: d.m.slice() } : null; } else if (q.w != null) PE.sel = { w: Number(q.w) }; else if (q.r != null) { const r = c.R.rooms[Number(q.r)]; PE.sel = r ? { r: [r.lx, r.ly], at: W(q.p) } : null; } else PE.sel = null;
      if ($('roomBox').hidden) drawPlanEd(); else renderRoomBox(c.b); if (q.d != null) $('roomBox').querySelector('li.rm-on')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }

  // ---------- エアコンの設定（冷暖房負荷の設定 cfg.rm に保存） ----------
  const rmCfg = (cfg) => {
    const r = cfg.rm && typeof cfg.rm === 'object' ? cfg.rm : (cfg.rm = {});
    if (!['room', 'whole'].includes(r.mode)) r.mode = 'room';
    if (!r.ac || typeof r.ac !== 'object') r.ac = {};
    if (!r.wkw || typeof r.wkw !== 'object') r.wkw = {};
    if (!Array.isArray(r.whole)) r.whole = null;
    if (!r.op || typeof r.op !== 'object') r.op = {};
    for (const k of ['main', 'bed', 'kid']) if (!okOp(r.op[k])) r.op[k] = SCHED_DEF[k].map((x) => x.slice());
    return r;
  };
  /** エアコンを置く部屋と能力。部屋ごと：居室（LDK・寝室・子供部屋）に1台ずつ（外せる）。家全体：LDKと、ほかの階の廊下・ホールなどに1台ずつ（階の数まで。2階建ては2台、3階建ては3台） */
  /** 家全体のときに置けるエアコンの台数：階の数（2〜3台） */
  const wholeMax = (R) => Math.max(2, Math.min(3, new Set(R.rooms.map((r) => r.k)).size)); // 初期値の台数（各階に1台）
  const WHOLE_CAP = 6; // 家全体のときに足せる台数の上限
  function acUnits(R, rc) {
    moveAcKeys(rc, R.rooms);
    const sizeOf = (v, area) => AC_SIZES.find((s) => s[1] === v) || acFor(area);
    const runs = (key, def) => { const f = (cool) => { const q = acRaw(rc, key, cool); return { op: okOp(q.op) ? q.op : null, hm: okHm(q.hm) ? q.hm : null, std: def ? def[cool ? 'c' : 'h'] : null }; }; return { h: f(false), c: f(true) }; }; // h：冬（暖房）・c：夏（冷房）の運転時間。std：省エネ基準の時間割 [平日, 休日]（時間を変えていない部屋で使う）
    if (rc.mode === 'whole') {
      let keys = (rc.whole || []).filter((key) => R.rooms.some((r) => r.key === key));
      if (!rc.whole) {
        const byA = R.rooms.filter((r) => !r.dead && !r.void).sort((p, q) => q.area - p.area), main = R.rooms.find((r) => roomKind(r.name) === 'main') || byA[0];
        keys = main ? [main.key] : [];
        const ks = [...new Set(R.rooms.map((r) => r.k))].filter((k) => k !== main?.k);
        // ほかの階に1台ずつ（寝室の多い階から。3階建てなら合わせて3台）：廊下・ホール・階段のいちばん広い部屋、なければいちばん広い部屋
        for (const kk of ks.sort((p, q) => R.rooms.filter((r) => r.k === q && roomKind(r.name) === 'bed').length - R.rooms.filter((r) => r.k === p && roomKind(r.name) === 'bed').length)) {
          const on = R.rooms.filter((r) => r.k === kk && !r.dead && !r.void), pick = on.filter((r) => ['hall', 'stair'].includes(roomKind(r.name))).sort((p, q) => q.area - p.area)[0] || on.sort((p, q) => q.area - p.area)[0];
          if (pick) keys.push(pick.key);
        }
      }
      return keys.slice(0, rc.whole ? WHOLE_CAP : wholeMax(R)).map((key) => { const r = R.rooms.find((q) => q.key === key), served = R.rooms.filter((q) => q.k === r.k && !q.dead).reduce((t, q) => t + q.area, 0); return { r, s: sizeOf(rc.wkw[key], served), kind: 'whole', served, ...runs(key, null) }; }); // op：1台ずつ変えた運転の時間帯（なければ建物全体の間歇運転の時間帯）
    }
    return R.rooms.filter((r) => rc.ac[r.key]?.on ?? isLiving(r.name)).map((r) => ({ r, s: sizeOf(rc.ac[r.key]?.kw, r.area), kind: r.name === '子供部屋' ? 'kid' : roomKind(r.name) === 'bed' ? 'bed' : 'main', served: r.area })).map((u) => ({ ...u, ...runs(u.r.key, STD_AC[u.kind]) })); // 運転する時間帯：部屋ごと（変えていなければ、部屋の種類ごとの省エネ基準の時間割）
  }
  /** エアコンの3Dの位置：窓の向かいの内壁（自動）か、選んだ壁。pos：壁の左（西・南）から右（東・北）へ 0〜100% */
  function acPlace(R, u, o = {}) {
    const r = u.r, F = R.floors.find((f) => f.k === r.k); if (!F) return null;
    const [x0, y0, x1, y1] = r.bbox; let wall = o.wall && o.wall !== 'auto' ? o.wall : null;
    if (!wall) { const w = r.wins.find((q) => !q.door); wall = !w ? 'n' : Math.abs(w.ax) > Math.abs(w.ay) ? (w.ax > 0 ? 'e' : 'w') : (w.ay > 0 ? 'n' : 's'); }
    const t = Math.max(0, Math.min(1, (Number.isFinite(o.pos) ? o.pos : 50) / 100)), ins = 0.25, h = wall === 'n' || wall === 's';
    // 出っ張りのある部屋では、部屋を囲む長方形の端が建物の外になることがあるので、実際の壁の線に付ける。dep：図で押した壁の位置（dw と同じ壁のときだけ使う）
    const sp = acSpot(r, wall, h ? x0 + (x1 - x0) * t : y0 + (y1 - y0) * t, o.dw === wall && Number.isFinite(o.dep) ? (h ? y0 + ((y1 - y0) * o.dep) / 100 : x0 + ((x1 - x0) * o.dep) / 100) : null) || { c: { n: y1, s: y0, e: x1, w: x0 }[wall], v: h ? x0 + (x1 - x0) * t : y0 + (y1 - y0) * t };
    const M = { n: [sp.v, sp.c - ins, 0, -1], s: [sp.v, sp.c + ins, 0, 1], e: [sp.c - ins, sp.v, -1, 0], w: [sp.c + ins, sp.v, 1, 0] }[wall];
    const [x, y] = R.fromR(M[0], M[1]), [nx, ny] = R.fromR(M[2], M[3]);
    return { x, y, nx, ny, z: (F.z1 ?? (F.z0 + 2.4)) - 0.4, wall, k: r.k, rid: r.id, rx: M[0], ry: M[1], rnx: M[2], rny: M[3] }; // rx・ry：部屋の切り分けの座標（間取り図用）
  }
  /**
   * エアコンを、部屋 r の中の点（x, y：部屋の切り分けの座標）にいちばん近い壁に付ける（「部屋ごとの室温」と平面図の画面で共用）。
   * from：動かすエアコン（acUnits の1台）。なければ、その部屋のエアコンを動かすか、新しく足す。返り値：'move'（同じ部屋の中）・'to'（ほかの部屋へ）・'add'、付けられなければ null
   */
  function acPut(b, cfg, R, r, x, y, from) {
    const rc = rmCfg(cfg), units = acUnits(R, rc), keys = () => (rc.whole ? rc.whole.slice() : units.map((u) => u.r.key));
    if (r.dead) { toast('デッドスペースにはエアコンを置けません'); return null; }
    if (roomKind(r.name) === 'store') { toast('収納にはエアコンを置けません'); return null; }
    const u = units.find((q) => q.r.key === r.key);
    if (from && u && from.r.key !== r.key) { toast(`${r.label}にはもうエアコンがあります（1部屋に1台です）`); return null; }
    // いちばん近い実際の壁
    const [x0, y0, x1, y1] = r.bbox, hz = (q) => q.w === 'n' || q.w === 's', dist = (q) => { const [v, c] = hz(q) ? [x, y] : [y, x]; return Math.hypot(c - q.c, Math.max(0, q.a - v, v - q.b)); };
    const near = roomEdges(r).reduce((p, q) => (!p || dist(q) < dist(p) ? q : p), null); if (!near) { toast('壁の近くを押してください'); return null; }
    const wall = near.w, pc = (v, a, c) => Math.round(Math.max(0, Math.min(1, (v - a) / (c - a || 1))) * 1000) / 10, pos = Math.round(hz(near) ? pc(x, x0, x1) : pc(y, y0, y1)), dep = hz(near) ? pc(near.c, y0, y1) : pc(near.c, x0, x1);
    if (from && from.r.key !== r.key) { // 選んだエアコンを、ほかの部屋へ移す（運転する時間は引き継ぐ。能力は部屋の広さの目安）
      const f = from.r.key;
      if (rc.mode === 'whole') { rc.whole = keys().map((q) => (q === f ? r.key : q)); rc.wpos ||= {}; rc.wpos[r.key] = { wall, pos, dw: wall, dep }; for (const g of ['wop', 'whm', 'wopC', 'whmC', 'wsep']) if (rc[g]?.[f]) rc[g][r.key] = rc[g][f]; else if (rc[g]) delete rc[g][r.key]; }
      else { const o = rc.ac[f] || {}, nw = { ...(rc.ac[r.key] || {}), on: true, wall, pos, dw: wall, dep, op: from.h.op }; for (const g of ['hm', 'opC', 'hmC', 'sep']) { delete nw[g]; if (o[g] !== undefined) nw[g] = o[g]; } rc.ac[r.key] = nw; rc.ac[f] = { ...o, on: false }; }
      saveLoadCfg(b, cfg); toast(`${from.r.label}のエアコンを${r.label}へ移しました`); return 'to';
    }
    if (!u && rc.mode === 'whole' && keys().length >= WHOLE_CAP) { toast(`家全体のエアコンは${WHOLE_CAP}台までです`); return null; }
    if (rc.mode === 'whole') { rc.wpos ||= {}; rc.wpos[r.key] = { ...(rc.wpos[r.key] || {}), wall, pos, dw: wall, dep }; if (!u) rc.whole = [...keys(), r.key]; } else rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: true, wall, pos, dw: wall, dep };
    saveLoadCfg(b, cfg); toast(u ? `${r.label}のエアコンを動かしました` : `${r.label}にエアコンを足しました`); return u ? 'move' : 'add';
  }
  /** エアコンを外す */
  function acOff(b, cfg, R, r) {
    const rc = rmCfg(cfg), units = acUnits(R, rc);
    if (rc.mode === 'whole') rc.whole = (rc.whole ? rc.whole.slice() : units.map((u) => u.r.key)).filter((k2) => k2 !== r.key); else rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: false };
    saveLoadCfg(b, cfg); toast(`${r.label}のエアコンを外しました`);
  }
  function showACs(b, R) {
    try { if (!C.V?.setACs) return; const rc = rmCfg(loadCfg(b)); C.V.setACs(acUnits(R, rc).map((u) => acPlace(R, u, rc.mode === 'whole' ? rc.wpos?.[u.r.key] : rc.ac[u.r.key])).filter(Boolean)); } catch (e) { console.warn(e); }
  }

  // ---------- 部屋ごとの室温の計算と表示（冷暖房負荷の欄の中） ----------
  let rmSeen = false, rmFirst = null; // rmFirst：お客様用の画面を開いたときのエアコンの設定（「最初の設定に戻す」用）{ bid, v }
  let rmView = null; // { mode: 'op'|'free', doy, hour, sel（部屋のキー）, pushed（3Dへ送った日時） }
  // ---- 部屋ごとの室温の間取り図と、3Dの日時をそろえる（片方を動かしたら、もう片方も同じ日時に。日なたの出方が食い違って見えないように） ----
  let rmRedraw = null, sync3 = null, rmMute = false; // rmRedraw：いま出ている間取り図を描き直す。sync3：最後に見た3Dの日時。rmMute：間取り図から3Dへ送っている間（送り返さない）
  const rmYmd = (V) => `${String(S.ymd).slice(0, 4)}${doyYmd(V.doy).slice(4)}`;
  const key3 = () => `${S.ymd}|${S.minutes}`, keyV = (V) => `${V.doy}|${V.hour}`;
  /** 間取り図の日時 → 3D。夜の時刻は3Dに出せない（日の出〜日の入りだけ）ので、日付だけ合わせる */
  const rmTo3d = (V) => {
    rmMute = true;
    try {
      const ymd = rmYmd(V), m = Math.round(V.hour * 60);
      if (ymd !== S.ymd) C.setYmd(ymd); // 日付を変えると、3Dと各欄を作り直す（この欄も作り直されるが、日時・表示の状態は rmView に残る）
      if (S.times && m >= S.times.sunrise && m <= S.times.sunset && m !== S.minutes) C.setMinutes(m);
    } catch (e) { console.warn(e); }
    rmMute = false; sync3 = key3();
  };
  /** 3Dの日時 → 間取り図（3Dの日時が変わったときだけ。30分きざみに丸める） */
  const rmFrom3d = () => {
    if (rmMute) return; const k = key3(); if (k === sync3) return; const first = sync3 == null; sync3 = k; if (first || !rmView || !/^\d{4}-\d{2}-\d{2}$/.test(S.ymd)) return;
    const doy = ymdDoy(S.ymd), hour = Math.min(23.5, Math.round(S.minutes / 30) / 2); if (doy === rmView.doy && hour === rmView.hour) return;
    rmView.doy = doy; rmView.hour = hour; rmView.pushed = keyV(rmView); rmRedraw?.();
  };
  let rmOpen = false, rmPlay = null;
  function roomSection(X) {
    const { b, cfg, env, data, LS, capNow, mS, mV, leakM, kWin, OPQ, ro } = X;
    if (!partsOf(b).length) return null;
    const R = roomsOf(b); if (!R || R.rooms.length < 2) return null;
    const rc = rmCfg(cfg), units = acUnits(R, rc), rooms = R.rooms, n = rooms.length;
    const At = rooms.reduce((t, r) => t + r.area, 0) || 1;
    // 窓・玄関ドアの部屋
    const winRoom = new Map(); for (const r of rooms) for (const w of r.wins) winRoom.set(w.id, r.id);
    const rawWin = data.wins.reduce((t, x) => t + winU(x.w) * x.area * kWin, 0) || 1, kU = LS.parts.win / rawWin;
    const rawDoor = data.doors.reduce((t, x) => t + winU(x.w) * x.area, 0) || 1, kD = LS.parts.door / rawDoor;
    const winA = new Array(n).fill(0), winUA = new Array(n).fill(0), doorUA = new Array(n).fill(0); let winUA0 = 0, doorUA0 = 0;
    for (const x of data.wins) { const r = winRoom.get(x.w.id); const ua = winU(x.w) * x.area * kWin * kU; if (r == null) winUA0 += ua; else { winUA[r] += ua; winA[r] += x.area * kWin; } }
    for (const x of data.doors) { const r = winRoom.get(x.w.id); const ua = winU(x.w) * x.area * kD; if (r == null) doorUA0 += ua; else { doorUA[r] += ua; winA[r] += x.area; } }
    const share = (f) => { const v = rooms.map(f), s = v.reduce((t, q) => t + q, 0); return s > 0 ? v.map((q) => q / s) : rooms.map((r) => r.area / At); };
    const fWall = share((r) => Math.max(0, r.extLen * r.h - winA[r.id])), fArea = rooms.map((r) => r.area / At), fRoof = share((r) => r.roofA), fFloor = share((r) => r.floorA), fOvh = share((r) => r.ovhA);
    const fEnv = share((r) => r.extLen * r.h + r.roofA + r.floorA + r.ovhA), f1 = share((r) => (r.k === R.floors[0].k ? r.area : 0));
    const P = LS.parts;
    const wallUA = rooms.map((r, i) => P.wall * fWall[i]), topUA = rooms.map((r, i) => (P.top + P.lower) * fRoof[i]);
    const UA = rooms.map((r, i) => wallUA[i] + topUA[i] + P.floor * fFloor[i] + (P.ovh + P.gCeil) * fOvh[i] + P.gWall * f1[i] + winUA[i] + winUA0 * fArea[i] + doorUA[i] + doorUA0 * fArea[i] + P.tb * fEnv[i]);
    // カーテン・シャッターを閉めている間に減る分（部屋ごと・1時間ごと）
    const cut = rooms.map(() => new Float32Array(8760));
    for (const x of data.wins) { const r = winRoom.get(x.w.id), ua = winU(x.w) * x.area * kWin * kU; for (let i = 0; i < 8760; i++) { const v = ua * (1 - uF(x.hr, i, x.acc)); if (r != null) cut[r][i] += v; else for (let j = 0; j < n; j++) cut[j][i] += v * fArea[j]; } }
    const C = rooms.map((r) => capNow * 1000 * (r.area / At));
    const vf = rooms.map((r) => r.area * r.h); const vs = vf.reduce((t, v) => t + v, 0) || 1; for (let i = 0; i < n; i++) vf[i] /= vs;
    // 日射（窓・外壁・屋根）は1時間ごとに先に出しておく
    const sol = rooms.map(() => new Float32Array(8760)), solW = rooms.map(() => new Float32Array(8760)); // solW：そのうち窓から入った分
    const etas = data.wins.map((x) => (X.gl && !isDoor(x.w) && !(Number.isFinite(x.w.eta) && x.w.eta > 0 && x.w.eta <= 1) && !GLASS[x.w.gl] ? GLASS[X.gl].eta : winEta(x.w))); // gl：等級の比較で、ガラスを選んでいない窓に使うガラス
    data.wins.forEach((x, k) => { const r = winRoom.get(x.w.id); const tgt = r == null ? null : sol[r]; for (let i = 0; i < 8760; i++) { const v = hrGain(x.hr, i) * etas[k] * solarF(x.hr, i, x.acc) * x.area * kWin; if (tgt) { tgt[i] += v; solW[r][i] += v; } else for (let j = 0; j < n; j++) { sol[j][i] += v * fArea[j]; solW[j][i] += v * fArea[j]; } } });
    for (let j = 0; j < n; j++) { const kw = OPQ * (wallUA[j] + doorUA[j] + doorUA0 * fArea[j]), kr = OPQ * topUA[j]; for (let i = 0; i < 8760; i++) sol[j][i] += kw * data.opq.wall[i] + kr * data.opq.roof[i]; }
    // 人・家電：家にいる人（人数は建築研究所の標準の生活スケジュール）は、夜（23〜6時）は寝室、ほかの時間はLDK。家電・調理・照明は建築研究所の区分（主たる居室＝LDK、その他の居室＝寝室・子供部屋、非居室＝そのほか）ごとに入れる
    const main = rooms.find((r) => roomKind(r.name) === 'main'), beds = rooms.filter((r) => roomKind(r.name) === 'bed');
    const pplH = briRow(BRI_PEOPLE, cfg.n);
    // 家電（W）は区分ごとの値をその区分の部屋に面積の割合で分け（その区分の部屋がなければ全部の部屋に面積の割合で）、照明（W/㎡）は部屋の面積を掛ける
    const appT = briRooms(BRI_APP, cfg.n), lightT = briRooms(BRI_LIGHT, cfg.n), kOf = (r) => (roomKind(r.name) === 'main' ? 0 : roomKind(r.name) === 'bed' ? 1 : 2);
    const aKind = [0, 1, 2].map((k) => rooms.filter((r) => !r.dead && kOf(r) === k).reduce((t, r) => t + r.area, 0));
    const aIn = rooms.filter((r) => !r.dead).reduce((t, r) => t + r.area, 0) || 1, fIn = rooms.map((r) => (r.dead ? 0 : r.area / aIn)); // 人・家電の熱はデッドスペースには出ない
    const inner = (h, r, T) => {
      const pS = pplH[h] * psnS(T);
      let g = 0;
      if (!r.dead) { const k = kOf(r); g += lightT[k][h] * r.area + (appT[k][h] * r.area) / aKind[k]; for (const q of [0, 1, 2]) if (!(aKind[q] > 0)) g += appT[q][h] * fIn[r.id]; }
      const night = h >= 23 || h < 6;
      if (night && beds.length) g += beds.includes(r) ? pS / beds.length : 0;
      else if (main) g += r === main ? pS : 0;
      else g += pS * fIn[r.id];
      return g;
    };
    const innerTabs = [season.tH, season.tC, (season.tH + season.tC) / 2].map((T) => rooms.map((r) => Array.from({ length: 24 }, (_, h) => inner(h, r, T)))); // [暖房期, 冷房期, 冷暖房しない月]
    // 部屋どうしのつながり
    const links = [];
    for (const L of R.links) {
      if (L.vert) { const g = U_FLOOR * Math.max(0, L.vA - L.openA); if (g > 0 || L.openA > 0) links.push({ a: L.a, b: L.b, G: g, area: g / U_FLOOR, ...(L.openA > 0 ? { hole: L.openA, lo: L.lo, hi: L.hi } : {}) }); continue; }
      const dw = R.doors.filter((d) => (d.r1 === L.a && d.r2 === L.b) || (d.r1 === L.b && d.r2 === L.a)).reduce((t, d) => t + d.w, 0);
      const h = rooms[L.a].h; const g = U_PART * Math.max(0, L.wallL - dw) * Math.max(2.2, h - CEIL_GAP);
      if (g > 0) links.push({ a: L.a, b: L.b, G: g, area: g / U_PART });
    }
    R.doors.forEach((d) => links.push({ a: d.r1, b: d.r2, G: 0, door: { id: d.id, w: d.w } }));
    // 熱をためる部分を、部屋ごとに「外壁・天井・床・間仕切りなど・家具」に分ける（空気とは別の温度で動く）。熱容量は建物全体の内訳を、外壁・屋根・床の面積と床面積の割合で分ける。
    // 室内の空気との間の熱の伝わりやすさ（W/㎡K）＝1÷（室内側の表面熱伝達抵抗＋板の厚さの半分の熱抵抗）。表面熱伝達抵抗は省エネ基準の値（壁0.11・天井0.09・床0.15）。
    // 板：壁は石こうボード12.5mm、天井は9.5mm（熱伝導率0.22）、床は合板・フローリング計40mm（0.16）、土間コンクリートは100mm（1.6）。家具は建築研究所の値（熱容量×0.00022 W/K）。
    // 外気との間は、その部位の熱の逃げ（U値×面積）が今までと同じになるように決める。面積がない・小さい部位の熱容量は「間仕切りなど」に入れる。
    // 窓から入った日射は、建築研究所の計算と同じく家具に5割、残りの5割を床（外に面した床のない部屋は間仕切り・床組など）に入れる
    const KS = { wall: 1 / (0.11 + 0.0125 / 0.22 / 2), ceil: 1 / (0.09 + 0.0095 / 0.22 / 2), floor: 1 / (0.15 + 0.04 / 0.16 / 2), slab: 1 / (0.15 + 0.1 / 1.6 / 2) };
    const KSF = { wall: 0.11 * KS.wall, ceil: 0.09 * KS.ceil, floor: 0.15 * KS.floor, slab: 0.15 * KS.slab }; // 表面の温度が、空気と板の中心のどのあたりか（体感の温度用）
    const mass = X.capP ? rooms.map((r, i) => {
      const cp = X.capP, nodes = []; let cIn = cp.inner * 1000 * fArea[i], uaM = 0;
      const add = (Cn, area, key, ua, sf) => { const Kin = KS[key] * area; if (Cn > 0 && area > 0.5 && Kin > ua * 1.2) { nodes.push({ C: Cn, Kin, Kout: ua > 0 ? 1 / (1 / ua - 1 / Kin) : 0, sf, aw: area, ks: KSF[key] }); uaM += ua; return true; } cIn += Cn; return false; };
      add(cp.wall * 1000 * fWall[i], Math.max(0, r.extLen * r.h - winA[i]), 'wall', wallUA[i], 0);
      add(cp.ceil * 1000 * fRoof[i], r.roofA, 'ceil', topUA[i], 0);
      const hasFloor = add((cp.floor * fFloor[i] + cp.doma * f1[i]) * 1000, r.floorA, cp.doma > 0 && f1[i] > 0 ? 'slab' : 'floor', P.floor * fFloor[i], 0.5);
      const aPart = links.reduce((t, L) => t + (L.area && (L.a === i || L.b === i) ? L.area : 0), 0) || r.area;
      if (cIn > 0) nodes.push({ C: cIn, Kin: KS.wall * aPart, Kout: 0, sf: hasFloor ? 0 : 0.5, aw: aPart, ks: KSF.wall });
      const cF = cp.furn * 1000 * fArea[i]; if (cF > 0) nodes.push({ C: cF, Kin: 0.00022 * cF, Kout: 0, sf: 0.5 });
      return { nodes, uaM };
    }) : null;
    // パイプファン：「エアコンと同じ」は、両側の部屋のエアコン（なければ同じ階、それもなければ家のどれか）が動いている時間
    const fans = R.doors.filter((d) => d.fan).map((d) => { const ids = units.map((u) => u.r.id), near = ids.filter((i) => i === d.r1 || i === d.r2), fl = units.filter((u) => u.r.k === d.k).map((u) => u.r.id); return { d, f: d.fan, src: near.length ? near : fl.length ? fl : ids }; }), fanOf = new Map(fans.map((x) => [x.d.id, x]));
    const fanOnAt = (x, h, acOn) => fanRuns(x.f, h, x.src.some((i) => acOn[i]));
    const seasonOf = (i) => { const mo = DOY_MONTH[Math.floor(i / 24)], tr = roomTemp(mo); return tr == null ? { heat: false, cool: false } : { heat: !isCoolM(mo), cool: isCoolM(mo) }; };
    // 換気の分け方：給気は居室（LDK・寝室・子供部屋）へ容積の割合で、居室を通った空気は排気の部屋（浴室・洗面室・トイレ）へ、すき間風は外まわりの面積の割合で。
    // 居室か排気の部屋がない間取りは、これまでどおり換気・すき間風を容積の割合で分ける（ventH・vf）
    const volOf = (r) => r.area * r.h, isSup = (r) => isLiving(r.name), isExh = (r) => roomKind(r.name) === 'wet' || r.name === 'トイレ';
    const sumSup = rooms.filter(isSup).reduce((t, r) => t + volOf(r), 0), sumExh = rooms.filter(isExh).reduce((t, r) => t + volOf(r), 0);
    const ventSplit = sumSup > 0 && sumExh > 0 ? {
      ventM: (mS * 1.006) / 3.6, ventT: (mV * 1.006) / 3.6,
      vfM: rooms.map((r) => (isSup(r) ? volOf(r) / sumSup : 0)), vfX: rooms.map((r) => (isExh(r) ? volOf(r) / sumExh : 0)), vfL: fEnv,
      leakH: (i, Tm) => (leakM(Tm - data.temp[i], DOY_MONTH[Math.floor(i / 24)]) * 1.006) / 3.6,
    } : {};
    // 冷房能力のうち顕熱に使える割合（顕熱比）：その月の顕熱÷（顕熱＋潜熱）。下限は省エネ基準のルームエアコンの冷房負荷最小顕熱比0.4。潜熱の割合が分からないときは0.8
    const shfM = X.latM ? X.latM.map((l) => Math.max(SHF_MIN, 1 / (1 + l))) : new Array(12).fill(0.8);
    const sch = (u) => (h, cool, hol) => acOnAt(u, cfg, h, !!cool, !!hol);
    const acHours = (u, cool, hol) => (hol == null ? acTxt(u, cfg, !!cool) : `${acIsStd(u, cfg, !!cool) ? (hol ? '休日 ' : '平日 ') : ''}${opTxt(acSlots(u, cfg, !!cool, hol))}`); // hol を渡すと、その日（平日か休日）の時間
    const unitTxt = (u) => (acOwn(u) || u.h.std ? acBoth(u, cfg) : '建物全体の時間帯'); // 稼働時間の表示（例：6〜9時・17〜23時。夏と冬が違えば両方）
    const M = {
      n, rooms, doors: R.doors, UA, cut, C, vf, links, temp: data.temp, whole: rc.mode === 'whole', tH: season.tH, tC: season.tC, tUp: cfg.tUp, tStart: season.tH,
      ventH: (i, Tm) => ((mS + leakM(Tm - data.temp[i], DOY_MONTH[Math.floor(i / 24)])) * 1.006) / 3.6,
      ...ventSplit,
      gain: (i, r) => { const ss = seasonOf(i); return sol[r][i] - (mass ? solW[r][i] : 0) + innerTabs[ss.heat ? 0 : ss.cool ? 1 : 2][r][i % 24]; },
      season: seasonOf,
      ...(fans.length ? { fan: (id, h, acOn) => { const x = fanOf.get(id); return x && fanOnAt(x, h, acOn) ? fanG(x.f) : 0; } } : {}),
      acK: AC_K, ac: units.map((u) => ({ r: u.r.id, capH: u.s[2] * 1000, capC: u.s[1] * 1000, slots: sch(u) })),
      shf: (i) => shfM[DOY_MONTH[Math.floor(i / 24)] - 1], // 冷房は、能力のうち顕熱に使える分だけ
      ...(mass ? { mass: mass.map((x) => x.nodes), UA: UA.map((u, i) => u - mass[i].uaM), Cair: rooms.map((r) => r.area * r.h * 1.2 * 1006), solM: (i, r) => solW[r][i], winS: rooms.map((r, i) => ({ A: winA[i], ua: winUA[i] + doorUA[i] })) } : {}),
    };
    if (X.tMode) return simulateRooms({ ...M, mode: X.tMode }).T; // 断熱等級の見比べ用：室温だけ
    const op = simulateRooms({ ...M, mode: 'op' });
    const sumQ = () => {
      const q = { mon: Array.from({ length: 12 }, () => ({ heat: 0, coolS: 0 })), hA: new Float32Array(8760), cA: new Float32Array(8760), byRoom: rc.mode !== 'whole' };
      if (fans.length) { // パイプファンの電気（kWh）
        const on = new Uint8Array(n); for (const M2 of q.mon) M2.fan = 0;
        for (let i = 0; i < 8760; i++) { const ss = seasonOf(i); if (!ss.heat && !ss.cool) continue; on.fill(0); for (const a of M.ac) if (a.slots(i % 24, ss.cool, isHol(i))) on[a.r] = 1; for (const x of fans) if (fanOnAt(x, i % 24, on)) q.mon[DOY_MONTH[Math.floor(i / 24)] - 1].fan += x.f.w / 1000; }
      }
      for (let i = 0; i < 8760; i++) { let h = 0, c = 0; for (let r = 0; r < n; r++) { const v = op.Q[r][i]; if (v > 0) h += v; else c -= v; } q.hA[i] = h; q.cA[i] = c; const M2 = q.mon[DOY_MONTH[Math.floor(i / 24)] - 1]; M2.heat += h / 1000; M2.coolS += c / 1000; }
      return q;
    };
    const sunOff = () => { const y = simulateRooms({ ...M, mode: 'op', solM: undefined, gain: (i, r) => { const ss = seasonOf(i); return sol[r][i] - solW[r][i] + innerTabs[ss.heat ? 0 : ss.cool ? 1 : 2][r][i % 24]; } }), m = Array.from({ length: 12 }, () => ({ h: 0, c: 0 })); for (let i = 0; i < 8760; i++) { const x = m[DOY_MONTH[Math.floor(i / 24)] - 1]; for (let r = 0; r < n; r++) { const v = y.Q[r][i]; if (v > 0) x.h += v / 1000; else x.c -= v / 1000; } } return m; }; // 窓の日射を0にしたときの、月ごとの冷暖房の量
    if (X.qOnly) return { q: sumQ() }; // C値・断熱等級の比較用：間歇運転の冷暖房の量だけ
    const free = simulateRooms({ ...M, mode: 'free' });
    const dW = typicalDay(data.temp.h24, 1, DOY_MONTH), stM = nearestMetpv(S.target.lat, S.target.lng), dS = SUMMER_DAY[stM.code] ? ymdDoy(`${HEAT_YEAR}-${SUMMER_DAY[stM.code]}`) : typicalDay(data.temp.h24, 8, DOY_MONTH);
    if (!rmView) { rmView = { mode: 'op', doy: dW, hour: 6, sel: main?.key || rooms[0].key }; rmView.pushed = keyV(rmView); } // pushed：最初の日時は3Dへ送らない（動かしたときから3Dとそろえる）
    // A3資料：1月6日（冬の寒い朝の例）の朝6時の部屋ごとの室温を、各階の平面図の上に出す（間歇運転。お客様用の画面では作らない）
    const a3 = ro ? null : (() => {
      const h = 6, i = ymdDoy(`${HEAT_YEAR}-01-06`) * 24 + h, ss = seasonOf(i), on = new Uint8Array(n), next = []; // 6時ちょうどの室温は、その前の1時間（5〜6時）の結果なので、エアコン・ドアも5〜6時の状態で描く。next：6時からつける部屋
      if (ss.heat || ss.cool) for (const a of M.ac) { if (a.slots(h - 1, ss.cool, isHol(i))) on[a.r] = 1; else if (a.slots(h, ss.cool, isHol(i))) next.push(rooms[a.r].label); }
      const temps = new Map(rooms.map((r) => [r.id, op.T[r.id][i]])), closed = new Map(R.allDoors.map((d) => [d.id, d.t !== 'none' && d.id != null && doorClosed(d, rooms, on, M.whole)]));
      const acMarks = units.map((u) => { const q = acPlace(R, u, (rc.mode === 'whole' ? rc.wpos?.[u.r.key] : rc.ac[u.r.key]) || {}); return q && { ...q, on: !!on[u.r.id], season: ss.heat ? 'heat' : ss.cool ? 'cool' : null }; }).filter(Boolean);
      return {
        name: '1月6日 朝6時', next, out: data.temp.clock[i], scale: [5, 10, 15, 20].map((t) => [t, tColor(t)]), north: R.toR ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 38 38" class="rnorth">${northMark(northR(R), 19, 19, 1)}</svg>` : '',
        floors: R.floors.map((F) => ({ name: `${F.k + 1}階`, svg: planSvg(R, F.k, { print: true, temps, closed, wins: true, acMarks, w: R.floors.length > 2 ? 270 : 380, h: 300 }).innerHTML })),
        on: units.filter((u) => on[u.r.id]).map((u) => u.r.label), units: units.map((u) => `${u.r.label}（${u.s[0]}畳用）`), sched: rc.mode === 'whole' && units.every((u) => !acOwn(u)) ? opLabel(cfg) : units.map((u) => `${u.r.label} ${unitTxt(u)}`).join('、'),
      };
    })();
    // ---- 表示 ----
    const box = el('details', 'heat-box load-box rm-box'); box.open = rmOpen || (ro && !rmSeen); // お客様用の画面では、はじめから開いておく（一度閉じたら閉じたまま）
    const sm = el('summary', 'heat-title load-title'); sm.append(el('span', null, '部屋ごとの室温（目安）'), el('span', 'load-sumval', `${rooms.filter((r) => !r.dead).length}部屋・エアコン${units.length}台`)); box.append(sm);
    box.addEventListener('toggle', () => { rmOpen = box.open; rmSeen = true; if (box.open) grFill(); if (!box.open && rmPlay) { clearInterval(rmPlay); rmPlay = null; } });
    box.addEventListener('click', (ev) => ev.stopPropagation());
    const body = el('div'); box.append(body);
    const V = rmView, selR = () => rooms.find((r) => r.key === V.sel) || main || rooms[0];
    const at = (arr, doy, hr) => { const i = doy * 24 + Math.floor(hr), f = hr - Math.floor(hr), a = arr[Math.min(8759, i)], c = arr[Math.min(8759, i + 1)]; return a + (c - a) * f; };
    const ctl = el('div', 'row wrap rm-ctl');
    const mb = (m, t) => { const x = el('button', `mini${V.mode === m ? ' on' : ''}`, t); x.type = 'button'; x.addEventListener('click', () => { V.mode = m; draw(); }); return x; };
    /** エアコンの設定を変えたら、「エアコンなし」の表示のままにしない */
    const toOp = () => { if (V.mode === 'op') return; V.mode = 'op'; toast('「間歇運転」の表示に切り替えました'); };
    const bOp = mb('op', '間歇運転'), bFree = mb('free', 'エアコンなし');
    const dIn = el('input'); dIn.type = 'date'; dIn.min = `${HEAT_YEAR}-01-01`; dIn.max = `${HEAT_YEAR}-12-31`; dIn.setAttribute('aria-label', '日付');
    dIn.addEventListener('change', () => { if (dIn.value) { V.doy = ymdDoy(dIn.value); draw(); } });
    const qd = (t, d) => { const x = el('button', 'mini', t); x.type = 'button'; x.addEventListener('click', () => { V.doy = d; draw(); }); return x; };
    const days = el('span', 'rm-days'); days.append(qd('冬の代表日', dW), qd('夏の代表日', dS));
    ctl.append(bOp, bFree, dIn, days);
    const ctl2 = el('div', 'row wrap rm-ctl rm-tbar'), ctlAc = el('div', 'row wrap rm-ctl'); // ctl2：時刻・再生（間取り図のすぐ上。「エアコンなし」のボタンと離して、押し間違いを防ぐ）
    const tIn = el('input'); tIn.type = 'range'; tIn.min = '0'; tIn.max = '23.5'; tIn.step = '0.5'; tIn.setAttribute('aria-label', '時刻');
    const tLab = el('b', 'rm-time');
    // 0時をまたぐときは日付も動かす（同じ日の0時へ戻ると、前の晩の室温になり、急に変わったように見えるため）。年末と年始はつなげる
    const shiftH = (d) => { const t = (V.doy * 24 + V.hour + d + 8760) % 8760; V.doy = Math.floor(t / 24); V.hour = t - V.doy * 24; };
    let drawQ = 0; const drawSoon = () => { if (!drawQ) drawQ = requestAnimationFrame(() => { drawQ = 0; draw(); }); }; // 指で動かしている間に描き直しがたまらないように
    tIn.addEventListener('input', () => { V.hour = Number(tIn.value); drawSoon(); });
    rmRedraw = () => { if (box.isConnected || full) drawSoon(); };
    const play = el('button', 'mini', '▶ 再生'); play.type = 'button';
    const stop = () => { if (rmPlay) { clearInterval(rmPlay); rmPlay = null; if (keyV(V) !== V.pushed) { V.pushed = keyV(V); setTimeout(() => rmTo3d(V), 0); } } play.textContent = '▶ 再生'; };
    play.addEventListener('click', () => { if (rmPlay) { stop(); return; } play.textContent = '❚❚ 一時停止'; let last = 0; rmPlay = setInterval(() => { if (!box.isConnected && !full) { stop(); return; } if (document.hidden || performance.now() < last) return; const t0 = performance.now(); shiftH(0.5); draw(); last = performance.now() + (performance.now() - t0); }, 400); }); // 描くのに時間がかかる端末では、かかった分だけ間をあける（固まらないように）
    const step = (d) => { const x = el('button', 'mini', d > 0 ? '+30分' : '−30分'); x.type = 'button'; x.addEventListener('click', () => { shiftH(d); draw(); }); return x; };
    const skyTag = el('span', 'rm-skytag'); // 時刻の横に、その時刻の天気（スクロールしても見えるように）
    ctl2.append(tLab, step(-0.5), step(0.5), play, skyTag, tIn);
    // ---- 断熱等級4・5・6の見比べ：同じ間取り・窓・エアコンのまま、断熱と窓ガラスだけをその等級の値にした室温（電気代の比較表と同じ仕様） ----
    // このプランの等級のボタンは、このプランの計算をそのまま出す。4・5・6のどれでもないプランは「このプラン」のボタンを足す
    const GRS = ['g4', 'g5', 'g6'], own = GRS.includes(cfg.spec) ? cfg.spec : 'own', grKeys = own === 'own' ? ['own', ...GRS] : GRS, ownTxt = ro ? 'この家' : 'このプラン';
    const grName = (k) => (k === 'own' ? ownTxt : GRADE_SPEC[k].name), grT = new Map(); let grBusy = false;
    if (!grKeys.includes(V.grade) || V.gradeB !== b.id) V.grade = own; V.gradeB = b.id;
    /** その等級の室温（まだ計算していなければ計算する） */
    const grCalc = (k, mode) => { if (k === own) return mode === 'op' ? op.T : free.T; const key = `${k}|${mode}`; if (!grT.has(key)) grT.set(key, roomSection({ ...X, ...X.gradeX(k), tMode: mode })); return grT.get(key); };
    const grHas = (k, mode) => k === own || grT.has(`${k}|${mode}`);
    /** 表に出す残りの等級を、画面を止めないように1つずつ計算する */
    const grFill = async () => {
      if (grBusy) return; grBusy = true;
      try { for (let k; (k = grKeys.find((q) => !grHas(q, V.mode)));) { await breathe(); if (!box.isConnected && !full) return; grCalc(k, V.mode); } drawGr(); } catch (e) { console.warn(e); } finally { grBusy = false; }
    };
    const ctl3 = el('div', 'row wrap rm-ctl rm-gr'), grBox = el('div', 'rm-grbox');
    ctl3.append(el('b', 'rm-gr-l', '断熱等級'), ...grKeys.map((k) => { const x = el('button', 'mini', k === 'own' ? ownTxt : `${grName(k).replace('等級', '')}${k === own ? `（${ownTxt}）` : ''}`); x.type = 'button'; x._g = k; x.setAttribute('aria-label', k === 'own' ? ownTxt : `断熱${grName(k)}`); x.addEventListener('click', () => { V.grade = k; draw(); }); return x; }));
    // 1年の電気代（間取り図の上）：選んでいる断熱等級・いまのエアコンの設定での金額。計算が済んだら setCosts で受け取る。
    let costs = null; const costBox = el('div', 'rm-cost'), yenR = (v) => `約${Math.round(v).toLocaleString()}円`;
    const costOf = (k) => costs?.get(k === own ? 'own' : k) || null;
    function drawCost() {
      const me = costOf(own), c = costOf(V.grade) || me; costBox.hidden = !me; if (!me) return;
      const k = costOf(V.grade) ? V.grade : own, d = Math.round(c.costI) - Math.round(me.costI);
      costBox.replaceChildren(el('span', 'rm-cost-l', `1年の冷暖房の電気代（${k === 'own' ? ownTxt : `断熱${grName(k)}${k === own ? `・${ownTxt}` : ''}`}）`),
        el('b', null, `${ro ? '時間を決めて運転' : '間歇運転'} ${yenR(c.costI)}`), ...(k === own ? [] : [el('span', 'rm-cost-d', `${ownTxt}より ${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toLocaleString()}円`)]),
        el('span', 'heat-sub', `下の稼働時間・設定温度で計算${units.length ? '' : '（エアコンなし）'}　／　24時間つけっぱなしなら ${yenR(c.cost)}（稼働時間を変えても変わりません）`));
    }
    /** 選んでいる部屋の、等級ごとの室温（間取図の下の表） */
    function drawGr() {
      const r = selR(), tb = el('table', 'rm-grt'), h = el('tr'), d = el('tr');
      h.append(el('th', null, '断熱等級')); d.append(el('th', null, `${R.floors.length > 1 ? `${r.k + 1}階 ` : ''}${r.label}`));
      for (const k of grKeys) {
        const t = grHas(k, V.mode) ? at(grCalc(k, V.mode)[r.id], V.doy, V.hour) : NaN, c = el('td', k === V.grade ? 'on' : null, Number.isFinite(t) ? `${t.toFixed(1)}℃` : '計算中');
        if (Number.isFinite(t)) { c.style.background = tColor(t); c.style.color = tInk(t); }
        const th = el('th', k === V.grade ? 'on' : null, k === 'own' ? ownTxt : grName(k).replace('等級', '')); if (k === own && k !== 'own') th.append(el('small', null, ownTxt));
        for (const x of [th, c]) { x.style.cursor = 'pointer'; x.addEventListener('click', () => { V.grade = k; draw(); }); }
        h.append(th); d.append(c);
      }
      tb.append(h, d);
      if (costs) { // 等級ごとの1年の電気代
        const e = el('tr', 'rm-gr-c'); e.append(el('th', null, ro ? '1年の電気代' : '電気代（年・間歇）'));
        for (const k of grKeys) { const q = costOf(k), c = el('td', k === V.grade ? 'on' : null, q ? yenR(q.costI) : '計算中'); c.style.cursor = 'pointer'; c.addEventListener('click', () => { V.grade = k; draw(); }); e.append(c); }
        tb.append(e);
      }
      grBox.replaceChildren(tb, el('div', 'heat-sub', `間取り・窓の大きさ・エアコンの使い方は同じまま、断熱と窓だけを各等級の想定に変えた目安です。等級4は一般複層ガラス、等級5・6は${gradeGl({}) === 'loweG' ? '日差しの熱を取り入れるLow-E複層ガラス（断熱型）' : '日差しの熱を遮るLow-E複層ガラス（遮熱型）'}を想定しています（${ownTxt}と、ガラスを指定した窓を除く）。一般複層のほうが日差しの熱が多く入るため、冬の昼は等級4のほうが暖かくなる部屋があります。`));
    }
    // エアコンの位置を間取り図の上で直す（当社用）
    // エアコンを間取り図の上で足す・動かす・外す（当社用）。V.acEdit：'move'（足す・動かす）| 'del'（外す）| null
    const acPosOf = (u) => (rc.mode === 'whole' ? rc.wpos?.[u.r.key] : rc.ac[u.r.key]) || {};
    const acB = (m, t, t2) => { const x = el('button', 'mini', t); x.type = 'button'; x.addEventListener('click', () => { V.acEdit = V.acEdit === m ? null : m; V.acSel = null; if (V.acEdit) toOp(); for (const [y, a, a2] of acBs) { y.classList.toggle('on', V.acEdit === y._m); y.textContent = V.acEdit === y._m ? a2 : a; } draw(); }); x._m = m; acBs.push([x, t, t2]); return x; };
    const acBs = []; const acAdd = acB('move', 'エアコンを足す・動かす', '足す・動かすのを終える'), acDel = acB('del', 'エアコンを外す', '外すのを終える');
    for (const [y, a2, a3] of acBs) { y.classList.toggle('on', V.acEdit === y._m); y.textContent = V.acEdit === y._m ? a3 : a2; }
    if (!ro) ctlAc.append(acAdd, acDel);
    const selAC = (rid) => { V.acSel = V.acSel === rooms[rid].key ? null : rooms[rid].key; draw(); }; // 印を押すと選ぶ（もう一度押すとやめる）
    const delAC = (r) => {
      acOff(b, cfg, R, r); V.acSel = null; X.recalc(); showACs(b, R);
    };
    const moveAC = (x, y, id) => {
      const r = id == null ? null : rooms[id]; if (!r) { toast('部屋の中を押してください'); return; }
      const u = units.find((q) => q.r === r);
      if (V.acEdit === 'del') {
        if (!u) { toast(`${r.label}にはエアコンがありません`); return; }
        V.acSel = r.key; draw(); return; // まず選ぶだけ（外すのは、図の上の「外す」のボタン）
      }
      const from = V.acSel ? units.find((q) => q.r.key === V.acSel) : null, res = acPut(b, cfg, R, r, x, y, from); if (!res) return; // 選んでいるエアコンがあれば、それを動かす・移す
      V.acSel = null; if (res === 'move') { showACs(b, R); draw(); } else { X.recalc(); showACs(b, R); }
    };    /** 札を押した時刻（1時間）のON・OFFを入れ替える（毎日同じ時間割として保存） */
    const toggleAC = (rid, hh) => {
      const u = units.find((q) => q.r.id === rid); if (!u) return;
      const h = Number.isInteger(hh) ? hh : Math.floor(V.hour), ss = seasonOf(V.doy * 24 + Math.floor(V.hour));
      if (!(ss.heat || ss.cool)) { toast('冷暖房しない月はエアコンを使いません。冬か夏の日付で切り替えてください'); return; }
      const base = acRunOf(u, ss.cool).hm || hmOf(acSlots(u, cfg, ss.cool, isHol(V.doy * 24))); // 省エネ基準の時間割のままなら、表示している日（平日か休日）の時間割から作る
      const m = base.slice(0, h) + (base[h] === '1' ? '0' : '1') + base.slice(h + 1);
      acSetRun(rc, u.r.key, ss.cool, { op: acRaw(rc, u.r.key, ss.cool).op, hm: m });
      saveLoadCfg(b, cfg); toast(`${u.r.label}のエアコン：${h}〜${h + 1}時を${m[h] === '1' ? 'ON' : 'OFF'}にしました（${ss.cool ? '夏（冷房）' : '冬（暖房）'}の毎日の時間割）`); X.recalc(); showACs(b, R);
    };

    // 間取り図に重ねる日なた（床に日が当たる所）：表示する・しないのボタンと、その時刻の説明
    if (V.sun == null) V.sun = true;
    const sunRow = el('div', 'rm-sunrow'), sunB = el('button', 'mini', ''), sunTx = el('span', 'rm-suntx'); sunB.type = 'button'; sunB.addEventListener('click', () => { V.sun = !V.sun; draw(); }); sunRow.append(sunB, sunTx);
    const sunNote = el('div', 'rm-sunnote', `天気は、過去の平均的な年の気象データ（NEDO）によるものです。使用地点：${stM.name}（物件から約${stM.km.toFixed(1)}km）。室温と電気代も、この天気で計算しています。天気予報ではありません。`);
    const plans = el('div', 'rm-plans'), info = el('div', 'heat-sub rm-info'), acMsg = el('div', 'ac-msg'), winMsg = el('div', 'rm-win'), graph = el('div', 'rm-graph'), legend = el('div', 'rm-legend');
    // 「大きく見る」：マップの上も使って、画面全体に間取り図を出す（閉じると欄の中へ戻す）
    document.querySelectorAll('.rm-full').forEach((x) => x.remove());
    const view = el('div', 'rm-view'), fullB = el('button', 'mini rm-fullbtn', ''); fullB.type = 'button'; fullB.append('⛶ ', el('span', 'rm-fb-sp', '間取り図を'), '大きく見る'); // 「間取り図を」は、スマホ版だけに出す
    let full = null;
    const closeFull = () => { V.full = false; V.fullTop = 0; if (V.seasonDirty) { V.seasonDirty = false; setTimeout(renderWindows, 0); } /* 設定温度を変えたときは、窓ごとの計算と期間・室温の欄も作り直す */ if (!full) return; body.insertBefore(view, body.firstChild); full.remove(); full = null; fullB.hidden = false; document.removeEventListener('keydown', escFull); window.removeEventListener('resize', onRs); draw(); };
    const escFull = (e) => { if (e.key === 'Escape') closeFull(); };
    const onRs = () => { if (full) draw(); else window.removeEventListener('resize', onRs); };
    fullB.addEventListener('click', () => {
      V.full = true;
      full = el('div', 'rm-full'); full.setAttribute('role', 'dialog'); full.setAttribute('aria-label', '部屋ごとの室温（目安）');
      const head = el('div', 'rm-fullhead'), x = el('button', 'mini', '× 閉じる'); x.type = 'button'; x.addEventListener('click', closeFull);
      head.append(el('b', null, '部屋ごとの室温（目安）'), x);
      full.append(head, view); document.body.append(full); fullB.hidden = true; document.addEventListener('keydown', escFull); window.addEventListener('resize', onRs); draw();
      full.scrollTop = V.fullTop || 0; full.addEventListener('scroll', () => { if (full?.isConnected) V.fullTop = full.scrollTop; }, { passive: true }); // 設定を変えて計算し直しても、見ていた位置のまま
    });
    const sched = el('div', 'rm-sched');
    const resetHm = (u, cool) => { acSetRun(rc, u.r.key, cool, { op: acRaw(rc, u.r.key, cool).op }); saveLoadCfg(b, cfg); X.recalc(); showACs(b, R); };
    /** エアコンの稼働時間の表（1台1行・0〜23時の24マス。押すとその1時間を切り替える） */
    // お客様用の画面：設定温度（暖房・冷房）、エアコンごとの「つける時間帯」（2つまで）・「1日中つける・1日中消す」、まとめて「最初の設定に戻す」。
    // 変えた内容は開いている画面だけで、保存も送信もしない（save はお客様用の画面では何もしない）
    // 当社用の画面では、同じ欄で変えた内容をプランの設定として保存する
    const keepSet = () => { toOp(); if (!ro) saveLoadCfg(b, cfg); X.recalc(); if (!ro) showACs(b, R); };
    const vNow = () => JSON.stringify([cfg.rm, season.tH, season.tC, b.userItem?.doors || null]);
    if (ro && rmFirst?.bid !== b.id) rmFirst = { bid: b.id, v: vNow() };
    const setHm = (u, cool, m) => { acSetRun(rc, u.r.key, cool, { op: acRaw(rc, u.r.key, cool).op, hm: m }); keepSet(); };
    const setOp = (u, cool, op2) => { acSetRun(rc, u.r.key, cool, { op: op2 }); keepSet(); };
    const viewSched = () => {
      const w = el('div', 'rm-vac'), ss = seasonOf(V.doy * 24 + Math.floor(V.hour)), cool = ss.cool || (!ss.heat && !!V.setC);
      const bt = (t, on, f) => { const x = el('button', `mini${on ? ' on' : ''}`, t); x.type = 'button'; x.setAttribute('aria-pressed', String(!!on)); x.addEventListener('click', f); return x; };
      const sel = (label, opts, v, f) => { const x = el('select'); x.setAttribute('aria-label', label); for (const [k, t] of opts) { const o = el('option', null, t); o.value = String(k); x.append(o); } x.value = String(v); x.addEventListener('change', () => f(x.value)); return x; };
      w.append(el('b', 'rm-vac-h', ro ? 'エアコンの設定を変えてみる' : 'エアコンの設定'));
      const tr = el('div', 'rm-vac-row'); tr.append(el('b', null, '設定温度'));
      for (const [k, t, lo, hi] of [['tH', '暖房', 16, 28], ['tC', '冷房', 22, 30]]) {
        const vs = new Set([season[k]]); for (let v = lo; v <= hi; v++) vs.add(v);
        const l = el('label', 'inline'); l.append(el('span', null, t), sel(`${t}の設定温度`, [...vs].sort((p, q) => p - q).map((v) => [v, `${v}℃`]), season[k], (v) => { season[k] = Number(v); toOp(); if (ro) { X.recalc(); return; } save(SEASON_KEY, season); if (!full) { renderWindows(); return; } V.seasonDirty = true; X.recalc(); })); tr.append(l);
      }
      w.append(tr);
      if (units.length) { // 運転時間は季節ごと：押した季節の日付に切り替えて、図・表・設定を同じ季節にそろえる
        const row = el('div', 'rm-vac-row rm-vac-ss'), go = (c) => { V.setC = c; if (c ? !ss.cool : !ss.heat) V.doy = c ? dS : dW; draw(); };
        row.append(el('b', null, 'つける時間（冬と夏で別々に決められます）'), bt('冬（暖房）', !cool, () => go(false)), bt('夏（冷房）', cool, () => go(true)));
        if (units.some((u) => acTxt(u, cfg, true) !== acTxt(u, cfg, false))) row.append(bt(`この時間を${cool ? '冬' : '夏'}にも使う`, false, () => { for (const u of units) { const q = acRaw(rc, u.r.key, cool); acSetRun(rc, u.r.key, !cool, q.op || q.hm ? { op: q.op, hm: q.hm } : { hm: hmOf(acSlots(u, cfg, cool, isHol(V.doy * 24))) }); } toast(`${cool ? '冬' : '夏'}も同じ時間にしました`); keepSet(); }));
        w.append(row);
      }
      const hrs = Array.from({ length: 25 }, (_, h) => [h, `${h}時`]);
      for (const u of units.slice().sort((p, q) => p.r.k - q.r.k)) {
        const row = el('div', 'rm-vac-row'), hm = acRunOf(u, cool).hm, runs = acSlots(u, cfg, cool).filter(([a, z]) => a !== z).map((q) => q.slice()), op2 = [0, 1].map((k) => runs[k] || [0, 0]);
        row.append(el('b', null, `${R.floors.length > 1 ? `${u.r.k + 1}階 ` : ''}${u.r.label}`));
        op2.forEach(([a, z], k) => { // 「なし」を選ぶと、その枠は使わない
          const off = a === z, l = el('span', 'rm-vac-t'), ch = (p, q) => { op2[k] = [p, q]; setOp(u, cool, op2.map((x) => x.slice())); };
          l.append(sel(`${u.r.label} つける時刻${k + 1}`, [['x', 'なし'], ...hrs.slice(0, 24)], off ? 'x' : a, (v) => (v === 'x' ? ch(0, 0) : ch(Number(v), off || Number(v) === z ? Math.min(24, Number(v) + 3) : z))));
          if (!off) l.append(el('span', null, '〜'), sel(`${u.r.label} 消す時刻${k + 1}`, hrs.filter(([h]) => h !== a && h > 0), z, (v) => ch(a, Number(v))));
          row.append(l);
        });
        row.append(bt('1日中つける', hm === '1'.repeat(24), () => setHm(u, cool, '1'.repeat(24))), bt('1日中消す', hm === '0'.repeat(24), () => setHm(u, cool, '0'.repeat(24))));
        if (acIsStd(u, cfg, cool)) row.append(el('span', 'heat-sub', `いまは初期設定の時間割（${acTxt(u, cfg, cool)}）。ここで時刻を選ぶと、毎日同じ2つの時間帯に置き換わります`));
        else if (runs.length > 2) row.append(el('span', 'heat-sub', `いまは上の表のとおり ${opTxt(runs)}。ここで時刻を選ぶと、2つの時間帯に置き換わります`));
        w.append(row);
      }
      if (fans.length) { // パイプファン：まとめて動かす・止める、動かす時間
        const row = el('div', 'rm-vac-row'), F0 = fans[0].f, all = (p) => { for (const q of b.userItem.doors || []) if (q.fan) q.fan = { ...okFan(q.fan), ...p }; toOp(); if (!ro) persist(b); X.recalc(); }, off = fans.every((x) => x.f.off);
        const nm = [...new Set(fans.map((x) => { const q = [x.d.r1, x.d.r2].find((i) => !x.src.includes(i) && !['hall', 'stair'].includes(roomKind(rooms[i].name))) ?? x.d.r2; return `${R.floors.length > 1 ? `${x.d.k + 1}階 ` : ''}${rooms[q].label}`; }))];
        row.append(el('b', null, `パイプファン（${nm.join('・')}へ送風）`), bt('動かす', !off, () => all({ off: undefined })), bt('止める', off, () => all({ off: true })));
        if (!off) row.append(sel('ファンを動かす時間', [['ac', FAN_TM.ac], ['all', FAN_TM.all], ...(F0.tm === 'hm' ? [['hm', fanTxt(F0)]] : [])], F0.tm, (v) => all({ tm: v })));
        w.append(row);
      }
      if (!ro) { // エアコンのない居室：ボタン1つで、ホール・階段かエアコンのある部屋とのドアにパイプファンを付ける・外す
        const acIds = new Set(units.map((u) => u.r.id)), other = (d, r) => (d.r1 === r.id ? d.r2 : d.r1);
        const noAc = rooms.filter((r) => isLiving(r.name) && !acIds.has(r.id)).sort((p, q) => p.k - q.k || ROOM_NAMES.indexOf(p.name) - ROOM_NAMES.indexOf(q.name));
        if (noAc.length) w.append(el('div', 'heat-sub', 'エアコンのない部屋：パイプファンで、エアコンのある側の空気を送れます（100㎥/h・エアコンと同じ時間。風量などは「3 間取り」の平面図でドアを押すと変えられます）'));
        for (const r of noAc) {
          const ds = R.doors.filter((d) => d.t !== 'none' && (d.r1 === r.id || d.r2 === r.id) && d.r1 >= 0 && d.r2 >= 0 && d.r1 !== d.r2 && rooms[other(d, r)]);
          const rank = (d) => { const o = rooms[other(d, r)]; return acIds.has(o.id) ? 0 : ['hall', 'stair'].includes(roomKind(o.name)) ? 1 : 2; };
          const has = ds.filter((d) => d.fan), cand = ds.slice().sort((p, q) => rank(p) - rank(q))[0];
          const row = el('div', 'rm-vac-row'); row.append(el('b', null, `${R.floors.length > 1 ? `${r.k + 1}階 ` : ''}${r.label}`));
          if (has.length) row.append(el('span', 'heat-sub', `パイプファンあり（${has.map((d) => `${rooms[other(d, r)].label}から${d.fan.q}㎥/h`).join('・')}）`), bt('外す', false, () => { for (const d of has) setDoor(b, R, d, { fan: null }); toast(`${r.label}のパイプファンを外しました`); }));
          else if (cand) row.append(bt(`＋パイプファン（${rooms[other(cand, r)].label}とのドア）`, false, () => { setDoor(b, R, cand, { fan: { ...FAN_DEF } }); toast(`${r.label}のドアの上にパイプファンを付けました`); }));
          else row.append(el('span', 'heat-sub', 'ほかの部屋とつながるドアがありません（「3 間取り」でドアを足すと付けられます）'));
          w.append(row);
        }
      }
      const last = el('div', 'rm-vac-row');
      if (ro && vNow() !== rmFirst.v) last.append(bt('↺ 最初の設定に戻す', false, () => { const [o, h, c, ds] = JSON.parse(rmFirst.v); if (ds) b.userItem.doors = ds; for (const k of Object.keys(cfg.rm)) delete cfg.rm[k]; Object.assign(cfg.rm, o); season.tH = h; season.tC = c; X.recalc(); }));
      if (!ro) w.append(acResetRow(b, cfg));
      last.append(el('span', 'heat-sub', !ro ? '変えると、室温と間歇運転の電気代（間取り図の上の金額）を計算し直し、このプランの設定として保存します。運転時間は左上の「1つ戻す」で戻せます。設定温度は、すべてのプランに共通です。' : '変えると、室温と「時間を決めて運転」の電気代を計算し直します（設定温度は「24時間つけっぱなし」の電気代にも反映）。この画面だけの設定で、開き直すと元に戻ります。'));
      w.append(last); return w;
    };
    let vsKey = '', vsEl = null;
    const drawSched = () => {
      sched.replaceChildren(); if (!units.length) return;
      const ss = seasonOf(V.doy * 24 + Math.floor(V.hour)), col = ss.heat ? '#e8661c' : ss.cool ? '#1e6fd0' : '#9a9a9a', hNow = Math.floor(V.hour);
      sched.append(el('div', 'heat-sub', `エアコンの稼働時間（${ss.heat ? '暖房の季節' : ss.cool ? '冷房の季節' : '冷暖房しない月：表示だけ'}）${ss.heat || ss.cool ? `　マスを押すと、その1時間のON・OFFが入れ替わります（${ss.cool ? '夏（冷房）' : '冬（暖房）'}の毎日の時間割。もう片方の季節は変わりません）。変えていない部屋は初期設定の時間割（省エネ基準の時間割。寝室の暖房と子供部屋は当社で調整）で、いまは${isHol(V.doy * 24) ? '休日' : '平日'}の時間割を表示しています` : ''}`));
      const tb = el('table', 'rm-sched-t'), cg = el('colgroup'), hr = el('tr');
      cg.append(el('col', 'c-nm')); for (let h = 0; h < 24; h++) cg.append(el('col', 'c-h')); cg.append(el('col', 'c-act')); tb.append(cg); // 列の幅をそろえる（部屋名・24マス・元に戻す）
      hr.append(el('th', 'nm', ''));
      for (let h = 0; h < 24; h++) hr.append(el('th', h === hNow ? 'now' : null, h % 3 === 0 ? String(h) : ''));
      hr.append(el('th', null, '')); tb.append(hr);
      for (const u of units.slice().sort((p, q) => p.r.k - q.r.k || ROOM_NAMES.indexOf(p.r.name) - ROOM_NAMES.indexOf(q.r.name))) { // 1階→2階→3階の順
        const tr = el('tr'), f = sch(u); tr.append(el('th', 'nm', `${R.floors.length > 1 ? `${u.r.k + 1}階 ` : ''}${u.r.label}`));
        for (let h = 0; h < 24; h++) {
          const on = f(h, ss.cool, isHol(V.doy * 24)), td = el('td', h === hNow ? 'now' : null); td.style.background = on ? col : '#fff'; td.title = `${h}〜${h + 1}時 ${on ? 'ON' : 'OFF'}`;
          if (ss.heat || ss.cool) { td.style.cursor = 'pointer'; td.addEventListener('click', () => toggleAC(u.r.id, h)); }
          tr.append(td);
        }
        const last = el('td', 'act');
        if (!ro && (ss.heat || ss.cool) && acRunOf(u, ss.cool).hm) { const x = el('button', 'mini', '元に戻す'); x.type = 'button'; x.addEventListener('click', () => resetHm(u, ss.cool)); last.append(x); }
        tr.append(last); tb.append(tr);
      }
      sched.append(tb);
      if (fans.length && !ro) sched.append(el('div', 'heat-sub', `丸に矢印はパイプファン（${fans.length}か所）：${[...new Set(fans.map((x) => `${x.f.q}㎥/h・${fanTxt(x.f)}`))].join('／')}。設定は「3 間取り」の平面図でドアを押すと変えられます`));
      { const key = `${ss.heat ? 'h' : ss.cool ? 'c' : V.setC ? 'nc' : 'n'}`; if (!vsEl || vsKey !== key) { vsEl = viewSched(); vsKey = key; } sched.append(vsEl); } // 設定を変えたときは欄全体が作り直されるので、ここでは季節だけ見る
    };
    const ctls = el('div', 'rm-ctls'); ctls.append(ctl, ctl3); if (!ro) ctls.append(ctlAc);
    const freeMsg = el('div', 'rm-free'), toB = el('button', 'mini', '間歇運転に切り替える'); toB.type = 'button'; toB.addEventListener('click', () => { V.mode = 'op'; draw(); }); freeMsg.append(el('b', null, 'エアコンなしの室温を表示中'), el('span', null, 'エアコンの設定は反映していません。'), toB);
    view.append(ctls, costBox, acMsg, winMsg, fullB, freeMsg, ctl2, sunRow, sunNote, plans, grBox, sched, info, graph, legend);
    body.append(view);
    function draw() {
      if (keyV(V) !== V.pushed && (!rmPlay || rmYmd(V) === S.ymd)) { V.pushed = keyV(V); setTimeout(() => rmTo3d(V), 0); } // 日付・時刻を動かしたら、3Dも同じ日時に（描き終えてから。再生中に日付が変わったときは、止めたときに合わせる）
      bOp.classList.toggle('on', V.mode === 'op'); bFree.classList.toggle('on', V.mode === 'free'); freeMsg.hidden = V.mode !== 'free' || !units.length;
      dIn.value = doyYmd(V.doy); tIn.value = String(V.hour);
      const hh = Math.floor(V.hour), mm = Math.round((V.hour - hh) * 60);
      tLab.replaceChildren(el('span', 'rm-md', `${doyYmd(V.doy).slice(5).replace('-', '月').replace(/^0/, '')}日（${isHol(V.doy * 24) ? '休日' : '平日'}） `), `${hh}:${String(mm).padStart(2, '0')}`); // 平日・休日：省エネ基準の暖冷房スケジュールの区分（時間割がこの区分で変わる）
      for (const x of ctl3.querySelectorAll('button')) x.classList.toggle('on', x._g === V.grade);
      const T2 = grCalc(V.grade, V.mode), temps = new Map(rooms.map((r) => [r.id, at(T2[r.id], V.doy, V.hour)]));
      const i = V.doy * 24 + hh, ss = seasonOf(i), acOn = new Uint8Array(n);
      if (V.mode === 'op' && (ss.heat || ss.cool)) for (const u of M.ac) if (u.slots(hh, ss.cool, isHol(i))) acOn[u.r] = 1;
      const closed = new Map(R.allDoors.map((d) => [d.id, d.t !== 'none' && d.id != null && doorClosed(d, rooms, acOn, M.whole)]));
      const pw = full ? Math.max(260, Math.min(720, (window.innerWidth > window.innerHeight && R.floors.length > 1 ? window.innerWidth / R.floors.length : window.innerWidth) - 32)) : 260;
      const acMarks = units.map((u) => { const p2 = acPlace(R, u, acPosOf(u)); return p2 && { ...p2, on: V.mode === 'op' && !!acOn[u.r.id], season: V.mode === 'op' ? (ss.heat ? 'heat' : ss.cool ? 'cool' : null) : null }; }).filter(Boolean);
      const fanMarks = V.mode === 'op' ? fans.map((x) => ({ ...x, to: x.src.includes(x.d.r1) ? x.d.r2 : x.src.includes(x.d.r2) ? x.d.r1 : ['hall', 'main', 'stair'].includes(roomKind(rooms[x.d.r1].name)) ? x.d.r2 : x.d.r1, on: (ss.heat || ss.cool) && fanOnAt(x, hh, acOn), season: ss.cool ? 'cool' : 'heat' })) : [];
      const acInfo = V.mode === 'op' ? new Map(units.map((u) => [u.r.id, { on: !!acOn[u.r.id], season: ss.heat ? 'heat' : ss.cool ? 'cool' : null, hours: ss.heat || ss.cool ? acHours(u, ss.cool, isHol(i)) : '冷暖房しない月' }])) : null;
      const toNow = at(data.temp.clock, V.doy, V.hour), outB = el('div', 'rm-out'), outP = el('div', `rm-out-p ${toNow < 10 ? 'cold' : toNow >= 28 ? 'hot' : 'mild'}`); outB.append(outP); // 外気温（拡大画面で目立つように、平面図の上に）
      outP.append(el('span', 'rm-out-l', '外気温'), el('b', null, `${toNow.toFixed(1)}℃`), el('span', 'rm-out-s', ss.heat ? '暖房の季節' : ss.cool ? '冷房の季節' : '冷暖房しない月'));
      let sunP = null; if (V.sun) { try { sunP = sunOnPlan(b, R, V.doy, V.hour, closed, data.sunH); } catch (e) { console.warn(e); } }
      sunB.textContent = `日当たり ${V.sun ? 'ON' : 'OFF'}`; sunB.classList.toggle('on', V.sun); sunB.setAttribute('aria-pressed', String(V.sun));
      sunTx.replaceChildren(); if (V.sun) { const sw = el('i', `rm-sunsw${sunP?.dull ? ' dull' : ''}`); if (sunP && !sunP.dull) sw.style.opacity = sunP.op.toFixed(2); if (sunP?.sky) sunTx.append(el('b', null, sunP.sky)); if (sunP?.any) sunTx.append(sw); sunTx.append(sunP ? sunP.text : ''); } { const t = sunP?.sky ? sunP.sky.slice(0, 2) : ''; skyTag.textContent = t; skyTag.hidden = !t; skyTag.className = `rm-skytag ${sunP?.dull ? 'dull' : ''}`; }
      plans.replaceChildren(outB, ...R.floors.map((F) => { const w = el('div', 'rm-floor'); w.append(el('div', 'heat-sub', `${F.k + 1}階`), planSvg(R, F.k, { temps, closed, sun: sunP, wins: true, sel: selR().id, acs: V.mode === 'op' ? units.map((u) => u.r.id) : [], acInfo, acMarks, fans: fanMarks, onPoint: V.acEdit && !ro ? moveAC : null, onAc: V.acEdit && !ro ? selAC : V.mode === 'op' ? toggleAC : null, onAcMark: V.acEdit && !ro ? selAC : null, acSel: V.acEdit && !ro ? rooms.find((q) => q.key === V.acSel)?.id ?? null : null, w: pw, h: full ? Math.max(380, window.innerHeight - 380) : 0, onWin: V.acEdit ? null : (id) => { V.win = V.win === id ? null : id; draw(); if (V.win) winMsg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, winSel: V.win, onPick: (id) => { V.sel = rooms[id].key; draw(); } })); return w; }));
      winMsg.replaceChildren(); view.insertBefore(winMsg, fullB); if (ro && X.vaHold) plans.after(X.vaHold); { // 図で押した窓のカーテン・シャッター
        const x = V.acEdit ? null : data.wins.find((q) => q.w.id === V.win); winMsg.hidden = !!V.acEdit; winMsg.classList.toggle('on', !!x);
        if (!x) winMsg.append(el('span', 'heat-sub', '図の水色の線（窓）を押すと、その窓のカーテン・ハニカムシェード・シャッター・内窓を変えられます。'));
        else {
          const c = el('button', 'mini', '閉じる'), hd = el('div', 'rm-win-h'); c.type = 'button'; c.addEventListener('click', () => { V.win = null; draw(); }); hd.append(el('b', null, `${winLabel(x.w)}（${dirName(x.g.normalAz)}向き）`), c);
          plans.querySelectorAll('.rm-floor')[R.floors.findIndex((F) => F.k === flIdxOf(b, x.w.h))]?.append(winMsg); // 押した窓の階のすぐ下に出す
          winMsg.append(hd, ...accWinRows(x, () => { if (!ro) { saveWin(); accTags(x.w); document.querySelector(`#winList .win-card[data-wid="${x.w.id}"] > .heat-box`)?.replaceWith(heatPanel(b, x.w, x.g)); } X.recalc(); accDraw(); }), el('div', 'heat-sub', ro ? '変えると、室温と電気代を計算し直します。この画面だけの設定です。' : '変えると、室温と電気代を計算し直し、この窓の設定として保存します。'));
          if (ro && X.vaHold) winMsg.append(X.vaHold); // 押した窓の欄の中に、電気代の見比べも出す
        }
      }
      const r = selR(), to = at(data.temp.clock, V.doy, V.hour), on = V.mode === 'op' && units.some((u) => u.r === r) && acOn[r.id];
      info.textContent = `${V.grade === own ? '' : `【断熱${grName(V.grade)}の場合】`}${r.label}：${temps.get(r.id).toFixed(1)}℃（外気温 ${to.toFixed(1)}℃）${V.mode === 'op' ? (units.some((u) => u.r === r) ? (on ? '・エアコン運転中' : '・エアコン停止中') : '・エアコンなし') : ''}　閉めているドアは太い線、開いているドアは点線、外壁の水色の線は窓、茶色の線は玄関ドアです。部屋を押すと、下のグラフがその部屋になります。${V.mode === 'op' && units.length ? '「エアコンON／OFF」の札を押すと、その時刻の1時間だけ運転を切り替えられます（毎日同じ時間割）。' : ''}`;
      if (V.acEdit === 'move') info.textContent = '終わったら「足す・動かすのを終える」を押します。';
      if (V.acEdit === 'del') info.textContent = '終わったら「外すのを終える」を押します。';
      acMsg.replaceChildren(); acMsg.hidden = !V.acEdit;
      if (V.acEdit) { // 図の上の案内と、選んでいるエアコン
        const su = units.find((q) => q.r.key === V.acSel); if (!su) V.acSel = null;
        acMsg.classList.toggle('on', !!su);
        if (su) acMsg.append(el('b', null, `${su.r.k + 1}階 ${su.r.label}のエアコンを選んでいます（紫）`));
        acMsg.append(el('span', null, V.acEdit === 'move' ? (su ? '付けたい壁の近くを押すと、そこへ動きます。ほかの部屋へも移せます。' : '動かすときは、エアコンの印を押して選んでから、付けたい壁の近くを押します。足すときは、エアコンのない部屋の壁の近くを押します。') : (su ? '' : '外したいエアコンの印を押して選んでください。')));
        if (su && V.acEdit === 'del') { const x = el('button', 'mini pe-del', 'このエアコンを外す'); x.type = 'button'; x.addEventListener('click', () => delAC(su.r)); acMsg.append(x); }
        if (su) { const x = el('button', 'mini', '選ぶのをやめる'); x.type = 'button'; x.addEventListener('click', () => { V.acSel = null; draw(); }); acMsg.append(x); }
      }
      graph.replaceChildren(dayChart(r, V.doy, V.hour)); drawGr(); drawCost(); if (box.open || full) grFill();
      drawSched();
    }
    function dayChart(r, doy, hour) {
      const oT = grCalc(V.grade, 'op'), fT = grCalc(V.grade, 'free'), sA = Array.from({ length: 25 }, (_, h) => oT[r.id][Math.min(8759, doy * 24 + h)]), sB = Array.from({ length: 25 }, (_, h) => fT[r.id][Math.min(8759, doy * 24 + h)]), sO = Array.from({ length: 25 }, (_, h) => data.temp.clock[Math.min(8759, doy * 24 + h)]);
      const all = [...sA, ...sB, ...sO], lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.ceil(Math.max(...all) / 5) * 5 || lo + 5;
      const W = 320, H = 170, l = 30, rr = 8, t = 10, bt = 22, X = (h) => l + ((W - l - rr) * h) / 24, Y = (v) => t + ((H - t - bt) * (hi - v)) / (hi - lo || 1);
      const line = (s, col, dash) => `<polyline points="${s.map((v, h) => `${X(h).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2"${dash ? ' stroke-dasharray="4 3"' : ''} stroke-linejoin="round"/>`;
      let g = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W * 1.4}px;display:block" role="img" aria-label="${xmlEsc(r.label)}の1日の室温">`;
      for (let v = lo; v <= hi; v += 5) g += `<line x1="${l}" x2="${W - rr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e5e5e5"/><text x="${l - 4}" y="${Y(v) + 3.5}" font-size="10" text-anchor="end" fill="#666">${v}</text>`;
      for (let h = 0; h <= 24; h += 6) g += `<text x="${X(h)}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#666">${h}時</text>`;
      if (units.some((u) => u.r === r)) { const u = M.ac.find((q) => q.r === r.id), ss = seasonOf(doy * 24 + 12); if (ss.heat || ss.cool) for (let h = 0; h < 24; h++) if (u.slots(h, ss.cool, isHol(doy * 24))) g += `<rect x="${X(h)}" y="${t}" width="${X(h + 1) - X(h)}" height="${H - t - bt}" fill="#257de0" opacity="0.13"/>`; }
      g += line(sO, '#666', true) + line(sB, '#f47230') + line(sA, '#257de0');
      g += `<line x1="${X(hour)}" x2="${X(hour)}" y1="${t}" y2="${H - bt}" stroke="#191919" stroke-width="1"/>`;
      g += '</svg>';
      const w = el('div'); w.innerHTML = g;
      legend.replaceChildren(el('div', 'heat-sub', `${r.label}の1日${V.grade === own ? '' : `・断熱${grName(V.grade)}の場合`}（${doyYmd(doy).slice(5).replace('-', '/')}）　`));
      const lg = (col, txt, dash) => { const s = el('span', 'rm-lg'); const sw = el('b'); sw.style.borderTop = `2px ${dash ? 'dashed' : 'solid'} ${col}`; s.append(sw, document.createTextNode(txt)); return s; };
      legend.append(lg('#257de0', `間歇運転 ${sA[Math.floor(hour)].toFixed(1)}℃`), lg('#f47230', `エアコンなし ${sB[Math.floor(hour)].toFixed(1)}℃`), lg('#666', `外気温 ${sO[Math.floor(hour)].toFixed(1)}℃`, true));
      { const u = units.find((q) => q.r === r), ss2 = seasonOf(doy * 24 + 12); if (u && (ss2.heat || ss2.cool)) legend.append(el('span', 'heat-sub', `　青い帯：エアコンON（${acHours(u, ss2.cool, isHol(doy * 24))}）`)); }
      return w;
    }
    draw();
    if (V.full && box.isConnected !== undefined) setTimeout(() => { if (!full && V.full) fullB.click(); }, 0); // 計算し直したあとも「大きく見る」のまま
    // ---- エアコンの設定（当社用） ----
    if (!ro) {
      const set = el('div', 'rm-set'); body.append(set);
      const save2 = () => { saveLoadCfg(b, cfg); X.recalc(); showACs(b, R); };
      const r1 = el('div', 'row wrap'), msel = el('select'); msel.setAttribute('aria-label', 'エアコンの置き方');
      for (const [v, t] of [['room', '部屋ごとに1台ずつ'], ['whole', '家全体（少ない台数で）']]) { const o = el('option', null, t); o.value = v; msel.append(o); } msel.value = rc.mode;
      msel.addEventListener('change', () => { rc.mode = msel.value; save2(); if (S.selected?.id === b.id) renderRoomBox(b); });
      r1.append(el('b', null, 'エアコン '), msel); set.append(r1);
      const szSel = (cur, on) => { const s = el('select'); s.setAttribute('aria-label', 'エアコンの能力'); for (const z of AC_SIZES) { const o = el('option', null, `${z[0]}畳用（冷房${z[1]}・暖房${z[2]}kW）`); o.value = String(z[1]); s.append(o); } s.value = String(cur[1]); s.addEventListener('change', () => on(Number(s.value))); return s; };
      const wallSel = (o, on) => { const s = el('select'); s.setAttribute('aria-label', '3Dで付ける壁'); for (const [v, t] of [['auto', '窓の向かい（自動）'], ...[['n', 0, 1], ['e', 1, 0], ['s', 0, -1], ['w', -1, 0]].map(([k, x, y]) => { const [ox, oy] = R.fromR(x, y); return [k, `${dirName(((Math.atan2(ox, oy) * 180) / Math.PI + 360) % 360)}側の壁`]; })]) { const op2 = el('option', null, t); op2.value = v; s.append(op2); } s.value = o?.wall || 'auto'; s.addEventListener('change', () => on({ wall: s.value })); return s; };
      const posIn = (o, on) => { const s = el('input'); s.type = 'range'; s.min = '10'; s.max = '90'; s.step = '5'; s.value = String(o?.pos ?? 50); s.title = '壁の上の位置（3Dの表示だけ）'; s.setAttribute('aria-label', '壁の上の位置'); s.addEventListener('change', () => on({ pos: Number(s.value) })); return s; };
      const ul = el('ul', 'att-list level-list rm-list');
      const hs = (v, on) => { const s = el('select'); s.setAttribute('aria-label', '時刻'); for (let h = 0; h <= 24; h++) { const o = el('option', null, `${h}時`); o.value = String(h); s.append(o); } s.value = String(v); s.addEventListener('change', () => on(Number(s.value))); return s; };
      /** エアコン1台の運転する時間帯（2枠）：冬と夏の2行。家全体で変えていないときは、建物全体の間歇運転の時間帯 */
      const opRow = (u) => {
        const w = el('div');
        for (const cool of [false, true]) {
          const q = acRunOf(u, cool), raw = acRaw(rc, u.r.key, cool), row = el('div', 'row wrap rm-op'), nm = cool ? '夏 ' : '冬 '; w.append(row);
          const back = (t, v) => { const x = el('button', 'mini', t); x.type = 'button'; x.addEventListener('click', () => { acSetRun(rc, u.r.key, cool, v); save2(); }); row.append(x); };
          if (q.hm) { row.append(el('span', 'heat-sub', `${nm}運転（時間ごとに設定）：${opTxt(hmRuns(q.hm))} `)); back('時間帯の入力に戻す', { op: raw.op }); continue; }
          if (acIsStd(u, cfg, cool)) { row.append(el('span', 'heat-sub', `${nm}運転（初期設定の時間割）：${acTxt(u, cfg, cool)} `)); back('時間を自分で決める', { op: OP_DEF.map((x) => x.slice()) }); continue; }
          const a = acSlots(u, cfg, cool).map((x) => x.slice()), put = (j, k, v) => { a[j][k] = v; acSetRun(rc, u.r.key, cool, { op: a }); save2(); };
          row.append(el('span', 'heat-sub', q.op ? `${nm}運転 ` : `${nm}運転（建物全体の時間帯） `));
          a.forEach((sl, j) => { row.append(hs(sl[0], (v) => put(j, 0, v)), el('span', null, '〜'), hs(sl[1], (v) => put(j, 1, v))); if (j === 0) row.append(el('span', null, '・')); });
          if (okOp(raw.op)) back('初期値に戻す', {});
        }
        return w;
      };
      if (rc.mode === 'room') {
        for (const r of rooms.filter((q) => !q.dead && roomKind(q.name) !== 'store' && roomKind(q.name) !== 'wet')) {
          const li = el('li'), o = rc.ac[r.key] || {}, u = units.find((q) => q.r === r);
          const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!u; cb.setAttribute('aria-label', `${r.label}にエアコン`);
          cb.addEventListener('change', () => { rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: cb.checked }; save2(); });
          const lb = el('label', 'check'); lb.append(cb, document.createTextNode(` ${R.floors.length > 1 ? `${r.k + 1}階 ` : ''}${r.label}（${(r.area / TATAMI).toFixed(1)}畳）`));
          li.append(lb);
          if (u) li.append(szSel(u.s, (v) => { rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: true, kw: v }; save2(); }), wallSel(o, (p) => { rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: true, ...p }; save2(); }), posIn(o, (p) => { rc.ac[r.key] = { ...(rc.ac[r.key] || {}), on: true, ...p }; save2(); }), opRow(u));
          ul.append(li);
        }
        set.append(ul, el('p', 'hint', '初期値では浴室・洗面室・トイレ・収納には置きません（間取り図の「エアコンを足す・動かす」で、収納以外の部屋に足せます）。能力は部屋の畳数からの目安です（「〇畳用」の呼び）。壁と位置は3Dの表示だけで、室温の計算には影響しません。'));
        set.append(el('p', 'hint', '運転する時間帯は、部屋ごと・冬と夏ごとに変えられます（部屋ごとの室温と、間歇運転の電気代の計算に使います。開始と終了が同じ枠は使いません）。初期値は、どの部屋も6〜8時・17〜24時です。'));
      } else {
        const keys = units.map((u) => u.r.key);
        for (let j = 0; j < Math.min(WHOLE_CAP, Math.max(wholeMax(R), keys.length + 1)); j++) {
          const li = el('li'), s = el('select'); s.setAttribute('aria-label', `${j + 1}台目を置く部屋`);
          if (j >= 1) { const o = el('option', null, '（置かない）'); o.value = ''; s.append(o); }
          for (const r of rooms.filter((q) => (!q.dead && roomKind(q.name) !== 'store') || keys.includes(q.key))) { const o = el('option', null, `${R.floors.length > 1 ? `${r.k + 1}階 ` : ''}${r.label}`); o.value = r.key; s.append(o); }
          s.value = keys[j] || '';
          s.addEventListener('change', () => { const nk = keys.slice(); if (s.value) nk[j] = s.value; else nk.splice(j, 1); rc.whole = [...new Set(nk.filter(Boolean))]; save2(); });
          li.append(el('span', null, `${j + 1}台目 `), s);
          const u = units[j];
          if (u) { rc.wpos ||= {}; li.append(szSel(u.s, (v) => { rc.wkw[u.r.key] = v; save2(); }), wallSel(rc.wpos[u.r.key], (p) => { rc.wpos[u.r.key] = { ...(rc.wpos[u.r.key] || {}), ...p }; save2(); }), posIn(rc.wpos[u.r.key], (p) => { rc.wpos[u.r.key] = { ...(rc.wpos[u.r.key] || {}), ...p }; save2(); })); li.append(opRow(u)); }
          ul.append(li);
        }
        set.append(ul, el('p', 'hint', `運転する時間帯の初期値は、建物全体の間歇運転の時間帯（${opLabel(cfg)}）です。1台ずつ、冬と夏で別々に変えられます。ドアはトイレ・収納だけ閉め、ほかは開けておく前提です。能力の初期値は、その階の床面積からの目安です。`));
      }
    }
    box.append(el('p', 'hint', `${rc.mode === 'whole' ? `エアコンは${units.map((u) => `${u.r.label}${acOwn(u) ? `（${unitTxt(u)}）` : ''}`).join('・')}に置き、${units.some(acOwn) ? '時間を書いたエアコンはその時間、ほかは' : ''}建物全体の間歇運転の時間帯（${opLabel(cfg)}）だけ運転します。` : `エアコンは${units.length ? units.map((u) => u.r.label).join('・') : '（なし）'}に置き、${units.map((u) => `${u.r.label}は${unitTxt(u)}`).join('、')}だけ運転します。上の冷暖房負荷の「間歇運転」と電気代も、この部屋ごとの運転で計算しています（24時間運転は家全体を冷暖房した場合の計算です）。`}「エアコンなし」は、1年中エアコンを使わず窓も閉めたままの室温（自然室温）です。部屋ごとの室温は目安なので、部屋どうしの比べやすさとして見てください。`));
    const det = el('details', 'heat-note'); det.append(el('summary', null, '計算のしかた'));
    det.append(el('p', 'hint', '間取り図の濃い黄色は窓を通った日差しが床に当たる所、黄色の太線は壁に当たる所、薄い枠線は窓からの光の通り道（床より上を通る光）の想定です。その日時の太陽の位置と、周りの建物・庇・バルコニー・間仕切り・吹き抜けから計算しています。室内の開き戸・引き戸は閉まっているものとします（建具のない開口は日差しを通します）。屋根の軒の出は、庇などとして入力した分だけが入ります。家具・カーテン・すだれなどは考えていません。黄色の濃さは、室温の計算と同じ気象データ（NEDO METPV-20 平均年）の直達日射の強さです。直達日射が120W/㎡に満たない時刻（気象庁の「日照」の基準より弱い）は、曇り（雨を含む）として斜線で示します。「冬の代表日」は1日の平均気温が1月の平均にいちばん近い日（天気は問いません）、「夏の代表日」は8月のうち9〜15時がよく晴れ、平均気温が月の平均に近い日です。気象データは、練馬と東京（北の丸公園）のうち物件に近いほうを使います。'));
    det.append(el('p', 'hint', `外周と間仕切りで囲まれた範囲を部屋にし、建物全体の冷暖房負荷と同じ考え方（熱容量で室温を持ち越す）で、部屋ごとに10分きざみで計算しています。冷房は、室温が設定温度を上回るほど強く運転するものとしているため、日差しや外の暑さが強い時間は、つけていても設定温度より上がります（強まり方は、マンション1戸のLDKの室温の記録に合わせた値）。暖房は、能力の範囲で設定温度に保つものとしています。外壁・天井（屋根）・床・熱橋の熱損失は、建物全体の値を各部屋の外壁の長さ×階の高さ・上に階がない面積・1階の床面積の割合で分け、窓・玄関ドアは付いている部屋に入れます。窓の日射は付いている部屋に、外壁・屋根の日射は分けた熱損失の割合で入れます。部屋の温度は、空気と、熱をためる部分（外壁・天井・床・間仕切りや床組など・家具）を分けて計算します（空気は早く、壁・床・家具は遅れて暖まり、冷めます）。熱容量は建物全体の内訳（天井・外壁・床・間仕切りなど・家具）を、外壁・屋根・床の面積と床面積の割合で各部屋に分け、空気の分（気積×1.2kg/㎥×1,006J/kgK）を足します。空気との間の熱の伝わり方は、室内側の表面熱伝達抵抗（省エネ基準の壁0.11・天井0.09・床0.15㎡K/W）に板の厚さの半分の熱抵抗を足したもの、家具は建築研究所の暖冷房負荷計算プログラムの値（熱容量×0.00022 W/K）です。窓から入った日射は、同じプログラムにならって家具に5割、床（外に面した床のない部屋は間仕切り・床組など）に5割入れます。間取り図の色と数字は空気の温度（室温）です。換気は、外の空気が給気口のある居室（LDK・寝室・子供部屋）に容積の割合で入り、居室を通った空気が排気口のある浴室・洗面室・トイレへ流れて出ていく形にしています（排気の部屋には居室の平均温度の空気が入ります。第一種の熱交換の分は外の空気から引きます）。すき間風は外まわり（外壁・屋根・床）の面積の割合で分けます。居室か浴室・洗面室・トイレのない間取りは、換気・すき間風を容積の割合で分けます。家にいる人数は建築研究所の標準の生活スケジュール（時刻ごと）に合わせ、夜（23〜6時）は寝室、ほかの時間はLDKにいるものとし、家電・調理・照明の熱は、建築研究所の標準の生活スケジュールの区分（主たる居室＝LDK、その他の居室＝寝室・子供部屋、非居室＝そのほかの部屋）ごとに入れます（家電・調理は区分の中で床面積の割合で分け、照明は床面積1㎡あたりの値に部屋の面積を掛けます）。部屋どうしは、間仕切り壁（U値${U_PART}）・閉めたドア（U値${U_DOOR}）・上下の階の間の床（U値${U_FLOOR}）を伝わる熱と、開いたドア（温度差で空気が上下に入れ替わる流れ。開けている開き戸・引き戸は、半開きや家具などでさえぎられる分を見込んで全開の出入口の半分、開口〈建具なし〉は全開の値）・階段・吹き抜けを通る空気の行き来でつながっています。ドアは、トイレ・収納はいつも閉め、浴室・洗面室はいつも開け（LDK・寝室でエアコンを使っていても開けたまま）、寝室・子供部屋・LDKのほかのドアはエアコンを使う時間は閉め、それ以外の時間とホール・廊下は開けるのが初期値です（家全体（少ない台数で）のときは、トイレ・収納以外は開けたまま）。エアコンは国の省エネ基準のルームエアコン（居室間歇運転）の考え方に合わせ、主たる居室（LDK）・その他の居室（寝室・子供部屋）に置き、浴室・トイレ・廊下などの非居室は冷暖房しません。暖房は${season.tH}℃、冷房は${season.tC}℃に保ち、能力を上限にします（暖房は暖房能力。冷房は、冷房能力のうち除湿に使う分を除いた残りで、その月の「顕熱÷（顕熱＋潜熱）」を掛けます。${X.latM ? `8月は${Math.round(shfM[7] * 100)}%。` : ''}下限は国の省エネ基準のルームエアコンと同じ40%）。冬の朝6時は、エアコンをつける前の室温です。代表日は、1月・8月のうち1日の平均気温がその月の平均にいちばん近い日（${doyYmd(dW).slice(5).replace('-', '/')}・${doyYmd(dS).slice(5).replace('-', '/')}）です。家具・家電の置き場所、部屋の上下の温度差、窓を開けての換気（冷暖房しない月を除く）は入れていません。`));
    box.append(det);
    showACs(b, R);
    // 冷暖房の量：部屋ごとのエアコンの熱（間歇運転）を月ごと・1時間ごとに集計（電気代もこの運転で出す）
    const q = sumQ();
    const noOwn = rc.mode === 'whole' && !units.some(acOwn), labS = (cool) => units.map((u) => `${u.r.label} ${acHours(u, cool)}`).join('、');
    q.label = noOwn ? null : units.map((u) => `${u.r.label} ${unitTxt(u)}`).join('、'); q.labelH = labS(false); q.labelC = labS(true);
    q.whole = rc.mode === 'whole';
    return { el: box, a3, q, sun: { sunIn: monSum(solW), off: sunOff }, setCosts: (m) => { costs = m; drawCost(); drawGr(); } };
  }

  // ---------- 室内の日だまり：窓を通った日差しが、室内の床・壁のどこに当たるかを描く ----------
  // 室内から眺めているとき（その建物）と、周辺の建物から眺めているとき（見られる側の建物）だけ計算する。
  // 窓を縦6×横6のマスに分け、日が届くマス（今の日影計算と同じ判定）を、太陽の向きに沿って床・壁へ映す。間仕切りに当たればそこで止まる。家具は考えない。
  const PATCH_N = 6;
  /**
   * 建物 b の窓を通った日差しが当たる所：[{ on: 'floor'|'wall', k: 当たる階, k0: 窓の階, pts, from: 窓の上の両端 }]。3Dの日だまりと、間取り図の日なたで共用。
   * PX(b, 階)：光を止める間仕切りと閉めたドア、VR(b, 階)：吹き抜けの範囲。sub：[横, 縦] 1マスをさらに分ける数（影の判定はマスごと、形だけ細かくする）
   */
  function patchesOf(b, sun, PX, VR, sub = [1, 1]) {
    const out = [], [su, sv] = sub;
    for (const w of S.windows[b.id] || []) {
      try {
        if (isDoor(w)) continue; // ドアは光を通さない
        const g = windowGeom(b, w); if (!g || g.gar) continue;
        // シャッター・すだれ・外付けブラインドが付いている窓も、日差しは描く（昼間は開けている前提。「付いている」だけで閉めている時間は分からないため）
        const d = winDims(w), a = (g.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), tx = Math.cos(a), ty = -Math.sin(a), pts = [], cells = [];
        for (let i = 0; i < PATCH_N; i++) for (let j = 0; j < PATCH_N; j++) { const u = (i + 0.5) / PATCH_N - 0.5, v = (j + 0.5) / PATCH_N - 0.5; pts.push({ x: g.x + tx * u * d.w, y: g.y + ty * u * d.w, z: g.z + v * d.h }); }
        winLight(g, pts, sun, cells); if (!cells.some(Boolean)) continue;
        const k0 = floorIdxOf(b, w.h), f = flAt(b, k0), ring = ringAt(b, f + 1.0), z0 = b.base + f; if (!(ring?.length >= 3)) continue;
        const hw = d.w / PATCH_N / 2 / su, hh = d.h / PATCH_N / 2 / sv;
        pts.forEach((p, n) => {
          if (!cells[n]) return;
          for (let i = 0; i < su; i++) for (let j = 0; j < sv; j++) {
            const t = (2 * i + 1 - su) * hw, cell = { x: p.x - nx * 0.3 + tx * t, y: p.y - ny * 0.3 + ty * t, z: p.z + (2 * j + 1 - sv) * hh, hw, hh, normalAz: g.normalAz }; // 判定点は壁の0.3m外なので、壁面へ戻す
            let sp = sunPatch(cell, sun, ring, z0, PX(b, k0)), k = k0;
            // 吹き抜け：床に当たる位置が吹き抜けの中なら、下の階の床まで進める（その前に壁に当たれば壁に描く）
            for (; sp && sp.on === 'floor' && k > 0; k--) {
              const cx = sp.pts.reduce((q, r) => q + r[0], 0) / 4, cy = sp.pts.reduce((q, r) => q + r[1], 0) / 4;
              if (!VR(b, k).some((r) => pointInRing(cx, cy, r))) break;
              const fz = flAt(b, k - 1); sp = sunPatch(cell, sun, ringAt(b, fz + 1.0), b.base + fz, PX(b, k - 1));
            }
            if (sp) out.push({ on: sp.on, k, k0, pts: sp.pts, from: [[cell.x - tx * hw, cell.y - ty * hw], [cell.x + tx * hw, cell.y + ty * hw]] });
          }
        });
      } catch (e) { console.warn(e); }
    }
    return out;
  }
  /**
   * 間取り図用の日なた：窓を縦の帯（18本）に分け、帯ごとに光が壁に当たるまでの距離から、床・壁・通り道を出す。
   * 細かい四角を並べず、つながる所を1つの形にまとめる（スマートフォンでも軽く描けるように）。影の判定は3Dの日だまりと同じ（6×6）
   * 返り値：階 → 床の形（多角形）の並び。walls：階 → 日が当たる壁（線）、ways：階 → 光の通り道（多角形）
   */
  function planLight(b, sun, PX, VR, toR, o = {}) { // o：マンションの住戸用 { wins: 窓, walls(dx, dy): 光が当たって止まる壁, k: 階 }
    const NC = 18, SU = NC / PATCH_N, out = new Map(), RAD2 = Math.PI / 180, dx = -Math.sin(sun.azimuth * RAD2), dy = -Math.cos(sun.azimuth * RAD2), tn = Math.tan(sun.altitude * RAD2);
    out.walls = new Map(); out.ways = new Map(); const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const walls = new Map(), wallsOf = (k) => { if (!walls.has(k) && o.walls) walls.set(k, o.walls(dx, dy)); if (!walls.has(k)) { const r = ringAt(b, flAt(b, k) + 1.0) || []; walls.set(k, r.map((p, i) => [p, r[(i + 1) % r.length]]).concat(PX(b, k).map((q) => [q[0], q[1]]))); } return walls.get(k); };
    /** 点 (x, y) から光の向きに進んで、min より先で最初に当たる壁 { s, i } */
    const hit = (k, x, y, min) => { let best = null; const E = wallsOf(k); for (let i = 0; i < E.length; i++) { const [p, q] = E[i], ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; const s = ((p[0] - x) * ey - (p[1] - y) * ex) / den, u = ((p[0] - x) * dy - (p[1] - y) * dx) / den; if (s > min && u >= -1e-6 && u <= 1 + 1e-6 && (!best || s < best.s)) best = { s, i }; } return best; };
    const lineAt = (k, i, x, y) => { const [p, q] = wallsOf(k)[i], ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex; return Math.abs(den) < 1e-9 ? null : ((p[0] - x) * ey - (p[1] - y) * ex) / den; };
    for (const w of o.wins || S.windows[b.id] || []) {
      try {
        if (isDoor(w)) continue;
        const g = windowGeom(b, w); if (!g || g.gar) continue;
        const d = winDims(w), az = g.normalAz * RAD2, nx = Math.sin(az), ny = Math.cos(az), tx = Math.cos(az), ty = -Math.sin(az), pts = [], cells = [];
        for (let i = 0; i < PATCH_N; i++) for (let j = 0; j < PATCH_N; j++) { const u = (i + 0.5) / PATCH_N - 0.5, v = (j + 0.5) / PATCH_N - 0.5; pts.push({ x: g.x + tx * u * d.w, y: g.y + ty * u * d.w, z: g.z + v * d.h }); }
        winLight(g, pts, sun, cells); if (!cells.some(Boolean)) continue;
        const k0 = o.k ?? floorIdxOf(b, w.h), ox = g.x - nx * 0.3, oy = g.y - ny * 0.3, zLo = g.z - d.h / 2, dz = d.h / PATCH_N;
        const strips = new Map(), ws = new Map(), way = []; // strips・ws：「階|窓の中の段」→ 帯ごとの形
        for (let c = 0; c < NC; c++) {
          const i = Math.floor(c / SU), at = (t) => { const u = (t / NC - 0.5) * d.w; return [ox + tx * u, oy + ty * u]; }, L = at(c), Rr = at(c + 1), M = at(c + 0.5);
          let far = null, run = 0;
          const trace = (k, z0, z1, tag, min) => { // 窓の高さ z0〜z1 を通った光を、階 k の床・壁へ
            const fz = b.base + flAt(b, k), h = hit(k, M[0], M[1], min); z0 = Math.max(z0, fz); if (z1 <= z0 + 1e-6) return;
            const side = (P) => { const v = h ? lineAt(k, h.i, P[0], P[1]) : 60; return v == null || Math.abs(v - (h?.s ?? 60)) > 1.5 ? h.s : Math.max(0, v); }, sL = side(L), sR = side(Rr), sM = h ? h.s : 60;
            const n = (z0 - fz) / tn, f = (z1 - fz) / tn, pt = (P, q) => [P[0] + dx * q, P[1] + dy * q];
            if (n < sM) { // 床に当たる分
              const e = Math.min(f, sM), voids = k > 0 ? VR(b, k) : [];
              const inV = (q) => { const [x, y] = pt(M, q); return voids.some((r) => pointInRing(x, y, r)); };
              const segs = []; if (!voids.length) segs.push([n, e, false]); else { const m = Math.max(1, Math.ceil((e - n) / 0.08)); let a0 = n, st = inV(n + (e - n) / m / 2); for (let t = 1; t <= m; t++) { const v = t < m ? inV(n + ((e - n) * (t + 0.5)) / m) : null; if (v !== st) { segs.push([a0, n + ((e - n) * t) / m, st]); a0 = n + ((e - n) * t) / m; st = v; } } }
              segs.forEach(([q0, q1, v], t) => {
                if (v) { trace(k - 1, fz + q0 * tn, fz + q1 * tn, `${tag}v${t}`, (q0 + q1) / 2); return; } // 吹き抜け：下の階の床・壁へ（この階の床の高さを過ぎてから先の壁だけを見る）
                const end = (S1) => (q1 >= sM - 1e-6 ? S1 : Math.min(q1, S1)), key = `${k}|${tag}${t}`; if (!strips.has(key)) strips.set(key, []);
                strips.get(key).push({ c, a: pt(L, Math.min(q0, sL)), b: pt(Rr, Math.min(q0, sR)), d: pt(L, end(sL)), e: pt(Rr, end(sR)) });
              });
            }
            if (h && f > sM + 1e-6) { const key = `${k}|${h.i}`; if (!ws.has(key)) ws.set(key, []); ws.get(key).push({ c, a: pt(L, sL), b: pt(Rr, sR) }); }
            if (k === k0) { const q = Math.min(f, sM); if (!far || q > far.q) far = { q, a: pt(L, f > sM ? sL : Math.min(f, sL)), b: pt(Rr, f > sM ? sR : Math.min(f, sR)) }; }
          };
          for (let j = 0; j < PATCH_N; j++) if (cells[i * PATCH_N + j]) { let e = j; while (e + 1 < PATCH_N && cells[i * PATCH_N + e + 1]) e++; trace(k0, zLo + j * dz, zLo + (e + 1) * dz, `r${run++}_`, 0.05); j = e; }
          if (far) way.push({ c, a: L, b: Rr, d: far.a, e: far.b });
        }
        // となりの帯とつながる所を1つの多角形に（まっすぐな所の途中の点は省く）
        const near = (p, q) => Math.abs(p[0] - q[0]) < 0.02 && Math.abs(p[1] - q[1]) < 0.02;
        const thin = (Q) => { const P = Q.filter((p, i) => !near(p, Q[(i + Q.length - 1) % Q.length])); return P.filter((p, i) => { const a = P[(i + P.length - 1) % P.length], c = P[(i + 1) % P.length], ux = c[0] - a[0], uy = c[1] - a[1], l = Math.hypot(ux, uy); return l < 1e-6 || Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) / l > 0.004; }); }; // 同じ点を先に除いてから、まっすぐな所の途中の点を省く
        const join = (list, m, k, tight) => { let cur = []; const flush = () => { if (cur.length) { const P = thin([...cur.flatMap((q) => [q.a, q.b]), ...cur.slice().reverse().flatMap((q) => [q.e, q.d])]); if (P.length >= 3) add(m, k, P.map(([x, y]) => toR(x, y))); } cur = []; }; for (const q of list) { const l = cur[cur.length - 1]; if (l && (l.c + 1 !== q.c || (tight && (!near(l.b, q.a) || Math.hypot(l.e[0] - q.d[0], l.e[1] - q.d[1]) > 0.6)))) flush(); cur.push(q); } flush(); };
        for (const [key, list] of strips) join(list, out, Number(key.split('|')[0]), true);
        join(way, out.ways, k0, false);
        for (const [key, list] of ws) { let cur = null; const k = Number(key.split('|')[0]), flush = () => { if (cur && !near(cur.a, cur.b)) add(out.walls, k, [toR(...cur.a), toR(...cur.b)]); cur = null; }; for (const q of list) { if (cur && cur.c + 1 >= q.c) { cur.b = q.b; cur.c = q.c; } else { flush(); cur = { ...q }; } } flush(); }
      } catch (e) { console.warn(e); }
    }
    return out;
  }
  const CLEAR_R = 0.55; // 直達日射が快晴のときのこの割合以上なら「晴れ」、足りなければ「薄日」
  /** 気象データの空もよう：h時〜h+1時の直達日射 dn（太陽に正対する面。W/㎡。水平面の値を、その1時間の太陽の高さの平均で割る）と、快晴に対する割合 rate */
  function skyAt(doy, h, sunH, alt) {
    const T = S.target; if (!T) return null;
    const ymd = doyYmd(doy), hz = (sunH[doy * 24 + h] / 100) * (1e6 / 3600); let sn = 0;
    for (let m = 5; m < 60; m += 10) sn += Math.max(0, Math.sin((sunPosition(jstDate(ymd, h * 60 + m), T.lat, T.lng).altitude * Math.PI) / 180)) / 6;
    const dn = sn > 0.01 ? hz / sn : 0; return { dn, rate: clearRate(dn, alt ?? (Math.asin(Math.min(1, sn)) * 180) / Math.PI) };
  }
  let sopMemo = null;
  /**
   * 部屋ごとの室温の間取り図に重ねる日なた。closed：ドアの番号→閉めているか、sunH：METPV-20（前半8760＝水平面直達、0.01MJ/㎡）
   * 返り値：{ quads: 階→四角（部屋の切り分けの座標）の並び, any, dull: 曇り, op: 黄色の濃さ, sky: 天気, text: 説明 }
   */
  function sunOnPlan(b, R, doy, hour, closed, sunH, o) {
    const ymd = doyYmd(doy), T = S.target; if (!T) return null;
    const sun = sunPosition(jstDate(ymd, hour * 60), T.lat, T.lng), none = (text) => ({ quads: new Map(), any: false, dull: false, op: 0, text });
    if (!(sun.altitude > 0.5)) return none('日の出前・日の入り後');
    const key = `${b.id}|${doy}|${hour}|${[...closed].filter(([, v]) => v).map(([k]) => k).join(',')}|${JSON.stringify(o ? o.wins : S.windows[b.id])}`;
    let quads = sopMemo?.key === key && sopMemo.ref === S.buildings && sopMemo.R === R ? sopMemo.quads : null;
    if (!quads) {
      // 開き戸・引き戸は、閉まっているものとして日差しを止める（開いたドアを抜けた光が、間仕切りを越えたように見えるため。「いつも開ける」のドアも同じ）。開口・「仕切らない」は通す
      const shutD = (d) => d.t !== 'open' && d.t !== 'none';
      const pc = new Map(), vc = new Map(), memo = (m, k, f) => { if (!m.has(k)) m.set(k, f()); return m.get(k); };
      const PX = (_, k) => memo(pc, k, () => openParts(b, k, partsXY(b, k)).concat(R.allDoors.filter((d) => d.k === k && shutD(d)).map((d) => [R.fromR(...d.a), R.fromR(...d.b)]))), VR = (_, k) => memo(vc, k, () => openRings(b, k));
      quads = o ? planLight(b, sun, null, () => [], (x, y) => R.toR(x, y), o) : planLight(b, sun, PX, VR, (x, y) => R.toR(x, y));
      sopMemo = { key, ref: S.buildings, R, quads };
    }
    const { dn, rate } = skyAt(doy, Math.floor(hour), sunH, sun.altitude), any = quads.size > 0 || quads.walls.size > 0, dull = dn < SUNSHINE_W;
    const sky = dull ? '曇りの時刻です（雨を含む）。' : rate < CLEAR_R ? '薄日の時刻です。' : '晴れの時刻です。';
    return { quads, any, dull, op: 0.4 + 0.5 * rate, sky, text: `${!any ? '室内に日は入りません（想定）' : dull ? '斜線は床、点線は壁に、晴れていれば日が当たる所（想定）' : '黄色は床、黄色の太線は壁に日が当たる所。薄い枠線は光の通り道（想定）'}` };
  }
  function sunPatches(sun) {
    if (!C.V?.setSunPatches) return;
    const ids = !LK ? [] : LK.nbr ? nbrGoals().map((b) => b.id) : LK.in ? [LK.in] : [];
    if (!ids.length || !sun || !(sun.altitude > 0.5)) { C.V.setSunPatches(null); return; }
    const g0 = S.groundZ ?? 0, out = [], vrc = new Map(), VR = (b, k) => { const key = `${b.id}|${k}`; if (!vrc.has(key)) vrc.set(key, openRings(b, k)); return vrc.get(key); }
    const pxc = new Map(), PX = (b, k) => { const key = `${b.id}|${k}`; if (!pxc.has(key)) pxc.set(key, openParts(b, k, partsXY(b, k)).concat(doorsXY(b, k).filter((d) => d.closed && d.t !== 'open').map((d) => [d.p, d.q]))); return pxc.get(key); }; // 間仕切りと閉めたドア（日差しが当たって止まる。「仕切らない」の壁は抜く）
    if (LK?.in) { // 時刻が変わってドアの開け閉めが変わったら、室内を描き直す
      const hb = S.byId.get(LK.in), sig = hb ? JSON.stringify(roomLevels(hb).floors.map((f) => (f.doors || []).map((d) => d.closed ? 1 : 0))) : '';
      if (hb && sig !== doorSigLast) { doorSigLast = sig; C.V?.setInside?.(hb.id, { z: LK.floor, zc: LK.floor + LK.ceil, xy: LK.inXY, room: roomLevels(hb) }); }
    }

    for (const bid of ids) {
      const b = S.byId.get(bid); if (!b || b.deleted) continue;
      out.push(...patchesOf(b, sun, PX, VR).map((sp) => ({ floor: sp.on === 'floor', pts: sp.pts.map(([x, y, z]) => [x, y, z - g0]) })));
    }
    C.V.setSunPatches(out);
  }

  // ---------- 眺めている間の太陽：空に太陽とその日の通り道を描く・操作盤で日付と時刻（0〜24時）を動かす ----------
  // この機能をやめるときは、この区画と、skyUpdate・lookTimeSync を呼んでいる行、view3d.js の setSky、app.js の setMinutes・setYmd・S.looking の行を消す。
  let skyPathOn = true, skyPathKey = '', skyPath = [];
  /** 空の太陽と通り道を、今の日時・目の位置に合わせる */
  function skyUpdate(sun) {
    if (!C.V?.setSky) return;
    if (!LK || !S.target || !sun) { C.V.setSky(null); return; }
    const key = `${S.ymd}|${S.target.lat.toFixed(5)}|${S.target.lng.toFixed(5)}`;
    if (key !== skyPathKey) { // その日の通り道：10分ごと（地平線より上だけ）。毎正時に目印
      skyPathKey = key; skyPath = [];
      for (let m = 0; m < 1440; m += 10) { const s = sunPosition(jstDate(S.ymd, m), S.target.lat, S.target.lng); if (s.altitude > 0) skyPath.push({ az: s.azimuth, alt: s.altitude, hour: m % 60 === 0 ? m / 60 : null }); }
    }
    C.V.setSky({ eye: [LK.x, LK.y, LK.z], sun, path: skyPath, showPath: skyPathOn, key });
  }
  /** 操作盤の日付・時刻の欄を、今の日時に合わせる */
  // 控えめなグラフィック機能のパソコンでは、再生中に操作盤の時刻・スライダーを書き換えるのを0.5秒に1回に間引く（操作盤を描き直す量を減らす）
  let ltsAt = 0, ltsT = 0;
  function lookTimeSync() {
    if (C.animOn && weakGPU()) {
      const t = performance.now();
      if (t - ltsAt < 500) { if (!ltsT) ltsT = setTimeout(() => { ltsT = 0; if (LK) lookTimeSync(); }, 500 - (t - ltsAt)); return; }
      ltsAt = t;
    }
    const d = $('lookDate'); if (!d) return;
    const mm = Math.min(1439, Math.round(S.minutes));
    if (document.activeElement !== d) d.value = S.ymd;
    $('lookSlider').value = String(mm);
    const sun = C.lastSun;
    $('lookClock').textContent = `${fmtTime(mm)}${sun ? (sun.altitude > 0 ? `　太陽の高さ ${sun.altitude.toFixed(0)}°・${dirName(sun.azimuth)}` : '　日の出前・日の入り後') : ''}`;
    const sp = seasonalPoints(Number(S.ymd.slice(0, 4)));
    document.querySelectorAll('#lookTime [data-lday]').forEach((b) => b.classList.toggle('on', sp[b.dataset.lday]?.ymd === S.ymd));
    $('lookPath').setAttribute('aria-pressed', String(skyPathOn)); $('lookPath').classList.toggle('on', skyPathOn);
    const pb = $('lookPlay'), on = !!C.animOn; pb.textContent = on ? '❚❚ 一時停止' : '▶ 再生'; pb.classList.toggle('on', on);
  }
  { // 操作盤の「日付・時刻」の行（当社用・お客様用とも）
    const wrap = el('div', 'look-btns look-time'); wrap.id = 'lookTime';
    const log = (type, detail) => { if (S.viewOnly) document.dispatchEvent(new CustomEvent('fs-viewlog', { detail: { type, detail } })); };
    const g1 = el('span', 'look-grp'), g2 = el('span', 'look-grp'), g3 = el('span', 'look-grp');
    const lab = el('span', 'look-lab'); lab.append(el('span', 't-long', '日付・時刻（太陽の位置）'), el('span', 't-short', '日時'));
    const date = el('input'); date.type = 'date'; date.id = 'lookDate'; date.setAttribute('aria-label', '日付');
    date.addEventListener('change', () => { if (/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { C.setYmd(date.value); log('日付切替', date.value); } });
    date.addEventListener('keydown', (e) => e.stopPropagation());
    const clock = el('span', 'look-clock'); clock.id = 'lookClock';
    g1.append(lab, date, clock);
    const sl = el('input'); sl.type = 'range'; sl.id = 'lookSlider'; sl.min = '0'; sl.max = '1435'; sl.step = '5'; sl.setAttribute('aria-label', '時刻（0〜24時）');
    sl.addEventListener('input', () => C.setMinutes(Number(sl.value)));
    sl.addEventListener('keydown', (e) => e.stopPropagation());
    const mk = (t, title, fn, cls) => { const b = el('button', `mini${cls ? ` ${cls}` : ''}`, t); b.type = 'button'; b.title = title; b.addEventListener('click', fn); return b; };
    g2.append(mk('−30分', '30分戻す', () => C.setMinutes((Math.round(S.minutes) + 1410) % 1440)), sl, mk('＋30分', '30分進める', () => C.setMinutes((Math.round(S.minutes) + 30) % 1440)));
    for (const [k, t] of [['spring', '春分'], ['summer', '夏至'], ['autumn', '秋分'], ['winter', '冬至']]) { const b = mk(t, `${t}の日にする`, () => { C.setYmd(seasonalPoints(Number(S.ymd.slice(0, 4)))[k].ymd); log('日付切替', t); }); b.dataset.lday = k; g3.append(b); }
    const path = mk('太陽の通り道', 'その日の太陽の通り道（点と1時間ごとの目印）を出す・消す', () => { skyPathOn = !skyPathOn; skyUpdate(C.lastSun); lookTimeSync(); }); path.id = 'lookPath';
    g3.append(path);
    // 再生：朝（日の出）から夕方（日の入り）まで。「再生」は今の時刻から続ける（再生中は一時停止）
    const g4 = el('span', 'look-grp');
    const play = mk('▶ 再生', '今の時刻から再生する・再生中は一時停止する', () => { const was = C.animOn; C.playDay(false); if (!was) log('再生', '窓から眺めて再生'); lookTimeSync(); }); play.id = 'lookPlay';
    g4.append(mk('↺ 朝から夕方まで再生', '日の出から日の入りまで再生する', () => { C.playDay(true); log('再生', '窓から眺めて朝から夕方まで再生'); lookTimeSync(); }), play);
    wrap.append(g1, g2, g4, g3); $('lookBack').before(wrap);
  }

  // ---------- 1つ戻す・やり直す ----------
  // 変わった所だけを、検討プランごとに最大30回分残す（現況は「現況」の分）。プランを切り替えたら、そのプランの分だけを戻せる。
  // 1秒以内に続けた変更（スライダーを動かす・移動ボタンを続けて押すなど）は1回分にまとめる
  const undoState = () => ({ edits: S.edits, scenarios: S.scenarios, extra: S.extra, windows: WS.all(), attach: AS.all(), trash: S.trash, load: loadStore, a3: a3All(), nbr: nbrStore });
  const undoStacks = new Map(), UNDO_MAX = 30;
  const planKey = () => (S.scenario && S.scenarios.includes(S.scenario) ? S.scenario.id : ''); // 削除したプランは「現況」に入れる
  const stackNow = () => { const k = planKey(); if (!undoStacks.has(k)) undoStacks.set(k, { u: [], r: [] }); return undoStacks.get(k); };
  let lastUnits = undoUnits(undoState()), lastAt = 0, lastStack = null, restoring = false;
  const undoBtn = $('undoBtn'), redoBtn = $('redoBtn');
  const undoCtx = (st) => {
    const plans = (S.scenario?.added || []).filter((a) => !a.ex);
    return {
      bname: (id) => { const a = (S.scenario?.added || []).find((x) => x.id === id); if (a) return plans.length === 1 && !a.ex ? '' : `「${a.name}」`; if (/^(plan|ex)-/.test(id)) return ''; return S.targetBldg?.id === id ? '対象物件の建物' : '既存の建物'; },
      win: (w, bid) => { const b = S.byId?.get(bid); return `${w.name}（${b ? floorIdxOf(b, w.h) + 1 : floorNoOf(w)}階）`; }, isDoor, wtype: (t) => WIN_TYPES[t]?.name, gl: (w) => (Number.isFinite(w.eta) ? `η${w.eta}` : GLASS[w.gl]?.name.replace(/（.*）/, '')),
      floor: (a, bid) => { const b = S.byId?.get(bid); return b && a.kind !== 'lroof' ? attFloor(a, b) : 0; }, a3base: (k) => st?.base?.[k], toXY: S.proj ? (p) => S.proj.toXY(...p) : undefined,
    };
  };
  const stepText = (st) => { try { return undoText(st.units, st.plan, undoCtx(st)); } catch (e) { console.warn(e); return ['設定の変更']; } };
  const joinText = (t, n = 4) => t.slice(0, n).join('・') + (t.length > n ? ` ほか${t.length - n}件` : '');
  const updUndo = () => {
    if (S.viewOnly) return;
    const s = stackNow(), top = s.u[s.u.length - 1], rt = s.r[s.r.length - 1], n = s.u.length, t = top && stepText(top);
    undoBtn.disabled = !n; redoBtn.disabled = !rt;
    undoBtn.textContent = n ? `↶ 1つ戻す（${n}）` : '↶ 1つ戻す';
    $('undoNext').hidden = !n; $('undoNext').textContent = n ? `次に戻す：${joinText(t, 2)}` : '';
    undoBtn.setAttribute('aria-label', n ? `1つ戻す：${joinText(t)}` : '1つ戻す'); redoBtn.setAttribute('aria-label', rt ? `やり直す：${joinText(stepText(rt))}` : 'やり直す');
    if (histPop) histShow(histPop.dir);
  };
  saveHook = () => {
    if (restoring || S.viewOnly) return;
    const cur = undoUnits(undoState()), d = undoDiff(lastUnits, cur), had = new Set([...lastUnits.keys()].filter((k) => k.startsWith('scen\n')).map((k) => k.split('\n')[1]));
    for (const [k, u] of [...d]) { // 新しく作ったプランの中身と、はじめて自動で入る冷暖房の設定は、戻す内容にしない（作ったばかりのプランが消えないように）
      const [kind, own] = k.split('\n');
      if (own && own !== '_legacy' && !had.has(own) && u.b === undefined) d.delete(k);
      if (kind === 'load' && u.b === undefined) d.delete(k);
    }
    const now = Date.now(), s = stackNow(), top = s.u[s.u.length - 1], join = top && lastStack === s && now - lastAt <= 1000, prev = lastUnits;
    if (autoKinds && !join) { // 自動の直し：続きの操作がなければ、覚えずに今の状態として受け入れる
      const m = new Map(lastUnits); for (const [k] of undoDiff(lastUnits, cur)) if (autoKinds.includes(k.split('\n')[0])) { if (cur.has(k)) m.set(k, cur.get(k)); else m.delete(k); }
      lastUnits = m; return;
    }
    lastUnits = cur; if (!d.size) return;
    const st = join ? top : { units: new Map(), plan: planKey(), base: {} }; st.at = now;
    st.order ||= [...had]; // 消したプランを、元の並びの所へ戻すため
    for (const [k, u] of d) {
      const o = st.units.get(k); if (!o) st.units.set(k, u); else if (undoBare(k, o.b) === undoBare(k, u.a)) st.units.delete(k); else o.a = u.a;
      if (k.startsWith('a3\n') && u.b === undefined) { const j = prev.get(['a3', '', k.split('\n')[2].split('|')[0]].join('\n')); if (j) st.base[k] = JSON.parse(j); }
    }
    if (!join) { s.u.push(st); if (s.u.length > UNDO_MAX) s.u.shift(); } else if (!st.units.size) s.u.pop();
    s.r.length = 0; lastAt = now; lastStack = s; updUndo();
  };
  /** 1回分を、今のデータに当てはめる。dir：-1 戻す・1 やり直す。ほかのプランや共通のデータは、そのあと別の所で変わっていたら触らない（その数を返す） */
  function applyStep(st, dir) {
    const cur = undoUnits(undoState()), a3 = a3All(); let skip = 0, a3ch = false, ldch = false; const all = { win: WS.all(), att: AS.all() };
    const drop = new Set();
    for (const [k, u] of st.units) {
      const [kind, own, id] = k.split('\n'), to = dir < 0 ? u.b : u.a, from = dir < 0 ? u.a : u.b, own0 = own && own === st.plan;
      if (!own0 && undoBare(k, cur.get(k)) !== undoBare(k, from)) { skip++; continue; }
      const v = to === undefined ? undefined : JSON.parse(to), set = (o, key) => { if (v === undefined) delete o[key]; else o[key] = v; };
      if (kind === 'edits') set(S.edits, id);
      else if (kind === 'scen') {
        let sc = S.scenarios.find((x) => x.id === own);
        if (!sc) { if (v === undefined) continue; sc = { id: own }; const i = (st.order || []).indexOf(own); if (i >= 0) S.scenarios.splice(Math.min(i, S.scenarios.length), 0, sc); else S.scenarios.push(sc); }
        set(sc, id); if (id === 'name' && v === undefined) drop.add(own);
      } else if (kind === 'win' || kind === 'att') { const o = all[kind]; set(own === '_legacy' ? (o.legacy ||= {}) : (o.scopes[own] ||= {}), id); }
      else if (kind === 'nbr') set(nbrStore, own);
      else if (kind === 'extra' || kind === 'trash') { const l = S[kind], i = l.findIndex((x) => x.id === id); if (v === undefined) { if (i >= 0) l.splice(i, 1); } else if (i >= 0) l[i] = v; else if (kind === 'trash') l.unshift(v); else l.push(v); }
      else if (kind === 'load') { set(loadStore, id); ldch = true; } else if (kind === 'a3') { set(a3, id); a3ch = true; }
    }
    if (drop.size) S.scenarios = S.scenarios.filter((x) => !drop.has(x.id));
    if (a3ch) try { localStorage.setItem(A3_KEY, JSON.stringify(a3)); } catch { /* 保存できない環境 */ }
    return { skip, n: st.units.size, re: a3ch || ldch };
  }
  /** n回分まとめて戻す（dir：-1）・やり直す（1） */
  function undoGo(dir, n = 1) {
    const s = stackNow(), from = dir < 0 ? s.u : s.r, to = dir < 0 ? s.r : s.u, word = dir < 0 ? '1つ戻し' : 'やり直し';
    if (!from.length) { toast(dir < 0 ? 'この検討プランには、戻せる操作がありません' : 'やり直せる操作がありません'); return; }
    let done = 0, skip = 0, re = false, first = null, none = 0;
    restoring = true;
    try {
      while (done < n && from.length) { const st = from.pop(); first ||= stepText(st); const r = applyStep(st, dir); skip += r.skip; if (r.skip === r.n) none++; else to.push(st); re ||= r.re; done++; }
      C.saveEdits(); saveScen(); saveExtra(); saveWin(); saveAtt(); saveTrash(); save(LOAD_KEY, loadStore); save(NBR_KEY, nbrStore);
      if (S.scenario) S.scenario = S.scenarios.find((x) => x.id === S.scenario.id) || null;
      if (!S.scenario) S.compare = false;
      if (re) { const ro = $('repairWrap')?.querySelector('details.repair-box')?.open; undoing = true; renderWindows(); if (ro) setTimeout(() => document.querySelector('#loadWrap .load-box')?._start?.(), 0); } // 冷暖房の設定・A3資料の入力：欄を作り直す
      renderScenList();
      undoing = true; if (S.target) { C.applyHeights(); C.refreshAll(); } if (!S.selected) C.selectBuilding(null);
      if (PE) { PE.sel = PE.p1 = PE.prev = PE.mv = PE.mw = PE.mc = null; drawPlanEd(); } // 平面図の画面も同じ内容に
    } finally { undoing = false; restoring = false; }
    lastUnits = undoUnits(undoState()); lastAt = 0; lastStack = null;
    updUndo();
    toast(none === done ? 'そのあとに別の検討プランで変わっているため、変えずにそのまま残しました' : `${done > 1 ? `${done}回分をまとめて${word.replace('1つ', '')}ました` : `${word}ました：${joinText(first, 2)}`}${skip ? '（別の検討プランで変わっていた所は、そのまま残しました）' : ''}`);
  }
  const undo = () => undoGo(-1), redo = () => undoGo(1);
  // ---- 内容の一覧：ボタンにマウスの矢印を置く（iPadは長押し）と出る。押すと、そこまでまとめて戻す・やり直す ----
  let histT = null, histPop = null;
  const histHide = () => { clearTimeout(histT); histPop?.box.remove(); histPop = null; };
  const histLater = () => { clearTimeout(histT); histT = setTimeout(histHide, 300); };
  function histShow(dir) {
    const s = stackNow(), l = dir < 0 ? s.u : s.r, btn = dir < 0 ? undoBtn : redoBtn, top0 = histPop?.dir === dir ? histPop.box.querySelector('ol')?.scrollTop || 0 : 0; histHide(); if (!l.length) return;
    const box = el('div', 'undo-pop'), ol = el('ol'), hd = S.scenario ? `検討プラン「${S.scenario.name}」` : '現況';
    box.append(el('b', null, dir < 0 ? `戻せる内容（新しい順）` : 'やり直せる内容（次にやり直す順）'), el('div', 'undo-pop-sub', `${hd}の分だけ・${l.length}件`), ol);
    [...l].reverse().forEach((st, i) => {
      const li = el('li'), b = el('button'), t = stepText(st), d = new Date(st.at); b.type = 'button';
      const tx = el('span', 'undo-pop-t'); t.slice(0, 5).forEach((x) => tx.append(el('span', null, x))); if (t.length > 5) tx.append(el('span', 'more', `ほか${t.length - 5}件`));
      b.append(el('time', null, `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`), tx);
      b.addEventListener('mouseenter', () => [...ol.children].forEach((x, k) => x.classList.toggle('on', k <= i))); b.addEventListener('click', () => undoGo(dir, i + 1)); li.append(b); ol.append(li);
    });
    ol.addEventListener('mouseleave', () => [...ol.children].forEach((x) => x.classList.remove('on')));
    box.append(el('div', 'undo-pop-sub', dir < 0 ? '押すと、そこまでまとめて戻します' : '押すと、そこまでまとめてやり直します'));
    box.addEventListener('pointerenter', () => clearTimeout(histT)); box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') histLater(); });
    document.body.append(box); const r = btn.getBoundingClientRect(); box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`; box.style.top = `${r.bottom + 4}px`; box.style.maxHeight = `${Math.max(160, innerHeight - r.bottom - 16)}px`;
    ol.scrollTop = top0; histPop = { dir, box };
  }
  for (const [btn, dir] of [[undoBtn, -1], [redoBtn, 1]]) {
    let hold = null, held = false;
    btn.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(histT); if (histPop?.dir !== dir) histT = setTimeout(() => histShow(dir), 200); });
    btn.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') histLater(); clearTimeout(hold); });
    btn.addEventListener('pointerdown', (e) => { held = false; if (e.pointerType !== 'mouse') hold = setTimeout(() => { held = true; histShow(dir); }, 500); });
    for (const t of ['pointerup', 'pointercancel']) btn.addEventListener(t, () => clearTimeout(hold));
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', () => { if (held) { held = false; return; } undoGo(dir); });
  }
  document.addEventListener('pointerdown', (e) => { if (histPop && !histPop.box.contains(e.target) && !e.target.closest?.('#undoBtn, #redoBtn')) histHide(); }, true);
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase(); if (k === 'escape') { histHide(); return; }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !(k === 'z' || (k === 'y' && !e.shiftKey)) || S.viewOnly) return;
    const t = e.target;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return; // 入力欄では文字の取り消し
    e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo();
  });
  undoPlanChanged = updUndo; // 検討プランを切り替えたら、そのプランの分に
  updUndo();

  /**
   * 階ごとに描いた計画建物（各階の高さが同じもの）を1回だけ、1階の床0.45m・天井高2.3m・ふところ0.4mの高さ（1階3.15m、2階より上2.7m）に直す。
   * バルコニー・庇は階と床からの高さを保って付き直し、屋根は建物の高さが変わった分だけ上下させる。窓は migrateWinFloors が付き直す
   */
  (function fixLevelHeights() {
    if (S.viewOnly) return;
    let ch = false, fb = false;
    for (const sc of S.scenarios || []) for (const a of sc.added || []) if (a.levels?.length > 1 && FLS.b[a.id]) { a.fl1 = FLS.b[a.id][0]; fb = ch = true; } // 前に「4 窓」で変えた1階の床の高さを、建物の側へ移す（値は同じ）
    if (fb) { for (const sc of S.scenarios) for (const a of sc.added || []) if (a.levels?.length > 1) delete FLS.b[a.id]; save(FLV_KEY, FLS); }
    for (const sc of S.scenarios || []) for (const a of sc.added || []) {
      if (a.lvfix || !Array.isArray(a.levels) || a.levels.length < 2) continue;
      a.lvfix = 1; ch = true;
      const h0 = a.levels[0].h; if (!a.levels.every((l) => Math.abs(l.h - h0) < 1e-6)) continue; // 自分で階ごとに高さを変えた建物はそのまま
      const oldF = [0.45, ...a.levels.slice(1).map((_, i) => (i + 1) * h0), a.levels.length * h0], oldH = a.H;
      a.levels.forEach((l, i) => { l.h = i === 0 ? 3.15 : 2.7; }); a.fl1 = 0.45; syncLevelItem(a);
      const newF = [0.45, ...a.levels.slice(1).map((_, i) => 3.15 + i * 2.7), 3.15 + (a.levels.length - 1) * 2.7], dH = a.H - oldH;
      const rf = a.slope?.roof; if (rf && rf.type !== 'flat' && Number.isFinite(rf.eave)) { rf.eave = Math.round((rf.eave + dH) * 100) / 100; rf.ridge = Math.round((rf.ridge + dH) * 100) / 100; }
      const atts = AS.all().scopes?.[sc.id]?.[a.id];
      if (Array.isArray(atts)) for (const t of atts) { const off = t.kind === 'eave' ? 2.2 : 0, k = flIdx(oldF, t.z - off + 0.3); t.z = Math.round((flvAt(newF, k) + (t.z - flvAt(oldF, k))) * 100) / 100; }
    }
    if (ch) autoSave(['scen', 'att', 'win'], () => { saveScen(); saveAtt(); });
  })();

  return {
    saveScenarios: () => saveScen(), isMansion, mmTabs, setViewKind: (m) => { viewMansion = !!m; showKind(); },
    compose, closePlanEd, roofBar, clearWin, onMapClick, renderBuildingExtra, winHost, openWindow, openAttach, pickWin, lookWindow, lookEnd, streetSpot, lookStreet, floorAt: (b, k) => flAt(b, k), pickPart, isLooking: () => !!LK, ensureLoadHost, envInfo, garagesOf, viewWindows, viewLoad, setViewLoad, viewTypes: () => { const used = new Set(Object.values(viewWindows()).flat().map((w) => w.t)); return customTypes.filter((t) => used.has(t.id)); }, setViewTypes: (a) => { for (const t of Array.isArray(a) ? a : []) if (okWT(t)) addTypeDef(t); }, floorSet: (ids) => { const b = {}; for (const id of ids || []) if (FLS.b[id]) b[id] = FLS.b[id]; return { g: FLS.g, b }; }, setViewFloors: (v) => { const g = okFlv(v?.g) ? v.g : okFlv(v) ? v : FLV_DEF.slice(), b = {}; for (const [k, a] of Object.entries(v?.b || {})) if (okFlv(a)) b[k] = a; FLS = { g, b }; }, editBuilding, resetBuilding, paintExtra,
    lookNbr: (id) => { const v = nbrList().find((x) => x.id === id); if (v) nbrLook(v); return !!v; }, // 3Dで印を2回続けて押したとき
    viewNbr: () => nbrList().map(cleanNbr).filter(Boolean), setViewNbr: (a) => { nbrViewList = (Array.isArray(a) ? a : []).slice(0, 30).map(cleanNbr).filter(Boolean); },
    onRefresh() { rmFrom3d(); renderSite(); renderWindows(); renderAttach(); renderCompare(); renderScenList(); renderCauses(); renderElevation(); renderChanges(); renderNbr(); },
    onDraw(sun) { rmFrom3d(); windowsNow(sun); if (LK) { skyUpdate(sun); lookTimeSync(); sunPatches(sun); } },
  };
}

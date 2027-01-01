// 部屋ごとの室温（目安）
// 外周と間仕切りで囲まれた範囲を部屋として切り分け、部屋どうしのつながり（間仕切り・ドア・階段・吹き抜け）と
// 部屋ごとのエアコン（間歇運転）で、1時間ごとの室温を計算する。
// この機能をやめるときは、このファイルと、features.js の「部屋ごとの室温」の区画（rooms / doors / roomBox の付く行）、
// a3report.js の roomPlans、view3d.js の setACs、index.html の roomBox を消す。

export const ROOM_NAMES = ['LDK', '寝室1', '寝室2', '子供部屋', '浴室', '洗面室', 'トイレ', '廊下', '玄関', 'ホール', '階段', '収納', 'WIC'];

/** デッドスペース（部屋にしない、囲われた範囲）の名前。名前の選択肢には出さず、地図で描いた範囲（floors の deads）だけに付ける */
export const DEAD = 'デッドスペース';
/** 吹き抜けの上の階の部分。名前がない部屋の半分以上が吹き抜けのときに、自動で付ける */
export const VOID = '吹き抜け';
/** 部屋の種類：dead デッドスペース・main 主たる居室（LDK）・bed その他の居室（寝室・子供部屋）・wet 浴室・洗面室・トイレ・store 収納・stair 階段・hall 廊下・ホール・玄関・'' 未設定 */
const kindMemo = new Map(); // 1年分の計算で何度も呼ぶので、名前ごとの答えを覚えておく
export function roomKind(name) { let k = kindMemo.get(name); if (k === undefined) { k = kindOf(name); kindMemo.set(name, k); } return k; }
function kindOf(name) {
  if (!name) return '';
  if (name === 'LDK') return 'main';
  if (/^寝室|^子供部屋/.test(name)) return 'bed';
  if (name === '浴室' || name === '洗面室' || name === 'トイレ') return 'wet';
  if (name === '収納' || name === 'WIC') return 'store';
  if (name === '階段') return 'stair';
  if (name === DEAD) return 'dead';
  if (name === VOID) return 'void';
  if (name === '廊下' || name === 'ホール' || name === '玄関') return 'hall';
  return '';
}
/** 居室（省エネ基準の「主たる居室」「その他の居室」）か */
export const isLiving = (name) => ['main', 'bed'].includes(roomKind(name));

/** チラシの文字を部屋の名前に直す。寝室・洋室・和室は '洋室'（あとで広い順に寝室1・寝室2・子供部屋にする）。合わなければ null */
export function nameFromLabel(t) {
  const s = String(t || '').replace(/\s+/g, '').toUpperCase().replace(/[Ａ-Ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!s) return null;
  if (/W\.?I\.?C|W\.?C\.?L|ウォークイン|ウオークイン|ＷＩＣ/.test(s)) return 'WIC';
  if (/S\.?I\.?C|納戸|物入|収納|押入|クローゼット|^CL$|^C\.L|^SC$|シューズ|^PS$/.test(s)) return '収納';
  if (/L\.?D\.?K|^LD$|^L\.D|リビング|^DK$/.test(s)) return 'LDK';
  if (/主寝室|MBR|MASTER/.test(s)) return '寝室1';
  if (/子供|子ども|こども|KIDS/.test(s)) return '子供部屋';
  if (/洋室|寝室|和室|^BR$|ROOM/.test(s)) return '洋室';
  if (/浴室|^UB$|^BATH|バス/.test(s)) return '浴室';
  if (/洗面|脱衣|^WASH|サニタリー/.test(s)) return '洗面室';
  if (/トイレ|^WC$|^W\.C|^TOILET/.test(s)) return 'トイレ';
  if (/階段|^UP$|^DN$|^DOWN$/.test(s)) return '階段';
  if (/ホール|玄関|^HALL|^ENT/.test(s)) return 'ホール';
  if (/廊下/.test(s)) return '廊下';
  return null;
}

// ---------- 幾何 ----------
const pointInRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const segDist = (x, y, p, q) => { const ex = q[0] - p[0], ey = q[1] - p[1], L2 = ex * ex + ey * ey; let t = L2 > 0 ? ((x - p[0]) * ex + (y - p[1]) * ey) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - p[0] - ex * t, y - p[1] - ey * t); };
/** 点 o から向き d（単位）へ進んで、線分 p-q に当たるまでの距離（当たらなければ Infinity） */
function rayHit(o, d, p, q) {
  const ex = q[0] - p[0], ey = q[1] - p[1], den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < 0.01 * Math.hypot(ex, ey)) { // ほぼ平行（0.6°未満）：同じ線の上なら、近い方の端まで
    const off = Math.abs((p[0] - o[0]) * d[1] - (p[1] - o[1]) * d[0]); if (off > 0.03) return Infinity;
    const tp = (p[0] - o[0]) * d[0] + (p[1] - o[1]) * d[1], tq = (q[0] - o[0]) * d[0] + (q[1] - o[1]) * d[1];
    const ts = [tp, tq].filter((t) => t > 1e-6); if (!ts.length || (tp > 1e-6) !== (tq > 1e-6)) return tp > 1e-6 !== tq > 1e-6 ? 0 : Infinity;
    return Math.min(...ts);
  }
  const wx = p[0] - o[0], wy = p[1] - o[1], t = (wx * ey - wy * ex) / den, u = (wx * d[1] - wy * d[0]) / den;
  return t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? t : Infinity;
}

export const DOOR_MIN = 0.5, DOOR_MAX = 1.3; // 間仕切りの切れ目のうち、ドアの候補にする幅（m）。これより狭い切れ目は壁でふさぐ
/** 手で描いたドアが同じもの（真ん中が15cm以内・幅の差が30cm以内）か */
export const sameDoor = (m1, w1, m2, w2) => Math.hypot(m1[0] - m2[0], m1[1] - m2[1]) < 0.15 && Math.abs(w1 - w2) < 0.3;
export const MDOOR_MIN = 0.3, MDOOR_MAX = 3.0; // 手で描くドアの幅（m）
/**
 * 間仕切りの端から、線の向きに延ばして次の壁（外周・ほかの間仕切り）まで：切れ目の線を返す
 * 返り値：[{ a, b, w, kind: 'door'|'close' }]（door：ドアの候補、close：狭いのでふさぐ）
 */
export function findGaps(ring, parts) {
  const edges = ring.map((p, i) => [p, ring[(i + 1) % ring.length]]), out = [];
  parts.forEach(([p, q], si) => {
    for (const [e, o] of [[q, p], [p, q]]) {
      const L = Math.hypot(e[0] - o[0], e[1] - o[1]); if (L < 0.05) continue;
      const d = [(e[0] - o[0]) / L, (e[1] - o[1]) / L];
      let t = Infinity;
      for (const [a, b] of edges) t = Math.min(t, rayHit(e, d, a, b));
      parts.forEach(([a, b], k) => { if (k !== si) t = Math.min(t, rayHit(e, d, a, b)); });
      // 端がすでにほかの壁に付いている（5cm以内）ときは切れ目なし
      const touch = edges.some(([a, b]) => segDist(e[0], e[1], a, b) < 0.05) || parts.some(([a, b], k) => k !== si && segDist(e[0], e[1], a, b) < 0.05);
      if (touch || !(t <= DOOR_MAX)) continue;
      const b2 = [e[0] + d[0] * t, e[1] + d[1] * t], m = [(e[0] + b2[0]) / 2, (e[1] + b2[1]) / 2];
      if (out.some((g) => Math.hypot(g.m[0] - m[0], g.m[1] - m[1]) < 0.2)) continue; // 向かい合う2本の端から同じ切れ目
      out.push({ a: e, b: b2, m, w: t, kind: t >= DOOR_MIN ? 'door' : 'close' });
    }
  });
  return out;
}

/**
 * 部屋を切り分ける。
 * floors：[{ k, xy（外周 平面座標）, parts: [[p, q], ...], h（階の高さ m）, holes: [吹き抜けの外周（この階の床の穴）], gars: [ガレージの外周], deads: [デッドスペースの外周（まわりの壁は parts に入れておく）] }]
 * opt：{ cell（格子の大きさ m、初期 0.1）, names: [{ k, x, y, name }], doors: [{ k, x, y, t, st }], wins: [{ k, x, y, ax, ay（室内へ向く単位ベクトル）, area, id }] }
 * 返り値：{ rooms: [...], doors: [...], links: [...], floors: [...] }
 */
export function detectRooms(floors, opt = {}) {
  const c = opt.cell || 0.1;
  let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity;
  for (const f of floors) for (const [x, y] of f.xy) { xa = Math.min(xa, x); ya = Math.min(ya, y); xb = Math.max(xb, x); yb = Math.max(yb, y); }
  if (!Number.isFinite(xa)) return { rooms: [], doors: [], links: [], floors: [] };
  xa -= 2 * c; ya -= 2 * c; const W = Math.ceil((xb - xa) / c) + 3, H = Math.ceil((yb - ya) / c) + 3;
  const X = (i) => xa + (i + 0.5) * c, Y = (j) => ya + (j + 0.5) * c;
  const cellOf = (x, y) => { const i = Math.floor((x - xa) / c), j = Math.floor((y - ya) / c); return i >= 0 && j >= 0 && i < W && j < H ? j * W + i : -1; };
  const rooms = [], doors = [], FL = [], allDoors = [];
  for (const f of floors) {
    const N = W * H, inside = new Uint8Array(N), lab = new Int32Array(N).fill(-1); // lab：部屋の番号（-1 部屋でない、-2 壁）
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = X(i), y = Y(j); if (pointInRing(x, y, f.xy) && !(f.gars || []).some((g) => pointInRing(x, y, g))) inside[j * W + i] = 1; }
    const gaps = findGaps(f.xy, f.parts || []);
    const fdoors = [];
    for (const g of gaps) {
      if (g.kind !== 'door') continue;
      const ov = (opt.doors || []).find((d) => d.k === f.k && Math.hypot(d.x - g.m[0], d.y - g.m[1]) < 0.4);
      fdoors.push({ k: f.k, a: g.a, b: g.b, m: g.m, w: g.w, t: ov?.t || 'swing', st: ov?.st || 'auto', fan: okFan(ov?.fan), hg: ov?.hg ? 1 : 0, sw: ov?.sw === -1 ? -1 : 1 }); // hg：つり元（0 a側・1 b側。引き戸は引き込む側）、sw：開く向き（1・-1）
    }
    // 手で描いたドア（切れ目のない壁の途中や、1.3mより広い切れ目）。同じ所に自動で読んだ切れ目があれば、描いたほうを使う
    for (const [a, b] of f.mdoors || []) {
      const w = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(w >= MDOOR_MIN && w <= MDOOR_MAX)) continue;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (fdoors.some((q) => q.man && sameDoor(q.m, q.w, m, w))) continue; // 同じ場所に二重に描いたドアは1つにまとめる
      for (let i = fdoors.length - 1; i >= 0; i--) if (!fdoors[i].man && Math.hypot(fdoors[i].m[0] - m[0], fdoors[i].m[1] - m[1]) < 0.4) fdoors.splice(i, 1);
      const ov = (opt.doors || []).find((d) => d.k === f.k && Math.hypot(d.x - m[0], d.y - m[1]) < 0.4);
      fdoors.push({ k: f.k, a, b, m, w, t: ov?.t || 'swing', st: ov?.st || 'auto', fan: okFan(ov?.fan), hg: ov?.hg ? 1 : 0, sw: ov?.sw === -1 ? -1 : 1, man: true });
    }
    const walls = (f.parts || []).concat(gaps.filter((g) => g.kind === 'close').map((g) => [g.a, g.b]), fdoors.filter((d) => d.t !== 'none').map((d) => [d.a, d.b]));
    const r0 = c * 0.75;
    for (const [p, q] of walls) {
      const i0 = Math.max(0, Math.floor((Math.min(p[0], q[0]) - r0 - xa) / c)), i1 = Math.min(W - 1, Math.ceil((Math.max(p[0], q[0]) + r0 - xa) / c));
      const j0 = Math.max(0, Math.floor((Math.min(p[1], q[1]) - r0 - ya) / c)), j1 = Math.min(H - 1, Math.ceil((Math.max(p[1], q[1]) + r0 - ya) / c));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inside[j * W + i] && segDist(X(i), Y(j), p, q) <= r0) lab[j * W + i] = -2;
    }
    // 手で描いた「仕切らない」のドア：切れ目のない壁の途中に描いた所も壁をあけて、両側を1つの部屋にする（交わるほかの壁はあけない）
    for (const d of fdoors) {
      if (!d.man || d.t !== 'none') continue;
      const [p, q] = [d.a, d.b], L = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
      const along = (w) => { const l = Math.hypot(w[1][0] - w[0][0], w[1][1] - w[0][1]); return l > 0 && Math.abs(((w[1][0] - w[0][0]) * uy - (w[1][1] - w[0][1]) * ux) / l) < 0.05 && Math.abs((w[0][0] - p[0]) * uy - (w[0][1] - p[1]) * ux) < 0.1; };
      const cross = walls.filter((w) => !along(w));
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const v = j * W + i; if (lab[v] !== -2) continue; const x = X(i), y = Y(j), t = (x - p[0]) * ux + (y - p[1]) * uy; if (t < r0 || t > L - r0) continue; /* ドアの幅の内側だけ（となりのドア・壁の端はあけない） */ if (segDist(x, y, p, q) <= r0 + 0.1 && !cross.some((w) => segDist(x, y, w[0], w[1]) <= r0)) lab[v] = -1; }
    }
    // 4方向につながる範囲を1つの部屋にする
    const st = new Int32Array(N); const ids = [];
    for (let s = 0; s < N; s++) {
      if (!inside[s] || lab[s] !== -1) continue;
      const id = rooms.length + ids.length; let n = 0, top = 0, sx = 0, sy = 0; st[top++] = s; lab[s] = id; const cells = [];
      while (top) { const v = st[--top]; cells.push(v); n++; sx += v % W; sy += Math.floor(v / W); const i = v % W, j = (v - i) / W; for (const u of [i > 0 ? v - 1 : -1, i < W - 1 ? v + 1 : -1, j > 0 ? v - W : -1, j < H - 1 ? v + W : -1]) if (u >= 0 && inside[u] && lab[u] === -1) { lab[u] = id; st[top++] = u; } }
      ids.push({ id, cells, n, sx, sy });
    }
    // 小さすぎる範囲（0.3㎡未満）は部屋にしない
    const keep = [];
    for (const r of ids) { if (r.n * c * c < 0.3) { for (const v of r.cells) lab[v] = -2; continue; } keep.push(r); }
    const remap = new Map(); keep.forEach((r, k) => remap.set(r.id, rooms.length + k));
    for (let s = 0; s < N; s++) if (lab[s] >= 0) lab[s] = remap.get(lab[s]) ?? -2;
    // 壁のますも、壁の線（中心）で分けて両側の部屋に入れる（面積は壁の中心線まで）。ドアの両側・外壁の長さを調べる前の lab は raw に残す
    const raw = lab.slice(), segX = (ax, ay, bx, by, p, q) => { const o = (x1, y1, x2, y2, x3, y3) => (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1); return o(ax, ay, bx, by, p[0], p[1]) * o(ax, ay, bx, by, q[0], q[1]) < 0 && o(p[0], p[1], q[0], q[1], ax, ay) * o(p[0], p[1], q[0], q[1], bx, by) < 0; };
    const near = []; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) if (di || dj) near.push([di, dj, di * di + dj * dj]); near.sort((p, q) => p[2] - q[2]);
    for (let s = 0; s < N; s++) {
      if (!inside[s] || raw[s] >= 0) continue; const i = s % W, j = (s - i) / W, x = X(i), y = Y(j), ws = walls.filter((w) => segDist(x, y, w[0], w[1]) < 0.45);
      for (const [di, dj] of near) { const i2 = i + di, j2 = j + dj; if (i2 < 0 || j2 < 0 || i2 >= W || j2 >= H) continue; const u = raw[j2 * W + i2]; if (u >= 0 && !ws.some((w) => segX(x, y, X(i2), Y(j2), w[0], w[1]))) { lab[s] = u; break; } }
    }
    for (let ch = true; ch;) { ch = false; const l0 = lab.slice(); for (let s = 0; s < N; s++) if (inside[s] && l0[s] < 0) for (const u of [s - 1, s + 1, s - W, s + W]) if (l0[u] >= 0) { lab[s] = l0[u]; ch = true; break; } } // 残り（小さすぎて部屋にしない範囲など）は、となりの部屋へ
    for (const r of keep) r.all = []; { const by = new Map(keep.map((r) => [remap.get(r.id), r])); for (let s = 0; s < N; s++) if (inside[s] && lab[s] >= 0) by.get(lab[s])?.all.push(s); }
    for (const r of keep) {
      const id = remap.get(r.id), area = r.all.length * c * c;
      // 名札の位置：重心にいちばん近い、その部屋のます
      const gx = r.sx / r.n, gy = r.sy / r.n; let best = r.cells[0], bd = Infinity;
      for (const v of r.cells) { const i = v % W, j = (v - i) / W, d = (i - gx) ** 2 + (j - gy) ** 2; if (d < bd) { bd = d; best = v; } }
      let i0 = W, i1 = 0, j0 = H, j1 = 0; for (const v of r.all) { const i = v % W, j = (v - i) / W; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
      rooms.push({ id, k: f.k, area, h: f.h, lx: X(best % W), ly: Y(Math.floor(best / W)), bbox: [xa + i0 * c, ya + j0 * c, xa + (i1 + 1) * c, ya + (j1 + 1) * c], outline: outlineOf(r.all, W, xa, ya, c), extLen: 0, roofA: 0, floorA: 0, ovhA: 0, wins: [], name: null, guessed: false });
    }
    // 外壁に面する長さ（隣のますが外周の外）
    const R = (v) => rooms[lab[v]];
    for (let s = 0; s < N; s++) {
      if (lab[s] < 0) continue; const i = s % W, j = (s - i) / W;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let u = (j + dj) * W + i + di; if (!inside[u]) R(s).extLen += c; }
    }
    for (const d of fdoors) { // ドアの両側の部屋
      const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1, nx = -(d.b[1] - d.a[1]) / L, ny = (d.b[0] - d.a[0]) / L;
      const side = (s) => { for (const r2 of [0.25, 0.35, 0.5, 0.7]) { const v = cellOf(d.m[0] + nx * r2 * s, d.m[1] + ny * r2 * s); if (v >= 0 && raw[v] >= 0) return raw[v]; } return -1; };
      d.r1 = side(1); d.r2 = side(-1);
      d.n = (allDoors.filter((q) => q.k === f.k).length) + 1; allDoors.push(d);
      if (d.t === 'none' || d.r1 < 0 || d.r2 < 0 || d.r1 === d.r2) continue;
      d.id = doors.length; doors.push(d);
    }
    // 同じ壁の上で一部だけ重なっているドア（一覧で知らせる）
    for (const d of fdoors) {
      const ux = (d.b[0] - d.a[0]) / d.w, uy = (d.b[1] - d.a[1]) / d.w;
      d.over = fdoors.filter((q) => { if (q === d) return false; const off = (p) => Math.abs((p[0] - d.a[0]) * uy - (p[1] - d.a[1]) * ux), t = (p) => (p[0] - d.a[0]) * ux + (p[1] - d.a[1]) * uy; return off(q.a) < 0.1 && off(q.b) < 0.1 && Math.min(d.w, Math.max(t(q.a), t(q.b))) - Math.max(0, Math.min(t(q.a), t(q.b))) > 0.1; }).map((q) => q.n);
    }
    FL.push({ k: f.k, lab, inside, holes: f.holes || [], h: f.h, xy: f.xy, z0: f.z0, z1: f.z1 });
  }
  // 間仕切りでとなり合う部屋
  const links = new Map(), lk = (a, b) => { const key = a < b ? `${a}|${b}` : `${b}|${a}`; if (!links.has(key)) links.set(key, { a: Math.min(a, b), b: Math.max(a, b), wallL: 0, vA: 0, openA: 0 }); return links.get(key); };
  for (const F of FL) {
    const { lab } = F;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const s = j * W + i; if (lab[s] < 0) continue;
      for (const u of [i + 1 < W ? s + 1 : -1, j + 1 < H ? s + W : -1]) if (u >= 0 && lab[u] >= 0 && lab[u] !== lab[s]) lk(lab[s], lab[u]).wallL += c; // 右・下が別の部屋なら壁
    }
  }
  // 上下の階：重なる面積（床・天井を伝わる熱）と、吹き抜け・階段で開いている面積
  const byK = new Map(FL.map((F) => [F.k, F])), deadAt = (k, x, y) => !!floors.find((f) => f.k === k)?.deads?.some((q) => pointInRing(x, y, q)); // デッドスペースは吹き抜けでも上下につながない
  for (const F of FL) {
    const U = byK.get(F.k + 1);
    for (let s = 0; s < W * H; s++) {
      const r = F.lab[s]; if (r < 0) continue; const room = rooms[r];
      const above = U ? U.lab[s] : -1, x = X(s % W), y = Y(Math.floor(s / W));
      if (!U || !U.inside[s]) room.roofA += c * c; // 上に階がない部分（屋根・屋上の天井）
      if (F.k === floors[0].k) room.floorA += c * c;
      else { const D = byK.get(F.k - 1); if (!D || !D.inside[s]) room.ovhA += c * c; }
      if (above >= 0) { const L = lk(r, above); L.vA += c * c; if (!deadAt(F.k, x, y) && !deadAt(U.k, x, y) && (U.holes || []).some((hr) => pointInRing(x, y, hr))) L.openA += c * c; L.vert = true; L.lo = r; L.hi = above; }
    }
  }
  // 窓：室内へ少し入った点の部屋
  for (const w of opt.wins || []) {
    const F = byK.get(w.k); if (!F) continue;
    let r = -1; for (const d of [0.7, 0.5, 0.9, 1.2]) { const v = cellOf(w.x + w.ax * d, w.y + w.ay * d); if (v >= 0 && F.lab[v] >= 0) { r = F.lab[v]; break; } }
    if (r >= 0) rooms[r].wins.push(w);
  }
  // 名前：保存した名前（部屋の中の点）→ チラシの「洋室」は広い順に寝室1・寝室2・子供部屋 → 名前がなければ推定
  const isMerged = (r) => allDoors.some((d) => d.t === 'none' && d.k === r.k && (d.r1 === r.id || d.r2 === r.id)); // 「仕切らない」で1つになった部屋か
  for (const r of rooms) r.merged = isMerged(r);
  { const D = new Map(floors.map((f) => [f.k, f.deads || []])); for (const r of rooms) if ((D.get(r.k) || []).some((q) => pointInRing(r.lx, r.ly, q))) { r.name = DEAD; r.named = r.dead = true; } } // 地図で描いたデッドスペース
  for (const nm of opt.names || []) {
    const F = byK.get(nm.k); if (!F) continue;
    let r = -1; for (const d of [0, 0.2, 0.4]) { for (const [dx, dy] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]]) { const v = cellOf(nm.x + dx, nm.y + dy); if (v >= 0 && F.lab[v] >= 0) { r = F.lab[v]; break; } } if (r >= 0) break; }
    if (r >= 0 && nm.name === '階段') { rooms[r].stair = true; (rooms[r].stairAt ||= []).push([nm.x, nm.y]); } // ホールなどと1つの部屋になっても、階段のある所を覚えておく
    if (r >= 0 && nm.name && nm.name !== '洋室' && ROOM_NAMES.includes(nm.name) && (nm.name === '階段' || nm.name === 'ホール' || nm.name === '玄関' || isMerged(rooms[r]))) (rooms[r].marks ||= []).push({ name: nm.name, x: nm.x, y: nm.y }); // 「仕切らない」で1つになった部屋にも、間取り図に両方の名前を出すため
    if (r >= 0 && !rooms[r].named) { rooms[r].name = nm.name || null; rooms[r].named = true; rooms[r].fromLabel = !!nm.label; }
  }
  // 吹き抜けの部分：名前がなく、床の半分以上が吹き抜けの部屋
  for (const F of FL) {
    const hs = F.holes || []; if (!hs.length) continue; const n = new Map(), v = new Map();
    for (let s = 0; s < W * H; s++) { const r = F.lab[s]; if (r < 0) continue; n.set(r, (n.get(r) || 0) + 1); if (hs.some((q) => pointInRing(X(s % W), Y(Math.floor(s / W)), q))) v.set(r, (v.get(r) || 0) + 1); }
    for (const [r, c1] of v) if (!rooms[r].name && c1 / n.get(r) >= 0.5) { rooms[r].name = VOID; rooms[r].void = true; }
  }
  // LDKと階段・ホールなどが「仕切らない」で1つになった部屋は、名前を入れた順によらずLDKとして扱う（人・家電の熱や給気の配分、エアコンの表示のため）
  // name0：この決まりの前の名前（保存済みのエアコンの設定を引き継ぐため）
  for (const r of rooms) if (r.name && !isLiving(r.name) && r.name !== '洋室' && (r.marks || []).some((m) => m.name === 'LDK')) { r.name0 = r.name; if (!r.marks.some((m) => m.name === r.name)) { const m0 = (opt.names || []).find((q) => q.k === r.k && q.name === r.name); if (m0) r.marks.push({ name: r.name, x: m0.x, y: m0.y }); } r.name = 'LDK'; }
  const usedN = new Set(rooms.map((r) => r.name).filter(Boolean));
  const beds = ['寝室1', '寝室2'].filter((n) => !usedN.has(n));
  for (const r of rooms.filter((q) => q.name === '洋室').sort((p, q) => q.area - p.area)) r.name = beds.shift() || '子供部屋';
  if (!(opt.names || []).length) guessNames(rooms.filter((r) => !r.dead && !r.void));
  for (const r of rooms) if (r.name && r.name !== DEAD && r.name !== VOID && !ROOM_NAMES.includes(r.name)) r.name = null;
  // 同じ名前（子供部屋が2つなど）は区別できるように番号を付けたキーにする
  const cnt = {}, cnt0 = {};
  for (const r of rooms) { const n = r.name0 || r.name || '未設定'; cnt0[n] = (cnt0[n] || 0) + 1; r.key0 = `${r.k}:${n}:${cnt0[n]}`; } // 前の版でのキー
  for (const r of rooms) { const n = r.name || '未設定'; cnt[n] = (cnt[n] || 0) + 1; r.key = `${r.k}:${n}:${cnt[n]}`; r.label = r.name ? (rooms.filter((q) => q.name === r.name && q.k === r.k).length > 1 ? `${r.name}（${rooms.filter((q) => q.name === r.name && q.k === r.k && q.id <= r.id).length}）` : r.name) : `部屋${r.id + 1}`; }
  for (const r of rooms) { const seen = new Set([r.name]); r.marks = (r.marks || []).filter((m) => !seen.has(m.name) && seen.add(m.name)); } // 部屋の名前と違うものだけ（1つずつ）
  // 階段：下の階か上の階の階段と、その上・下の部屋の重なりを開いている面積にする（上限3.3㎡）
  for (const L of links.values()) if (L.vert) {
    const lo = rooms[L.lo], hi = rooms[L.hi];
    // 階段がホールやLDKと1つの部屋になっているとき：階段のある所の真上・真下の部屋とだけつながる
    const at = (r, o) => r.name !== '階段' && (r.stairAt || []).some(([x, y]) => { const v = cellOf(x, y); return v >= 0 && byK.get(o.k)?.lab[v] === o.id; });
    if (lo.dead || hi.dead) continue;
    if (lo.name === '階段' || hi.name === '階段' || at(lo, hi) || at(hi, lo)) L.openA = Math.max(L.openA, Math.min(3.3, L.vA)); // 下の階・上の階のどちらかが階段（2階のLDKの中の階段から3階の階段へ上がる場合も）
  }
  return { rooms, doors, allDoors, links: [...links.values()], floors: FL.map((F) => ({ k: F.k, xy: F.xy, h: F.h, z0: F.z0, z1: F.z1, lab: F.lab })), grid: { W, H, xa, ya, c } };
}

/** 保存済みのエアコンの設定（部屋のキーごと）を、部屋の名前の決まりが変わったあとのキーへ移す（1つの設定につき1回だけ） */
export function moveAcKeys(rc, rooms) {
  if (rc.kv === 2) return rc;
  const mv = rooms.filter((r) => r.key0 && r.key0 !== r.key);
  if (mv.length) {
    const to = new Map(mv.map((r) => [r.key0, r.key]));
    for (const g of ['ac', 'wkw', 'wpos', 'wop', 'whm', 'wopC', 'whmC', 'wsep']) { const o = rc[g]; if (!o || typeof o !== 'object') continue; const old = mv.map((r) => o[r.key0]); for (const r of mv) { delete o[r.key0]; } mv.forEach((r, i) => { if (old[i] !== undefined) o[r.key] = old[i]; else delete o[r.key]; }); }
    if (Array.isArray(rc.whole)) rc.whole = [...new Set(rc.whole.map((q) => to.get(q) || q))];
  }
  rc.kv = 2; return rc;
}
/** 点（平面座標）がどの部屋か（部屋の番号。なければ -1）。少しずれていても近くの部屋を探す */
/** ドアの上のパイプファン（ホールなどの空気を部屋へ送る）：q 風量 ㎥/h、w 消費電力 W、tm 動かす時間（ac：エアコンと同じ／all：24時間／hm：op の時間帯）、off：止めている（お客様用の画面の比較用） */
export const FAN_DEF = { q: 100, w: 5, tm: 'ac', op: [17, 23] };
export function okFan(f) {
  if (!f || typeof f !== 'object') return null;
  const num = (v, lo, hi, d) => (Number.isFinite(v) && v >= lo && v <= hi ? v : d), hr = (h) => Number.isInteger(h) && h >= 0 && h <= 24;
  return { q: num(f.q, 10, 500, FAN_DEF.q), w: num(f.w, 0, 100, FAN_DEF.w), tm: ['ac', 'all', 'hm'].includes(f.tm) ? f.tm : 'ac', op: Array.isArray(f.op) && f.op.length === 2 && f.op.every(hr) ? f.op.slice() : FAN_DEF.op.slice(), ...(f.off ? { off: true } : {}) };
}
/** ファンが h 時に動いているか。acOn：「エアコンと同じ」のときに見るエアコンが動いているか */
export const fanRuns = (f, h, acOn) => !!f && !f.off && (f.tm === 'all' ? true : f.tm === 'hm' ? (f.op[0] < f.op[1] ? h >= f.op[0] && h < f.op[1] : f.op[0] > f.op[1] ? h >= f.op[0] || h < f.op[1] : false) : !!acOn);
/** ファンが運ぶ熱（W/K）：風量 × 空気の容積比熱。同じ量の空気がドア下のすき間などから戻るものとして、両側を同じだけ入れ替える */
export const fanG = (f) => (RHO_CP * f.q) / 3600;
/** 部屋の壁ぎわの線：[{ w: 'n'|'s'|'e'|'w'（部屋から見てどちら側の壁か）, c: 壁の位置, a, b: 壁に沿った範囲 }]。凹凸のある部屋でも実際の壁ごとに返す */
export function roomEdges(r) {
  const o = r.outline || [], out = [];
  const inside = (x, y) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [a, b] = o[i], [d, e] = o[j]; if ((b > y) !== (e > y) && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; };
  for (let i = 0; i < o.length; i++) {
    const [x1, y1] = o[i], [x2, y2] = o[(i + 1) % o.length], mx = (x1 + x2) / 2, my = (y1 + y2) / 2, e = 0.03;
    if (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) > 1e-6) out.push({ w: inside(mx - e, my) ? 'e' : 'w', c: x1, a: Math.min(y1, y2), b: Math.max(y1, y2) });
    else if (Math.abs(y1 - y2) < 1e-6 && Math.abs(x1 - x2) > 1e-6) out.push({ w: inside(mx, my - e) ? 'n' : 's', c: y1, a: Math.min(x1, x2), b: Math.max(x1, x2) });
  }
  const long = out.filter((q) => q.b - q.a >= 0.8); return long.length ? long : out; // エアコン（幅0.8m）が付く長さの壁
}
/** エアコンを付ける壁の線と、壁に沿った位置。wall：壁の側、v：壁に沿った位置、c：選んだ壁の位置（なければ、その位置でいちばん外側の壁） */
export function acSpot(r, wall, v, c) {
  let es = roomEdges(r).filter((q) => q.w === wall); if (!es.length) return null;
  const off = (q) => Math.max(0, q.a - v, v - q.b), sg = wall === 'n' || wall === 'e' ? -1 : 1;
  es = es.sort((p, q) => (c != null ? Math.abs(p.c - c) + off(p) - Math.abs(q.c - c) - off(q) : off(p) - off(q) || sg * (p.c - q.c)));
  const q = es[0], h = 0.45; return { c: q.c, v: q.b - q.a <= 2 * h ? (q.a + q.b) / 2 : Math.max(q.a + h, Math.min(q.b - h, v)) };
}
/**
 * 階段の範囲（室内を眺めるとき、天井と上の階の床をあける所）：壁と、すべてのドアの線（「仕切らない」も閉じたものとして）で囲まれた所の外周。
 * f：その階（detectRooms に渡すものと同じ）、names：その階の名前。壁などで区切られていない広い所（10㎡超）は、範囲が分からないので返さない
 */
export function stairRings(f, names) {
  const st = names.filter((n) => n.k === f.k && n.name === '階段'); if (!st.length) return [];
  const R = detectRooms([{ ...f, holes: [] }], { names: [], doors: [], wins: [] }), out = new Map();
  for (const n of st) { const id = roomAtPoint(R, f.k, n.x, n.y), r = R.rooms[id]; if (r && r.area <= 10) out.set(id, r.outline); }
  return [...out.values()];
}
/**
 * 壁からずれたドアを元の位置へ合わせ直す移動（建物だけを動かし、ドアが取り残されたとき用）。
 * walls：{ 階: [[p,q]…] }（外周も含む）、doors：[{ k, a, b }]。座標は建物の向きに回したもの（壁は縦か横）。
 * 傾きをそろえてから、ドアの端が壁の端に合う移動をすべて試し、全部のドアの端が壁に乗るものを選ぶ。
 * 戻り値：{ off: [ずれているドアの番号], fn: 点を移す関数 }（ずれていなければ null、合う位置がなければ fn は null）
 */
export function fitDoors(walls, doors) {
  const dw = (k, p) => { let d = 9; for (const [a, b] of walls[k] || []) d = Math.min(d, segDist(p[0], p[1], a, b)); return d; };
  const off = doors.map((d, i) => (dw(d.k, d.a) > 0.1 || dw(d.k, d.b) > 0.1 ? i : -1)).filter((i) => i >= 0);
  if (!off.length) return null;
  const T = off.map((i) => doors[i]), ang = T.map((d) => { const t = Math.atan2(d.b[1] - d.a[1], d.b[0] - d.a[0]), q = Math.PI / 2; return t - Math.round(t / q) * q; }).sort((x, y) => x - y), th = -ang[ang.length >> 1];
  const c = Math.cos(th), s = Math.sin(th), rot = ([x, y]) => [x * c - y * s, x * s + y * c], E = T.flatMap((d) => [{ k: d.k, p: rot(d.a) }, { k: d.k, p: rot(d.b) }]);
  let best = null;
  for (const e of E) for (const w of walls[e.k] || []) for (const z of w) {
    const tx = z[0] - e.p[0], ty = z[1] - e.p[1]; let sum = 0; for (const q of E) { sum += Math.min(0.5, dw(q.k, [q.p[0] + tx, q.p[1] + ty])); if (best && sum > best.v + 0.02) break; }
    // 同じくらい合うときは、動く距離の短いほう
    const mv = Math.hypot(rot(T[0].a)[0] + tx - T[0].a[0], rot(T[0].a)[1] + ty - T[0].a[1]), v = sum + mv * 0.002;
    if (!best || v < best.v) best = { v, sum, tx, ty };
  }
  const ok = best && T.length >= 2 && best.sum / E.length < 0.05;
  return { off, th, fn: ok ? (p) => { const q = rot(p); return [q[0] + best.tx, q[1] + best.ty]; } : null };
}
export function roomAtPoint(R, k, x, y) {
  const F = R?.floors?.find((f) => f.k === k); if (!F) return -1;
  const { W, H, xa, ya, c } = R.grid;
  for (const d of [0, 0.2, 0.4]) for (const [dx, dy] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]]) { const i = Math.floor((x + dx - xa) / c), j = Math.floor((y + dy - ya) / c); if (i >= 0 && j >= 0 && i < W && j < H && F.lab[j * W + i] >= 0) return F.lab[j * W + i]; }
  return -1;
}

/** 名前がひとつも入っていないとき（地図で間仕切りを描いた検討プラン）：広さと窓で推定する（推定と分かるように guessed を付ける） */
function guessNames(rooms) {
  const big = rooms.slice().sort((p, q) => q.area - p.area);
  const set = (r, n) => { r.name = n; r.guessed = true; };
  if (big[0] && big[0].area >= 10) set(big[0], 'LDK');
  const beds = ['寝室1', '寝室2', '子供部屋', '子供部屋'];
  for (const r of big) {
    if (r.name) continue;
    const bw = r.bbox[2] - r.bbox[0], bh = r.bbox[3] - r.bbox[1];
    if (r.area < 1.2) set(r, '収納');
    else if (Math.min(bw, bh) < 1.3 && Math.max(bw, bh) > 2.4) set(r, '廊下');
    else if (r.area >= 4.5 && r.wins.length && beds.length) set(r, beds.shift());
  }
}

/** 部屋のますの外形を、ますの辺をつないだ多角形にする（いちばん長いひと回り） */
function outlineOf(cells, W, xa, ya, c) {
  const set = new Set(cells), out = new Map(); // out：点 → そこから出る辺の行き先（角どうしが点で接する所では2本ある）
  const P = (i, j) => `${i},${j}`, add = (i, j, i2, j2) => { const k = P(i, j); if (!out.has(k)) out.set(k, []); out.get(k).push([i2, j2]); };
  for (const v of cells) {
    const i = v % W, j = (v - i) / W;
    if (!set.has(v - W)) add(i, j, i + 1, j); // 上の辺（左→右）
    if (!set.has(v + 1)) add(i + 1, j, i + 1, j + 1);
    if (!set.has(v + W)) add(i + 1, j + 1, i, j + 1);
    if (!set.has(v - 1)) add(i, j + 1, i, j);
  }
  let best = [];
  for (const [s, list] of out) {
    while (list.length) { // まだ通っていない辺から、もとの点に戻るまでひと回り
      let [i, j] = s.split(',').map(Number), d = null; const loop = [];
      for (let n = 0; n < 200000; n++) {
        const o = out.get(P(i, j)); if (!o?.length) break;
        // 2本あるときは、部屋の内側（進む向きの右）へ曲がるほうを選ぶ
        let q = 0; if (o.length > 1 && d) { const r = o.findIndex(([a, b]) => a - i === -d[1] && b - j === d[0]); if (r >= 0) q = r; }
        const [a, b] = o.splice(q, 1)[0]; loop.push(P(i, j)); d = [a - i, b - j]; i = a; j = b;
      }
      if (loop.length > best.length) best = loop;
    }
  }
  const pts = best.map((k) => { const [i, j] = k.split(',').map(Number); return [xa + i * c, ya + j * c]; });
  return pts.filter((p, i) => { const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9; });
}

// ---------- エアコン ----------
// 能力の目安（「〇畳用」の呼び：冷房能力・暖房能力 kW）。日本冷凍空調工業会のガイドライン（JRA4002）の畳数の目安で表示される一般的な機種
export const AC_SIZES = [[6, 2.2, 2.5], [8, 2.5, 2.8], [10, 2.8, 3.6], [12, 3.6, 4.2], [14, 4.0, 5.0], [18, 5.6, 6.7], [20, 6.3, 7.1], [23, 7.1, 8.5], [26, 8.0, 9.5], [29, 9.0, 10.6]];
// 能力の範囲（冷房の定格 kW → [冷房の最小, 冷房の最大, 暖房の最大] kW）。日立ルームエアコン Eシリーズ（2026年モデル）の仕様表の値。表にない8.0・9.0kWは定格のまま（最小は7.1kWと同じ）
export const AC_RANGE = { 2.2: [0.3, 2.7, 4.2], 2.5: [0.3, 3.2, 4.5], 2.8: [0.3, 3.4, 5.2], 3.6: [0.3, 3.8, 5.7], 4.0: [0.4, 5.3, 9.5], 5.6: [0.5, 5.8, 9.6], 6.3: [0.6, 6.7, 9.7], 7.1: [0.6, 7.2, 9.9], 8.0: [0.6, 8.0, 9.5], 9.0: [0.6, 9.0, 10.6] };
/** 計算に使うエアコンの能力（W）。s：AC_SIZES の1行。capC・capH：出せる上限（最大能力）、minC：冷房でこれより絞れない出力 */
export const acCaps = (s) => { const g = AC_RANGE[s[1]] || [0.5, s[1], s[2]]; return { capC: g[1] * 1000, capH: g[2] * 1000, minC: g[0] * 1000 }; };
export const TATAMI = 1.62; // 1畳の面積（㎡）
export const acFor = (area) => AC_SIZES.find((s) => s[0] * TATAMI >= area - 1e-9) || AC_SIZES[AC_SIZES.length - 1];

// 運転する時間帯の初期値：どの部屋も同じ 6〜8時・17〜24時（プランどうしを同じ条件で比べるため）
export const SCHED_DEF = { main: [[6, 8], [17, 24]], bed: [[6, 8], [17, 24]], kid: [[6, 8], [17, 24]] };
// ---- 省エネ基準の暖冷房スケジュール（居室間歇運転・4人世帯） ----
// 出典：建築研究所 heat_load_calc（schedule/ld.json・main_bed.json・child_1.json）の在室時間。子供部屋は、どの部屋も子供室1の時間割にそろえる（資料は子供室1・2で時間が違う）。冷暖房は「部屋に人がいる時間」に行う。
// 平日・休日の2種類（省エネ基準の暖冷房スケジュールの区分）。h：暖房（就寝中＝0時〜起床は暖房しない）、c：冷房（就寝中も冷房する）。値は [平日, 休日] の24文字（1＝運転）
const hmR = (...rs) => Array.from({ length: 24 }, (_, h) => (rs.some(([a, z]) => h >= a && h < z) ? '1' : '0')).join('');
const stdLd = [hmR([6, 10], [12, 14], [16, 24]), hmR([8, 14], [16, 23])];
// 寝室の暖房（平日・休日）と子供部屋の平日の暖房は、当社の設定で20〜24時（2026年12月27日。省エネ基準の在室時間では、寝室は23〜24時）。子供部屋は、省エネ基準の在室時間にある1時間だけの停止（平日21〜22時・休日19〜20時）をなくし、続けて運転する。冬の休日は16〜24時だけ
export const STD_AC = {
  main: { h: stdLd, c: stdLd },
  bed: { h: [hmR([20, 24]), hmR([20, 24])], c: [hmR([0, 7], [23, 24]), hmR([0, 8], [23, 24])] },
  kid: { h: [hmR([20, 24]), hmR([16, 24])], c: [hmR([0, 7], [20, 24]), hmR([0, 12], [16, 24])] },
};
// 1年365日の平日（0）・休日（1）。出典：建築研究所 pyhees（省エネ基準の計算プログラム）data/schedule.csv の「暖冷房」の列（平日251日・休日114日。1月1日から）
export const STD_HOL = '10000011000001100000110000011000001100000110000011000001100000110000011000001101000110000011000001100000110000011000001100111110000011000001100000110000011000001100000110000011000001100000110000011000101100000110000011000001100000110000011000001100000110000111000001100000110000011010001100000110000011000011100000110000011000101100000110000011000001100000110000011';
/** 1年の i 時間目（0〜8759）が休日か */
export const isHol = (i) => STD_HOL[Math.floor(i / 24) % 365] === '1';
export const opOn = (slots, j) => (slots || []).some(([a, z]) => (a < z ? j >= a && j < z : a > z ? j >= a || j < z : false));

/** ドアをその時間に閉めているか。st：'open'・'closed'・'auto'（部屋の種類で決める） */
export function doorClosed(d, rooms, acOn, whole = false) {
  if (d.t === 'open') return false; // 開口（建具なし）
  if (d.st === 'open') return false;
  if (d.st === 'closed') return true;
  const A = rooms[d.r1], B = rooms[d.r2], ka = roomKind(A?.name), kb = roomKind(B?.name);
  if (A?.name === 'トイレ' || B?.name === 'トイレ' || ka === 'store' || kb === 'store' || ka === 'dead' || kb === 'dead') return true; // トイレ・収納：いつも閉める（浴室・洗面室は開けておく：カビにくく、暖かい空気も回る）
  if (ka === 'wet' || kb === 'wet') return false; // 浴室・洗面室のドアは、LDK・寝室でエアコンを使っていても開けておく（暖かい空気が回るように）
  if (whole) return false; // 1〜2台で家全体：ほかの部屋へ流れるように開けておく
  for (const [r, k] of [[A, ka], [B, kb]]) if ((k === 'bed' || k === 'main') && acOn[r.id]) return true; // 寝室・子供部屋・LDK：エアコンを使っている時間は閉める
  return false;
}
/** ドアの開け閉めの初期値の説明 */
export function doorAutoText(d, rooms, whole = false) {
  const ka = roomKind(rooms[d.r1]?.name), kb = roomKind(rooms[d.r2]?.name);
  if (d.t === 'open') return '開口（いつも開いている）';
  if (rooms[d.r1]?.name === 'トイレ' || rooms[d.r2]?.name === 'トイレ' || ka === 'store' || kb === 'store' || ka === 'dead' || kb === 'dead') return 'いつも閉める';
  if (ka === 'wet' || kb === 'wet') return '開ける';
  if (!whole && ([ka, kb].includes('bed') || [ka, kb].includes('main'))) return 'エアコンを使う時間は閉める';
  return '開ける';
}

export const DOOR_OPEN_K = 1; // 開けている開き戸・引き戸：全開の出入口の式どおり（2026年12月31日。それまでは半分。戸建て・マンション共通）
const G = 9.8, RHO_CP = 1200; // 重力加速度、空気の容積比熱 J/(㎥K)
/** 開いた出入口を通る空気の入れ替わり（温度差による両方向の流れ）W/K。w：幅 m、h：高さ m */
const doorAir = (w, h, dT, Tm) => RHO_CP * ((0.6 / 3) * w * Math.sqrt((G * h ** 3 * Math.abs(dT)) / (Tm + 273.15)) + 0.01 * w);
/** 水平の開口（階段・吹き抜け）の入れ替わり W/K。下の方が暖かいときは大きく、上の方が暖かいときは小さい */
const holeAir = (A, dT, Tm) => { const D = Math.sqrt(A), q = 0.055 * A * Math.sqrt((G * D * Math.abs(dT)) / (Tm + 273.15)); return RHO_CP * ((dT > 0 ? q : 0.1 * q) + 0.005 * A); };

export const U_PART = 2.2, U_DOOR = 2.5, U_FLOOR = 1.4, DOOR_H = 2.0; // 間仕切り壁・室内ドア・上下の階の間の床のU値（W/㎡K）、ドアの高さ（m）

/**
 * 部屋ごとの室温を1年分（1時間ごと）計算する。
 * M：{
 *   n（部屋の数）, UA[]（外気への熱の逃げ W/K）, C[]（熱容量 J/K）, vf[]（換気を分ける割合）, ventH(i, Tmean)（家全体の換気・すき間風 W/K）,
 *   または分けるとき：ventM（機械換気の外気 W/K）・vfM[]（給気の部屋の割合）, ventT（排気の部屋へ流れる空気 W/K）・vfX[]（排気の部屋の割合）, leakH(i, Tmean)（すき間風 W/K）・vfL[]（すき間風の割合）,
 *   hood?（hoodOf の返り値。レンジフードを回す時間に、余分な外気が給気の部屋から入り、コンロの部屋へ流れる）,
 *   flows?（ventFlows の返り値。あるときは、排気の部屋へ流れる空気を、居室の平均ではなくドアのつながりどおりに部屋から部屋へ流す）,
 *   cut?[]（カーテン・シャッターを閉めている間に減る熱の逃げ W/K。部屋ごとに8760）,
 *   gain(i, r)（日射・人・家電など W）, links: [{ a, b, G（壁・床を伝わる W/K）, door?, hole? }],
 *   temp（外気温 8760）, ac: [{ r, capH, capC（W）, slots(時, 冷房か, 休日か)→運転中か, minC?（冷房の最小の出力 W）, tH?・tC?（このエアコンだけの設定温度） }], shf?(i)→冷房能力のうち顕熱に使える割合, mode: 'op'（間歇）| 'free'（エアコンなし）,
 *   mass?[]（部屋ごとの、熱をためる部分の一覧 [{ C（熱容量 J/K）, Kin（室内の空気との間 W/K）, Kout（外気との間 W/K。なければ0）, sf（窓から入った日射のうち、ここに当たる割合） }]。
 *     あるときは、部屋を「空気」と「熱をためる部分（外壁・天井・床・間仕切り・家具）」に分けて計算する。そのとき UA は熱をためない部分（窓・ドアなど）だけ、Cair[]（空気の熱容量 J/K）を使う）,
 *     体感の温度用に、aw（室内に面した面積 ㎡。家具は0）と ks（表面の温度＝空気＋ks×（熱をためる部分−空気））を付けられる。winS?[]（部屋ごとの窓・玄関ドア { A（面積 ㎡）, ua（W/K） }）,
 *   solM?(i, r)（窓から入った日射 W。mass があれば sf の割合で熱をためる部分に、残りは空気に入る。なければ全部 gain と同じ扱い）,
 *   season(i)→{ heat: bool, cool: bool }, tH, tC, tUp, fan?(ドアの番号, h, acOn)→ パイプファンが運ぶ熱 W/K（冷暖房の季節だけ）
 * }
 * 返り値：{ T: [Float32Array(8760)]（各時刻〈i時ちょうど〉の室温）, Q: [Float32Array(8760)]（エアコンの熱 W、＋暖房・−冷房）,
 *   Top?: [Float32Array(8760)]（体感の温度＝作用温度：空気の温度と、壁・天井・床・窓の表面温度を面積で平均した値との中間。mass があるときだけ） }
 */
/** 冷房の動き（エアコンの仕組みどおり）：能力の範囲では設定温度を保つ。能力が足りない時間は室温が上がる。
 *  熱の入りが小さい時間は、最小の出力 min（W）より絞れないので冷えすぎ、設定温度より d（℃）下がったら止まり、設定温度に戻ったらまた動く。
 *  min：最小冷房能力が分からないときの目安（ふつうはエアコンごとの minC＝カタログの能力範囲の下限を使う）。d：止まるまでの幅の想定 */
export const AC_K = { min: 500, d: 1 };
/** マンション用（戸建てと同じ） */
export const AC_KM = AC_K;
/** 冷房で取る熱（W）。t：冷房しないときの室温、A：室温を1℃変えるのに要る熱（W/K）、mx：使える上限、run：いま動いているか。返り値：[取る熱, 動いているか] */
export function acCool(t, A, tC, mx, K, run, min = K.min) {
  if (!run && t > tC) run = true; // 設定温度を超えたら動き出す
  if (!run) return [0, false];
  const lo = tC - K.d; if (t <= lo) return [0, false]; // 冷えすぎたら止まる
  const need = (t - tC) * A; // 設定温度ちょうどにするのに取る熱
  if (need >= mx) return [mx, true];
  if (need >= min) return [need, true];
  const q = Math.min(min, mx, (t - lo) * A); return [q, t - q / A > lo + 1e-9];
}
export function simulateRooms(M) {
  const n = M.n, steps = 6, dt = 3600 / steps;
  const T = new Float64Array(n).fill(M.tStart ?? 18), Tn = new Float64Array(n), acRun = new Uint8Array(n); // acRun：冷房がいま動いているか（冷えすぎて止まっている間は0）
  const outT = Array.from({ length: n }, () => new Float32Array(8760)), outQ = Array.from({ length: n }, () => new Float32Array(8760));
  const acOf = new Map((M.ac || []).map((a) => [a.r, a]));
  const acOn = new Uint8Array(n), gains = new Float64Array(n), Gs = new Float64Array(M.links.length);
  const ua = new Float64Array(n), doors = M.doors || [], A = new Float64Array(n), B = new Float64Array(n), qSum = new Float64Array(n);
  // 熱をためる部分（部屋ごとに並べて1本の配列にする）。空気の温度と同じ時刻の値で解く（後退差分）ので、きざみが粗くても発散しない
  const mass = M.mass || null, Cr = mass ? M.Cair : M.C, m0 = new Int32Array(n + 1), sm = new Float64Array(n), sAir = new Float64Array(n).fill(1);
  if (mass) for (let r = 0; r < n; r++) { m0[r + 1] = m0[r] + mass[r].length; sAir[r] = Math.max(0, 1 - mass[r].reduce((t, x) => t + (x.sf || 0), 0)); }
  const nm = m0[n], Tw = new Float64Array(nm).fill(M.tStart ?? 18), mC = new Float64Array(nm), mKi = new Float64Array(nm), mKo = new Float64Array(nm), mSf = new Float64Array(nm), mD = new Float64Array(nm);
  const mAw = new Float64Array(nm), mKs = new Float64Array(nm), outOp = mass ? Array.from({ length: n }, () => new Float32Array(8760)) : null;
  const RS_WIN = 0.11; // 窓の室内側の表面熱伝達抵抗 ㎡K/W
  const opTemp = (r, i, to) => { // 体感の温度（作用温度）
    const ta = T[r]; let s = 0, a = 0;
    for (let k = m0[r]; k < m0[r + 1]; k++) if (mAw[k] > 0) { s += mAw[k] * (ta + mKs[k] * (Tw[k] - ta)); a += mAw[k]; }
    const w = M.winS && M.winS[r]; if (w && w.A > 0) { const u = Math.max(0, w.ua - (M.cut ? M.cut[r][i] : 0)) / w.A; s += w.A * (ta - Math.min(1, u * RS_WIN) * (ta - to)); a += w.A; }
    return a > 0 ? (ta + s / a) / 2 : ta;
  };
  if (mass) for (let r = 0; r < n; r++) mass[r].forEach((x, j) => { const k = m0[r] + j; mAw[k] = x.aw || 0; mKs[k] = x.ks ?? 1; mC[k] = x.C / dt; mKi[k] = x.Kin; mKo[k] = x.Kout || 0; mSf[k] = x.sf || 0; mD[k] = mC[k] + mKi[k] + mKo[k]; });
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 8760; i++) {
      if (pass === 1) for (let r = 0; r < n; r++) { outT[r][i] = T[r]; if (outOp) outOp[r][i] = opTemp(r, i, M.temp[i]); }
      const to = M.temp[i], ss = M.season(i), h = i % 24, kC = M.shf ? M.shf(i) : 1;
      for (let r = 0; r < n; r++) { sm[r] = M.solM ? M.solM(i, r) : 0; gains[r] = M.gain(i, r) + sm[r] * sAir[r]; acOn[r] = 0; ua[r] = M.UA[r] - (M.cut ? M.cut[r][i] : 0); }
      if (M.mode === 'op' && (ss.heat || ss.cool) && !(ss.mild && to <= M.tC)) for (const a of M.ac || []) if (a.slots(h, ss.cool, isHol(i), i)) acOn[a.r] = 1;
      // ↑ mild：冷房の季節の外で、暑い時間だけ冷房する月（外が設定温度より涼しい間は、窓を開けて冷房しない）
      qSum.fill(0);
      const fg = M.fan && M.mode === 'op' && (ss.heat || ss.cool) ? M.links.map((L) => (L.door ? M.fan(L.door.id, h, acOn, ss.cool, i) : 0)) : null; // パイプファン
      for (let s = 0; s < steps; s++) {
        let Tm = 0, aw = 0; for (let r = 0; r < n; r++) { Tm += T[r] * M.vf[r]; aw += M.vf[r]; } Tm /= aw || 1;
        const split = !!M.leakH; // 換気を「居室への給気」「排気の部屋へ流れる空気」「すき間風」に分けるか
        const Hv = split ? 0 : M.ventH(i, Tm), HL = split ? M.leakH(i, Tm) : 0;
        let Tsup = Tm; if (split) { let ts = 0, ws = 0; for (let r = 0; r < n; r++) if (M.vfM[r] > 0) { ts += T[r] * M.vfM[r]; ws += M.vfM[r]; } if (ws > 0) Tsup = ts / ws; }
        M.links.forEach((L, k) => {
          let g = L.G;
          if (L.door) { const d = doors[L.door.id], dT = T[L.a] - T[L.b], tm = (T[L.a] + T[L.b]) / 2; g += doorClosed(d, M.rooms, acOn, M.whole) ? U_DOOR * L.door.w * DOOR_H + RHO_CP * 0.01 * L.door.w * 0.2 : doorAir(L.door.w, DOOR_H, dT, tm) * (d.t === 'open' ? 1 : M.doorK ?? DOOR_OPEN_K); } // M.doorK：開けている開き戸・引き戸の流れの割合（マンションは1＝全開の式どおり）
          if (L.hole) { const dT = T[L.lo] - T[L.hi], tm = (T[L.lo] + T[L.hi]) / 2; g += holeAir(L.hole, dT, tm); }
          if (fg) g += fg[k];
          Gs[k] = g;
        });
        const hH = split && M.hood ? M.hood.h[i % 24] : 0;
        for (let r = 0; r < n; r++) {
          if (split) { // 外気：給気（居室）とすき間風。排気の部屋には居室を通った空気（居室の平均温度）が入る
            const ho = (M.ventM + hH) * M.vfM[r] + HL * M.vfL[r], hx = M.flows ? 0 : M.ventT * M.vfX[r]; // hH：レンジフードで余分に入る外気
            A[r] = Cr[r] / dt + ua[r] + ho + hx; B[r] = (Cr[r] / dt) * T[r] + (ua[r] + ho) * to + hx * Tsup + gains[r];
          } else { const hv = Hv * M.vf[r]; A[r] = Cr[r] / dt + ua[r] + hv; B[r] = (Cr[r] / dt) * T[r] + (ua[r] + hv) * to + gains[r]; }
          // 熱をためる部分：次の時刻の温度 Tw' ＝（前の温度の分＋外気＋日射＋Kin×空気の温度）÷ mD。これを空気の式に入れる
          for (let k = m0[r]; k < m0[r + 1]; k++) { const f = mKi[k] / mD[k]; A[r] += mKi[k] * (1 - f); B[r] += f * (mC[k] * Tw[k] + mKo[k] * to + mSf[k] * sm[r]); }
        }
        if (hH > 0) for (const F of M.hood.flows) { const h = hH * F.f; A[F.b] += h; B[F.b] += h * T[F.a]; } // レンジフード：給気の部屋からコンロの部屋へ
        if (split && M.flows) for (const F of M.flows) { const h = M.ventT * F.f; A[F.b] += h; B[F.b] += h * T[F.a]; } // 換気扇が引く空気：風上の部屋の温度で、風下の部屋へ入る
        M.links.forEach((L, k) => { const g = Gs[k]; A[L.a] += g; A[L.b] += g; B[L.a] += g * T[L.b]; B[L.b] += g * T[L.a]; });
        for (let r = 0; r < n; r++) {
          let t = B[r] / A[r], q = 0;
          const a = acOn[r] ? acOf.get(r) : null;
          const K = a && ss.cool ? M.acK : null; // 冷房：最小の出力より絞れないエアコン（AC_K）。なければ、能力の範囲で設定温度ちょうどに保つ
          if (!K) acRun[r] = 0;
          const sH = a?.tH ?? M.tH, sC = a?.tC ?? M.tC; // エアコンごとの設定温度（なければ全体の設定温度）
          if (K) { const [qc, on] = acCool(t, A[r], sC, a.capC * kC, K, !!acRun[r], a.minC ?? K.min); acRun[r] = on ? 1 : 0; q = -qc; t += q / A[r]; }
          else if (a && ss.heat && t < sH) { q = Math.min(a.capH, (sH - t) * A[r]); t += q / A[r]; }
          else if (a && ss.cool && t > sC) { q = -Math.min(a.capC * kC, (t - sC) * A[r]); t += q / A[r]; }
          if (M.mode === 'op') { // 冷暖房の計算と同じく、暑すぎる分は窓を開けて逃がす（暖房期は上限まで、冷暖房しない月は冷房の温度か外気温まで）
            if (ss.heat) t = Math.min(t, Math.max(M.tH, M.tUp));
            else if (!ss.cool || ss.mild) t = Math.min(t, Math.max(M.tC, to));
          }
          Tn[r] = t; qSum[r] += q / steps;
          for (let k = m0[r]; k < m0[r + 1]; k++) Tw[k] = (mC[k] * Tw[k] + mKo[k] * to + mSf[k] * sm[r] + mKi[k] * t) / mD[k];
        }
        T.set(Tn);
      }
      if (pass === 1) for (let r = 0; r < n; r++) outQ[r][i] = qSum[r];
    }
  }
  return outOp ? { T: outT, Q: outQ, Top: outOp } : { T: outT, Q: outQ };
}

// ---- 人と調理の発熱：建築研究所の暖冷房負荷計算プログラム heat_load_calc（github.com/BRI-EES-House/heat_load_calc）の標準の生活スケジュールと人体発熱の式 ----
// 世帯人数1〜4人。主たる居室・その他の居室・非居室の合計を、平日251日・在宅の休日84日・外出の休日30日の割合で平均した、時刻ごと（0〜23時台）の値
export const BRI_PEOPLE = { // 家にいる人数（人）
  1: [1, 1, 1, 1, 1, 1, 1, 0.83, 0.31, 0.31, 0, 0, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.66, 1, 1, 1],
  2: [2, 2, 2, 2, 2, 2, 2, 1.48, 1.31, 1.23, 0.46, 0.46, 1.15, 0.8, 0, 0, 0.69, 1.03, 1.15, 1.32, 2, 2, 2, 2],
  3: [3, 3, 3, 3, 3, 3, 3, 2.4, 1.71, 1.42, 0.86, 0.69, 1.23, 0.8, 0, 0, 1.03, 1.58, 2.07, 2.32, 3, 3, 3, 3],
  4: [4, 4, 4, 4, 4, 4, 4, 3.31, 2.11, 1.61, 1.26, 0.92, 1.32, 0.8, 0, 0, 1.38, 2.12, 2.98, 3.33, 4, 4, 4, 4],
};
export const BRI_COOK_VAPOR = { // 調理で出る水蒸気（g/h）
  1: [0, 0, 0, 0, 0, 0, 0, 5.9, 2.7, 0, 0, 0, 2.0, 0, 0, 0, 0, 0, 0, 9.6, 28.8, 0, 0, 0],
  2: [0, 0, 0, 0, 0, 0, 8.5, 2.7, 0, 0, 0, 2.0, 6.1, 0, 0, 0, 0, 0, 9.6, 28.8, 0, 0, 0, 0],
  3: [0, 0, 0, 0, 0, 0, 8.5, 0, 2.7, 0, 0, 8.1, 0, 0, 0, 0, 0, 0, 9.6, 28.8, 0, 0, 0, 0],
  4: [0, 0, 0, 0, 0, 0, 8.5, 0, 2.7, 0, 0, 8.1, 0, 0, 0, 0, 0, 0, 9.6, 28.8, 0, 0, 0, 0],
};
/** 世帯人数 n の時刻ごとの値（24個）。5人以上は4人の値を人数の割合で増やす。0人は0 */
export function briRow(T, n) { const k = Math.round(Number(n) || 0); if (k <= 0) return new Array(24).fill(0); return k <= 4 ? T[k].slice() : T[4].map((v) => (v * k) / 4); }
// 家電・調理（顕熱）・照明の発熱（同じ資料）。[主たる居室, その他の居室, 非居室] の順。家電・調理は W（世帯人数ごと）、照明は W/㎡（床面積1㎡あたり）
export const BRI_APP = { // 家電（主たる居室は調理の顕熱を含む）W
  1: [[135, 26, 34, 34, 26, 34, 107, 93, 103, 181, 59, 67, 171, 26, 34, 34, 43, 128, 232, 106, 171, 86, 121, 135], [0, 0, 0, 0, 0, 0, 0, 0, 0, 58, 0, 0, 0, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0], [22, 22, 22, 22, 22, 22, 45, 79, 50, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 52, 29, 45]],
  2: [[135, 26, 34, 34, 26, 34, 164, 119, 133, 214, 67, 82, 254, 26, 34, 34, 59, 187, 300, 209, 112, 122, 141, 135], [0, 0, 0, 0, 0, 0, 0, 0, 0, 58, 0, 0, 0, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0], [22, 22, 22, 22, 22, 22, 69, 127, 59, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 82, 36, 69]],
  3: [[135, 26, 34, 34, 26, 34, 197, 145, 183, 246, 75, 118, 300, 26, 34, 34, 73, 246, 340, 264, 150, 157, 161, 135], [0, 0, 0, 0, 0, 0, 0, 0, 0, 62, 6, 5, 0, 0, 0, 0, 27, 8, 5, 3, 25, 10, 30, 4], [45, 45, 45, 45, 45, 45, 114, 197, 91, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 135, 65, 114]],
  4: [[135, 26, 34, 34, 26, 34, 203, 145, 185, 246, 75, 124, 300, 26, 34, 34, 73, 246, 347, 285, 150, 157, 161, 135], [1, 1, 1, 1, 1, 1, 1, 1, 1, 63, 7, 6, 1, 1, 1, 1, 62, 43, 143, 3, 38, 20, 31, 5], [45, 45, 45, 45, 45, 45, 114, 197, 91, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45, 135, 65, 114]],
};
export const BRI_LIGHT = { // 照明 W/㎡
  1: [[0, 0, 0, 0, 0, 0, 0, 1.99, 0.9, 1.74, 0, 0, 0.67, 1.36, 1.38, 1.38, 1.38, 1.38, 1.38, 1.3, 1.71, 6.3, 5.99, 4.12], [0.47, 0, 0, 0, 0, 0, 0, 0.47, 0.22, 0.22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.22], [0.82, 0, 0, 0, 0, 0, 0, 0.78, 0.82, 0.48, 0.6, 0, 0.06, 0, 0, 0, 0, 0, 0, 0, 0.19, 0, 0, 0.37]],
  2: [[0, 0, 0, 0, 0, 0, 0.72, 4.09, 5.53, 5.85, 1.26, 1.26, 3.35, 3.02, 0, 0, 1.88, 4.08, 5.5, 4.91, 5.65, 6.19, 5.47, 3.68], [0, 0, 0, 0, 0, 0, 0.87, 0.2, 0.63, 0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.06], [0, 0, 0, 0, 0, 0, 1.37, 1.18, 1.6, 0.69, 0.74, 0, 0.15, 0.17, 0.15, 0, 0.15, 0.05, 0, 0, 0.16, 0, 1.02, 1.21]],
  3: [[0, 0, 0, 0, 0, 0, 0.29, 3.62, 4.03, 5.88, 2.25, 1.06, 2.7, 3.32, 0.4, 0, 1.85, 3.61, 4.8, 5.29, 5.05, 5.18, 4.61, 3.5], [0.59, 0, 0, 0, 0, 0, 0.57, 0.55, 0.53, 1.36, 0.54, 0.54, 0.34, 0.07, 0, 0, 0.14, 0.27, 0.27, 0.8, 0.47, 1.31, 1.76, 2.4], [0.13, 0, 0, 0, 0, 0, 0.65, 0.93, 1.29, 0.91, 0.54, 0.06, 0.17, 0.15, 0.24, 0, 0.2, 0.16, 0.06, 0.08, 0.09, 0.42, 1.06, 1]],
  4: [[0, 0, 0, 0, 0, 0, 0, 3.46, 3.19, 6.14, 3.12, 0.96, 2.37, 3.74, 0.72, 0, 1.92, 3.39, 4.5, 5.86, 4.91, 4.68, 4.18, 3.53], [1.06, 0, 0, 0, 0, 0, 0.37, 0.83, 0.48, 2.29, 0.97, 0.97, 0.6, 0.12, 0, 0, 0.24, 0.49, 0.49, 1.44, 0.85, 2.34, 3.14, 3.49], [0.21, 0, 0, 0, 0, 0, 0.23, 0.82, 1.14, 1.08, 0.44, 0.09, 0.2, 0.14, 0.31, 0, 0.24, 0.24, 0.09, 0.13, 0.05, 0.69, 1.13, 0.91]],
};
export const BRI_COOK = { // 調理の顕熱 W（主たる居室の家電の表に含まれている分。同じ資料の heat_generation_cooking を同じ割合で平均）
  1: [0, 0, 0, 0, 0, 0, 0, 20.4, 9.2, 0, 0, 0, 7, 0, 0, 0, 0, 0, 0, 33.1, 99, 0, 0, 0],
  2: [0, 0, 0, 0, 0, 0, 30.5, 9.7, 0, 0, 0, 7.3, 21.8, 0, 0, 0, 0, 0, 34.5, 103.2, 0, 0, 0, 0],
  3: [0, 0, 0, 0, 0, 0, 36.7, 0, 11.7, 0, 0, 35.1, 0, 0, 0, 0, 0, 0, 41.9, 125.2, 0, 0, 0, 0],
  4: [0, 0, 0, 0, 0, 0, 43, 0, 13.7, 0, 0, 41.1, 0, 0, 0, 0, 0, 0, 49, 146.5, 0, 0, 0, 0],
};
export const BRI_HOOD = { // レンジフードなどの局所換気 ㎥/h（主たる居室。同じ資料の local_vent_amount を同じ割合で平均した、1時間あたりにならした量）
  1: [0, 0, 0, 0, 0, 0, 5.3, 0, 3, 0, 0, 0, 7, 0, 0, 0, 0, 3.5, 14.1, 10.6, 0, 0, 0, 0],
  2: [0, 0, 0, 0, 0, 0, 10.6, 0, 6.1, 0, 0, 0, 14.1, 0, 0, 0, 0, 7.1, 28.2, 21.1, 0, 0, 0, 0],
  3: [0, 0, 0, 0, 0, 0, 15.9, 0, 9.1, 0, 0, 0, 21.2, 0, 0, 0, 0, 10.6, 42.3, 31.7, 0, 0, 0, 0],
  4: [0, 0, 0, 0, 0, 0, 21.1, 0, 12.1, 0, 0, 0, 28.2, 0, 0, 0, 0, 14.2, 56.4, 42.3, 0, 0, 0, 0],
};
/** 世帯人数 n のレンジフードの排気（㎥/h、24個）。5人以上は4人の値、0人は0 */
export function briHood(n) { const k = Math.round(Number(n) || 0); return k <= 0 ? new Array(24).fill(0) : BRI_HOOD[Math.min(k, 4)]; }
/** レンジフードの排気を部屋ごとの計算に渡す形にする。sr：コンロの部屋、supF：給気の割合。返り値：{ h（時刻ごとの W/K、24個）, flows（給気の部屋→コンロの部屋の通り道） }。コンロの部屋がなければ null */
export function hoodOf(rooms, links, sr, supF, n) { return sr ? { h: briHood(n).map((q) => ((q / 0.83) * 1.006) / 3.6), flows: ventFlows(rooms, links, supF, rooms.map((r) => (r === sr ? 1 : 0))) } : null; }
/** 世帯人数 n の調理の顕熱（24個）。家電の表（briRooms）と同じく、5人以上は4人の値、0人は0 */
export function briCook(n) { const k = Math.round(Number(n) || 0); return k <= 0 ? new Array(24).fill(0) : BRI_COOK[Math.min(k, 4)]; }
export const BRI_AREA = [29.81, 51.34, 38.93]; // 省エネ基準の標準住戸の床面積（主たる居室・その他の居室・非居室。合計120.08㎡）。部屋の区分が分からないときの割合に使う
/** 世帯人数 n の家電・照明の表（[主たる居室, その他の居室, 非居室] それぞれ24個）。5人以上は4人の表、0人は0 */
export function briRooms(T, n) { const k = Math.round(Number(n) || 0); return k <= 0 ? [0, 1, 2].map(() => new Array(24).fill(0)) : T[Math.min(k, 4)]; }
/** 家全体の家電・調理・照明の発熱（W、時刻ごと24個）。fa：延床面積。照明は標準住戸の面積の割合で分ける */
export function briHouseGain(n, fa) { const A = briRooms(BRI_APP, n), Lt = briRooms(BRI_LIGHT, n), s = BRI_AREA.reduce((t, v) => t + v, 0); return Array.from({ length: 24 }, (_, h) => [0, 1, 2].reduce((t, k) => t + A[k][h] + Lt[k][h] * fa * (BRI_AREA[k] / s), 0)); }
export const PSN_TOTAL = 119; // 1人の発熱（顕熱＋潜熱）W
/** 1人の顕熱（W）：室温24℃で63W、1℃上がるごとに4W減る（上限は合計の119W）。残りが潜熱 */
export const psnS = (t) => Math.max(0, Math.min(63 - 4 * (t - 24), PSN_TOTAL));
export const psnL = (t) => PSN_TOTAL - psnS(t);

/** その月の代表的な1日：日平均気温が月平均にいちばん近い日（年の通し日 0〜364） */
export function typicalDay(temp, month, DOY_MONTH) {
  const days = []; for (let d = 0; d < 365; d++) if (DOY_MONTH[d] === month) days.push(d);
  const mean = (d) => { let s = 0; for (let h = 0; h < 24; h++) s += temp[d * 24 + h]; return s / 24; };
  const mm = days.reduce((t, d) => t + mean(d), 0) / days.length;
  return days.reduce((a, b) => (Math.abs(mean(b) - mm) < Math.abs(mean(a) - mm) ? b : a));
}

// ---------- マンションの住戸の断熱と冷暖房（図面を登録したマンション。features.js の mmEnergy から使う） ----------
// 部位のU値は、熱橋（柱・梁・床の端など）も含めた実態の平均の値。当社ブログ entry-690817「マンション Q値・UA値 計算ツール」の年代別の値と同じにする。
// 窓は、新築共同住宅の複層ガラスの普及率（板硝子協会：1999年18%・2006年42%・2008年28%〈戸数〉・2010年54%）から、2009年までの建物は単板ガラスとみなす
export const MM_ERA = [
  { to: 1980, k: 'e70', name: '無断熱', wall: 2.80, roof: 2.30, base: 3.50, door: 6.51, win: 'single', cval: 2 },
  { to: 1991, k: 'e80', name: '断熱材10〜15mm程度', wall: 1.90, roof: 1.20, base: 1.80, door: 6.51, win: 'single', cval: 2 },
  { to: 2009, k: 'e90', name: '断熱材20mm程度', wall: 1.25, roof: 1.00, base: 1.00, door: 4.07, win: 'single', cval: 1 },
  { to: 2019, k: 'e10', name: '断熱材25〜35mm程度・熱橋の補強あり', wall: 0.85, roof: 0.46, base: 0.60, door: 4.07, win: 'double', cval: 1 },
  { to: 9999, k: 'e20', name: '断熱材25〜35mm程度・熱橋の補強あり', wall: 0.85, roof: 0.46, base: 0.60, door: 4.07, win: 'loweS', cval: 1 },
];
export const mmEra = (ym) => { const y = Number(String(ym || '').slice(0, 4)); return MM_ERA.find((e) => y <= e.to) || MM_ERA[2]; };
// 窓（サッシ込み）のU値と日射熱取得率η。内窓は建築開口部協会「マンションの窓の断熱改修」の計算条件（樹脂内窓を足したあとの全体の値）
export const MM_WIN = {
  single: { name: 'アルミ＋単板ガラス', u: 6.51, eta: 0.70 },
  double: { name: 'アルミ＋複層ガラス', u: 4.65, eta: 0.63 },
  loweS: { name: 'アルミ＋Low-E複層・遮熱型', u: 4.07, eta: 0.32 },
  loweG: { name: 'アルミ＋Low-E複層・断熱型', u: 4.07, eta: 0.51 },
  in2: { name: '単板＋内窓（樹脂・複層）', u: 2.01, eta: 0.53 },
  inS: { name: '単板＋内窓（樹脂・Low-E遮熱型）', u: 1.46, eta: 0.27 },
};
export const MM_UP = 4.12; // 隣の住戸との間の壁・床（断熱なしのコンクリート）のU値
export const MM_ADJ = 0.15; // 隣が住戸のときの温度差係数（令和4年の改正前の値。4〜8地域）
export const MM_DOOR_U = [6.51, 4.07]; // 玄関ドアのU値の選択肢（MM_ERA の年代ごとの想定と同じ値。住戸の設定 door に入れる。なければ年代の想定）
export const MM_COM = 0.7; // 外に開いていない共用部（屋内の廊下・ホール）・地面の側の温度差係数
/** 隣の住戸との間の損失を0にできるか：外壁U値0.97以下（仕様基準の壁の水準）で、窓がU値4.7以下 */
export const mmAdj0 = (sp) => sp.wall <= 0.97 && sp.winU <= 4.7;
/** 建築研究所の計算方法の仮想居住人数：床面積30㎡までは1人、120㎡以上は4人、その間は面積÷30 */
export const mmPeople = (a) => Math.max(1, Math.min(4, Math.round(a / 30)));
const mmIn = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const mmDist = (x, y, r) => { let m = Infinity; for (let i = 0; i < r.length; i++) { const [ax, ay] = r[i], [bx, by] = r[(i + 1) % r.length], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); m = Math.min(m, Math.hypot(ax + dx * t - x, ay + dy * t - y)); } return m; };
const mmArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
/**
 * 住戸のまわりの面を、外気・隣の住戸・屋内の共用部（床は地面も）に分ける。d：図面のデータ、un：住戸、k：階（1から）
 * 返り値の faces は外壁の面（n：外向きの向き〔図面の座標〕、L：長さ、m：真ん中の点）。同じ向きはまとめ、点はいちばん長い辺のもの
 */
export function mmSurf(d, un, k) {
  const lv = d.levels, P = un.poly, A = Math.abs(mmArea(P)), N = lv.length, at = (q) => d.units.filter((u) => u !== un && u.f[0] <= q && q <= u.f[1]), R = lv[k - 1].ring, nb = at(k);
  const h = Math.min(3.8, k === N ? Math.min(lv[N - 1].h, lv[N - 2].h) : lv[k - 1].h - (k === un.f[0] ? un.dz || 0 : 0)), sg = mmArea(P) > 0 ? 1 : -1;
  let ext = 0, adj = 0, com = 0; const F = [];
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, by - ay); if (L < 0.01) continue;
    const nx = (sg * (by - ay)) / L, ny = (-sg * (bx - ax)) / L, n = Math.max(1, Math.round(L / 0.1)); let e = 0;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, ox = x + nx * 0.2, oy = y + ny * 0.2, s = L / n;
      if (nb.some((u) => mmIn(ox, oy, u.poly))) adj += s; else if (mmIn(ox, oy, R)) com += s; else { ext += s; e += s; }
    }
    if (e > 0.05) { const f = F.find((q) => q.n[0] * nx + q.n[1] * ny > 0.97); if (f) { f.L += e; if (e > f.big) { f.big = e; f.m = [(ax + bx) / 2, (ay + by) / 2]; } } else F.push({ n: [nx, ny], L: e, big: e, m: [(ax + bx) / 2, (ay + by) / 2] }); }
  }
  // 天井・床：0.2mの格子で、上下の階の住戸・共用部・外に分ける
  const X = P.map((p) => p[0]), Y = P.map((p) => p[1]), c = 0.2, up = { ext: 0, adj: 0, com: 0 }, dn = { ext: 0, adj: 0, com: 0 }, U = at(k + 1).concat(un.f[1] > k ? [un] : []), D = at(k - 1).concat(un.f[0] < k ? [un] : []); let cnt = 0;
  for (let x = Math.min(...X) + c / 2; x < Math.max(...X); x += c) for (let y = Math.min(...Y) + c / 2; y < Math.max(...Y); y += c) {
    if (!mmIn(x, y, P)) continue; cnt++;
    up[k === N ? 'ext' : U.some((u) => mmIn(x, y, u.poly)) ? 'adj' : mmIn(x, y, lv[k].ring) ? 'com' : 'ext']++;
    dn[k === 1 ? 'com' : D.some((u) => mmIn(x, y, u.poly)) ? 'adj' : mmIn(x, y, lv[k - 2].ring) ? 'com' : 'ext']++;
  }
  for (const o of [up, dn]) for (const q of Object.keys(o)) o[q] = (o[q] / Math.max(1, cnt)) * A;
  return { A, h, wall: { ext: ext * h, adj: adj * h, com: com * h }, up, dn, faces: F.map((f) => ({ n: f.n, L: f.L, m: f.m })), total: (ext + adj + com) * h + 2 * A };
}
/** 熱損失 W/K とUA値。sp：{ wall, roof, base, door, winU }、adj：隣の住戸との温度差係数。aWin・aDoor：窓・玄関ドアの面積、doorIn：玄関が屋内の共用部の側 */
export function mmLoss(sf, sp, adj, aWin, aDoor, doorIn) {
  const p = {
    win: aWin * sp.winU, door: aDoor * sp.door * (doorIn ? MM_COM : 1), wall: Math.max(0, sf.wall.ext - aWin - (doorIn ? 0 : aDoor)) * sp.wall,
    roof: sf.up.ext * sp.roof, floor: sf.dn.ext * sp.base + sf.dn.com * sp.base * MM_COM, com: (Math.max(0, sf.wall.com - (doorIn ? aDoor : 0)) + sf.up.com) * sp.wall * MM_COM,
    adj: (sf.wall.adj + sf.up.adj + sf.dn.adj) * MM_UP * adj,
  };
  const tot = Object.values(p).reduce((t, v) => t + v, 0); return { p, tot, ua: tot / sf.total };
}
/**
 * 1年分の冷暖房を1時間ずつ計算する（一戸建ての冷暖房負荷と同じ式・同じ条件）。
 * o：{ H（W/K）, winH（そのうち窓）, cutK（カーテンで減る割合）, sol・opq（W）, inS・inL（内部発熱 W。[暖房期,冷房期,その他][時]）, temp, hum, V（気積）, ach, hood?（レンジフードの排気 kg/h。時刻ごと24個）, leak(温度差,月)→kg/h, C（kJ/K）, month(i), tr(月), cool(月), tH, tC, xH, xC（室内の絶対湿度 g/kg）, on(i)（運転しているか）, tUp }
 * 返り値：heat・coolS・coolL（kWh）、mon：月ごとの暖房 h・冷房 c（kWh）
 */
export function mmYear(o) {
  const Cj = o.C * 1000, m = (o.ach * o.V) / 0.83; let T = o.tH, heat = 0, coolS = 0, coolL = 0; const mon = Array.from({ length: 12 }, () => ({ h: 0, c: 0 }));
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 8760; i++) {
    const mo = o.month(i), tr = o.tr(mo), cool = tr != null && o.cool(mo), to = o.temp[i], s = tr == null ? 2 : cool ? 1 : 0, mv = m + (o.hood ? o.hood[i % 24] : 0) + o.leak(T - to, mo); // hood：レンジフードで余分に入る外気 kg/h
    const Ht = o.H - o.winH * o.cutK[i] + (mv * 1.006) / 3.6, Teq = to + (o.sol[i] + o.opq[i] + o.inS[s][i % 24]) / Ht, Tf = Teq + (T - Teq) * Math.exp((-3600 * Ht) / Cj), on = o.on(i, cool);
    let h = 0, cs = 0, cl = 0;
    if (tr != null && !cool) { if (on && Tf < o.tH) { h = Math.max(0, Ht * (o.tH - Teq) + (Cj * (o.tH - T)) / 3600); T = o.tH; } else T = Math.min(Tf, Math.max(o.tH, o.tUp)); }
    else if (cool) { if (on && Tf > o.tC) { cs = Math.max(0, Ht * (Teq - o.tC) + (Cj * (T - o.tC)) / 3600); T = o.tC; cl = Math.max(0, (mv * 2501 * (o.hum[i] - o.xC)) / 3600 + o.inL[s][i % 24]); } else T = Tf; }
    else T = Math.min(Tf, Math.max(o.tC, to));
    if (pass && o.tin) o.tin[i] = T;
    if (pass) { heat += h / 1000; coolS += cs / 1000; coolL += cl / 1000; mon[mo - 1].h += h / 1000; mon[mo - 1].c += (cs + cl) / 1000; }
  }
  return { heat, coolS, coolL, mon };
}

// ---------- マンションの住戸の間取り（図面データの plans）と、部屋ごとの室温 ----------
/** 住戸の間取りを部屋に切り分ける。d：図面のデータ、un：住戸、k：階（1から）、P：図面の座標→平面座標。間取りのデータがなければ null */
const MM_DOOR_T = { s: 'slide', o: 'open' };
export function mmPlanRooms(d, un, k, P, h) {
  let pl = d.plans?.[un.plan || un.type]; if (pl?.same) pl = d.plans[pl.same]; if (!pl) return null;
  const p0 = P(un.poly[pl.o]), p1 = P(un.poly[pl.x]), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), ux = (p1[0] - p0[0]) / L, uy = (p1[1] - p0[1]) / L;
  const toR = (x, y) => [x * ux + y * uy, -x * uy + y * ux], fromR = (x, y) => [x * ux - y * uy, x * uy + y * ux], o = toR(...p0), at = (x, y) => [o[0] + x, o[1] + y], seg = (q) => [at(q[0], q[1]), at(q[2], q[3])];
  const xy = un.poly.map((q) => toR(...P(q))), k0 = k - 1, names = pl.names.map(([name, x, y, label]) => { const v = at(x, y); return { k: k0, x: v[0], y: v[1], name, label: label || name }; });
  const wins = un.win.map((w, i) => { // 窓：いちばん近い外周の辺に付ける
    const c = toR(...P(w.p)); let b = null; xy.forEach((q, j) => { const e = xy[(j + 1) % xy.length], ex = e[0] - q[0], ey = e[1] - q[1], l = Math.hypot(ex, ey), t = Math.max(0, Math.min(l, ((c[0] - q[0]) * ex + (c[1] - q[1]) * ey) / l)), D = Math.hypot(q[0] + (ex * t) / l - c[0], q[1] + (ey * t) / l - c[1]); if (!b || D < b.D) b = { D, ax: -ey / l, ay: ex / l }; });
    const s = mmIn(c[0] + b.ax * (b.D + 0.3), c[1] + b.ay * (b.D + 0.3), xy) ? 1 : -1; return { id: `m${i}`, i, k: k0, x: c[0], y: c[1], ax: b.ax * s, ay: b.ay * s, door: w.t === 'door', wd: w.w };
  });
  // ドアの種類：データの5つ目（'s' 引き戸、'o' 開口〈建具なし〉。なければ開き戸）
  const dts = pl.doors.filter((q) => MM_DOOR_T[q[4]]).map((q) => { const [a, b] = seg(q); return { k: k0, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, t: MM_DOOR_T[q[4]], st: 'auto' }; });
  const floors = [{ k: k0, xy, parts: pl.parts.map(seg), mdoors: pl.doors.map(seg), h, holes: [], gars: [], deads: [] }], R = detectRooms(floors, { names, doors: dts, wins });
  for (const r of R.rooms) { const n = names.find((q) => q.name === r.name && roomAtPoint(R, k0, q.x, q.y) === r.id); if (n) r.label = n.label; }
  R.src = { floors, names }; R.toR = toR; R.fromR = fromR; R.plan = pl; return R;
}
/**
 * 住戸の間取りの壁（3Dの室内に出す分）。R：mmPlanRooms の結果。
 * 返り値：{ parts：間仕切り（ドアの幅を抜いた線。平面座標の [[x,y],[x,y]]）, doors：[{ d（R.allDoors のドア）, p, q（切れ目の両端。平面座標） }] }
 */
export function mmPlanWalls(R) {
  const F = R.src.floors[0], ds = R.allDoors.filter((d) => d.man && d.k === F.k), parts = [];
  for (const [P, Q] of F.parts) {
    const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]); if (L < 0.05) continue;
    const ux = (Q[0] - P[0]) / L, uy = (Q[1] - P[1]) / L, off = (z) => Math.abs((z[0] - P[0]) * uy - (z[1] - P[1]) * ux), T = (z) => (z[0] - P[0]) * ux + (z[1] - P[1]) * uy;
    const cut = ds.filter((d) => off(d.a) < 0.1 && off(d.b) < 0.1).map((d) => [T(d.a), T(d.b)].sort((x, y) => x - y)).filter(([x, y]) => y > 0.02 && x < L - 0.02).sort((x, y) => x[0] - y[0]);
    const add = (t0, t1) => { if (t1 - t0 >= 0.05) parts.push([t0, t1].map((t) => R.fromR(P[0] + ux * t, P[1] + uy * t))); };
    let t = 0; for (const [x, y] of cut) { add(t, Math.min(x, L)); t = Math.max(t, y); } add(t, L);
  }
  return { parts, doors: ds.filter((d) => d.t === 'swing' || d.t === 'slide' || d.t === 'open').map((d) => ({ d, p: R.fromR(d.a[0], d.a[1]), q: R.fromR(d.b[0], d.b[1]) })) };
}
/** 部屋ごとに、外気に面した外壁の長さ（m）。faces：mmSurf の外壁の面（図面の座標の外向きの向き） */
export function mmExtLen(R, un, faces) {
  const out = new Array(R.rooms.length).fill(0), Q = un.poly, xy = R.floors[0].xy, sg = mmArea(Q) > 0 ? 1 : -1;
  const nOf = (j) => { const a = Q[j], b = Q[(j + 1) % Q.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(sg * (b[1] - a[1])) / L, (-sg * (b[0] - a[0])) / L, L]; }, edges = Q.map((_, j) => nOf(j));
  Q.forEach((a, j) => {
    const b = Q[(j + 1) % Q.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) return; const nx = (sg * (b[1] - a[1])) / L, ny = (-sg * (b[0] - a[0])) / L; const f = faces.find((v) => v.n[0] * nx + v.n[1] * ny > 0.97); if (!f) return;
    const kf = Math.min(1, f.L / edges.filter((v) => v[0] * nx + v[1] * ny > 0.97).reduce((t, v) => t + v[2], 0)); // 一部だけ外に出ている壁（隣と奥行きが違う所など）は、その割合だけ
    const p = xy[j], q = xy[(j + 1) % xy.length], ex = (q[0] - p[0]) / L, ey = (q[1] - p[1]) / L, m = Math.max(1, Math.round(L / 0.1));
    for (let i = 0; i < m; i++) { const t = ((i + 0.5) * L) / m, x = p[0] + ex * t, y = p[1] + ey * t, s = mmIn(x - ey * 0.15, y + ex * 0.15, xy) ? 1 : -1, r = roomAtPoint(R, R.floors[0].k, x - ey * 0.15 * s, y + ex * 0.15 * s); if (r >= 0) out[r] += (L / m) * kf; }
  });
  return out;
}

/**
 * 部屋ごとに、どの隣の住戸と接しているか。返り値：{ side: [{ u（住戸）, L: 部屋ごとの戸境壁の長さ m }], up: [{ u, A: 部屋ごとの床面積 ㎡ }], dn: 同じ（下の階）, cor: 部屋ごとの、廊下側（奥行きの真ん中より玄関側）か }
 */
export function mmNbr(R, d, un, k) {
  const n = R.rooms.length, xy = R.floors[0].xy, k0 = R.floors[0].k, Q = un.poly, at = (q) => d.units.filter((u) => u !== un && u.f[0] <= q && q <= u.f[1]), sg = mmArea(Q) > 0 ? 1 : -1, nb = at(k), side = new Map(), get = (m, u, key) => { if (!m.has(u)) m.set(u, { u, [key]: new Array(n).fill(0) }); return m.get(u)[key]; };
  Q.forEach((a, j) => {
    const b = Q[(j + 1) % Q.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) return; const nx = (sg * (b[1] - a[1])) / L, ny = (-sg * (b[0] - a[0])) / L, p = xy[j], q = xy[(j + 1) % xy.length], ex = (q[0] - p[0]) / L, ey = (q[1] - p[1]) / L, m = Math.max(1, Math.round(L / 0.1));
    for (let i = 0; i < m; i++) { const t = (i + 0.5) / m, u = nb.find((v) => mmIn(a[0] + (b[0] - a[0]) * t + nx * 0.2, a[1] + (b[1] - a[1]) * t + ny * 0.2, v.poly)); if (!u) continue; const x = p[0] + ex * L * t, y = p[1] + ey * L * t, s = mmIn(x - ey * 0.15, y + ex * 0.15, xy) ? 1 : -1, r = roomAtPoint(R, k0, x - ey * 0.15 * s, y + ex * 0.15 * s); if (r >= 0) get(side, u, 'L')[r] += L / m; }
  });
  // 上下：図面の座標の格子（0.2m）で、その点の部屋と、上・下の階の住戸を調べる
  const p0 = Q[0], p1 = Q[1], q0 = xy[0], q1 = xy[1], du = [p1[0] - p0[0], p1[1] - p0[1]], dr = [q1[0] - q0[0], q1[1] - q0[1]], l2 = du[0] ** 2 + du[1] ** 2, i2 = Q.length - 1, w = [Q[i2][0] - p0[0], Q[i2][1] - p0[1]], wr = [xy[i2][0] - q0[0], xy[i2][1] - q0[1]], flip = Math.sign((du[0] * w[1] - du[1] * w[0]) * (dr[0] * wr[1] - dr[1] * wr[0])) || 1;
  const toR = (x, y) => { const vx = x - p0[0], vy = y - p0[1], c = (vx * du[0] + vy * du[1]) / l2, e = ((du[0] * vy - du[1] * vx) / l2) * flip; return [q0[0] + dr[0] * c - dr[1] * e, q0[1] + dr[1] * c + dr[0] * e]; };
  const up = new Map(), dn = new Map(), U = at(k + 1).concat(un.f[1] > k ? [un] : []), D = at(k - 1).concat(un.f[0] < k ? [un] : []), X = Q.map((v) => v[0]), Y = Q.map((v) => v[1]), c = 0.2;
  for (let x = Math.min(...X) + c / 2; x < Math.max(...X); x += c) for (let y = Math.min(...Y) + c / 2; y < Math.max(...Y); y += c) { if (!mmIn(x, y, Q)) continue; const r = roomAtPoint(R, k0, ...toR(x, y)); if (r < 0) continue; const a = U.find((v) => mmIn(x, y, v.poly)), b = D.find((v) => mmIn(x, y, v.poly)); if (a) get(up, a, 'A')[r] += c * c; if (b) get(dn, b, 'A')[r] += c * c; }
  const ys = xy.map((v) => v[1]), mid = (Math.min(...ys) + Math.max(...ys)) / 2; return { side: [...side.values()], up: [...up.values()], dn: [...dn.values()], cor: R.rooms.map((v) => v.ly > mid) };
}
/** 加湿器の方式。e：水1Lあたりの電気 kWh（気化式：ファンだけ。ハイブリッド：標準運転 161W・300mL/h。スチーム：沸かす分）。水1Lの蒸発には約0.68kWhの熱がいり、足りない分を部屋の空気から奪う */
export const MM_HUM = { eva: { name: '気化式（ヒーターなし）', e: 0.1 }, hyb: { name: 'ハイブリッド式（標準）', e: 0.54 }, eco: { name: 'ハイブリッド式（エコ）', e: 0.07 }, stm: { name: 'スチーム式', e: 0.72 } };
export const MM_VAP = 0.68;
/** 換気扇（排気）のある部屋か。vx：{ 部屋のキー: true|false }（手で付けた・外した部屋）。なければ浴室・洗面室・トイレ */
export const exhOn = (vx, r) => { const v = vx?.[r.key]; return v === false ? false : v ? true : roomKind(r.name) === 'wet'; };
/** 給気口のある部屋か。vs：{ 部屋のキー: true | false | { x, y }（間取り図で置いた位置） }。なければ居室（LDK・寝室・子供部屋） */
export const supOn = (vs, r) => { const v = vs?.[r.key]; return v === false ? false : v ? true : isLiving(r.name); };
/** コンロのある部屋。ck：{ r 部屋のキー, x, y }。なければ、いちばん広いLDK。LDKがなければ null（調理の熱は今までどおり分ける） */
export const stoveRoom = (rooms, ck) => rooms.find((r) => ck?.r && r.key === ck.r && !r.dead) || rooms.filter((r) => !r.dead && roomKind(r.name) === 'main').sort((a, b) => b.area - a.area)[0] || null;
export const VENT_KIND = { exh: { name: '換気扇', map: 'vx', at: [[0.8, 0.2], [0.8, 0.8], [0.5, 0.5]] }, sup: { name: '給気口', map: 'vs', at: [[0.2, 0.8], [0.2, 0.2], [0.5, 0.75]] }, ckn: { name: 'コンロ', at: [[0.5, 0.2], [0.5, 0.5], [0.3, 0.3]] } };
/** 間取り図に出す換気扇・給気口・コンロの印（k：階）。c：{ vx, vs, ck }。位置は置いた所（部屋の四角の中の割合）、なければ部屋の隅 */
export function ventMarks(R, k, c) {
  const out = [], at = (r, q, kind) => { const f = (a, b) => [r.bbox[0] + a * (r.bbox[2] - r.bbox[0]), r.bbox[1] + b * (r.bbox[3] - r.bbox[1])]; if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) return f(q.x, q.y); for (const [a, b] of VENT_KIND[kind].at) { const p = f(a, b); if (roomAtPoint(R, k, ...p) === r.id) return p; } return [r.lx, r.ly]; };
  const sr = stoveRoom(R.rooms, c?.ck);
  for (const r of R.rooms) { if (r.k !== k) continue;
    if (exhOn(c?.vx, r)) { const [x, y] = at(r, c?.vx?.[r.key], 'exh'); out.push({ id: `exh:${r.key}`, kind: 'exh', x, y, on: true }); }
    if (supOn(c?.vs, r)) { const [x, y] = at(r, c?.vs?.[r.key], 'sup'); out.push({ id: `sup:${r.key}`, kind: 'sup', x, y, on: true }); }
    if (r === sr) { const [x, y] = at(r, c?.ck?.r === r.key ? c.ck : null, 'ckn'); out.push({ id: `ckn:${r.key}`, kind: 'ckn', x, y, on: true }); }
  }
  return out;
}
const ventClean = (m, rooms, def) => { const o = {}; for (const [k, v] of Object.entries(m || {})) { const r = rooms.find((q) => q.key === k); if (r && !(typeof v === 'boolean' && v === def(r))) o[k] = v; } return Object.keys(o).length ? o : null; };
/** 間取り図で置く・動かす。kind：'exh' | 'sup' | 'ckn'、r：置く部屋、x・y：押した所、from：動かす元の部屋のキー。返り値：保存する分 { vx } | { vs } | { ck } */
export function ventPut(c, kind, r, x, y, from, rooms) {
  const p = [(x - r.bbox[0]) / (r.bbox[2] - r.bbox[0] || 1), (y - r.bbox[1]) / (r.bbox[3] - r.bbox[1] || 1)].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000), pos = { x: p[0], y: p[1] };
  if (kind === 'ckn') return { ck: { r: r.key, ...pos } };
  const key = VENT_KIND[kind].map, def = kind === 'exh' ? (q) => exhOn(null, q) : (q) => supOn(null, q), m = { ...(c?.[key] || {}) };
  if (from && from !== r.key) m[from] = false;
  m[r.key] = pos; return { [key]: ventClean(m, rooms, def) };
}
/** 外す。コンロは初期値（いちばん広いLDK）に戻る */
export function ventDel(c, kind, rkey, rooms) {
  if (kind === 'ckn') return { ck: null };
  const key = VENT_KIND[kind].map, def = kind === 'exh' ? (q) => exhOn(null, q) : (q) => supOn(null, q), m = { ...(c?.[key] || {}) };
  m[rkey] = false; return { [key]: ventClean(m, rooms, def) };
}
/** 換気扇を付けられる部屋（収納・デッドスペース・吹き抜けは除く） */
export const exhOk = (r) => !r.dead && !['store', 'dead', 'void'].includes(roomKind(r.name));
/**
 * 換気扇が引く空気の通り道。居室（給気）から換気扇のある部屋まで、ドア・階段や吹き抜けの開口のつながりでいちばん近い道を通す（閉めたドアも下のすき間を通る。収納は通らない）。
 * rooms：部屋の一覧、links：部屋どうしのつながり（door か hole のあるものを通る）、vfM・vfX：給気・排気の割合。
 * 返り値：[{ a 風上の部屋, b 風下の部屋, f 全体の換気に対する割合 }]。道がない組み合わせは、居室から換気扇の部屋へじかに流す
 */
export function ventFlows(rooms, links, vfM, vfX) {
  const n = rooms.length, E = new Map(), add = (a, b, f) => { const k = a * n + b; E.set(k, (E.get(k) || 0) + f); }, nb = rooms.map(() => []);
  for (const L of links) if (L.door || L.hole) { nb[L.a].push(L.b); nb[L.b].push(L.a); }
  const path = (a, to) => { const q = [[a, [a]]], seen = new Set([a]); while (q.length) { const [r, p] = q.shift(); if (r === to) return p; for (const m of nb[r]) { if (seen.has(m) || (m !== to && ['store', 'dead'].includes(roomKind(rooms[m].name)))) continue; seen.add(m); q.push([m, p.concat(m)]); } } return [a, to]; };
  for (let s = 0; s < n; s++) if (vfM[s] > 0) for (let x = 0; x < n; x++) if (vfX[x] > 0 && x !== s) { const p = path(s, x); for (let i = 0; i + 1 < p.length; i++) add(p[i], p[i + 1], vfM[s] * vfX[x]); }
  return [...E].map(([k, f]) => ({ a: Math.floor(k / n), b: k % n, f }));
}
/** サーキュレーター：置いた部屋 a から送り先の部屋 to まで、通るドアの番号の並び（いちばん少ない数で行ける道。トイレ・収納・浴室は通らない）。行けなければ null */
export function airPath(R, a, to) {
  const q = [[a, []]], seen = new Set([a]);
  while (q.length) { const [r, p] = q.shift(); if (r === to) return p; for (const d of R.doors) { const n = d.r1 === r ? d.r2 : d.r2 === r ? d.r1 : -1; if (n < 0 || seen.has(n) || (n !== to && ['wet', 'store', 'dead'].includes(roomKind(R.rooms[n].name)))) continue; seen.add(n); q.push([n, p.concat(d.id)]); } }
  return null;
}
/** サーキュレーターの風で、ドアごとに入れ替わる空気（㎥/h）。q：全体の量、legs：送り先ごとの道、shut(id)：そのドアが閉まっているか。通れる送り先に等分する */
export function airShare(q, legs, shut) { const ok = legs.filter((p) => p.length && !p.some(shut)), m = new Map(); for (const p of ok) for (const id of p) m.set(id, (m.get(id) || 0) + q / ok.length); return m; }

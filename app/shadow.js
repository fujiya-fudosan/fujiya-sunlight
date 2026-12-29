// 日影の幾何計算（LOD1：外周形状を垂直に立ち上げた柱状モデル）
// 緯度・経度はメートルに換算してから計算する（GRS80楕円体の子午線・卯酉線曲率半径を使用）。
const RAD = Math.PI / 180;

/** 基準点まわりの平面直交座標（東=x, 北=y, m）への変換器 */
export function makeProjector(lat0, lng0) {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f);
  const s = Math.sin(lat0 * RAD), W = Math.sqrt(1 - e2 * s * s);
  const mPerLat = (a * (1 - e2)) / W ** 3 * RAD;
  const mPerLng = (a / W) * Math.cos(lat0 * RAD) * RAD;
  return {
    lat0, lng0, mPerLat, mPerLng,
    toXY: (lng, lat) => [(lng - lng0) * mPerLng, (lat - lat0) * mPerLat],
    toLL: (x, y) => [lng0 + x / mPerLng, lat0 + y / mPerLat],
  };
}

/**
 * 1棟の影の範囲。測定面（標高 z0）に落ちる影は、外周を影の方向へ s0〜s1 m だけずらした範囲の和集合になる。
 * 影の長さの基本式：L = H ÷ tan(太陽高度)。ここで H は測定面からの高さ。
 * 建物の地盤が測定面より高い場合（高台の建物など）は s0 > 0 となり、影は建物から離れた位置から始まる。
 */
export function shadowExtent(base, top, z0, sun) {
  if (!sun || sun.altitude <= 0) return null;
  if (top <= z0) return null; // 測定面より低い建物は影を落とさない
  const t = Math.tan(sun.altitude * RAD);
  const dx = -Math.sin(sun.azimuth * RAD), dy = -Math.cos(sun.azimuth * RAD); // 太陽と反対方向
  const s0 = Math.max(0, base - z0) / t;
  const s1 = Math.min((top - z0) / t, 5000);
  return { s0, s1, dx, dy };
}

/** 影の多角形群。描画用（和集合が影の範囲になる）
 * 凸形（長方形など大半の建物）：ずらした2つの外周の凸包1つだけ。
 * 凹形（L字など）：s0でずらした外周 ＋ 影の進む側を向いた辺が掃く四角形。
 * （ある点が影に入るなら、そこから太陽側へ戻ると外周に入る途中で必ず「影の進む側を向いた辺」を横切るため、これで和集合は過不足なく一致する）
 */
// 外周ごとの下ごしらえ（凸形かどうか・凸包・向き）。外周の配列が同じなら計算し直さない
const ringInfo = new WeakMap();
function infoOf(ringXY) {
  let inf = ringInfo.get(ringXY);
  if (inf) return inf;
  const n = ringXY.length;
  let area = 0, pos = 0, neg = 0;
  for (let i = 0; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n], r = ringXY[(i + 2) % n];
    area += p[0] * q[1] - q[0] * p[1];
    const c = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    if (c > 1e-9) pos++; else if (c < -1e-9) neg++;
  }
  const convex = pos === 0 || neg === 0;
  inf = { convex, hull: convex ? convexHull(ringXY) : null, sign: area > 0 ? 1 : -1 };
  ringInfo.set(ringXY, inf);
  return inf;
}

export function shadowPolygons(ringXY, ext) {
  const { s0, s1, dx, dy } = ext;
  const inf = infoOf(ringXY);
  if (inf.convex) {
    // 凸形：凸包（反時計回り）のうち、影の進む側の頂点列を s1、太陽側の頂点列を s0 だけずらしてつなぐ（並べ替え不要）
    const H = inf.hull, n = H.length;
    if (n < 3) return [convexHull(ringXY.map(([x, y]) => [x + dx * s0, y + dy * s0]).concat(ringXY.map(([x, y]) => [x + dx * s1, y + dy * s1])))];
    const px = -dy, py = dx;
    let imin = 0, imax = 0, vmin = Infinity, vmax = -Infinity;
    for (let i = 0; i < n; i++) { const v = H[i][0] * px + H[i][1] * py; if (v < vmin) { vmin = v; imin = i; } if (v > vmax) { vmax = v; imax = i; } }
    const out = [];
    for (let i = imin; ; i = (i + 1) % n) { out.push([H[i][0] + dx * s1, H[i][1] + dy * s1]); if (i === imax) break; }
    for (let i = imax; ; i = (i + 1) % n) { out.push([H[i][0] + dx * s0, H[i][1] + dy * s0]); if (i === imin) break; }
    return [out];
  }
  const a = ringXY.map(([x, y]) => [x + dx * s0, y + dy * s0]);
  const b = ringXY.map(([x, y]) => [x + dx * s1, y + dy * s1]);
  const n = ringXY.length;
  const sign = inf.sign; // 反時計回りなら外向き法線は (ey, -ex)
  const polys = [a];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = ringXY[j][0] - ringXY[i][0], ey = ringXY[j][1] - ringXY[i][1];
    if (sign * (ey * dx - ex * dy) > 0) polys.push([a[i], a[j], b[j], b[i]]);
  }
  return polys;
}

/** 凸包（反時計回り） */
export function convexHull(pts) {
  const P = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}

const pointInRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const segCross = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-12) return false;
  const u = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const v = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
};

/** 点(x,y)がこの建物の影に入るか：点から太陽の方向へ s0〜s1 の線分が建物の外周と交わるか */
export function pointInShadow(x, y, ringXY, ext) {
  const ax = x - ext.dx * ext.s0, ay = y - ext.dy * ext.s0;
  const bx = x - ext.dx * ext.s1, by = y - ext.dy * ext.s1;
  if (pointInRing(ax, ay, ringXY) || pointInRing(bx, by, ringXY)) return true;
  for (let i = 0, j = ringXY.length - 1; i < ringXY.length; j = i++) {
    if (segCross(ax, ay, bx, by, ringXY[j][0], ringXY[j][1], ringXY[i][0], ringXY[i][1])) return true;
  }
  return false;
}

export { pointInRing };

/**
 * 点の日照判定。buildings: [{ id, xy:外周(m), base, top, bbox:[minx,miny,maxx,maxy] }]
 * 太陽が出ていなければ false（直射日光なし）。
 */
export function isSunlit(x, y, z0, sun, buildings, excludeId) {
  if (!sun || sun.altitude <= 0) return false;
  return sunBlocker(x, y, z0, sun, buildings, excludeId) === null;
}

const boxMemo = new WeakMap();
/** 部分に分かれた建物の全体の外接矩形と一番高いところ（影が届かない建物を、部分ごとに調べる前に除くため） */
export function partsBox(parts) {
  let m = boxMemo.get(parts); if (m && m.n === parts.length) return m;
  const bb = [Infinity, Infinity, -Infinity, -Infinity]; let top = -Infinity;
  for (const p of parts) { const q = p.bbox; if (q[0] < bb[0]) bb[0] = q[0]; if (q[1] < bb[1]) bb[1] = q[1]; if (q[2] > bb[2]) bb[2] = q[2]; if (q[3] > bb[3]) bb[3] = q[3]; if (p.top > top) top = p.top; }
  m = { bbox: bb, top, n: parts.length }; boxMemo.set(parts, m); return m;
}

/** 点(x,y,z0)から太陽の方向を遮っている建物を返す（遮るものがなければ null）。太陽が出ていなければ undefined */
export function sunBlocker(x, y, z0, sun, buildings, excludeId) {
  if (!sun || sun.altitude <= 0) return undefined;
  const t = Math.tan(sun.altitude * RAD);
  const dx = -Math.sin(sun.azimuth * RAD), dy = -Math.cos(sun.azimuth * RAD);
  for (const b of buildings) {
    if (b.id === excludeId || b.deleted || b.top <= z0) continue;
    if (b.parts?.length > 1) {
      const m = partsBox(b.parts); if (m.top <= z0) continue;
      const s1 = Math.min((m.top - z0) / t, 5000), ex = x - dx * s1, ey = y - dy * s1, q = m.bbox;
      if ((x > ex ? x : ex) < q[0] || (x < ex ? x : ex) > q[2] || (y > ey ? y : ey) < q[1] || (y < ey ? y : ey) > q[3]) continue;
    }
    for (const p of b.parts || [b]) { // 斜線で切った建物は高さの違う部分ごとに判定
      if (p.top <= z0) continue;
      const s1 = Math.min((p.top - z0) / t, 5000);
      // 太陽方向への線分の外接矩形で粗く除外
      const ex = x - dx * s1, ey = y - dy * s1;
      if (Math.max(x, ex) < p.bbox[0] || Math.min(x, ex) > p.bbox[2] || Math.max(y, ey) < p.bbox[1] || Math.min(y, ey) > p.bbox[3]) continue;
      const ext = { s0: Math.max(0, (p.base ?? b.base) - z0) / t, s1, dx, dy }; // 階ごとの建物の張り出しは、その部分の下端から
      if (pointInShadow(x, y, p.xy, ext)) return b;
    }
  }
  return null;
}

/** 1日の日照タイムライン（step分刻み）。sunAt(分)→太陽位置 を受け取る。返り値は [{from,to,sun:bool}] */
export function dayTimeline(fromMin, toMin, step, sunAt, test) {
  const out = [];
  for (let m = fromMin; m < toMin; m += step) {
    const end = Math.min(m + step, toMin);
    const lit = test(sunAt(m + (end - m) / 2));
    const last = out[out.length - 1];
    if (last && last.sun === lit) last.to = end; else out.push({ from: m, to: end, sun: lit });
  }
  return out;
}

// ---------- 窓 ----------
/** 外周の各辺（壁）の向きと長さの一覧。窓を付ける壁を選ぶときに使う */
export function wallList(ringXY) {
  const n = ringXY.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1;
  return ringXY.map((p, i) => {
    const q = ringXY[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
    return { i, len, az: ((Math.atan2(sign * ey, -sign * ex) * 180) / Math.PI + 360) % 360 };
  }).filter((w) => w.len >= 0.5);
}

/** 方位角（真北から時計回り°）どうしの差（0〜180°） */
export const azDiff = (a, b) => { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return d; };

/**
 * 窓の位置を建物の外周上に決める。指定した向き（az）に最も近い向きの壁を選び、
 * 壁の pos（0〜1、壁を外から見て左端→右端）の位置から 0.3m 外側に測定点を置く。
 * 返り値：{ x, y, normalAz（壁の実際の向き）, edge（辺の番号）, length（壁の長さ） }
 */
export function placeWindow(ringXY, az, pos = 0.5, edgeIndex = null) {
  const n = ringXY.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1;
  let best = null;
  for (let i = 0; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n];
    const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
    if (len < 0.5) continue;
    const nx = (sign * ey) / len, ny = (-sign * ex) / len; // 外向きの単位法線
    const nAz = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360;
    const score = edgeIndex != null ? (i === edgeIndex ? -1 : 1e9) : azDiff(nAz, az) - Math.min(len, 20) * 0.05; // 向きが近く、長い壁を優先
    if (!best || score < best.score) best = { score, i, p, ex, ey, len, nx, ny, nAz };
  }
  if (!best) return null;
  // 外から壁を見たとき左端→右端：反時計回りの外周では辺の向きと同じ、時計回りでは逆になる
  const t = sign > 0 ? pos : 1 - pos;
  return { x: best.p[0] + best.ex * t + best.nx * 0.3, y: best.p[1] + best.ey * t + best.ny * 0.3, normalAz: best.nAz, edge: best.i, length: best.len };
}

/**
 * 外周 ringXY の壁のうち、点 c（平面座標）の方を向いていて c にいちばん近い壁と、その壁の上で c にいちばん近い位置を返す。
 * 周辺の家から計画建物を見るときの「窓の位置」の初期値に使う。壁の端からは margin（m）だけ離す。
 * accept（省略可）：(x, y, normalAz) を受けて、その壁の位置を使ってよいかを返す（高さの足りない部分の壁を外すときなど）
 * 返り値：{ edge（辺の番号）, pos（外から見て左端0〜右端1）, normalAz（壁の向き）, x, y（壁面上の点）, d（c までの水平距離） }。向いている壁がなければ null
 */
export function facingWall(ringXY, c, margin = 0.6, accept = null) {
  const n = ringXY.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1;
  let best = null;
  for (let i = 0; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n];
    const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
    if (len < 0.5) continue;
    const nx = (sign * ey) / len, ny = (-sign * ex) / len; // 外向きの単位法線
    const m = Math.min(0.5, margin / len);
    const t = Math.max(m, Math.min(1 - m, ((c[0] - p[0]) * ex + (c[1] - p[1]) * ey) / (len * len)));
    const x = p[0] + ex * t, y = p[1] + ey * t;
    if ((c[0] - x) * nx + (c[1] - y) * ny <= 0.01) continue; // c が壁の裏側
    const d = Math.hypot(c[0] - x, c[1] - y), normalAz = ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360;
    if (best && d >= best.d) continue;
    if (accept && !accept(x, y, normalAz)) continue;
    best = { edge: i, pos: sign > 0 ? t : 1 - t, normalAz, x, y, d };
  }
  return best;
}

/**
 * 壁の上の位置を、外周に沿って動かす。壁（辺）の端まで来たら、隣の壁へ移る（0.5m未満の短い辺は飛ばす）。
 * edge：今の辺の番号、pos：外から見て左端0〜右端1、ds：動かす長さ（m。外から見て右へが＋）、margin：壁の端から離す長さ
 * 返り値：{ edge, pos, normalAz, hop（隣の壁へ移ったら true） }。動かせなければ null
 */
export function walkWall(ringXY, edge, pos, ds, margin = 0.3, stop = false) { // stop：壁の端に着いたら隣の壁へ移らず { end: true } を返す
  const n = ringXY.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1, dir = (ds > 0 ? 1 : -1) * sign; // dir：辺の向き（p→q）に進むなら＋1
  const lenOf = (i) => { const p = ringXY[i], q = ringXY[(i + 1) % n]; return Math.hypot(q[0] - p[0], q[1] - p[1]); };
  let i = edge, L = lenOf(i);
  if (!(L >= 0.5) || !ds) return null;
  const mg = (len) => Math.min(len / 2, margin);
  const d0 = (sign > 0 ? pos : 1 - pos) * L, lim = dir > 0 ? L - mg(L) : mg(L);
  let d = d0 + dir * Math.abs(ds), hop = false;
  if (dir > 0 ? d > lim : d < lim) {
    if (dir > 0 ? d0 < lim - 1e-6 : d0 > lim + 1e-6) d = lim; // まず今の壁の端まで
    else if (stop) return { edge, pos, end: true }; // 端にいる：止まる
    else { // 端にいる：隣の壁へ
      let k = 0;
      do { i = (i + dir + n) % n; L = lenOf(i); k++; } while (L < 0.5 && k < n);
      if (L < 0.5 || i === edge) return null;
      d = dir > 0 ? mg(L) : L - mg(L); hop = true;
    }
  }
  const p = ringXY[i], q = ringXY[(i + 1) % n], nx = (sign * (q[1] - p[1])) / L, ny = (-sign * (q[0] - p[0])) / L, t = d / L;
  return { edge: i, pos: sign > 0 ? t : 1 - t, normalAz: ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360, hop };
}

/**
 * 室内の目の位置 eye（[x, y]）から、外周 ringXY の壁にある窓（壁面上の点 wx, wy・壁の向き normalAz）が、室内側から直接見えるか。
 * 目が窓の壁の外側にあるとき（窓を外から見ている）と、目と窓の間にその建物のほかの壁があるとき（手前の壁に隠れる）は false。
 * 室内から眺めるとき、壁に窓の形の穴をあけるかどうかの判定に使う（高さは見ない）
 */
export function seenFromInside(ringXY, eye, wx, wy, normalAz) {
  const a = (normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
  if ((eye[0] - wx) * nx + (eye[1] - wy) * ny > -0.02) return false; // 目が壁の外側（または壁の面の上）
  const dx = wx - eye[0], dy = wy - eye[1];
  for (let i = 0, n = ringXY.length; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1];
    const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; // 平行
    const t = ((p[0] - eye[0]) * ey - (p[1] - eye[1]) * ex) / den, u = ((p[0] - eye[0]) * dy - (p[1] - eye[1]) * dx) / den;
    if (u >= 0 && u <= 1 && t > 0.02 && t < 0.97) return false; // 目と窓の間に、ほかの壁がある（窓のある壁そのものは t≒1 なので数えない）
  }
  return true;
}

/**
 * 窓の一部（マス）を通った日差しが、室内のどこに当たるか。間仕切り壁は考えず、その階の外周 ring の中をまっすぐ進むものとする。
 * cell：{ x, y（壁面上のマスの中心）, z（中心の高さ）, hw（幅の半分）, hh（高さの半分）, normalAz（壁の向き） }、sun：{ azimuth, altitude }、z0：床の高さ
 * 返り値：{ on: 'floor'（床）| 'wall'（壁）, pts: [[x, y, z] ×4]（マスの4隅を太陽の向きに沿って映した四角） }。当たらなければ null
 * 床と壁のどちらに当たるかは、マスの中心で決める（床より先に壁に当たれば壁）
 */
export function sunPatch(cell, sun, ring, z0, parts = []) {
  if (!sun || !(sun.altitude > 0.5) || !(cell.z > z0)) return null;
  const R = Math.PI / 180, dx = -Math.sin(sun.azimuth * R), dy = -Math.cos(sun.azimuth * R), tn = Math.tan(sun.altitude * R); // dx, dy：光の進む向き（水平）
  const a = cell.normalAz * R, tx = Math.cos(a), ty = -Math.sin(a);
  // 光が当たる壁：外周の辺と、間仕切り（parts：[[x0,y0],[x1,y1]]。床から天井まで）
  const E = ring.map((p, i) => [p, ring[(i + 1) % ring.length]]); for (const s of parts || []) if (s?.length === 2) E.push(s);
  const n = E.length;
  const along = (i, x, y) => { // 点 (x, y) から光の向きに進んで、辺 i の線に当たるまでの水平距離 s と、辺の上の位置 u
    const [p, q] = E[i], ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return null;
    return { s: ((p[0] - x) * ey - (p[1] - y) * ex) / den, u: ((p[0] - x) * dy - (p[1] - y) * dx) / den };
  };
  let wall = null;
  for (let i = 0; i < n; i++) { const h = along(i, cell.x, cell.y); if (h && h.s > 0.05 && h.u >= -1e-6 && h.u <= 1 + 1e-6 && (!wall || h.s < wall.s)) wall = { s: h.s, i }; } // 窓のある壁そのもの（s≒0）は数えない
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cell.x + tx * u * cell.hw, cell.y + ty * u * cell.hw, cell.z + v * cell.hh]);
  if (!wall || (cell.z - z0) / tn <= wall.s) return { on: 'floor', pts: corners.map(([x, y, z]) => { const s = Math.max(0, z - z0) / tn; return [x + dx * s, y + dy * s, z0]; }) };
  // 当たった壁の上の点。間仕切りは長さが限られるので、端からはみ出す分は端に寄せる（何もない所に日だまりが浮かないように）
  const [wp, wq] = E[wall.i], wex = wq[0] - wp[0], wey = wq[1] - wp[1], wL2 = wex * wex + wey * wey || 1, part = wall.i >= ring.length;
  return { on: 'wall', pts: corners.map(([x, y, z]) => {
    const s = Math.max(0, along(wall.i, x, y)?.s ?? wall.s); let hx = x + dx * s, hy = y + dy * s;
    if (part) { const t = Math.max(0, Math.min(1, ((hx - wp[0]) * wex + (hy - wp[1]) * wey) / wL2)); hx = wp[0] + wex * t; hy = wp[1] + wey * t; }
    return [hx, hy, Math.max(z0, z - s * tn)];
  }) };
}

/** 気象庁の「日照」の基準：直達日射（太陽に正対する面）が 120W/㎡ 以上 */
export const SUNSHINE_W = 120;
/** 直達日射 dn（W/㎡）の、快晴のときに対する割合（0〜1）。快晴の値は Meinel の近似式 1353×0.7^(AM^0.678)。altitude：太陽の高さ（°） */
export function clearRate(dn, altitude) {
  if (!(dn > 0) || !(altitude > 0)) return 0;
  const am = 1 / (Math.sin((altitude * Math.PI) / 180) + 0.50572 * (altitude + 6.07995) ** -1.6364);
  return Math.min(1, dn / (1353 * 0.7 ** (am ** 0.678)));
}

/** 点 c から外周 ringXY までの水平距離（いちばん近い辺まで。m） */
export function ringDistance(ringXY, c) {
  let best = Infinity;
  for (let i = 0, n = ringXY.length; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L2 = ex * ex + ey * ey;
    const t = L2 ? Math.max(0, Math.min(1, ((c[0] - p[0]) * ex + (c[1] - p[1]) * ey) / L2)) : 0;
    best = Math.min(best, Math.hypot(c[0] - p[0] - ex * t, c[1] - p[1] - ey * t));
  }
  return best;
}

/**
 * 窓面への直射日光の判定。太陽が壁の正面側（壁の向きとの差が90°未満）にあり、
 * 窓から太陽の方向が周辺建物にも窓のある建物自身にも遮られていないとき true。
 * win: { x, y, z（窓中心の標高）, normalAz }
 */
export function windowSunlit(win, sun, buildings) {
  if (!sun || sun.altitude <= 0) return false;
  if (azDiff(sun.azimuth, win.normalAz) >= 90) return false; // 太陽が壁の裏側
  return isSunlit(win.x, win.y, win.z, sun, buildings, null);
}

/** 長方形の外周（中心 cx,cy、間口 w（回転0°で東西方向）、奥行 d、回転 rot°（時計回り））→ 平面座標の外周 */
export function rectRing(cx, cy, w, d, rot) {
  const r = (-rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

/** 外周を囲む最小の長方形（建て替えの初期値に使う）。返り値 { cx, cy, w, d, rot }（rectRing と同じ表し方） */
export function minRect(ringXY) {
  const h = convexHull(ringXY);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length];
    const th = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(th), s = Math.sin(th);
    let minu = Infinity, maxu = -Infinity, minv = Infinity, maxv = -Infinity;
    for (const [x, y] of h) { const u = x * c + y * s, v = -x * s + y * c; minu = Math.min(minu, u); maxu = Math.max(maxu, u); minv = Math.min(minv, v); maxv = Math.max(maxv, v); }
    const area = (maxu - minu) * (maxv - minv);
    if (!best || area < best.area) {
      const um = (minu + maxu) / 2, vm = (minv + maxv) / 2;
      best = { area, cx: um * c - vm * s, cy: um * s + vm * c, w: maxu - minu, d: maxv - minv, th };
    }
  }
  // 間口（w）を長い辺にそろえ、回転は -90〜90° に収める
  let { w, d, th } = best;
  if (d > w) { [w, d] = [d, w]; th += Math.PI / 2; }
  let rot = (-th * 180) / Math.PI;
  rot = ((rot + 90) % 180 + 180) % 180 - 90;
  return { cx: best.cx, cy: best.cy, w: Math.round(w * 10) / 10, d: Math.round(d * 10) / 10, rot: Math.round(rot * 10) / 10 };
}

// ---------- 高度地区の北側斜線 ----------
/**
 * 高度地区（斜線型）の高さの上限（地盤面からの高さ m）。d：建物の部分から北側の境界線までの真北方向の水平距離（m）
 * 第1種：0.6d＋5m／第2種：8m以内 1.25d＋5m、8m超 0.6(d−8)＋15m／第3種：8m以内 1.25d＋10m、8m超 0.6(d−8)＋20m
 * （板橋区「東京都市計画高度地区」の規定による）
 */
export function heightLimit(kind, d) {
  if (kind === 1) return 5 + 0.6 * d;
  if (kind === 2) return d <= 8 ? 5 + 1.25 * d : 15 + 0.6 * (d - 8);
  if (kind === 3) return d <= 8 ? 10 + 1.25 * d : 20 + 0.6 * (d - 8);
  return Infinity;
}

/** 外周を東西方向の帯 y0≦y≦y1 で切り取る（Sutherland–Hodgman 法） */
export function clipBand(ring, y0, y1) {
  const clip = (pts, keep, yb) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ia = keep(a[1]), ib = keep(b[1]);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (yb - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, yb]); }
    }
    return out;
  };
  return clip(clip(ring, (y) => y >= y0, y0), (y) => y <= y1, y1);
}

/**
 * 高度地区の北側斜線で建物を切り下げ、高さの違う帯状の部分に分ける。
 * 北側の境界線は、建物の最も北の位置から northDist（m）北にある東西方向の線とみなす。
 * 帯の北端（いちばん厳しい位置）で上限を決めるので、各部分は必ず上限以下になる。
 * yMaxRef：建物全体のいちばん北の y（省略時はこの外周の北端）
 * 返り値：[{ xy, h（地盤面からの高さ） }]
 */
export function slopeParts(ringXY, H, kind, northDist, absMax = Infinity, step = 0.5, yMaxRef = null) {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of ringXY) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  // 北側の境界線の位置は、建物全体のいちばん北（yMaxRef）を基準にする（部分ごとに切るときも同じ線になるように）
  const yN = (yMaxRef ?? maxY) + Math.max(0, northDist);
  const cap = Math.min(H, absMax || Infinity);
  const bands = [];
  for (let y = minY; y < maxY - 1e-6; y += step) {
    const y1 = Math.min(y + step, maxY);
    const h = Math.floor(Math.min(cap, heightLimit(kind, yN - y1)) * 100 + 1e-9) / 100; // 上限を超えないよう切り捨て
    const last = bands[bands.length - 1];
    if (last && last.h === h) last.y1 = y1; else bands.push({ y0: y, y1, h });
  }
  const parts = [];
  for (const bd of bands) {
    if (bd.h <= 0) continue;
    const xy = clipBand(ringXY, bd.y0, bd.y1);
    if (xy.length < 3) continue;
    let a = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; a += p[0] * q[1] - q[0] * p[1]; }
    if (Math.abs(a) < 0.01) continue;
    parts.push({ xy, h: bd.h });
  }
  return parts;
}

/** 建物（斜線で切った部分を含む）が測定面 z0 に落とす影の多角形（すべて反時計回り）と外接矩形 */
export function buildingShadow(b, z0, sun) {
  const polys = [];
  let bb = null;
  for (const p of b.parts || [b]) {
    const e = shadowExtent(p.base ?? b.base, p.top, z0, sun); // 部分ごとの下端（階ごとの建物の上の階は宙に浮いている）
    if (!e) continue;
    const ox = e.dx * e.s1, oy = e.dy * e.s1;
    const pb = [p.bbox[0] + Math.min(0, ox), p.bbox[1] + Math.min(0, oy), p.bbox[2] + Math.max(0, ox), p.bbox[3] + Math.max(0, oy)];
    bb = bb ? [Math.min(bb[0], pb[0]), Math.min(bb[1], pb[1]), Math.max(bb[2], pb[2]), Math.max(bb[3], pb[3])] : pb;
    for (const poly of shadowPolygons(p.xy, e)) {
      let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
      if (Math.abs(a) < 1e-4) continue;
      polys.push(a > 0 ? poly : poly.slice().reverse());
    }
  }
  return polys.length ? { polys, bbox: bb } : null;
}

// ---------- 建物の一部の高さを変える（ポーチ・下屋など） ----------
export const ringArea = (xy) => { let a = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/** 外周を直線 a→b で切り、左側（left=true）または右側を残す（Sutherland–Hodgman 法の1辺分） */
function clipLine(poly, a, b, left) {
  const side = (p) => { const v = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); return left ? v >= 0 : v <= 0; };
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ip = side(p), iq = side(q);
    if (ip) out.push(p);
    if (ip !== iq) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const den = dx * (q[1] - p[1]) - dy * (q[0] - p[0]);
      if (Math.abs(den) > 1e-12) { const t = (dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / den; out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
  }
  return out;
}

/**
 * 外周 ring を、へこみのない範囲 cut で切り分ける。cut がへこみを持つ場合は外側を囲む形（凸包）で切る。
 * 返り値：{ inside: 範囲の中の部分（なければ null）, outside: 範囲の外の部分の配列 }
 */
export function splitByConvex(ring, cut) {
  const hull = convexHull(cut); // 反時計回り
  const keep = (xy) => xy.length >= 3 && Math.abs(ringArea(xy)) > 0.01;
  const outside = [];
  let cur = ring;
  for (let i = 0; i < hull.length && cur.length >= 3; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const out = clipLine(cur, a, b, false);
    if (keep(out)) outside.push(out);
    cur = clipLine(cur, a, b, true);
  }
  return { inside: keep(cur) ? cur : null, outside };
}

/**
 * 下屋（下の階のはみ出した部分の片流れ屋根）：上の階の外周（凸包）の各辺から外へ、勾配 k で下がる面。壁の位置の高さが hi（地盤面から）
 * 返り値は slopePlanes と同じ形 { a, bx, by }（屋根は各面の低いほう）
 */
export function shedFromWalls(upperXY, hi, k) {
  const hull = convexHull(upperXY), out = [];
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i], q = hull[(i + 1) % hull.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
    if (L < 0.05) continue;
    const nx = ey / L, ny = -ex / L, n0 = nx * p[0] + ny * p[1]; // 反時計回りの外向き法線
    out.push({ a: hi + k * n0, bx: -k * nx, by: -k * ny });
  }
  return out;
}
/** 外周がへこみのない形か */
export function isConvex(xy) {
  let sg = 0;
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i], b = xy[(i + 1) % xy.length], c = xy[(i + 2) % xy.length];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-6) continue;
    if (sg && Math.sign(cr) !== sg) return false;
    sg = Math.sign(cr);
  }
  return true;
}
/**
 * 下の階のはみ出した部分を下屋の屋根の部分に分ける：{ inside: 上の階の下の部分の外周の配列, pieces: [{ xy, planes }], D: いちばん奥の距離 }。
 * dirAz（屋根が下がる向き、真北から時計回りの度）を指定すると、部分ごとに、いちばん奥（向きの反対側）を水上にしてその向きへ下がる1枚の面にする。
 * 指定しない（自動）ときは、上の階がへこみのない形なら上の階の各辺から外へ下がる面（角は隅棟のように）。
 * へこみのある形（L字・凸字など）は diff（{ outside: 下の階−上の階, inside: 重なる部分 } の外周の配列を返す関数）で切り出し、
 * 部分ごとに、接している上の階の壁のうち、軒までの距離がいちばん短い壁（短い方向に流す）から外へ下がる面にする
 */
export function shedPieces(lowerXY, upperXY, hi, k, diff, dirAz = null) {
  const conv = isConvex(upperXY);
  const dd = conv || !diff ? null : diff(lowerXY, upperXY);
  let inside, raw;
  if (dd) { inside = dd.inside; raw = dd.outside; }
  else { const sp = splitByConvex(lowerXY, upperXY); inside = sp.inside ? [sp.inside] : []; raw = sp.outside; }
  inside = inside.filter((xy) => xy.length >= 3 && Math.abs(ringArea(xy)) >= 0.01);
  raw = raw.filter((xy) => xy.length >= 3 && Math.abs(ringArea(xy)) >= 0.05);
  const pieces = [];
  let D = 0;
  if (Number.isFinite(dirAz)) { // 向きを指定：部分ごとに、向きの反対側のいちばん奥を水上に
    const dx = Math.sin((dirAz * Math.PI) / 180), dy = Math.cos((dirAz * Math.PI) / 180);
    for (const xy of raw) {
      const ds = xy.map(([x, y]) => dx * x + dy * y), d0 = Math.min(...ds);
      D = Math.max(D, Math.max(...ds) - d0);
      pieces.push({ xy, planes: [{ a: hi + k * d0, bx: -k * dx, by: -k * dy }] });
    }
    return { inside, pieces, D };
  }
  if (!dd) {
    const planes = shedFromWalls(upperXY, hi, k);
    return { inside, pieces: raw.map((xy) => ({ xy, planes })), D: depthFromWalls(lowerXY, upperXY) };
  }
  let ar = 0; for (let i = 0; i < upperXY.length; i++) { const p = upperXY[i], q = upperXY[(i + 1) % upperXY.length]; ar += p[0] * q[1] - q[0] * p[1]; }
  const sg = ar > 0 ? 1 : -1;
  const edges = upperXY.map((p, i) => {
    const q = upperXY[(i + 1) % upperXY.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
    const nx = (sg * ey) / L, ny = (-sg * ex) / L; // 外向き
    return { p, q, L, ux: ex / L, uy: ey / L, nx, ny, n0: nx * p[0] + ny * p[1] };
  }).filter((e) => e.L > 0.05);
  const plane = (e) => ({ a: hi + k * e.n0, bx: -k * e.nx, by: -k * e.ny });
  for (const xy of raw) {
    // 部分の辺のうち上の階の壁の線上（5cm以内）にある長さを壁ごとに足し、接している壁の中から、軒までの距離が短い壁を選ぶ（同じなら接している長さが長い壁）
    let best = null, bestRun = Infinity, bestL = 0;
    for (const e of edges) {
      let len = 0;
      for (let i = 0; i < xy.length; i++) {
        const a = xy[i], b = xy[(i + 1) % xy.length];
        const da = Math.abs(e.nx * a[0] + e.ny * a[1] - e.n0), db = Math.abs(e.nx * b[0] + e.ny * b[1] - e.n0);
        if (da > 0.05 || db > 0.05) continue;
        const ta = (a[0] - e.p[0]) * e.ux + (a[1] - e.p[1]) * e.uy, tb = (b[0] - e.p[0]) * e.ux + (b[1] - e.p[1]) * e.uy;
        len += Math.max(0, Math.min(e.L, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb)));
      }
      if (len < 0.1) continue;
      const run = Math.max(...xy.map(([x, y]) => e.nx * x + e.ny * y - e.n0));
      if (run < bestRun - 0.01 || (Math.abs(run - bestRun) <= 0.01 && len > bestL)) { best = e; bestRun = run; bestL = len; }
    }
    const use = best ? [best] : edges;
    for (const [x, y] of xy) D = Math.max(D, Math.min(...use.map((e) => Math.max(0, e.nx * x + e.ny * y - e.n0))));
    pieces.push({ xy, planes: use.map(plane) });
  }
  return { inside, pieces, D };
}
/** 外周 xy のうち、上の階の外周（凸包）からいちばん離れた点までの距離（下屋の奥行） */
export function depthFromWalls(xy, upperXY) {
  const hull = convexHull(upperXY);
  let D = 0;
  for (const [x, y] of xy) {
    let d = -Infinity;
    for (let i = 0; i < hull.length; i++) {
      const p = hull[i], q = hull[(i + 1) % hull.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
      if (L < 0.05) continue;
      d = Math.max(d, ((x - p[0]) * ey - (y - p[1]) * ex) / L);
    }
    D = Math.max(D, d);
  }
  return D;
}

// ---------- 高度地区の北側斜線：北を向いた壁ごとに、壁と平行な境界線から上限の面を作る ----------
// 上限は「真北方向の水平距離 d」で決まる。北側の境界線が壁と平行（壁の外向きの向きが真北から θ）なら、
// 壁から直角に t 入った地点の d は (境界線まで g ＋ t) ÷ cosθ。よって壁の線上で軒の高さが一定、勾配は k÷cosθ になる。
const LIMIT_PIECES = {
  1: [[5, 0.6]],
  2: [[5, 1.25], [15 - 0.6 * 8, 0.6]],
  3: [[10, 1.25], [20 - 0.6 * 8, 0.6]],
};

/** 外周の外形（凸包）の辺のうち、外向きの向きが真北から90°未満のもの：{ p0, nx, ny, cos, az（外向きの方位角°）, len } */
export function northWalls(ring) {
  const hull = convexHull(ring); // 反時計回り：辺 (dx,dy) の外向き法線は (dy,−dx)
  const out = [];
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i], q = hull[(i + 1) % hull.length];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
    if (len < 0.3) continue;
    const nx = dy / len, ny = -dx / len;
    // 真北から70°以上ずれた壁（ほぼ東・西向き）は除く：その壁と平行な境界線より先に、北側の境界線に当たるのがふつうのため
    if (ny <= Math.cos((70 * Math.PI) / 180)) continue;
    out.push({ p0: p, p1: q, nx, ny, cos: ny, az: ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360, len });
  }
  return out;
}

/** 北を向いた壁ごとの上限の面 z = a + bx·x + by·y（地盤面からの高さ）。gap：壁から壁と平行な境界線までの距離 */
export function slopePlanes(ring, kind, gap) {
  const pieces = LIMIT_PIECES[kind]; if (!pieces) return [];
  const planes = [];
  for (const w of northWalls(ring)) {
    const n0 = w.nx * w.p0[0] + w.ny * w.p0[1]; // 壁の線：n·p = n0、内側に t = n0 − n·p
    for (const [c, k] of pieces) {
      const s = k / w.cos;
      planes.push({ a: c + s * (Math.max(0, gap) + n0), bx: -s * w.nx, by: -s * w.ny, wall: w });
    }
  }
  return planes;
}
export const planeZ = (pl, x, y) => pl.a + pl.bx * x + pl.by * y;
export const roofZ = (planes, x, y, cap = Infinity) => planes.reduce((m, pl) => Math.min(m, planeZ(pl, x, y)), cap);

/** 外周を一次式 f(x,y) ≥ 0 の側で切る */
export function clipLinear(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = f(p[0], p[1]), fq = f(q[0], q[1]);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out.length >= 3 && Math.abs(ringArea(out)) > 0.01 ? out : null;
}

/**
 * 斜めの屋根を、計算用に高さ step ごとの層（入れ子の柱）に分ける。どの層も屋根の下に収まる。
 * 返り値：[{ xy, h }]（h：地盤面からの高さ）
 */
export function slopeLayers(xy, H, planes, step = 0.25) {
  if (!planes.length) return [{ xy, h: H }];
  const zmin = Math.min(...xy.map(([x, y]) => roofZ(planes, x, y, H)));
  if (zmin >= H - 1e-9) return [{ xy, h: H }];
  const parts = [];
  let L = Math.floor(zmin / step + 1e-9) * step;
  if (L > 0) parts.push({ xy, h: L });
  for (L += step; ; L += step) {
    const lev = Math.min(L, H);
    let reg = xy;
    for (const pl of planes) { reg = clipLinear(reg, (x, y) => planeZ(pl, x, y) - lev); if (!reg) break; }
    if (!reg) break;
    parts.push({ xy: reg, h: lev });
    if (lev >= H) break;
  }
  return parts;
}

/**
 * 階ごとの建物の1つの階（床の高さ base〜上端 h、地盤面から）を、上限の面 planes の下に収める。
 * 返り値：{ parts：計算用の層 [{ xy, h }], piece：3D用 { xy, h, planes, base }（全部切られたら null）, cut：切られたか }
 */
export function capLevel(xy, base, h, planes) {
  const zmin = Math.min(...xy.map(([x, y]) => roofZ(planes, x, y, h)));
  if (zmin >= h - 1e-6) return { parts: [{ xy, h }], piece: { xy, h, planes: [], base }, cut: false };
  let reg = xy;
  for (const pl of planes) { reg = clipLinear(reg, (x, y) => planeZ(pl, x, y) - base - 0.02); if (!reg) return { parts: [], piece: null, cut: true }; } // 床より下まで切られる範囲は、この階がない
  return { parts: slopeLayers(reg, h, planes).filter((l) => l.h > base + 0.01), piece: { xy: reg, h, planes, base }, cut: true };
}

/** 3D 用：屋根を面ごとの領域に分ける。返り値：[{ xy, pl }]（pl が null なら高さ H の平らな屋根） */
export function roofFacets(xy, H, planes) {
  const all = planes.map((pl) => ({ pl, f: (x, y) => planeZ(pl, x, y) })).concat([{ pl: null, f: () => H }]);
  const out = [];
  for (let j = 0; j < all.length; j++) {
    let reg = xy;
    for (let k = 0; k < all.length && reg; k++) {
      if (k === j) continue;
      // この面がいちばん低い範囲（同じ高さのときは番号の小さいほうに入れる）
      reg = clipLinear(reg, (x, y) => all[k].f(x, y) - all[j].f(x, y) - (k < j ? 1e-9 : 0));
    }
    if (reg) out.push({ xy: reg, pl: all[j].pl });
  }
  return out;
}

// ---------- バルコニー・庇（壁から出た、宙に浮いた板） ----------
/**
 * 外周の辺 edge の壁に付けるバルコニー・庇の部分（平面座標の外周と、地盤面からの下端・上端の高さ）。
 * pos：壁の上の位置（外から見て左端0〜右端1、中心の位置）、w：幅、d：出幅、z：床（庇は上面）の高さ、
 * kind：'balcony'（床板15cm＋手すり）または 'eave'（厚さ10cmの板）、rail：手すりの高さ（0なら影を作らない手すり）
 * 返り値：[{ xy, z0, z1 }]
 */
export function attachPieces(ringXY, edge, pos, w, d, kind, z, rail = 0, wing = null) {
  const n = ringXY.length;
  if (!(edge >= 0 && edge < n) || !(w > 0) || !(d > 0)) return [];
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1;
  const p = ringXY[edge], q = ringXY[(edge + 1) % n];
  const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
  if (len < 0.3) return [];
  const ux = ex / len, uy = ey / len, nx = (sign * ey) / len, ny = (-sign * ex) / len; // 壁の向き・外向きの法線
  const ww = Math.min(w, len);
  const t = sign > 0 ? pos : 1 - pos; // 外から見て左→右（placeWindow と同じ）
  const s0 = Math.max(0, Math.min(len - ww, t * len - ww / 2));
  const pt = (s, o) => [p[0] + ux * s + nx * o, p[1] + uy * s + ny * o];
  const box = (sa, sb, oa, ob) => [pt(sa, oa), pt(sb, oa), pt(sb, ob), pt(sa, ob)];
  const s1 = s0 + ww;
  if (kind === 'eave') return [{ xy: box(s0, s1, 0, d), z0: z - 0.1, z1: z }];
  if (kind === 'wing') return wing?.h > 0 ? [{ xy: box(s0, s1, 0, d), z0: z, z1: z + wing.h }] : []; // 袖壁：幅 w が壁の厚さ、z が下端、wing.h が高さ
  // 建物の壁に沿った面（へこんだ所に入れたバルコニー・パラペットの横や前など）には手すり・立ち上がりの壁を付けない：その面の線が外周の壁から15cm以内なら壁があるとみなす
  const dSeg = (c, a, b) => { const fx = b[0] - a[0], fy = b[1] - a[1], L2 = fx * fx + fy * fy || 1, t = Math.max(0, Math.min(1, ((c[0] - a[0]) * fx + (c[1] - a[1]) * fy) / L2)); return Math.hypot(a[0] + fx * t - c[0], a[1] + fy * t - c[1]); };
  const onWall = (c) => { for (let i = 0; i < n; i++) if (i !== edge && dSeg(c, ringXY[i], ringXY[(i + 1) % n]) < 0.15) return true; return false; };
  const walled = (a, b) => [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]].every(onWall);
  const wallS0 = walled(pt(s0, 0.05), pt(s0, d)), wallS1 = walled(pt(s1, 0.05), pt(s1, d)), wallF = walled(pt(s0, d), pt(s1, d));
  if (kind === 'parapet') { // パラペット：壁の前の出幅×幅の範囲を囲む、前と左右の立ち上がりの壁（z が屋上の高さ、rail が高さ）
    const t = Math.min(0.15, d / 2);
    if (!(rail > 0)) return [];
    const pw = [];
    if (!wallF) pw.push({ xy: box(s0, s1, d - t, d), z0: z, z1: z + rail });
    if (!wallS0) pw.push({ xy: box(s0, s0 + t, 0, d - t), z0: z, z1: z + rail });
    if (!wallS1) pw.push({ xy: box(s1 - t, s1, 0, d - t), z0: z, z1: z + rail });
    return pw;
  }
  const out = [{ xy: box(s0, s1, 0, d), z0: z - 0.15, z1: z }];
  // 袖壁（バルコニーの左右の一面を高い壁にする）：外から見て左は s0 側（外周が時計回りなら s1 側）
  const th = Math.min(0.1, d / 2), tw = Math.min(0.15, d / 2);
  const leftIsS0 = sign > 0;
  const wl = wing?.h > 0 && (wing.side === 'both' || wing.side === (leftIsS0 ? 'l' : 'r'));
  const wr = wing?.h > 0 && (wing.side === 'both' || wing.side === (leftIsS0 ? 'r' : 'l'));
  if (rail > 0 && !wallF) out.push({ xy: box(s0, s1, d - th, d), z0: z, z1: z + rail }); // 前の手すり
  if (wl) out.push({ xy: box(s0, s0 + tw, 0, d), z0: z, z1: z + wing.h }); // s0 側の袖壁
  else if (rail > 0 && !wallS0) out.push({ xy: box(s0, s0 + th, 0, d - th), z0: z, z1: z + rail }); // 左右の手すり
  if (wr) out.push({ xy: box(s1 - tw, s1, 0, d), z0: z, z1: z + wing.h }); // s1 側の袖壁
  else if (rail > 0 && !wallS1) out.push({ xy: box(s1 - th, s1, 0, d - th), z0: z, z1: z + rail });
  return out;
}

// ---------- 既存マンションのバルコニー（外周の壁を、奥行の分だけ内側へへこませる） ----------
/** 辺 edge とまっすぐ続く辺（向きの差が10°以内の隣どうし）の番号。1枚の壁が途中の点で分かれているとき、まとめて扱う */
export function wallRun(ringXY, edge) {
  const n = ringXY.length; if (!(edge >= 0 && edge < n)) return [];
  const az = ringXY.map((p, i) => { const q = ringXY[(i + 1) % n]; return (Math.atan2(q[0] - p[0], q[1] - p[1]) * 180) / Math.PI; });
  const run = [edge];
  for (let i = (edge + 1) % n; i !== edge && azDiff(az[i], az[edge]) <= 10; i = (i + 1) % n) run.push(i);
  for (let i = (edge - 1 + n) % n; !run.includes(i) && azDiff(az[i], az[edge]) <= 10; i = (i - 1 + n) % n) run.unshift(i);
  return run;
}
/**
 * 外周の壁をへこませる。items：[{ edge（辺の番号）, d（奥行 m） }]
 * 返り値：{ xy（へこませた外周。点の数と辺の番号は元のまま）, strips：[{ k（items の番号）, edge, quad（床の形）, front, sides（手すりを立てる所） }] }
 * 建物の厚みが足りず形が作れなければ null
 */
export function recessRing(ringXY, items) {
  const n = ringXY.length, off = new Array(n).fill(0), own = new Array(n).fill(-1), sg = ringArea(ringXY) > 0 ? 1 : -1;
  items.forEach((it, k) => { if (it.d > 0) for (const i of wallRun(ringXY, it.edge)) { off[i] = it.d; own[i] = k; } });
  const E = ringXY.map((p, i) => { const q = ringXY[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey) || 1e-9; return { L, ux: ex / L, uy: ey / L, nx: (sg * ey) / L, ny: (-sg * ex) / L }; });
  const xy = ringXY.map((p, i) => {
    const h = (i - 1 + n) % n, a = E[h], b = E[i]; if (!off[h] && !off[i]) return p;
    const A = [p[0] - a.nx * off[h], p[1] - a.ny * off[h]], B = [p[0] - b.nx * off[i], p[1] - b.ny * off[i]], den = a.ux * b.uy - a.uy * b.ux;
    if (Math.abs(den) < 0.2) return off[i] ? B : A; // ほぼ一直線
    const t = ((B[0] - A[0]) * b.uy - (B[1] - A[1]) * b.ux) / den; return [A[0] + a.ux * t, A[1] + a.uy * t];
  });
  const A0 = Math.abs(ringArea(ringXY)), A1 = ringArea(xy) * sg;
  // へこませた壁は向きと長さが残ること。となりの短い段の壁は、段より深くへこませると向きが逆（段の側面）になってよい。外周が自分と交わらないこと
  const crs = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), e0 = 1e-6;
  const cross = (i, j) => { const a = xy[i], b = xy[(i + 1) % n], c = xy[j], d = xy[(j + 1) % n]; return crs(a, b, c) * crs(a, b, d) < -e0 && crs(c, d, a) * crs(c, d, b) < -e0; };
  if (!(A1 > A0 * 0.35) || !E.every((e, i) => { const p = xy[i], q = xy[(i + 1) % n]; return own[i] < 0 || e.L < 0.3 || (q[0] - p[0]) * e.ux + (q[1] - p[1]) * e.uy > 0.05; })) return null;
  for (let i = 0; i < n; i++) if (own[i] >= 0 || own[(i + 1) % n] >= 0 || own[(i - 1 + n) % n] >= 0) for (let j = 0; j < n; j++) if (j !== i && j !== (i + 1) % n && i !== (j + 1) % n && cross(i, j)) return null;
  const strips = [], T = 0.1, box = (p, q, nx, ny) => [p, q, [q[0] - nx * T, q[1] - ny * T], [p[0] - nx * T, p[1] - ny * T]];
  for (let i = 0; i < n; i++) {
    if (own[i] < 0) continue;
    const j = (i + 1) % n, h = (i - 1 + n) % n, sides = []; let sideP = null, sideQ = null;
    // 建物の出っ張った角（隣の壁をへこませない所）は、横にも手すり。入り隅は建物の壁が続くので付けない
    if (own[h] < 0 && (E[h].ux * E[i].uy - E[h].uy * E[i].ux) * sg > 0.2) sides.push(sideP = box(xy[i], ringXY[i], E[h].nx, E[h].ny));
    if (own[j] < 0 && (E[i].ux * E[j].uy - E[i].uy * E[j].ux) * sg > 0.2) sides.push(sideQ = box(ringXY[j], xy[j], E[j].nx, E[j].ny));
    strips.push({ k: own[i], edge: i, quad: [ringXY[i], ringXY[j], xy[j], xy[i]], front: box(ringXY[i], ringXY[j], E[i].nx, E[i].ny), sides, sideP, sideQ, n: [E[i].nx, E[i].ny], d: off[i] });
  }
  return { xy, strips };
}
/**
 * バルコニーの帯 strip を、壁に沿った建物の高さの違い（一部の高さを変えた所など）で区切る。
 * topAt(x, y)：壁の線の上の点での、その建物の高さ。高さの差が tol 以内なら同じ高さとみなす
 * 返り値：[{ quad（床の形）, front（前の手すり）, H, ends：[{ quad, over }] }]。ends：横の手すり（over：この高さより上の階だけに付ける）
 */
export function splitStrip(strip, topAt, tol = 0.3) {
  const [O0, O1, I1, I0] = strip.quad, [nx, ny] = strip.n, d = strip.d, ex = I1[0] - I0[0], ey = I1[1] - I0[1], L = Math.hypot(ex, ey) || 1e-9, ux = ex / L, uy = ey / L, T = 0.1;
  const I = (s) => [I0[0] + ux * s, I0[1] + uy * s], O = (s) => [I0[0] + ux * s + nx * d, I0[1] + uy * s + ny * d], hAt = (s) => topAt(...I(s));
  const n = Math.max(1, Math.ceil(L / 0.25)), segs = []; let cur = null, ps = 0;
  for (let k = 0; k < n; k++) {
    const s = ((k + 0.5) / n) * L, h = hAt(s);
    if (cur && Math.abs(h - cur.H) <= tol) cur.H = Math.min(cur.H, h);
    else { let b = 0; if (cur) { let lo = ps, hi = s; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (Math.abs(hAt(m) - cur.H) <= tol) lo = m; else hi = m; } b = cur.s1 = (lo + hi) / 2; } segs.push(cur = { s0: b, s1: L, H: h }); }
    ps = s;
  }
  return segs.map((g, k) => {
    const a = k === 0, z = k === segs.length - 1, oa = a ? O0 : O(g.s0), ob = z ? O1 : O(g.s1), ia = a ? I0 : I(g.s0), ib = z ? I1 : I(g.s1), ends = [];
    const side = (i, o, dir) => [i, o, [o[0] + ux * T * dir, o[1] + uy * T * dir], [i[0] + ux * T * dir, i[1] + uy * T * dir]];
    if (a) { if (strip.sideP) ends.push({ quad: strip.sideP, over: -1 }); } else if (segs[k - 1].H < g.H) ends.push({ quad: side(ia, oa, 1), over: segs[k - 1].H });
    if (z) { if (strip.sideQ) ends.push({ quad: strip.sideQ, over: -1 }); } else if (segs[k + 1].H < g.H) ends.push({ quad: side(ib, ob, -1), over: segs[k + 1].H });
    return { quad: [oa, ob, ib, ia], front: [oa, ob, [ob[0] - nx * T, ob[1] - ny * T], [oa[0] - nx * T, oa[1] - ny * T]], H: g.H, ends, s0: g.s0, s1: g.s1 };
  });
}

/**
 * バルコニーの隣の住戸との仕切り板（厚さ5cm）の位置。xy：へこませた外周、run：バルコニーのある辺の番号（つながる順）、
 * edge・pos：住戸の真ん中のある辺と位置（外から見て左端0〜右端1）、unit：住戸の幅、d：奥行、front：手すりの分だけ短くする長さ
 * 住戸の左右の境と、そこから unit ごとに壁の端まで（端から0.3m以内は建物の端なので付けない）。返り値：[{ edge, quad }]
 */
export function recessPartitions(xy, run, edge, pos, unit, d, front = 0.1) {
  const n = xy.length, sg = ringArea(xy) > 0 ? 1 : -1, segs = []; let tot = 0, c = null;
  if (!(unit > 0.5) || !(d > front)) return [];
  for (const i of run) {
    const p = xy[i], q = xy[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 1e-3) continue;
    if (i === edge) c = tot + (sg > 0 ? pos : 1 - pos) * L;
    segs.push({ i, p, L, s: tot, ux: ex / L, uy: ey / L, nx: (sg * ey) / L, ny: (-sg * ex) / L }); tot += L;
  }
  if (c == null) return [];
  const out = [], T = 0.025, k0 = Math.ceil((0.3 - (c - unit / 2)) / unit);
  for (let s = c - unit / 2 + k0 * unit; s <= tot - 0.3; s += unit) {
    const g = segs.find((x) => s <= x.s + x.L) || segs[segs.length - 1], t = s - g.s, at = (u, o) => [g.p[0] + g.ux * u + g.nx * o, g.p[1] + g.uy * u + g.ny * o];
    out.push({ edge: g.i, quad: [at(t - T, 0), at(t + T, 0), at(t + T, d - front), at(t - T, d - front)] });
  }
  return out;
}

/**
 * 下屋：外周の辺 edge の壁に接して外へ出る長方形（平面座標）。pos：壁の上の位置（外から見て左端0〜右端1、中心の位置）、w：幅、d：奥行（壁から外へ）
 * 返り値：{ xy, p, q }（p・q は壁側の辺の両端。片流れの高い側の辺）
 */
export function annexRect(ringXY, edge, pos, w, d) {
  const n = ringXY.length;
  if (!(edge >= 0 && edge < n) || !(w > 0) || !(d > 0)) return null;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area > 0 ? 1 : -1;
  const p = ringXY[edge], q = ringXY[(edge + 1) % n];
  const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
  if (len < 0.3) return null;
  const ux = ex / len, uy = ey / len, nx = (sign * ey) / len, ny = (-sign * ex) / len;
  const ww = Math.min(w, len);
  const t = sign > 0 ? pos : 1 - pos;
  const s0 = Math.max(0, Math.min(len - ww, t * len - ww / 2)), s1 = s0 + ww;
  const pt = (s, o) => [p[0] + ux * s + nx * o, p[1] + uy * s + ny * o];
  return { xy: [pt(s0, 0), pt(s1, 0), pt(s1, d), pt(s0, d)], p: pt(s0, 0), q: pt(s1, 0), w: ww };
}

// ---------- 屋根の形（切妻・片流れ） ----------
/**
 * 屋根の面（slopePlanes と同じ形 { a, bx, by }：z = a + bx·x + by·y、地盤面からの高さ）。屋根は各面の低いほう（と棟の高さ）になる。
 * roof：{ type: 'gable'（切妻）| 'shed'（片流れ）, p, q（平面座標の線の両端：切妻は棟、片流れは高い側の辺）, eave（軒の高さ）, ridge（棟・高い側の高さ） }
 */
export function roofPlanes(ring, roof) {
  const { p, q, eave, ridge } = roof;
  if (roof.type === 'hip') {
    // 寄棟：建物を囲む最小の長方形の4辺から、同じ勾配で上がる面（棟は長い辺の向き、長さは長い辺−短い辺）
    if (!(ridge > eave)) return [];
    const mr = minRect(ring);
    if (!(mr.d > 0.3)) return [];
    const th = (-mr.rot * Math.PI) / 180, ux = Math.cos(th), uy = Math.sin(th), vx = -uy, vy = ux;
    const s = (ridge - eave) / (mr.d / 2);
    const out = [];
    for (const [mx, my, half] of [[vx, vy, mr.d / 2], [-vx, -vy, mr.d / 2], [ux, uy, mr.w / 2], [-ux, -uy, mr.w / 2]]) {
      // 内向きの向き (−mx, −my) の辺：その辺の線 m·x = m·c + half から内側へ上がる
      const c0 = mx * mr.cx + my * mr.cy + half;
      out.push({ a: eave + s * c0, bx: -s * mx, by: -s * my });
    }
    return out;
  }
  const ux0 = q[0] - p[0], uy0 = q[1] - p[1], L = Math.hypot(ux0, uy0);
  if (!(L > 0.1) || !(ridge > eave)) return [];
  const nx = -uy0 / L, ny = ux0 / L; // 線の左向きの法線
  const n0 = nx * p[0] + ny * p[1];
  const ds = ring.map(([x, y]) => nx * x + ny * y - n0); // 線からの距離（左が正）
  const dPos = Math.max(0, ...ds), dNeg = Math.max(0, ...ds.map((d) => -d));
  const rise = ridge - eave;
  // 線から距離 d の側へ下がる面：z = ridge − s·(±(n·x − n0))
  const side = (sgn, depth) => { const s = rise / depth; return { a: ridge + sgn * s * n0, bx: -sgn * s * nx, by: -sgn * s * ny }; };
  if (roof.type === 'shed') {
    // 建物の多くが乗っている側へ下がる1枚の面
    const sgn = dPos >= dNeg ? 1 : -1, depth = Math.max(dPos, dNeg);
    return depth > 0.3 ? [side(sgn, depth)] : [];
  }
  if (roof.type === 'gable' && (roof.asym === 'ridge' || roof.asym === 'eave') && roof.kA > 0 && roof.kB > 0) {
    // 切妻で左右の勾配を変える：kA は線の左側（法線 n の向き）、kB は右側の勾配（水平1に対する立ち上がり）
    // 'ridge'：棟は線の上・高さ ridge のまま（左右の軒の高さが変わる）／'eave'：左右の軒を eave にそろえ、棟の位置を線からずらす
    const g = gableAsym(dPos, dNeg, roof);
    const out = [];
    for (const [sgn, k, dep] of [[1, roof.kA, dPos - g.r], [-1, roof.kB, dNeg + g.r]]) if (dep > 0.3) out.push({ a: g.ridge + sgn * k * (n0 + g.r), bx: -sgn * k * nx, by: -sgn * k * ny });
    return out;
  }
  const out = [];
  if (dPos > 0.3) out.push(side(1, dPos));
  if (dNeg > 0.3) out.push(side(-1, dNeg));
  return out;
}
/**
 * 切妻で左右の勾配を変えるときの棟の位置と高さ・左右の軒の高さ。dPos・dNeg：線から左側・右側のいちばん遠い軒までの距離
 * 返り値：{ r：棟の位置（線から左側へのずれ、右側はマイナス）, ridge：棟の高さ, eaveA：左側の軒, eaveB：右側の軒 }
 */
export function gableAsym(dPos, dNeg, roof) {
  const kA = roof.kA, kB = roof.kB;
  if (roof.asym === 'eave') {
    const r = (kA * dPos - kB * dNeg) / (kA + kB), ridge = roof.eave + kA * (dPos - r);
    return { r, ridge, eaveA: roof.eave, eaveB: roof.eave };
  }
  return { r: 0, ridge: roof.ridge, eaveA: roof.ridge - kA * dPos, eaveB: roof.ridge - kB * dNeg };
}

// ---------- 間取りデータ ----------
// 間取りデータ（チラシの間取り図から拾った外周・窓）の確認と、地図の座標への置き換え。画面に依存しない計算だけを置く
// 形式：{ app:'fujiya-sunlight-plan', format:1, name, up（図面の上の方位。真北から時計回り°）,
//   floors:[{ ring:[[x,y],…]（mm。x は図面の右、y は図面の下へ。階段の位置で各階をそろえた座標）, area（チラシの床面積㎡）, parts:[[x0,y0,x1,y1]]（間仕切りの線 mm） }],
//   windows:[{ f（0＝1階）, x, y（窓の中心 mm）, w（幅 mm）, t:'haki'|'koshi'|'tate'|'door', name }],
//   garages:[{ ring, open（シャッターの辺の番号） }], balconies:[{ f, x, y（付く壁の中心 mm）, w, d（mm） }] }
const num = Number.isFinite, isPt = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => num(v) && Math.abs(v) <= 100000);
const isRing = (r) => Array.isArray(r) && r.length >= 3 && r.length <= 80 && r.every(isPt);
/** 外周の面積（㎡。座標は mm） */
export const planArea = (r) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2e6;

/** 読み込んだ内容を確かめて、使う項目だけにして返す。使えなければ { error } */
export function parsePlan(d) {
  if (!d || typeof d !== 'object' || d.app !== 'fujiya-sunlight-plan') return { error: '間取りデータのファイルではありません' };
  if (!Array.isArray(d.floors) || !d.floors.length || d.floors.length > 5 || !d.floors.every((f) => isRing(f?.ring))) return { error: '階の外周を読み取れませんでした' };
  const n = d.floors.length, okF = (f) => Number.isInteger(f) && f >= 0 && f < n, str = (v, k) => (typeof v === 'string' ? v.slice(0, k) : '');
  const arr = (v) => (Array.isArray(v) ? v.slice(0, 100) : []);
  return {
    name: str(d.name, 30) || '間取り図の建物', up: num(d.up) ? ((d.up % 360) + 360) % 360 : num(d.road) ? null : 0, road: num(d.road) ? ((d.road % 360) + 360) % 360 : null, pin: isPt(d.pin) ? [...d.pin] : null, pin2: isPt(d.pin) && isPt(d.pin2) && Math.hypot(d.pin[0] - d.pin2[0], d.pin[1] - d.pin2[1]) >= 500 ? [...d.pin2] : null,
    floors: d.floors.map((f) => ({ ring: f.ring.map((p) => [...p]), area: num(f.area) ? f.area : null, car: num(f.car) && f.car > 0 && f.car < 500 ? f.car : 0, parts: arr(f.parts).filter((v) => Array.isArray(v) && v.length === 4 && v.every((x) => num(x) && Math.abs(x) <= 100000)).map((v) => [...v]), labels: arr(f.labels).filter((l) => l && num(l.x) && num(l.y) && Math.abs(l.x) <= 100000 && Math.abs(l.y) <= 100000 && typeof l.t === 'string').slice(0, 60).map((l) => ({ x: l.x, y: l.y, t: l.t.slice(0, 10) })) })),
    windows: arr(d.windows).filter((w) => okF(w?.f) && isPt([w.x, w.y]) && num(w.w) && w.w >= 200 && w.w <= 10000).map((w) => ({ f: w.f, x: w.x, y: w.y, w: w.w, t: ['haki', 'koshi', 'tate', 'door'].includes(w.t) ? w.t : 'koshi', name: str(w.name, 20) || '窓', ...(w.auto === true ? { auto: true } : {}) })),
    garages: arr(d.garages).filter((g) => isRing(g?.ring)).map((g) => ({ ring: g.ring.map((p) => [...p]), open: Number.isInteger(g.open) && g.open >= -1 && g.open < g.ring.length ? g.open : null })),
    balconies: arr(d.balconies).filter((b) => okF(b?.f) && isPt([b.x, b.y]) && b.w >= 300 && b.w <= 50000 && b.d >= 100 && b.d <= 5000).map((b) => ({ f: b.f, x: b.x, y: b.y, w: b.w, d: b.d })),
    wings: arr(d.wings).filter((b) => okF(b?.f) && isPt([b.x, b.y]) && b.d >= 200 && b.d <= 10000).map((b) => ({ f: b.f, x: b.x, y: b.y, d: b.d, h: num(b.h) && b.h >= 0.3 && b.h <= 10 ? b.h : null })),
    parapets: arr(d.parapets).filter((b) => okF(b?.f) && isPt([b.x, b.y]) && b.w >= 300 && b.w <= 50000 && b.d >= 100 && b.d <= 5000).map((b) => ({ f: b.f, x: b.x, y: b.y, w: b.w, d: b.d, h: num(b.h) && b.h >= 0.1 && b.h <= 3 ? b.h : 0.6 })),
  };
}

/**
 * 壁の外に描いた四角（a・b は対角の点。外周と同じ単位）から、バルコニー・パラペットの位置を出す。
 * いちばん近い壁に付け、幅は壁に沿った長さ、出幅は壁からいちばん遠い辺まで。返り値：{ x, y（壁の上の、幅の真ん中の点）, w, d, edge }。壁から離れすぎなら null
 */
export function boxOnWall(ring, a, b) {
  const g = wallAt(ring, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); if (!g) return null;
  const p = ring[g.edge], q = ring[(g.edge + 1) % ring.length], hz = Math.abs(p[1] - q[1]) < Math.abs(p[0] - q[0]), k = hz ? 0 : 1, o = 1 - k, w0 = p[o];
  const lo = Math.max(Math.min(a[k], b[k]), Math.min(p[k], q[k])), hi = Math.min(Math.max(a[k], b[k]), Math.max(p[k], q[k])); if (!(hi - lo > 0)) return null;
  const near = Math.min(Math.abs(a[o] - w0), Math.abs(b[o] - w0)), far = Math.max(Math.abs(a[o] - w0), Math.abs(b[o] - w0)), across = (a[o] - w0) * (b[o] - w0) < 0;
  if (!across && near > 0.6) return null; // 壁から離れた四角（0.6マスより遠い）
  const pt = []; pt[k] = (lo + hi) / 2; pt[o] = w0;
  return { x: pt[0], y: pt[1], w: hi - lo, d: far, edge: g.edge };
}

/**
 * 壁から外へ引いた線（a・b。外周と同じ単位）から、袖壁の位置を出す。壁に近いほうの端を付け根にする。
 * 返り値：{ x, y（壁の上の点）, d（出幅） }。付け根が壁から 0.6 より遠い・出幅が 0.2 未満なら null
 */
export function lineOnWall(ring, a, b) {
  const ga = wallAt(ring, a), gb = wallAt(ring, b); if (!ga || !gb) return null;
  const [base, tip, g] = ga.dist <= gb.dist ? [a, b, ga] : [b, a, gb]; if (g.dist > 0.6) return null;
  const p = ring[g.edge], q = ring[(g.edge + 1) % ring.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey) || 1;
  const t = Math.max(0, Math.min(1, ((tip[0] - p[0]) * ex + (tip[1] - p[1]) * ey) / (L * L))), w = [p[0] + ex * t, p[1] + ey * t], d = Math.hypot(tip[0] - w[0], tip[1] - w[1]);
  return d >= 0.2 ? { x: w[0], y: w[1], d } : null;
}

/** 図面の点（mm）を平面座標（m。x＝東、y＝北）にする関数。1階の外形の中心を (cx, cy) に、図面の上を方位 up に合わせる */
export function planToXY(plan, up, cx, cy) {
  const r = plan.floors[0].ring, xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  const ox = (Math.min(...xs) + Math.max(...xs)) / 2, oy = (Math.min(...ys) + Math.max(...ys)) / 2, a = (up * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([x, y]) => { const u = (x - ox) / 1000, v = (oy - y) / 1000; return [cx + u * c + v * s, cy - u * s + v * c]; };
}

/** 図面の点 pin（mm。なければ1階の外形の中心）が、平面座標の p に来るときの、1階の外形の中心の位置 */
export function pinCenter(plan, up, p) { const q = plan.pin ? planToXY(plan, up, 0, 0)(plan.pin) : [0, 0]; return [p[0] - q[0], p[1] - q[1]]; }

/**
 * 図面の目印1・目印2（plan.pin・plan.pin2）が、平面座標の a・b に来る置き方。2点の真ん中どうしを合わせ、向きは a→b に合わせる。
 * 返り値：{ up（図面の上の方位）, c（1階の外形の中心）, dPlan・dMap（2点の間の長さ m） }
 */
export function pinPlace(plan, a, b, flip = false) {
  const T0 = planToXY(plan, 0, 0, 0), p = T0(plan.pin), q = T0(plan.pin2);
  const brg = (u, v) => (Math.atan2(v[0] - u[0], v[1] - u[1]) * 180) / Math.PI;
  const up = (((brg(a, b) - brg(p, q) + (flip ? 180 : 0)) % 360) + 360) % 360;
  const m = planToXY(plan, up, 0, 0)([(plan.pin[0] + plan.pin2[0]) / 2, (plan.pin[1] + plan.pin2[1]) / 2]);
  return { up, c: [(a[0] + b[0]) / 2 - m[0], (a[1] + b[1]) / 2 - m[1]], dPlan: Math.hypot(q[0] - p[0], q[1] - p[1]), dMap: Math.hypot(b[0] - a[0], b[1] - a[1]) };
}

/** 道路の線 a→b の方位（北＝y の正から時計回り°）。建物のある側 s が進む向きの右になるように向きを決める。s が線の上なら null。座標は y が上向き */
export function roadBearing(a, b, s) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (!(L > 0)) return null;
  const c = (dx * (s[1] - a[1]) - dy * (s[0] - a[0])) / L; if (Math.abs(c) < 1e-6) return null; // 正なら左側
  return (((Math.atan2(dx, dy) * 180) / Math.PI + (c > 0 ? 180 : 0)) % 360 + 360) % 360;
}

/** 道路の幅：片側の線 a→b（延長も含む）から、反対側の点 c までの直角の距離。{ w: 幅, foot: 線の上の点 }。a と b が近すぎるとき（50cm未満）は null */
export function roadWidth(a, b, c) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (!(L >= 0.5)) return null;
  const t = ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (L * L), foot = [a[0] + dx * t, a[1] + dy * t];
  return { w: Math.hypot(c[0] - foot[0], c[1] - foot[1]), foot };
}

/** 建物の外形を囲む長方形の傾き rot（°）のうち、図面の方位 up にいちばん近い向き（90°ごと）を返す */
export function alignUp(up, rot) {
  let best = null;
  for (let k = 0; k < 4; k++) { const v = (((rot + 90 * k) % 360) + 360) % 360, d = Math.abs((((v - up) % 360) + 540) % 360 - 180); if (!best || d < best.d) best = { v, d }; }
  return best.v;
}

/** 点にいちばん近い壁（外周の辺）と、その壁を外から見た左端0〜右端100の位置。{ edge, pos, az（外向きの方位）, dist } */
export function wallAt(ringXY, [x, y]) {
  const n = ringXY.length; let ar = 0, best = null;
  for (let i = 0; i < n; i++) { const p = ringXY[i], q = ringXY[(i + 1) % n]; ar += p[0] * q[1] - q[0] * p[1]; }
  const sg = ar > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = ringXY[i], q = ringXY[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L2 = ex * ex + ey * ey; if (L2 < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / L2)), dist = Math.hypot(x - p[0] - ex * t, y - p[1] - ey * t);
    if (!best || dist < best.dist - 1e-9) best = { edge: i, pos: Math.round((sg > 0 ? t : 1 - t) * 10000) / 100, az: ((Math.atan2(sg * ey, -sg * ex) * 180) / Math.PI + 360) % 360, dist };
  }
  return best;
}

// ---------- 間取り図（画像）の読み取り ----------
const RS = 40; // 1マス（910mm）を何ピクセルにそろえて処理するか
/** クリックした点の近くの壁の中心に合わせる。g：{ w, h, d（明るさ0〜255） }、r：探す範囲（px）。{ x, y, gray, okX, okY } */
export function snapWall(g, x, y, r = 14) {
  const at = (i, j) => (i < 0 || j < 0 || i >= g.w || j >= g.h ? 255 : g.d[j * g.w + i]);
  const run = (horiz) => {
    const c = Math.round(horiz ? x : y), o = Math.round(horiz ? y : x), best = { s: -1 };
    for (const span of [[-r, r], [-r, 0], [0, r]]) { // 壁の角では片側だけに壁が続くことがある
      const dark = []; for (let k = -2 * r; k <= 2 * r; k++) { let n = 0, m = 0; for (let t = span[0]; t <= span[1]; t++) { m++; if ((horiz ? at(c + k, o + t) : at(o + t, c + k)) < 170) n++; } dark.push(n / m); }
      let s = null;
      for (let k = 0; k <= dark.length; k++) {
        const on = k < dark.length && dark[k] >= 0.72;
        if (on && s == null) s = k;
        if (!on && s != null) { const len = k - s, mid = (s + k - 1) / 2 - 2 * r, sc = (Math.abs(mid) <= r ? 10 : 0) - Math.abs(mid) / r; if (len >= 3 && len <= 2 * r && sc > best.s && Math.abs(mid) <= r) Object.assign(best, { s: sc, v: c + mid, len }); s = null; }
      }
    }
    return best.s < 0 ? null : best;
  };
  const X = run(true), Y = run(false), nx = X ? X.v : x, ny = Y ? Y.v : y, v = [];
  for (let t = -r; t <= r; t++) { if (X) v.push(at(Math.round(nx), Math.round(ny + t))); if (Y) v.push(at(Math.round(nx + t), Math.round(ny))); }
  v.sort((a, b) => a - b);
  return { x: nx, y: ny, okX: !!X, okY: !!Y, gray: v.length ? v[Math.floor(v.length * 0.3)] : null };
}
/** 1マス＝RS px にそろえた画像にする（縮小は平均、拡大は補間） */
function resample(g, m, ox, oy) {
  const k = RS / m, W = Math.ceil(g.w * k), H = Math.ceil(g.h * k), o = new Uint8Array(W * H), n = Math.max(1, Math.round(1 / k));
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let t = 0;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const x = Math.min(g.w - 1.001, Math.max(0, (i + (a + 0.5) / n) / k - 0.5)), y = Math.min(g.h - 1.001, Math.max(0, (j + (b + 0.5) / n) / k - 0.5)), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = y0 * g.w + x0, r = x0 + 1 < g.w ? 1 : 0, q = y0 + 1 < g.h ? g.w : 0;
      t += (g.d[p] * (1 - fx) + g.d[p + r] * fx) * (1 - fy) + (g.d[p + q] * (1 - fx) + g.d[p + q + r] * fx) * fy;
    }
    o[j * W + i] = t / n / n;
  }
  return { W, H, d: o, k, ox: ox * k, oy: oy * k };
}
// 2値画像の収縮・膨張（横・縦の順に、長さ 2r+1 の窓）
function morph(m, W, H, rx, ry, grow) {
  const pass = (src, r, n1, n2, st1, st2) => { if (r <= 0) return src; const out = new Uint8Array(W * H);
    for (let b = 0; b < n2; b++) { let c = 0; const at = (a) => (a < 0 || a >= n1 ? 0 : src[a * st1 + b * st2]);
      for (let a = -r; a < r; a++) c += at(a);
      for (let a = 0; a < n1; a++) { c += at(a + r); out[a * st1 + b * st2] = grow ? (c > 0 ? 1 : 0) : c === 2 * r + 1 ? 1 : 0; c -= at(a - r); } }
    return out; };
  return pass(pass(m, rx, W, H, 1, W), ry, H, W, W, 1);
}
const open2 = (m, W, H, rx, ry) => morph(morph(m, W, H, rx, ry, false), W, H, rx, ry, true);
/** 壁（太い線）の画像。gray：壁の明るさ */
export function wallMask(R, gray) {
  const A = wallMask1(R, Math.min(185, gray + 45)); if (gray > 90) return A;
  const B = wallMask1(R, gray + 85); // 黒い壁：透かし文字などで少し薄くなった所も拾う
  for (const k of ['m', 'h', 'v', 'raw']) for (let i = 0; i < A[k].length; i++) if (B[k][i]) A[k][i] = 1;
  return A;
}
function wallMask1(R, th) {
  const { W, H, d } = R, m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i] < th ? 1 : 0;
  dropBackground(m, W, H);
  const raw = m.slice();
  const thick = open2(m, W, H, 8, 8); // 0.4マスより厚いものは壁ではない（影・塗りつぶし）
  const t2 = morph(thick, W, H, 2, 2, true);
  for (let i = 0; i < W * H; i++) if (t2[i]) m[i] = 0;
  const a = open2(m, W, H, 2, 2); // 細い線（窓・家具・バルコニーの手すり）を除く。5px＝約11cmより太いものを壁とみなす
  const h = open2(a, W, H, 5, 0), v = open2(a, W, H, 0, 5), o = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) o[i] = h[i] || v[i] ? 1 : 0;
  return { m: o, raw, h: open2(a, W, H, 5, 2), v: open2(a, W, H, 2, 5) };
}
/** 手で描き足した壁（画像の座標の2点。縦か横） */
function addWalls(R, M, walls) {
  for (const [a, b] of walls || []) {
    const hz = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]), k = R.k, c = Math.round((hz ? (a[1] + b[1]) : (a[0] + b[0])) / 2 * k), s = Math.round(Math.min(hz ? a[0] : a[1], hz ? b[0] : b[1]) * k), e = Math.round(Math.max(hz ? a[0] : a[1], hz ? b[0] : b[1]) * k);
    for (let t = Math.max(0, s - 3); t <= e + 3; t++) for (let u = c - 3; u <= c + 3; u++) { const i = hz ? t : u, j = hz ? u : t; if (i >= 0 && j >= 0 && i < R.W && j < R.H) { const p = j * R.W + i; M.m[p] = 1; M[hz ? 'h' : 'v'][p] = 1; } }
  }
}
/** 外周の壁の切れ目（窓・ドア）。ring：マス数の外周。返り値 [{ x, y（中心・マス）, w（幅 mm）, edge }] */
export function readOpenings(o, ring) {
  const { R, M } = o, { W, H } = R, out = [], n = ring.length;
  for (let e = 0; e < n; e++) {
    const p = ring[e], q = ring[(e + 1) % n], hz = p[1] === q[1], A = hz ? [p[0], q[0]] : [p[1], q[1]], a = Math.min(...A) * RS + (hz ? R.ox : R.oy), b = Math.max(...A) * RS + (hz ? R.ox : R.oy), c0 = (hz ? p[1] : p[0]) * RS + (hz ? R.oy : R.ox);
    // 寸法をそろえた外周は実際の壁と少しずれるので、いちばん長く壁が続く通りに寄せて読む
    let c = c0, bc = -1; for (let u = -14; u <= 14; u++) { let n1 = 0; for (let t = Math.ceil(a); t <= b; t++) for (const v of [-2, 0, 2]) { const i = Math.round(hz ? t : c0 + u + v), j = Math.round(hz ? c0 + u + v : t); if (i >= 0 && j >= 0 && i < W && j < H && M.m[j * W + i]) n1++; } if (n1 - Math.abs(u) * 0.5 > bc) { bc = n1 - Math.abs(u) * 0.5; c = c0 + u; } }
    // 壁を横切る方向に、壁の厚さぶん続けて暗ければ壁、細い線だけなら窓・開口
    const L0 = Math.ceil(a), L1 = Math.floor(b), on = [];
    for (let t = L0; t <= L1; t++) { let run = 0, best = 0; for (let u = -5; u <= 5; u++) { const i = Math.round(hz ? t : c + u), j = Math.round(hz ? c + u : t), k = i >= 0 && j >= 0 && i < W && j < H && (M.raw[j * W + i] || M.m[j * W + i]); run = k ? run + 1 : 0; if (run > best) best = run; } on.push(best >= 5 ? 1 : 0); }
    for (let i = 0, s = 0; i <= on.length; i++) if (i === on.length || on[i] !== on[s]) { if (on[s] && i - s <= 5 && s > 0 && i < on.length) for (let k = s; k < i; k++) on[k] = 0; s = i; } // 窓の中心の印などの細い線は壁とみなさない
    for (let i = 0, s = null; i <= on.length; i++) {
      const w = i < on.length && !on[i]; if (w && s == null) s = i;
      if (!w && s != null) { const len = i - s; if (len >= 0.2 * RS && len <= 3.6 * RS && s > 0 && i < on.length) { const m = (L0 + (s + i - 1) / 2 - (hz ? R.ox : R.oy)) / RS; out.push({ x: hz ? m : p[0], y: hz ? p[1] : m, w: Math.round((len / RS) * 91) * 10, edge: e }); } s = null; }
    }
  }
  return out;
}
/**
 * 外周の内側の太い線（間仕切り壁）を読み取る。o：readOutline の返り値、ring：マス数の外周、snap：1/4マスにそろえる。
 * 返り値：[[x0, y0, x1, y1]]（マス数。縦か横の線）。ドアの所は壁の切れ目なので、線が分かれる
 */
export function readPartitions(o, ring, snap = true) {
  if (!o?.R || !o?.M || !(ring?.length >= 3)) return [];
  const { R, M } = o, { W, H } = R, minRun = Math.round(0.35 * RS), maxT = Math.round(0.4 * RS);
  const band = (hz) => { // 横（hz）なら行ごと、縦なら列ごとに壁の画素の続きを拾い、隣どうしで重なるものを1本の壁にまとめる
    const A = hz ? M.h : M.v, n1 = hz ? W : H, n2 = hz ? H : W, at = (a, b) => A[hz ? b * W + a : a * W + b], out = [];
    let open = [];
    for (let b = 0; b < n2; b++) {
      const runs = []; for (let a = 0, s = -1; a <= n1; a++) { const on = a < n1 && at(a, b); if (on && s < 0) s = a; if (!on && s >= 0) { if (a - s >= minRun) runs.push([s, a]); s = -1; } }
      const next = [];
      for (const [s, e] of runs) {
        const g = open.find((x) => x.last === b - 1 && Math.min(e, x.e) - Math.max(s, x.s) >= 0.5 * Math.min(e - s, x.e - x.s));
        if (g) { open = open.filter((x) => x !== g); g.last = b; g.n++; g.sum += b; g.s = Math.min(g.s, s); g.e = Math.max(g.e, e); next.push(g); } else next.push({ s, e, last: b, n: 1, sum: b });
      }
      for (const x of open) if (x.last < b) out.push(x);
      open = next;
    }
    out.push(...open);
    return out.filter((x) => x.n >= 3 && x.n <= maxT).map((x) => { const c = (x.sum / x.n + 0.5 - (hz ? R.oy : R.ox)) / RS, a0 = (x.s - (hz ? R.ox : R.oy)) / RS, a1 = (x.e - (hz ? R.ox : R.oy)) / RS; return { hz, c, a0, a1 }; });
  };
  let L = [...band(true), ...band(false)];
  const q4 = (v) => (snap ? Math.round(v * 4) / 4 : Math.round(v * 100) / 100);
  for (const l of L) l.c = q4(l.c);
  // 外周の辺（縦・横）も、間仕切りの端を合わせる相手にする
  const E = ring.map((p, i) => { const q = ring[(i + 1) % ring.length], hz = Math.abs(p[1] - q[1]) < Math.abs(p[0] - q[0]); return { hz, c: hz ? (p[1] + q[1]) / 2 : (p[0] + q[0]) / 2, a0: Math.min(hz ? p[0] : p[1], hz ? q[0] : q[1]), a1: Math.max(hz ? p[0] : p[1], hz ? q[0] : q[1]), outer: true }; });
  // 外周の壁そのもの（内側0.35マス以内）は除く。長さの真ん中が建物の内側にあるものだけ
  L = L.filter((l) => { const m = (l.a0 + l.a1) / 2, pt = l.hz ? [m, l.c] : [l.c, m]; return pointInRing(pt[0], pt[1], ring) && ringDistance(ring, pt) > 0.35; });
  // 同じ通りで重なる・ほぼ続く線はつなぐ（0.15マス未満のすき間）
  L.sort((x, y) => (x.hz === y.hz ? x.c - y.c || x.a0 - y.a0 : x.hz ? -1 : 1));
  const J = []; for (const l of L) { const p = J[J.length - 1]; if (p && p.hz === l.hz && Math.abs(p.c - l.c) < 0.15 && l.a0 - p.a1 < 0.15) p.a1 = Math.max(p.a1, l.a1); else J.push({ ...l }); }
  // 端を、近くの直角の壁（間仕切り・外周）の中心まで延ばす・縮める（0.45マス以内）
  for (let pass = 0; pass < 2; pass++) for (const l of J) for (const k of ['a0', 'a1']) {
    let best = null; for (const m of [...J, ...E]) { if (m.hz === l.hz || l.c < m.a0 - 0.3 || l.c > m.a1 + 0.3) continue; const d = Math.abs(m.c - l[k]); if (d <= 0.45 && (!best || d < best.d)) best = { d, c: m.c }; }
    if (best) l[k] = best.c; else l[k] = q4(l[k]);
  }
  return J.filter((l) => l.a1 - l.a0 >= 0.4).slice(0, 100).map((l) => (l.hz ? [l.a0, l.c, l.a1, l.c] : [l.c, l.a0, l.c, l.a1]));
}
/** 枠の2辺以上に長くふれているかたまりは（バルコニーの線が枠にかかるだけなら残す）、間取り図の背景とみなして消す */
function dropBackground(m, W, H) {
  const seen = new Uint8Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || seen[s]) continue;
    const st = [s], all = []; let side = 0, touch = 0; seen[s] = 1;
    while (st.length) { const p = st.pop(), i = p % W, j = (p / W) | 0; all.push(p); if (!i || !j || i === W - 1 || j === H - 1) touch++; if (i < 2) side |= 1; if (i > W - 3) side |= 2; if (j < 2) side |= 4; if (j > H - 3) side |= 8;
      if (i + 1 < W && m[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; st.push(p + 1); } if (i && m[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; st.push(p - 1); }
      if (p + W < W * H && m[p + W] && !seen[p + W]) { seen[p + W] = 1; st.push(p + W); } if (p >= W && m[p - W] && !seen[p - W]) { seen[p - W] = 1; st.push(p - W); } }
    if (touch >= 0.25 * (W + H) && [1, 2, 4, 8].filter((b) => side & b).length >= 2) for (const p of all) m[p] = 0;
  }
}
/** 壁全体を囲む範囲 [x0, y0, x1, y1]（画像上）。長く続く外壁だけを見る */
function wallBox(M, W, H) {
  const row = new Float64Array(H), col = new Float64Array(W); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { if (M.h[j * W + i]) row[j]++; if (M.v[j * W + i]) col[i]++; }
  const f = (a, th) => { let s = -1, e = -1; for (let i = 0; i < a.length; i++) if (a[i] >= th) { if (s < 0) s = i; e = i; } return [s, e]; }, [y0, y1] = f(row, 1.5 * RS), [x0, x1] = f(col, 1 * RS);
  return x0 < 0 || y0 < 0 || x1 - x0 < 2 * RS || y1 - y0 < 2 * RS ? null : [x0, y0, x1, y1];
}
/** 外周を読み取る。透かし文字などで外壁の角が途切れ、一部しか読めないときは、外壁を延ばして角をつなぎ、もう一度読む。part：それでも一部しか読めていない */
export function readOutline(g, o) {
  const a = readOutline1(g, o), B = wallBox(a.M, a.R.W, a.R.H); if (!B) return a;
  const full = (B[2] - B[0]) * (B[3] - B[1]) / RS / RS, sz = (r) => (r.ring ? masuArea(r.ring) / 0.8281 : 0), low = (r) => sz(r) < 0.55 * full;
  if (!low(a)) return a;
  const k = a.R.k, t = 3, [x0, y0, x1, y1] = [B[0] + t, B[1] + t, B[2] - t, B[3] - t].map((v) => v / k), w = [[[x0, y0], [x1, y0]], [[x0, y1], [x1, y1]], [[x0, y0], [x0, y1]], [[x1, y0], [x1, y1]]], { W, H } = a.R;
  // 各辺のうち、壁が見えている範囲の端から角までだけを足す（出っ張り・へこみのある側を無理に四角くしない）
  const ends = (hz, c) => { let s = -1, e = -1; const n = hz ? W : H; for (let i = 0; i < n; i++) for (let u = -5; u <= 5; u++) { const j = Math.round(c * k) + u; if (j < 0 || j >= (hz ? H : W)) continue; if ((hz ? a.M.h : a.M.v)[hz ? j * W + i : i * W + j]) { if (s < 0) s = i; e = i; break; } } return [s / k, e / k]; };
  const [T, D, L, Rr] = [ends(true, y0), ends(true, y1), ends(false, x0), ends(false, x1)], cand = [
    [[[D[1], y1], [x1, y1]], [[x1, Rr[1]], [x1, y1]]], [[[x0, y1], [D[0], y1]], [[x0, L[1]], [x0, y1]]], [[[T[1], y0], [x1, y0]], [[x1, y0], [x1, Rr[0]]]], [[[x0, y0], [T[0], y0]], [[x0, y0], [x0, L[0]]]]];
  let best = a, used = o.walls || [];
  for (let n = 0; n < 4 && low(best); n++) { let top = null; for (const c of cand) { const r = readOutline1(g, { ...o, walls: [...used, ...c] }); if (sz(r) > sz(best) + 1 && (!top || sz(r) > sz(top.r))) top = { r, c }; } if (!top) break; best = top.r; used = [...used, ...top.c]; }
  return { ...best, part: low(best), joined: best !== a };
}
/** 外周を読み取る（1回分）。返り値は { ring:[[x,y]]（基準点からのマス数）, mask } 読めなければ null */
function readOutline1(g, o) {
  const R = resample(g, o.masu, o.ref[0], o.ref[1]), { W, H } = R, M = wallMask(R, o.gray); addWalls(R, M, o.walls);
  const f = M.m.slice(), G = Math.round(RS * (o.gap ?? 3));
  // 壁の切れ目（窓・開口）を、同じ通りの壁どうしでつなぐ
  for (let j = 0; j < H; j++) { let l = -1; for (let i = 0; i < W; i++) if (M.h[j * W + i]) { if (l >= 0 && i - l > 1 && i - l <= G) for (let k = l + 1; k < i; k++) f[j * W + k] = 1; l = i; } }
  for (let i = 0; i < W; i++) { let l = -1; for (let j = 0; j < H; j++) if (M.v[j * W + i]) { if (l >= 0 && j - l > 1 && j - l <= G) for (let k = l + 1; k < j; k++) f[k * W + i] = 1; l = j; } }
  // 窓やドアの細い線・透かし文字の下の壁：壁と壁の間に、暗い線がほぼ続いていればつなぐ
  // 枠は壁の厚さだけ離れた2本線で描かれる。1本だけの線（ポーチの段など）ではつながない
  const pair = (s1, e1, b, n2, st1, st2) => { for (let u = -9; u <= 9; u++) { if (Math.abs(u) < 3 || b + u < 1 || b + u >= n2 - 1) continue; let c = 0; for (let k = s1; k < e1; k++) { const p = k * st1 + (b + u) * st2; if (M.m[p] || M.raw[p] || M.raw[p - st2] || M.raw[p + st2]) c++; } if (c >= 0.85 * (e1 - s1)) return true; } return false; };
  const line = (n1, n2, st1, st2) => { const L = Math.round(RS * 14);
    for (let b = 1; b < n2 - 1; b++) { let l = -1, c = 0; for (let a1 = 0; a1 < n1; a1++) { const p = a1 * st1 + b * st2; if (M.m[p]) { const g0 = a1 - l - 1; if (l >= 0 && g0 > 0 && g0 <= L && c >= 0.9 * g0 && pair(l + 1, a1, b, n2, st1, st2)) for (let k = l + 1; k < a1; k++) f[k * st1 + b * st2] = 1; l = a1; c = 0; } else if (M.raw[p] || M.raw[p - st2] || M.raw[p + st2]) c++; } } };
  line(W, H, 1, W); line(H, W, W, 1);
  // 外側から塗りつぶし、残りを建物とみなす
  const out = new Uint8Array(W * H), q = [];
  const push = (i, j) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const p = j * W + i; if (!out[p] && !f[p]) { out[p] = 1; q.push(p); } };
  for (let i = 0; i < W; i++) { push(i, 0); push(i, H - 1); } for (let j = 0; j < H; j++) { push(0, j); push(W - 1, j); }
  while (q.length) { const p = q.pop(), i = p % W, j = (p / W) | 0; push(i + 1, j); push(i - 1, j); push(i, j + 1); push(i, j - 1); }
  let b = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) b[i] = out[i] ? 0 : 1;
  b = open2(b, W, H, 9, 9); // 外へ出た袖壁などを除く
  const er = 3; b = morph(b, W, H, er, er, false); // 壁の中心線まで縮める
  // いちばん大きいかたまり
  const lab = new Int32Array(W * H); let n = 0, best = 0, bn = 0;
  for (let s = 0; s < W * H; s++) if (b[s] && !lab[s]) { n++; let c = 0; const st = [s]; lab[s] = n; while (st.length) { const p = st.pop(); c++; const i = p % W; for (const t of [i + 1 < W ? p + 1 : -1, i ? p - 1 : -1, p + W < W * H ? p + W : -1, p - W]) if (t >= 0 && b[t] && !lab[t]) { lab[t] = n; st.push(t); } } if (c > bn) { bn = c; best = n; } }
  if (bn < RS * RS * 4) return { ring: null, R, M };
  const pts = traceMask(W, H, (p) => lab[p] === best);
  return { ring: rectify(pts, RS).map(([a, e]) => [(a - R.ox) / RS, (e - R.oy) / RS]), R, M };
}
/** 2値の形の輪郭を、格子の角の上をたどって点の列にする */
function traceMask(W, H, inside) {
  const on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && inside(j * W + i);
  let s0 = null; for (let p = 0; p < W * H && !s0; p++) if (inside(p)) s0 = [p % W, (p / W) | 0];
  if (!s0) return [];
  let [x, y] = s0, dx = 1, dy = 0; const pts = [];
  for (let k = 0; k < 4 * W * H; k++) {
    pts.push([x, y]); x += dx; y += dy; if (x === s0[0] && y === s0[1]) break;
    const c = (a, e) => on(x + (a > 0 ? 0 : -1), y + (e > 0 ? 0 : -1)), rt = [-dy, dx], fr = c(dx + rt[0], dy + rt[1]), fl = c(dx - rt[0], dy - rt[1]); // 右手を建物に付けて進む
    if (fl) [dx, dy] = [dy, -dx]; else if (!fr) [dx, dy] = rt;
  }
  return pts;
}
/** 外周に四角を足す・引く。ring・ops の座標はマス数。ops：[{ add, a:[x,y], b:[x,y] }] */
export function editRing(ring, ops) {
  if (!ops.length) return ring;
  const C = 0.05, all = [...(ring || []), ...ops.flatMap((o) => [o.a, o.b])], x0 = Math.min(...all.map((p) => p[0])) - 1, y0 = Math.min(...all.map((p) => p[1])) - 1;
  const W = Math.ceil((Math.max(...all.map((p) => p[0])) + 1 - x0) / C), H = Math.ceil((Math.max(...all.map((p) => p[1])) + 1 - y0) / C); if (W * H > 4e6) return ring;
  const m = new Uint8Array(W * H);
  if (ring) for (let j = 0; j < H; j++) { const y = y0 + (j + 0.5) * C, xs = []; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])); }); xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - x0) / C - 0.5)); i < W && x0 + (i + 0.5) * C < xs[k + 1]; i++) m[j * W + i] = 1; }
  for (const o of ops) { const i0 = Math.round((Math.min(o.a[0], o.b[0]) - x0) / C), i1 = Math.round((Math.max(o.a[0], o.b[0]) - x0) / C), j0 = Math.round((Math.min(o.a[1], o.b[1]) - y0) / C), j1 = Math.round((Math.max(o.a[1], o.b[1]) - y0) / C); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) m[j * W + i] = o.add ? 1 : 0; }
  // いちばん大きいかたまりだけ残す
  const lab = new Int32Array(W * H); let n = 0, best = 0, bn = 0;
  for (let s = 0; s < W * H; s++) if (m[s] && !lab[s]) { n++; let c = 0; const st = [s]; lab[s] = n; while (st.length) { const p = st.pop(), i = p % W; c++; for (const t of [i + 1 < W ? p + 1 : -1, i ? p - 1 : -1, p + W < W * H ? p + W : -1, p - W]) if (t >= 0 && m[t] && !lab[t]) { lab[t] = n; st.push(t); } } if (c > bn) { bn = c; best = n; } }
  if (!bn) return null;
  return rectify(traceMask(W, H, (p) => lab[p] === best), 1).map(([i, j]) => [Math.round((x0 + i * C) * 1000) / 1000, Math.round((y0 + j * C) * 1000) / 1000]);
}
/** 階段状の輪郭を、短い段（0.3マス未満）をならして直角の多角形にする */
function rectify(pts, u) {
  let seg = []; // { hz, c（その辺の通り）, a, b }
  const n = pts.length;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n], hz = p[1] === q[1], c = hz ? p[1] : p[0], l = seg[seg.length - 1], L = 1; if (l && l.hz === hz && l.c === c) l.len += L; else seg.push({ hz, c, len: L, d: hz ? q[0] - p[0] : q[1] - p[1] }); }
  if (seg.length > 1 && seg[0].hz === seg[seg.length - 1].hz && seg[0].c === seg[seg.length - 1].c) { seg[0].len += seg.pop().len; }
  for (let it = 0; it < 400 && seg.length > 4; it++) {
    let k = 0; for (let i = 1; i < seg.length; i++) if (seg[i].len < seg[k].len) k = i;
    if (seg[k].len >= 0.3 * u) break;
    const m = seg.length, a = seg[(k - 1 + m) % m], b = seg[(k + 1) % m]; // 短い辺をなくし、前後の平行な辺を1つにする
    const w = a.len >= b.len ? a.c : b.c, len = a.d === b.d ? a.len + b.len : Math.abs(a.len - b.len), d = a.d === b.d ? a.d : a.len >= b.len ? a.d : b.d, ns = { hz: a.hz, c: w, len, d };
    seg = seg.filter((_, i) => i !== k && i !== (k - 1 + m) % m && i !== (k + 1) % m); seg.splice(k === 0 ? seg.length : Math.max(0, k - 1), 0, ns); // 位置は前の辺のところ
  }
  return seg.map((s, i) => { const p = seg[(i - 1 + seg.length) % seg.length]; return s.hz ? [p.c, s.c] : [s.c, p.c]; });
}
/** マス数を 1/4 マスにそろえる */
export const snapMasu = (ring, st = 0.25) => { const r = ring.map((p) => p.map((v) => Math.round(v / st) * st)); return r.filter((p, i) => { const a = r[(i - 1 + r.length) % r.length], b = r[(i + 1) % r.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]) || (a[0] === p[0] && a[1] === p[1])); }); };
/** 外周の角が1/4マスにいちばんよく乗る縮尺の倍率（座標をこの値で割る）。area：チラシの床面積㎡（あれば、そろえた面積が合うものを優先） */
export function fitScale(ring, area = null) {
  const rg = area ? 0.09 : 0.025, xs = [...new Set(ring.map((p) => p[0]))], ys = [...new Set(ring.map((p) => p[1]))], off = (k) => [...xs, ...ys].reduce((t, v) => t + Math.abs(v / k * 4 - Math.round(v / k * 4)), 0) / (xs.length + ys.length); let best = null;
  if (!area && off(1) < 0.13) return 1; // もう合っていれば動かさない
  for (let i = -Math.round(rg * 1000); i <= Math.round(rg * 1000); i++) {
    const k = 1 + i / 1000, e = off(k) + Math.abs(i) / 1000 * (area ? 1 : 4);
    const ok = area ? Math.abs(masuArea(snapMasu(ring.map((p) => p.map((v) => v / k)))) / area - 1) < 0.006 : true;
    if (ok && (!best || e < best.e)) best = { k, e };
  }
  return best ? best.k : area ? Math.sqrt(masuArea(ring) / area) : 1;
}
export const masuArea = (r) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 * 0.8281;

/**
 * 敷地の形を、入力した辺の長さ・面積に合わせる。
 * xy0：敷地の角（平面座標 m、ひと回りの順）。lens：各辺の長さ（i 番目は 角i→角i+1 の辺。合わせない辺は null）。area：面積（㎡。合わせないときは null）。
 * 入力した数字を満たす形のうち、元の角の位置からの動きがいちばん小さい形を求める（位置・向きはなるべくそのまま）。
 * 返り値：{ xy, lens（できた形の各辺の長さ）, area（できた形の面積） }。数字どうしが合わないときは、いちばん近い形になる
 */
export function fitSite(xy0, lens = [], area = null) {
  const n = xy0.length, x0 = xy0.flat(), W = 300;
  const sArea = (x) => { let a = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += x[2 * i] * x[2 * j + 1] - x[2 * j] * x[2 * i + 1]; } return a / 2; };
  const sg = sArea(x0) >= 0 ? 1 : -1, len = (x, i) => { const j = (i + 1) % n; return Math.hypot(x[2 * j] - x[2 * i], x[2 * j + 1] - x[2 * i + 1]); };
  const res = (x) => { const r = []; for (let i = 0; i < n; i++) if (lens[i] > 0) r.push(W * (len(x, i) - lens[i])); if (area > 0) r.push((W * (sg * sArea(x) - area)) / Math.sqrt(area)); for (let j = 0; j < 2 * n; j++) r.push(x[j] - x0[j]); return r; };
  const cost = (r) => r.reduce((t, v) => t + v * v, 0), N = 2 * n;
  /** 連立一次方程式 A d = b（部分ピボット付きの掃き出し法） */
  const solve = (A, b) => {
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < N; c++) {
      let p = c; for (let r = c + 1; r < N; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-14) return null; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < N; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= N; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((row, i) => row[N] / row[i]);
  };
  let x = x0.slice(), r = res(x), c = cost(r), lam = 1e-3;
  for (let it = 0; it < 300; it++) {
    const m = r.length, J = Array.from({ length: m }, () => new Array(N).fill(0)), h = 1e-6;
    for (let j = 0; j < N; j++) { const xp = x.slice(); xp[j] += h; const rp = res(xp); for (let i = 0; i < m; i++) J[i][j] = (rp[i] - r[i]) / h; }
    const A = Array.from({ length: N }, () => new Array(N).fill(0)), g = new Array(N).fill(0);
    for (let i = 0; i < m; i++) for (let a = 0; a < N; a++) { const v = J[i][a]; if (!v) continue; g[a] -= v * r[i]; for (let b = a; b < N; b++) A[a][b] += v * J[i][b]; }
    for (let a = 0; a < N; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
    let step = 0, okStep = false;
    for (let k = 0; k < 12 && !okStep; k++) {
      const d = solve(A.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lam) : v))), g); if (!d) { lam *= 10; continue; }
      const xn = x.map((v, j) => v + d[j]), rn = res(xn), cn = cost(rn);
      if (cn < c) { step = Math.hypot(...d); x = xn; r = rn; c = cn; lam = Math.max(1e-9, lam / 3); okStep = true; } else lam *= 4;
    }
    if (!okStep || step < 1e-10) break;
  }
  return { xy: Array.from({ length: n }, (_, i) => [x[2 * i], x[2 * i + 1]]), lens: Array.from({ length: n }, (_, i) => len(x, i)), area: Math.abs(sArea(x)) };
}

/** 屋根のデータを部分ごとの形に戻す。返り値 [{ xy, h（地盤からの高さ m）, pl：勾配のある面 [{a,bx,by}] または null }] */
export function decodeRoof(o, rec, toXY) {
  return rec[1].map(([top, z, d]) => {
    const xy = []; let x = 0, y = 0;
    for (let i = 0; i + 1 < d.length; i += 2) { x += d[i]; y += d[i + 1]; xy.push(toXY(o[0] + x / 1e6, o[1] + y / 1e6)); }
    const h = top / 100; if (!z) return { xy, h, pl: null };
    const bx = z[1] / 1000, by = z[2] / 1000; return { xy, h, pl: [{ a: z[0] / 100 - bx * xy[0][0] - by * xy[0][1], bx, by }] };
  }).filter((p) => p.xy.length >= 3 && p.h > 0.3);
}

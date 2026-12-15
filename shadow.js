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

/** 点(x,y,z0)から太陽の方向を遮っている建物を返す（遮るものがなければ null）。太陽が出ていなければ undefined */
export function sunBlocker(x, y, z0, sun, buildings, excludeId) {
  if (!sun || sun.altitude <= 0) return undefined;
  const t = Math.tan(sun.altitude * RAD);
  const dx = -Math.sin(sun.azimuth * RAD), dy = -Math.cos(sun.azimuth * RAD);
  for (const b of buildings) {
    if (b.id === excludeId || b.deleted || b.top <= z0) continue;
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
  if (kind === 'parapet') { // パラペット：壁の前の出幅×幅の範囲を囲む、前と左右の立ち上がりの壁（z が屋上の高さ、rail が高さ）
    const t = Math.min(0.15, d / 2);
    return rail > 0 ? [{ xy: box(s0, s1, d - t, d), z0: z, z1: z + rail }, { xy: box(s0, s0 + t, 0, d - t), z0: z, z1: z + rail }, { xy: box(s1 - t, s1, 0, d - t), z0: z, z1: z + rail }] : [];
  }
  const out = [{ xy: box(s0, s1, 0, d), z0: z - 0.15, z1: z }];
  // 袖壁（バルコニーの左右の一面を高い壁にする）：外から見て左は s0 側（外周が時計回りなら s1 側）
  const th = Math.min(0.1, d / 2), tw = Math.min(0.15, d / 2);
  const leftIsS0 = sign > 0;
  const wl = wing?.h > 0 && (wing.side === 'both' || wing.side === (leftIsS0 ? 'l' : 'r'));
  const wr = wing?.h > 0 && (wing.side === 'both' || wing.side === (leftIsS0 ? 'r' : 'l'));
  if (rail > 0) out.push({ xy: box(s0, s1, d - th, d), z0: z, z1: z + rail }); // 前の手すり
  if (wl) out.push({ xy: box(s0, s0 + tw, 0, d), z0: z, z1: z + wing.h }); // s0 側の袖壁
  else if (rail > 0) out.push({ xy: box(s0, s0 + th, 0, d - th), z0: z, z1: z + rail }); // 左右の手すり
  if (wr) out.push({ xy: box(s1 - tw, s1, 0, d), z0: z, z1: z + wing.h }); // s1 側の袖壁
  else if (rail > 0) out.push({ xy: box(s1 - th, s1, 0, d - th), z0: z, z1: z + rail });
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
//   floors:[{ ring:[[x,y],…]（mm。x は図面の右、y は図面の下へ。階段の位置で各階をそろえた座標）, area（チラシの床面積㎡） }],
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
    name: str(d.name, 30) || '間取り図の建物', up: num(d.up) ? ((d.up % 360) + 360) % 360 : 0,
    floors: d.floors.map((f) => ({ ring: f.ring.map((p) => [...p]), area: num(f.area) ? f.area : null })),
    windows: arr(d.windows).filter((w) => okF(w?.f) && isPt([w.x, w.y]) && num(w.w) && w.w >= 200 && w.w <= 10000).map((w) => ({ f: w.f, x: w.x, y: w.y, w: w.w, t: ['haki', 'koshi', 'tate', 'door'].includes(w.t) ? w.t : 'koshi', name: str(w.name, 20) || '窓' })),
    garages: arr(d.garages).filter((g) => isRing(g?.ring)).map((g) => ({ ring: g.ring.map((p) => [...p]), open: Number.isInteger(g.open) && g.open >= -1 && g.open < g.ring.length ? g.open : null })),
    balconies: arr(d.balconies).filter((b) => okF(b?.f) && isPt([b.x, b.y]) && b.w >= 300 && b.w <= 50000 && b.d >= 100 && b.d <= 5000).map((b) => ({ f: b.f, x: b.x, y: b.y, w: b.w, d: b.d })),
  };
}

/** 図面の点（mm）を平面座標（m。x＝東、y＝北）にする関数。1階の外形の中心を (cx, cy) に、図面の上を方位 up に合わせる */
export function planToXY(plan, up, cx, cy) {
  const r = plan.floors[0].ring, xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  const ox = (Math.min(...xs) + Math.max(...xs)) / 2, oy = (Math.min(...ys) + Math.max(...ys)) / 2, a = (up * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([x, y]) => { const u = (x - ox) / 1000, v = (oy - y) / 1000; return [cx + u * c + v * s, cy - u * s + v * c]; };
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

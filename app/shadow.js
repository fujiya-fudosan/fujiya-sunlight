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

/** 影の多角形群（外周をs0とs1だけずらした2つ ＋ 各辺が掃く四角形）。描画用 */
export function shadowPolygons(ringXY, ext) {
  const { s0, s1, dx, dy } = ext;
  const a = ringXY.map(([x, y]) => [x + dx * s0, y + dy * s0]);
  const b = ringXY.map(([x, y]) => [x + dx * s1, y + dy * s1]);
  const polys = [a, b];
  for (let i = 0; i < ringXY.length; i++) {
    const j = (i + 1) % ringXY.length;
    polys.push([a[i], a[j], b[j], b[i]]);
  }
  return polys;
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
  const t = Math.tan(sun.altitude * RAD);
  const dx = -Math.sin(sun.azimuth * RAD), dy = -Math.cos(sun.azimuth * RAD);
  for (const b of buildings) {
    if (b.id === excludeId || b.deleted || b.top <= z0) continue;
    const s1 = Math.min((b.top - z0) / t, 5000);
    // 太陽方向への線分の外接矩形で粗く除外
    const ex = x - dx * s1, ey = y - dy * s1;
    if (Math.max(x, ex) < b.bbox[0] || Math.min(x, ex) > b.bbox[2] || Math.max(y, ey) < b.bbox[1] || Math.min(y, ey) > b.bbox[3]) continue;
    const ext = { s0: Math.max(0, b.base - z0) / t, s1, dx, dy };
    if (pointInShadow(x, y, b.xy, ext)) return false;
  }
  return true;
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

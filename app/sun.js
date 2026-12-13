// 太陽位置の計算（NOAA の太陽位置計算式。精度は高度・方位とも概ね0.01°程度）
// 時刻はすべて Date（内部はUTC）。表示は日本標準時（JST = UTC+9）。
const RAD = Math.PI / 180;
export const JST_OFFSET_MS = 9 * 3600 * 1000;

/** 太陽位置。altitude は大気差補正込みの見かけの高度（°）、azimuth は真北から時計回り（°） */
export function sunPosition(date, lat, lng) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
  const om = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(om * RAD); // 視黄経
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(om * RAD);
  const dec = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((eps * RAD) / 2) ** 2;
  const eot = (4 / RAD) * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD)); // 均時差（分）
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
  let tst = (utcMin + eot + 4 * lng) % 1440;
  if (tst < 0) tst += 1440;
  const ha = tst / 4 - 180; // 時角
  const cosZ = Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha * RAD);
  const altGeom = 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / RAD;
  let refr = 0;
  const a = altGeom, ta = Math.tan(a * RAD);
  if (a > 85) refr = 0;
  else if (a > 5) refr = (58.1 / ta - 0.07 / ta ** 3 + 0.000086 / ta ** 5) / 3600;
  else if (a > -0.575) refr = (1735 + a * (-518.2 + a * (103.4 + a * (-12.79 + a * 0.711)))) / 3600;
  else refr = -20.774 / ta / 3600;
  const az = Math.atan2(Math.sin(ha * RAD), Math.cos(ha * RAD) * Math.sin(lat * RAD) - Math.tan(dec) * Math.cos(lat * RAD)) / RAD + 180;
  return { altitude: altGeom + refr, altGeom, azimuth: ((az % 360) + 360) % 360, lambda: ((lambda % 360) + 360) % 360, eot, declination: dec / RAD };
}

/** JSTの日付文字列 "YYYY-MM-DD" と分（0〜1440）から Date を作る */
export function jstDate(ymd, minutes) {
  const [Y, Mo, D] = ymd.split('-').map(Number);
  return new Date(Date.UTC(Y, Mo - 1, D, 0, 0) - JST_OFFSET_MS + minutes * 60000);
}

/** Date → JST の { ymd, minutes } */
export function toJst(date) {
  const d = new Date(date.getTime() + JST_OFFSET_MS);
  const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return { ymd, minutes: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 };
}

export const fmtTime = (min) => {
  const m = Math.round(min);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

/** 日の出・日の入り・南中（JSTの分）。日の出入りは太陽の上端が地平線に接する時刻（幾何高度 -0.833°） */
export function sunTimes(ymd, lat, lng) {
  const h = (m) => sunPosition(jstDate(ymd, m), lat, lng).altGeom + 0.833;
  const find = (a, b) => { // a,b の間で符号が変わる点を二分法で求める
    let fa = h(a);
    for (let i = 0; i < 30; i++) { const m = (a + b) / 2, fm = h(m); if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m; }
    return (a + b) / 2;
  };
  let rise = null, set = null, noon = 0, best = -99;
  for (let m = 0; m < 1440; m += 10) {
    const v0 = h(m), v1 = h(m + 10);
    if (v0 <= 0 && v1 > 0 && rise == null) rise = find(m, m + 10);
    if (v0 > 0 && v1 <= 0) set = find(m, m + 10);
    if (v0 > best) { best = v0; noon = m; }
  }
  // 南中は高度最大の時刻を細かく探す
  let lo = noon - 10, hi = noon + 10;
  for (let i = 0; i < 40; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (h(m1) < h(m2)) lo = m1; else hi = m2; }
  noon = (lo + hi) / 2;
  return { sunrise: rise, sunset: set, transit: noon, transitAltitude: sunPosition(jstDate(ymd, noon), lat, lng).altitude };
}

/** 指定年の春分・夏至・秋分・冬至（JSTの日付と時刻）。太陽の視黄経が 0/90/180/270° になる瞬間 */
export function seasonalPoints(year) {
  const targets = { spring: [0, 2, 20], summer: [90, 5, 21], autumn: [180, 8, 23], winter: [270, 11, 22] };
  const out = {};
  for (const [k, [deg, mon, day]] of Object.entries(targets)) {
    const diff = (t) => { let d = sunPosition(new Date(t), 0, 0).lambda - deg; d = ((d + 540) % 360) - 180; return d; };
    let a = Date.UTC(year, mon, day) - 4 * 86400000, b = Date.UTC(year, mon, day) + 4 * 86400000;
    for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (diff(m) < 0) a = m; else b = m; }
    const j = toJst(new Date((a + b) / 2));
    out[k] = { ymd: j.ymd, minutes: j.minutes };
  }
  return out;
}

/**
 * 3D表示の直射日光の強さ（天頂の太陽を1とした割合）と光の色。
 * 太陽が低いほど光が大気を長く通るため弱く、赤っぽくなる。
 * 大気の厚さ（エアマス）は Kasten・Young の式、透過の割合は Meinel の近似式（0.7^(AM^0.678)）による。
 * 見た目の明るさだけに使い、日影・日照時間の計算には使わない。
 */
export function sunLight(altitude) {
  if (!(altitude > 0)) return { strength: 0, warm: 1 };
  const am = 1 / (Math.sin(altitude * Math.PI / 180) + 0.50572 * (altitude + 6.07995) ** -1.6364);
  const strength = Math.min(1, 0.7 ** (am ** 0.678) / 0.7);
  const warm = Math.max(0, Math.min(1, (15 - altitude) / 15)); // 高度15°より低いと夕日の色に寄せる（0〜1）
  return { strength, warm };
}

/**
 * ガラスの入射角特性（正面から当たるときを1とした、ガラスを通る日射熱の割合）。c は入射角の余弦（0〜1）。
 * ガラスの日射熱取得率 η は正面から当たるときの値で、斜めから当たると反射が増えて入る熱が減る（60°で約0.89、80°で約0.47）。
 * 標準ガラス（透明単板）の入射角特性の近似式（HASP などの熱負荷計算で使われる式）。Low-E複層は斜めでの落ち方がやや大きいが、同じ式で近似する。
 */
export const glassAngle = (c) => Math.max(0, Math.min(1, c * (3.4167 + c * (-4.3890 + c * (2.4948 - 0.5224 * c)))));
/** 散乱日射・地面の照り返しに掛ける値：上の式を全方向から一様に当たる光で平均した値（2∫g(cosθ)cosθ sinθ dθ） */
export const GLASS_DIFFUSE = 0.907;

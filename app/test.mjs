const A3 = await import('./a3report.js');
// 計算の自動検証（依頼書「17．動作確認」と国立天文台の暦要項との照合）
// 実行: node app/test.mjs
import { sunPosition, sunTimes, seasonalPoints, jstDate, fmtTime, sunLight } from './sun.js';
import { makeProjector, facingWall, walkWall, seenFromInside, sunPatch, clearRate, SUNSHINE_W, ringDistance, shadowExtent, isSunlit, shadowPolygons, pointInRing, pointInShadow, placeWindow, windowSunlit, rectRing, attachPieces, azDiff, sunBlocker, minRect, heightLimit, slopeParts, buildingShadow, splitByConvex, ringArea, northWalls, slopePlanes, slopeLayers, roofFacets, capLevel, roofZ, planeZ, roofPlanes, gableAsym, annexRect, shedFromWalls, depthFromWalls, shedPieces } from './shadow.js';
import { parseCityGml } from '../converter/parse.mjs';

let ok = 0, ng = 0;
const check = (name, cond, detail) => { if (cond) { ok++; console.log(`OK  ${name}  ${detail ?? ''}`); } else { ng++; console.log(`NG  ${name}  ${detail ?? ''}`); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 1) 建物高さ9m・太陽高度30°：水平面の影は約15.59m、測定高さ4.5mでは約7.79m
const sun30 = { altitude: 30, azimuth: 180 };
const e1 = shadowExtent(0, 9, 0, sun30), e2 = shadowExtent(0, 9, 4.5, sun30);
check('影の長さ 9m/30°', near(e1.s1, 15.59, 0.005), e1.s1.toFixed(2) + 'm');
check('影の長さ 測定高さ4.5m', near(e2.s1, 7.79, 0.005), e2.s1.toFixed(2) + 'm');

// 2) 朝は西側、夕方は東側に影が伸びる（東京・冬至）
const T = { lat: 35.756493, lng: 139.708878 };
const am = sunPosition(jstDate('2026-12-22', 9 * 60), T.lat, T.lng), pm = sunPosition(jstDate('2026-12-22', 15 * 60), T.lat, T.lng);
const eAm = shadowExtent(0, 9, 0, am), ePm = shadowExtent(0, 9, 0, pm);
check('朝9時は影が西向き', eAm.dx < 0, `影の東西成分 ${eAm.dx.toFixed(2)}`);
check('夕方15時は影が東向き', ePm.dx > 0, `影の東西成分 ${ePm.dx.toFixed(2)}`);

// 3) 東京の冬至正午付近の太陽高度は約31°
const st = sunTimes('2026-12-22', T.lat, T.lng);
check('冬至の南中高度 約31°', near(st.transitAltitude, 31, 0.5), `${st.transitAltitude.toFixed(2)}°（南中 ${fmtTime(st.transit)}）`);

// 4) 夏至と冬至で影の長さが変化（正午）
const sS = sunPosition(jstDate('2026-06-21', 720), T.lat, T.lng), sW = sunPosition(jstDate('2026-12-22', 720), T.lat, T.lng);
const lS = shadowExtent(0, 9, 0, sS).s1, lW = shadowExtent(0, 9, 0, sW).s1;
check('夏至の影は冬至より短い', lS < lW / 3, `夏至 ${lS.toFixed(2)}m / 冬至 ${lW.toFixed(2)}m`);

// 5) 地盤に高低差がある場合：測定面より3m高い地盤に建つ高さ9mの建物
const eHigh = shadowExtent(3, 12, 0, sun30);
check('高台の建物の影は離れた位置から始まり長くなる', near(eHigh.s0, 5.196, 0.01) && near(eHigh.s1, 20.78, 0.01), `${eHigh.s0.toFixed(2)}〜${eHigh.s1.toFixed(2)}m`);
const eLow = shadowExtent(-3, 6, 0, sun30);
check('低い地盤の建物の影は短くなる', near(eLow.s1, 10.39, 0.01), `${eLow.s1.toFixed(2)}m`);

// 6) 建物高さを変えると影が変わる／南側の建物による1階・2階の違い
const P = makeProjector(T.lat, T.lng);
const box = (cx, cy, w, d) => [[cx - w / 2, cy - d / 2], [cx + w / 2, cy - d / 2], [cx + w / 2, cy + d / 2], [cx - w / 2, cy + d / 2]];
const south = (h) => ({ id: 'S', xy: box(0, -8, 10, 8), base: 0, top: h, bbox: [-5, -12, 5, -4] }); // 対象地点の4m南に奥行8mの建物
const noonW = sunPosition(jstDate('2026-12-22', 11 * 60 + 42), T.lat, T.lng);
check('南側3階建て(9m)：1階窓(1.5m)は日影', !isSunlit(0, 0, 1.5, noonW, [south(9)]));
check('南側3階建て(9m)：3階窓(7.5m)は日照', isSunlit(0, 0, 7.5, noonW, [south(9)]));
check('建物高さを変えると影の長さが変わる', shadowExtent(0, 12, 0, noonW).s1 > shadowExtent(0, 9, 0, noonW).s1, `9m→${shadowExtent(0, 9, 0, noonW).s1.toFixed(1)}m、12m→${shadowExtent(0, 12, 0, noonW).s1.toFixed(1)}m`);
const lit1 = isSunlit(0, 0, 1.5, noonW, [south(3)]);
check('南側を平屋(3m)に変更すると1階窓に日が当たる', lit1);

// 7) 日没後に直射日光が当たる表示にならない
const night = sunPosition(jstDate('2026-12-22', 18 * 60), T.lat, T.lng);
check('日没後は日照にならない', !isSunlit(0, 0, 0, night, []), `高度 ${night.altitude.toFixed(1)}°`);

// 8) 国立天文台 暦要項との照合（二十四節気・東京の日出入）
const sp26 = seasonalPoints(2026), sp27 = seasonalPoints(2027);
const naoj = { 2026: ['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-22'], 2027: ['2027-03-21', '2027-06-21', '2027-09-23', '2027-12-22'] };
check('2026年の春分・夏至・秋分・冬至', [sp26.spring, sp26.summer, sp26.autumn, sp26.winter].map((x) => x.ymd).join() === naoj[2026].join(), `冬至 ${sp26.winter.ymd} ${fmtTime(sp26.winter.minutes)}（天文台 5時50分）`);
check('2027年の春分・夏至・秋分・冬至', [sp27.spring, sp27.summer, sp27.autumn, sp27.winter].map((x) => x.ymd).join() === naoj[2027].join(), `冬至 ${sp27.winter.ymd} ${fmtTime(sp27.winter.minutes)}（天文台 11時42分）`);
const tokyo = sunTimes('2026-01-01', 35.6581, 139.7414); // 暦要項の「東京」の地点
check('東京 2026-01-01 日の出 6:51・日の入り 16:38', fmtTime(tokyo.sunrise) === '6:51' && fmtTime(tokyo.sunset) === '16:38', `${fmtTime(tokyo.sunrise)} / ${fmtTime(tokyo.sunset)}`);
const tokyo2 = sunTimes('2026-06-20', 35.6581, 139.7414);
check('東京 2026-06-20 日の出 4:25・日の入り 19:00', fmtTime(tokyo2.sunrise) === '4:25' && fmtTime(tokyo2.sunset) === '19:00', `${fmtTime(tokyo2.sunrise)} / ${fmtTime(tokyo2.sunset)}`);

// 9) 描画用の影の多角形が、点判定（太陽方向の線分と外周の交差）と一致する（凸形・L字・コの字）
{
  const shapes = {
    長方形: [[0, 0], [10, 0], [10, 6], [0, 6]],
    L字: [[0, 0], [12, 0], [12, 4], [4, 4], [4, 10], [0, 10]],
    コの字: [[0, 0], [12, 0], [12, 10], [8, 10], [8, 3], [4, 3], [4, 10], [0, 10]],
  };
  const inPolys = (x, y, polys) => polys.some((p) => pointInRing(x, y, p));
  let miss = 0, total = 0;
  for (const [name, ring] of Object.entries(shapes)) for (const az of [100, 150, 180, 220, 260]) for (const s0 of [0, 3]) {
    const ext = { s0, s1: s0 + 14, dx: -Math.sin(az * Math.PI / 180), dy: -Math.cos(az * Math.PI / 180) };
    const polys = shadowPolygons(ring, ext);
    for (let i = 0; i < 400; i++) {
      const x = -25 + Math.random() * 60, y = -25 + Math.random() * 60;
      total++; if (inPolys(x, y, polys) !== pointInShadow(x, y, ring, ext)) miss++;
    }
  }
  check('描画用の影の形と点判定の一致（凸形・L字・コの字）', miss <= total * 0.002, `${total}点中 不一致 ${miss}点`);
}

// 10) 窓：壁の向き・建物自身による遮蔽
{
  const house = { id: 'H', xy: rectRing(0, 0, 10, 8, 0), base: 0, top: 6, bbox: [-5, -4, 5, 4] }; // 間口10m×奥行8m・高さ6m
  const wS = placeWindow(house.xy, 180, 0.5), wN = placeWindow(house.xy, 0, 0.5), wE = placeWindow(house.xy, 90, 0.5);
  check('南向きの窓は南の壁に付く', azDiff(wS.normalAz, 180) < 1 && Math.abs(wS.y + 4.3) < 0.01, `壁の向き ${wS.normalAz.toFixed(0)}°`);
  const noon = sunPosition(jstDate('2026-12-22', 11 * 60 + 40), T.lat, T.lng), am8 = sunPosition(jstDate('2026-12-22', 8 * 60), T.lat, T.lng), pm15 = sunPosition(jstDate('2026-12-22', 15 * 60), T.lat, T.lng);
  check('冬至の正午：南の窓は日照、北の窓は太陽が裏側', windowSunlit({ ...wS, z: 1.5 }, noon, [house]) && !windowSunlit({ ...wN, z: 1.5 }, noon, [house]));
  check('冬至の朝8時：東の窓は日照', windowSunlit({ ...wE, z: 1.5 }, am8, [house]), `方位 ${am8.azimuth.toFixed(0)}°`);
  check('冬至の15時：東の窓は太陽が裏側', !windowSunlit({ ...wE, z: 1.5 }, pm15, [house]));
  // L字の建物：入隅の東向きの窓は、建物自身の南に張り出した部分に遮られる時間がある
  // 南東側に張り出した部分（x 6〜14, y 0〜6）がある。入隅の東向きの壁は x=6, y 6〜12（辺の番号3）
  const L = { id: 'L', xy: [[0, 0], [14, 0], [14, 6], [6, 6], [6, 12], [0, 12]], base: 0, top: 7, bbox: [0, 0, 14, 12] };
  { // 外から見て左端0〜右端100：南の壁を南から見ると左が西（xが小さい）、北の壁を北から見ると左が東
    const ccw = [[-5, -3], [5, -3], [5, 3], [-5, 3]], cw = ccw.slice().reverse();
    for (const [nm, r] of [['反時計回り', ccw], ['時計回り', cw]]) {
      check(`窓の左右（${nm}・南の壁）`, placeWindow(r, 180, 0.1).x < 0 && placeWindow(r, 180, 0.9).x > 0);
      check(`窓の左右（${nm}・北の壁）`, placeWindow(r, 0, 0.1).x > 0);
      check(`窓の左右（${nm}・西の壁）`, placeWindow(r, 270, 0.1).y > 0);
    }
  }
  const wIn = placeWindow(L.xy, 90, 0.2, 3);
  check('入隅の壁を指定できる', azDiff(wIn.normalAz, 90) < 1 && Math.abs(wIn.x - 6.3) < 0.01, `壁の向き ${wIn.normalAz.toFixed(0)}°`);
  const lit = (m) => windowSunlit({ ...wIn, z: 1.5 }, sunPosition(jstDate('2026-12-22', m), T.lat, T.lng), [L]);
  check('L字の入隅の窓は建物自身の影になる時間がある', [480, 540, 600, 660].some((m) => !lit(m)), [480, 540, 600, 660].map((m) => `${m / 60}時:${lit(m) ? '日照' : '日影'}`).join(' '));
}

// 11) 影の原因の建物を特定できる（地図にない建物を追加した場合）
{
  const plan = { id: 'P', xy: rectRing(0, 0, 7, 9, 0), base: 0, top: 9, bbox: [-3.5, -4.5, 3.5, 4.5] };
  const added = { id: 'A', xy: rectRing(0, -14, 8, 8, 0), base: 0, top: 12, bbox: [-4, -18, 4, -10] }; // 南側に高さ12mの建物
  const w = placeWindow(plan.xy, 180, 0.5);
  const noon = sunPosition(jstDate('2026-12-22', 11 * 60 + 40), T.lat, T.lng);
  const blk = sunBlocker(w.x, w.y, 1.5, noon, [plan, added], null);
  check('南側に追加した建物が窓の影の原因として特定される', blk && blk.id === 'A');
  check('追加した建物がなければ日が当たる', sunBlocker(w.x, w.y, 1.5, noon, [plan], null) === null);
}

// 12) 建物の外周から最小の長方形を読み取れる（長方形で建て替える機能の初期値）
{
  const r = rectRing(12, -5, 10, 6, 30);
  const m = minRect(r);
  check('外周から間口・奥行・回転を読み取れる', near(m.w, 10, 0.05) && near(m.d, 6, 0.05) && near(m.rot, 30, 0.2) && near(m.cx, 12, 0.01) && near(m.cy, -5, 0.01), `間口${m.w} 奥行${m.d} 回転${m.rot}°`);
  const back = rectRing(m.cx, m.cy, m.w, m.d, m.rot);
  const same = r.every(([x, y]) => back.some(([X, Y]) => Math.hypot(X - x, Y - y) < 0.06));
  check('読み取った長方形で元の外周を再現できる', same);
}

// 13) 高度地区の北側斜線（板橋区の規定）
{
  check('第1種：距離4mで 5+0.6×4=7.4m', near(heightLimit(1, 4), 7.4, 1e-9));
  check('第2種：距離4mで 5+1.25×4=10m、距離8mで15m', near(heightLimit(2, 4), 10, 1e-9) && near(heightLimit(2, 8), 15, 1e-9));
  check('第2種：距離12mで 15+0.6×(12−8)=17.4m', near(heightLimit(2, 12), 17.4, 1e-9));
  check('第3種：距離4mで 10+1.25×4=15m、距離12mで 20+0.6×4=22.4m', near(heightLimit(3, 4), 15, 1e-9) && near(heightLimit(3, 12), 22.4, 1e-9));
  // 間口8m×奥行10m・高さ10mの建物、第2種、北側境界線まで1m
  const ring = rectRing(0, 0, 8, 10, 0);
  const parts = slopeParts(ring, 10, 2, 1);
  const areaOf = (xy) => { let a = 0; for (let i = 0; i < xy.length; i++) { const p = xy[i], q = xy[(i + 1) % xy.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
  const total = parts.reduce((s2, p) => s2 + areaOf(p.xy), 0);
  const north = parts.reduce((b2, p) => (Math.max(...p.xy.map((q) => q[1])) > Math.max(...b2.xy.map((q) => q[1])) ? p : b2));
  const allOk = parts.every((p) => { const yTop = Math.max(...p.xy.map((q) => q[1])); return p.h <= heightLimit(2, 5 + 1 - yTop) + 1e-6; });
  check('斜線で切った各部分は上限以下、面積は元と同じ', allOk && near(total, 80, 0.01), `部分${parts.length}個、北端の高さ ${north.h}m（上限 5+1.25×1=6.25m）`);
  check('北端の部分は 6.25m、南側は元の10m', near(north.h, 6.25, 1e-9) && Math.max(...parts.map((p) => p.h)) === 10);
  check('絶対高さ17mの上限も反映', Math.max(...slopeParts(rectRing(0, 0, 8, 20, 0), 30, 3, 5, 17).map((p) => p.h)) === 17);
}

// 14) 斜線で削った建物の影：削らない建物の影より短く、北側（影の根元）は同じ
{
  const ring = rectRing(0, 0, 10, 10, 0);
  const bbox = [-5, -5, 5, 5];
  const full = { xy: ring, bbox, base: 0, top: 12 };
  const parts = slopeParts(ring, 12, 2, 0.5).map((p) => ({ xy: p.xy, top: p.h, bbox: [Math.min(...p.xy.map((q) => q[0])), Math.min(...p.xy.map((q) => q[1])), Math.max(...p.xy.map((q) => q[0])), Math.max(...p.xy.map((q) => q[1]))] }));
  const cut = { ...full, parts, top: Math.max(...parts.map((p) => p.top)) };
  const sun = { altitude: 30, azimuth: 180 };
  const a = buildingShadow(full, 0, sun), b = buildingShadow(cut, 0, sun);
  const reach = (sh) => Math.max(...sh.polys.flat().map((q) => q[1]));
  check('斜線で削ると北に落ちる影が短くなる', reach(b) < reach(a) - 1, `削らない ${reach(a).toFixed(1)}m／削った ${reach(b).toFixed(1)}m（建物の北端は5m）`);
  const inA = (x, y) => a.polys.some((p) => pointInRing(x, y, p)), inB = (x, y) => b.polys.some((p) => pointInRing(x, y, p));
  let sub = true; for (let y = 5.2; y < 30; y += 0.7) for (let x = -6; x <= 6; x += 0.7) if (inB(x, y) && !inA(x, y)) sub = false;
  check('削った建物の影は、削らない建物の影の内側に収まる', sub);
}

// 15) CityGML から高度地区の種別を読み取る
{
  const gml = `<core:cityObjectMember><bldg:Building gml:id="b1"><uro:buildingID>13119-bldg-1</uro:buildingID>
  <uro:KeyValuePairAttribute><uro:key codeSpace="x">105</uro:key><uro:codeValue codeSpace="y">3</uro:codeValue></uro:KeyValuePairAttribute>
  <bldg:lod1Solid><gml:Solid><gml:exterior><gml:CompositeSurface><gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>35.7 139.7 20 35.7 139.7001 20 35.7001 139.7001 20 35.7 139.7 20</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember>
  <gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>35.7 139.7 30 35.7 139.7001 30 35.7001 139.7001 30 35.7 139.7 30</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember></gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod1Solid>
  </bldg:Building></core:cityObjectMember>`;
  const r = parseCityGml(gml);
  check('高度地区（key 105）のコードを読み取れる', r.length === 1 && r[0].k === 3, JSON.stringify(r[0]?.k));
}

// 16) 建物の一部の高さを変える（ポーチを低くする）
{
  const house = rectRing(0, 0, 10, 8, 0);            // 間口10m×奥行8m
  const porch = rectRing(4, -3, 4, 4, 0);            // 南東の角にかかる範囲（建物からはみ出している）
  const { inside, outside } = splitByConvex(house, porch);
  const ain = Math.abs(ringArea(inside)), aout = outside.reduce((t, o) => t + Math.abs(ringArea(o)), 0);
  check('囲んだ範囲のうち建物の中だけを切り分けられる', near(ain, 9, 1e-6) && near(ain + aout, 80, 1e-6), `中 ${ain}㎡・残り ${aout}㎡`);
  const dent = [[0, 0], [6, 0], [6, 6], [3, 2], [0, 6]];  // へこみのある範囲は外側を囲む形で切る
  const r2 = splitByConvex(rectRing(3, 3, 6, 6, 0), dent);
  check('へこみのある範囲は外側を囲む形で切る', near(Math.abs(ringArea(r2.inside)), 36, 1e-6));
  // 低くした部分は影が短い：高さ18mの建物の南端から2m（y=-4〜-2）を3mに
  const b18 = { xy: house, bbox: [-5, -4, 5, 4], base: 0, top: 18 };
  const s1 = splitByConvex(house, rectRing(0, -3, 12, 2, 0));
  const parts = [...s1.outside.map((xy) => ({ xy, top: 18 })), { xy: s1.inside, top: 3 }].map((p) => ({ ...p, bbox: [Math.min(...p.xy.map((q) => q[0])), Math.min(...p.xy.map((q) => q[1])), Math.max(...p.xy.map((q) => q[0])), Math.max(...p.xy.map((q) => q[1]))] }));
  const sunN = { altitude: 30, azimuth: 0 }; // 北から日が当たり、影は南へ伸びる
  const south = (sh) => Math.min(...sh.polys.flat().map((q) => q[1]));
  const full = buildingShadow(b18, 0, sunN), cut = buildingShadow({ ...b18, parts }, 0, sunN);
  check('南端から2mの部分を低くすると、南へ伸びる影がちょうど2m短くなる', near(south(cut) - south(full), 2, 1e-6), `${south(full).toFixed(2)}m → ${south(cut).toFixed(2)}m`);
}

// 17) 部分ごとに斜線をかけるときは、建物全体の北端を基準にする
{
  const south = rectRing(0, -2, 8, 4, 0); // 建物の南半分（北端 y=0）。建物全体の北端は y=2
  const own = slopeParts(south, 20, 2, 1), ref = slopeParts(south, 20, 2, 1, Infinity, 0.5, 2);
  check('建物全体の北端を基準にすると、南側の部分の上限は高くなる', Math.min(...ref.map((p) => p.h)) > Math.min(...own.map((p) => p.h)), `部分の北端基準 ${Math.min(...own.map((p) => p.h))}m／建物の北端基準 ${Math.min(...ref.map((p) => p.h))}m`);
}

// 18) 北を向いた壁に沿って軒の高さをそろえる斜線屋根（壁が真北から30°ずれた建物、第2種、境界線まで1m）
{
  const r = rectRing(0, 0, 10, 8, 30);
  const walls = northWalls(r);
  const pl = slopePlanes(r, 2, 1);
  const ne = walls.find((w) => Math.abs(w.az - 30) < 1);
  const mid = (w, t) => [w.p0[0] + (w.p1[0] - w.p0[0]) * t, w.p0[1] + (w.p1[1] - w.p0[1]) * t];
  const e1 = roofZ(pl, ...mid(ne, 0.2)), e2 = roofZ(pl, ...mid(ne, 0.8));
  check('北東向きの壁の軒の高さは、壁のどこでも 5＋1.25×1÷cos30°（約6.44m）', near(e1, 5 + 1.25 / Math.cos(Math.PI / 6), 1e-6) && near(e2, e1, 1e-6), `${e1.toFixed(3)}m・${e2.toFixed(3)}m`);
  const p1 = pl.find((p) => Math.abs(p.wall.az - ne.az) < 1e-6);
  check('屋根の勾配は 1.25÷cos30°（約1.44）', near(Math.hypot(p1.bx, p1.by), 1.25 / Math.cos(Math.PI / 6), 1e-9));
  // 法令どおりの上限（各地点から真北へ進み、最初に当たる境界線までの距離）と比べる
  const legal = (x, y) => {
    let d = Infinity;
    for (const w of walls) { const n0 = w.nx * w.p0[0] + w.ny * w.p0[1]; const dd = (n0 + 1 - (w.nx * x + w.ny * y)) / w.ny; if (dd >= 0) d = Math.min(d, dd); }
    return heightLimit(2, d);
  };
  let over = 0, tight = 0;
  for (let x = -7; x <= 7; x += 0.25) for (let y = -7; y <= 7; y += 0.25) {
    if (!pointInRing(x, y, r)) continue;
    const z = roofZ(pl, x, y, 12), L = Math.min(12, legal(x, y));
    if (z > L + 1e-6) over++; if (Math.abs(z - L) < 1e-6) tight++;
  }
  check('屋根はどの地点でも真北方向の上限を超えず、上限いっぱいになっている', over === 0 && tight > 0, `超えた点 ${over}・上限どおりの点 ${tight}`);
  const layers = slopeLayers(r, 12, pl);
  check('計算用の層は、どれも斜めの屋根の下に収まる', layers.every((p) => p.xy.every(([x, y]) => p.h <= roofZ(pl, x, y, 12) + 1e-6)), `${layers.length}層`);
}

// 19) 北の角が真北を向く建物は、北東・北西の2方向に下がる屋根になる
{
  const r = rectRing(0, 0, 10, 8, 45);
  const walls = northWalls(r), pl = slopePlanes(r, 3, 0.5);
  const facets = roofFacets(r, 15, pl).filter((f) => f.pl);
  const dirs = new Set(facets.map((f) => Math.round(f.pl.wall.az)));
  check('北を向いた壁が2面あり、屋根の斜面も2方向になる', walls.length === 2 && dirs.has(45) && dirs.has(315), [...dirs].join('°・') + '°');
  const eaves = walls.map((w) => roofZ(pl, (w.p0[0] + w.p1[0]) / 2, (w.p0[1] + w.p1[1]) / 2));
  check('2つの壁の軒の高さは同じ（10＋1.25×0.5÷cos45°）', eaves.every((e) => near(e, 10 + 0.625 / Math.SQRT1_2, 1e-6)), eaves.map((e) => e.toFixed(3) + 'm').join('・'));
}


// 階ごとの建物の斜線：低い階は変わらず、上の階だけ上限の面の下に収まる
{
  const r = rectRing(0, 0, 6, 10, 0), pl = slopePlanes(r, 2, 0.5); // 北の壁の上限は 5＋1.25×0.5＝5.625m
  const f1 = capLevel(r, 0, 3.15, pl), f2 = capLevel(r, 3.15, 5.85, pl), f3 = capLevel(r, 5.85, 8.55, pl);
  check('斜線（階ごと）：1階は切られず、2・3階は切られる', !f1.cut && f2.cut && f3.cut);
  check('斜線（階ごと）：どの層も上限の面の下・その階の床より上', [[f2, 3.15], [f3, 5.85]].every(([f, b]) => f.parts.length && f.parts.every((p) => p.h > b && p.xy.every(([x, y]) => p.h <= roofZ(pl, x, y) + 1e-6))));
  check('斜線（階ごと）：3階は北の壁から約0.2m後退する', near(Math.max(...f3.piece.xy.map((p) => p[1])), 5 - (5.87 - 5.625) / 1.25, 0.01), Math.max(...f3.piece.xy.map((p) => p[1])).toFixed(3));
  check('斜線（階ごと）：全部が上限より上の階はなくなる', capLevel(r, 30, 33, pl).piece === null);
}

// 17) LOD2の屋根面から高さの違う部分を取り出す（サンシャインシティのように低層部とタワーが1つの箱になっている建物）
{
  const poly = (pts) => `<gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>${pts.map((p) => p.join(' ')).join(' ')}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember>`;
  const sq = (la0, la1, lo0, lo1, z) => [[la0, lo0, z], [la1, lo0, z], [la1, lo1, z], [la0, lo1, z], [la0, lo0, z]];
  const roof = (pts) => `<bldg:boundedBy><bldg:RoofSurface gml:id="r"><bldg:lod2MultiSurface><gml:MultiSurface>${poly(pts)}</gml:MultiSurface></bldg:lod2MultiSurface></bldg:RoofSurface></bldg:boundedBy>`;
  const bldg = (mh) => `<core:cityObjectMember><bldg:Building gml:id="x"><bldg:measuredHeight uom="m">${mh}</bldg:measuredHeight>`
    + `<bldg:lod1Solid><gml:Solid><gml:exterior><gml:CompositeSurface>${poly(sq(35.729, 35.7300, 139.719, 139.720, 30))}${poly(sq(35.729, 35.7300, 139.719, 139.720, 70.8))}</gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod1Solid>`
    + `<bldg:lod2Solid><gml:Solid/></bldg:lod2Solid>${roof(sq(35.729, 35.7297, 139.719, 139.720, 70))}${roof(sq(35.7297, 35.7300, 139.719, 139.720, 264.1))}`
    + `<uro:buildingID>13116-bldg-test</uro:buildingID></bldg:Building></core:cityObjectMember>`;
  const [t1] = parseCityGml(bldg(234.1));
  const hs = (t1.p || []).map((x) => +(x.t - t1.b).toFixed(1)).sort((a, b) => a - b);
  check('LOD2 部分の取り出し（低層部40m＋タワー234m）', hs.length === 2 && hs[0] === 40 && hs[1] === 234.1, JSON.stringify(hs));
  const [t2] = parseCityGml(bldg(45));
  check('LOD2 実測高さがLOD1と近い建物は取り出さない', !t2.p, t2.p ? '取り出した' : 'なし');
}

// 3D表示の日光の強さ：太陽が低いほど弱く、夕日の色に寄る（夕方の壁が昼より明るくならない）
{
  const z = sunLight(90), noon = sunLight(30.6), eve = sunLight(7.3), low = sunLight(1), night = sunLight(-2);
  check('日光の強さ 天頂は1', near(z.strength, 1, 1e-9), z.strength.toFixed(2));
  check('日光の強さ 冬至の正午は約8割', noon.strength > 0.75 && noon.strength < 0.85, noon.strength.toFixed(2));
  check('日光の強さ 高度7°は正午より弱い', eve.strength < noon.strength * 0.5, eve.strength.toFixed(2));
  check('日光の強さ 日の入り直前はほぼ0・夜は0', low.strength < 0.1 && night.strength === 0, `${low.strength.toFixed(3)} / ${night.strength}`);
  check('日光の色 高度7°は夕日に寄る・正午は昼の色', eve.warm > 0.4 && noon.warm === 0, `${eve.warm.toFixed(2)} / ${noon.warm}`);
}

// 凸形の建物の影（並べ替えなしの求め方）が、2つの外周の凸包と一致すること
{
  const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
  let worst = 0, n = 0;
  for (let k = 0; k < 400; k++) {
    const ring = rectRing(Math.sin(k) * 50, Math.cos(k * 1.3) * 50, 4 + (k % 9), 3 + (k % 7), (k * 37) % 360);
    if (k % 2) ring.reverse(); // 時計回りの外周も確かめる
    const ext = shadowExtent(0, 3 + (k % 20), k % 3 ? 0 : 1.5, { altitude: 3 + (k * 7) % 80, azimuth: (k * 53) % 360 });
    if (!ext) continue;
    const ref = convexHullRef(ring.map(([x, y]) => [x + ext.dx * ext.s0, y + ext.dy * ext.s0]).concat(ring.map(([x, y]) => [x + ext.dx * ext.s1, y + ext.dy * ext.s1])));
    const got = shadowPolygons(ring, ext);
    worst = Math.max(worst, got.length === 1 ? Math.abs(area(got[0]) - area(ref)) / area(ref) : 1); n++;
  }
  check('凸形の影 凸包と一致（400通り）', worst < 1e-9, `${n}通り 最大差 ${worst.toExponential(1)}`);
}
function convexHullRef(pts) {
  const P = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}

// バルコニー：出幅1mの2階バルコニー（床3.5m）は、夏至の正午に真下の1階の窓（中心1.5m）をさえぎり、冬至の正午はさえぎらない
{
  const ring = rectRing(0, 0, 10, 8, 0);
  const win = placeWindow(ring, 180, 0.5);
  const host = { id: 'h', xy: ring, bbox: [-5, -4, 5, 4], base: 0, top: 6 };
  const bb = (xy) => [Math.min(...xy.map((q) => q[0])), Math.min(...xy.map((q) => q[1])), Math.max(...xy.map((q) => q[0])), Math.max(...xy.map((q) => q[1]))];
  const pcs = attachPieces(ring, win.edge, 0.5, 3.6, 1.0, 'balcony', 3.5, 1.1);
  const list = [host, ...pcs.map((pc, k) => ({ id: 'a' + k, xy: pc.xy, bbox: bb(pc.xy), base: pc.z0, top: pc.z1 }))];
  const g = { x: win.x, y: win.y, z: 1.5, normalAz: win.normalAz };
  const summer = { altitude: 78, azimuth: 180 }, winter = { altitude: 31, azimuth: 180 };
  check('バルコニー 部分の数（床板＋手すり3枚）', pcs.length === 4, `${pcs.length}`);
  check('バルコニー 床板は壁から外へ1m', near(Math.min(...pcs[0].xy.map((q) => q[1])), -5, 1e-9) && near(Math.max(...pcs[0].xy.map((q) => q[1])), -4, 1e-9));
  check('バルコニー 夏至の正午は真下の窓をさえぎる', windowSunlit(g, summer, [host]) && !windowSunlit(g, summer, list));
  check('バルコニー 冬至の正午は真下の窓をさえぎらない', windowSunlit(g, winter, list));
  const eave = attachPieces(ring, win.edge, 0.5, 2, 0.45, 'eave', 2.7);
  check('庇 厚さ10cmの板1枚', eave.length === 1 && near(eave[0].z1 - eave[0].z0, 0.1, 1e-9));
}

// 階ごとの建物：2階が南へ2m張り出した部分（床3m〜天井6m）は宙に浮いた形で計算する
{
  const r1 = rectRing(0, 0, 10, 8, 0), r2 = rectRing(0, -1, 10, 10, 0); // 1階：y -4〜4、2階：y -6〜4（南へ2m張り出す）
  const bb = (xy) => [Math.min(...xy.map((q) => q[0])), Math.min(...xy.map((q) => q[1])), Math.max(...xy.map((q) => q[0])), Math.max(...xy.map((q) => q[1]))];
  const b = { id: 'lv', xy: r1, base: 0, top: 6, bbox: bb(r2), parts: [{ xy: r1, base: 0, top: 3, bbox: bb(r1) }, { xy: r2, base: 3, top: 6, bbox: bb(r2) }] };
  // 張り出しの下（y=-5、高さ1.5m）は、真南・高度60°の太陽では2階の床にさえぎられる
  check('階ごとの建物 張り出しの下は日影', !isSunlit(0, -5, 1.5, { altitude: 60, azimuth: 180 }, [b]));
  // 張り出しより南（y=-8、高さ1.5m）は、南からの日差しなら日が当たる
  check('階ごとの建物 張り出しより南は日が当たる', isSunlit(0, -8, 1.5, { altitude: 60, azimuth: 180 }, [b]));
  // 北側の地面（高さ0）に落ちる影：2階部分の影は床の高さ3mの分だけ北へずれて始まる
  const sh = buildingShadow(b, 0, { altitude: 45, azimuth: 180 });
  const ys = sh.polys.map((poly) => Math.min(...poly.map((q) => q[1])));
  check('階ごとの建物 2階の影は床の高さの分ずれて始まる', near(Math.max(...ys), -6 + 3, 1e-6), `${ys.map((v) => v.toFixed(2)).join(',')}`);
}

// 屋根の形：切妻（棟は中心線・軒6m・棟9m）、片流れ（北側の辺が高い）
{
  const ring = rectRing(0, 0, 10, 8, 0); // x −5〜5、y −4〜4
  const g = roofPlanes(ring, { type: 'gable', p: [-5, 0], q: [5, 0], eave: 6, ridge: 9 });
  const z = (x, y, pl) => roofZ(pl, x, y, 9);
  check('切妻 面は2枚', g.length === 2);
  check('切妻 棟の上は9m・軒は6m・中ほどは7.5m', near(z(0, 0, g), 9, 1e-9) && near(z(0, 4, g), 6, 1e-9) && near(z(0, -4, g), 6, 1e-9) && near(z(1, 2, g), 7.5, 1e-9));
  const sh = roofPlanes(ring, { type: 'shed', p: [-5, 4], q: [5, 4], eave: 6, ridge: 9 });
  check('片流れ 北側9m・南側6m', sh.length === 1 && near(z(0, 4, sh), 9, 1e-9) && near(z(0, -4, sh), 6, 1e-9) && near(z(3, 0, sh), 7.5, 1e-9));
  // 影：切妻にすると、棟の高さの箱より影は短い（真南・高度30°、北側の地面）
  const layers = slopeLayers(ring, 9, g);
  check('切妻 段の分け方（最も高い段は棟の0.25m下まで）', near(Math.max(...layers.map((l) => l.h)), 8.75, 1e-9) && layers.length > 3, `${layers.length}段`);
}

// 寄棟：10m×8mの家、軒6m・棟9m（勾配3m／4m）→ 棟は長さ2m（x −1〜1）、妻側の端も軒6m
{
  const ring = rectRing(0, 0, 10, 8, 0);
  const h = roofPlanes(ring, { type: 'hip', eave: 6, ridge: 9 });
  const z = (x, y) => roofZ(h, x, y, 9);
  check('寄棟 面は4枚', h.length === 4);
  check('寄棟 棟は中央の2m・軒はすべて6m', near(z(0, 0), 9, 1e-9) && near(z(1, 0), 9, 1e-9) && near(z(3, 0), 7.5, 1e-9) && near(z(5, 0), 6, 1e-9) && near(z(0, 4), 6, 1e-9) && near(z(0, -4), 6, 1e-9));
}
// 下屋：南の壁（反時計回りの外周 (0,0)→(8,0)）に幅4m×奥行2mの長方形、片流れは壁側が高い
{
  const R = [[0, 0], [8, 0], [8, 6], [0, 6]];
  const g = annexRect(R, 0, 0.5, 4, 2);
  check('下屋の形（壁の外へ2m・幅4m）', g && near(Math.min(...g.xy.map((p) => p[1])), -2, 1e-9) && near(g.w, 4, 1e-9) && near(Math.abs(ringArea(g.xy)), 8, 1e-9), JSON.stringify(g?.xy));
  const pl = roofPlanes(g.xy, { type: 'shed', p: g.p, q: g.q, eave: 2.7, ridge: 3.3 });
  check('下屋の片流れ：壁側3.3m・軒2.7m', pl.length === 1 && near(planeZ(pl[0], 4, 0), 3.3, 1e-9) && near(planeZ(pl[0], 4, -2), 2.7, 1e-9));
}
// 階ごとの建物のはみ出した部分の下屋：上の階の壁で水上5m・勾配4寸、奥行2mの軒は4.2m
{
  const up = [[0, 0], [6, 0], [6, 8], [0, 8]], low = [[0, -2], [6, -2], [6, 8], [0, 8]];
  const pl = shedFromWalls(up, 5, 0.4);
  check('はみ出した部分の下屋の高さ', near(roofZ(pl, 3, 0, 5), 5, 1e-9) && near(roofZ(pl, 3, -2, 5), 4.2, 1e-9) && near(roofZ(pl, 3, 4, 5), 5, 1e-9));
  check('はみ出した部分の奥行', near(depthFromWalls(low, up), 2, 1e-9));
}
// 下屋の向きを指定（南へ下がる）：はみ出した部分の奥（上の階の壁側）が水上
{
  const up = [[0, 0], [6, 0], [6, 8], [0, 8]], low = [[0, -2], [6, -2], [6, 8], [0, 8]];
  const r = shedPieces(low, up, 5, 0.3, null, 180);
  check('下屋の向き指定', r.pieces.length === 1 && near(roofZ(r.pieces[0].planes, 3, 0, 9), 5, 1e-9) && near(roofZ(r.pieces[0].planes, 3, -2, 9), 4.4, 1e-9) && near(r.D, 2, 1e-9));
}
// 袖壁：単独の袖壁（厚さ15cm・出幅0.6m・高さ2.7m）と、バルコニーの片側だけ高い壁
{
  const R = [[0, 0], [8, 0], [8, 6], [0, 6]];
  const w = attachPieces(R, 0, 0.5, 0.15, 0.6, 'wing', 0, 0, { h: 2.7 });
  check('袖壁', w.length === 1 && near(w[0].z1 - w[0].z0, 2.7, 1e-9) && near(Math.abs(ringArea(w[0].xy)), 0.09, 1e-9));
  const bl = attachPieces(R, 0, 0.5, 3, 1, 'balcony', 3, 1.1, { side: 'l', h: 2.4 });
  const tall = bl.filter((p) => near(p.z1 - p.z0, 2.4, 1e-9)), rails = bl.filter((p) => near(p.z1 - p.z0, 1.1, 1e-9));
  // 外から（南から）見て左＝西側（x の小さい側）
  check('バルコニーの左の袖壁', tall.length === 1 && rails.length === 2 && Math.max(...tall[0].xy.map((p) => p[0])) < 4);
}
// 切妻で左右の勾配を変える（10m×8mの建物、棟の線は y=3、北側（上）5m・南側（下）3m）
{
  const ring = [[0, 0], [10, 0], [10, 8], [0, 8]], zAt = (pls, x, y) => Math.min(...pls.map((pl) => pl.a + pl.bx * x + pl.by * y));
  const e = roofPlanes(ring, { type: 'gable', p: [0, 3], q: [10, 3], asym: 'eave', kA: 0.6, kB: 0.3, eave: 6, ridge: 99 });
  const g = gableAsym(5, 3, { asym: 'eave', kA: 0.6, kB: 0.3, eave: 6 });
  check('切妻 軒をそろえる：両側の軒が6m', near(zAt(e, 5, 8), 6, 1e-9) && near(zAt(e, 5, 0), 6, 1e-9), `${zAt(e, 5, 8).toFixed(3)} / ${zAt(e, 5, 0).toFixed(3)}`);
  check('切妻 軒をそろえる：棟は線から北へ2.33m・高さ7.6m', near(g.r, 7 / 3, 1e-9) && near(g.ridge, 7.6, 1e-9) && near(zAt(e, 5, 3 + g.r), 7.6, 1e-9), `r=${g.r.toFixed(3)} 棟=${g.ridge.toFixed(3)}`);
  const r = roofPlanes(ring, { type: 'gable', p: [0, 3], q: [10, 3], asym: 'ridge', kA: 0.6, kB: 0.3, eave: 1, ridge: 8 });
  check('切妻 棟はそのまま：棟8m・北の軒5m・南の軒7.1m', near(zAt(r, 5, 3), 8, 1e-9) && near(zAt(r, 5, 8), 5, 1e-9) && near(zAt(r, 5, 0), 7.1, 1e-9));
}
// ---------- 間取りデータ（チラシの間取り図から拾った外周・窓） ----------
{
  const SH = await import('./shadow.js');
  const raw = { app: 'fujiya-sunlight-plan', format: 1, name: 'x', up: 338, floors: [{ ring: [[0, 0], [9100, 0], [9100, 4550], [4550, 4550], [4550, 5460], [0, 5460]], area: 45.55 }], windows: [{ f: 0, x: 2275, y: 5460, w: 1580, t: 'haki', name: 'a' }, { f: 0, x: 910, y: 0, w: 680, t: 'zzz', name: 'b' }, { f: 3, x: 0, y: 0, w: 680 }] };
  const P = SH.parsePlan(raw);
  check('間取り 面積（mm→㎡）', near(SH.planArea(P.floors[0].ring), 9.1 * 4.55 + 4.55 * 0.91, 1e-9));
  check('間取り 使えない窓は外し、知らない種類は腰窓にする', P.windows.length === 2 && P.windows[1].t === 'koshi');
  check('間取り ほかのファイルは読み込まない', !!SH.parsePlan({ app: 'fujiya-sunlight' }).error && !!SH.parsePlan({ ...raw, floors: [{ ring: [[0, 0]] }] }).error && !!SH.parsePlan(null).error);
  const T0 = SH.planToXY(P, 0, 0, 0), R0 = P.floors[0].ring.map(T0), g0 = SH.wallAt(R0, T0([2275, 5460])), g1 = SH.wallAt(R0, T0([910, 0]));
  check('間取り 上が北なら、図面の下の窓は南向き・外から見て左から50%', near(g0.az, 180, 1e-6) && near(g0.pos, 50, 0.01) && g0.dist < 1e-9, `${g0.az} ${g0.pos}`);
  check('間取り 北の壁は、外から見て左が東', near(g1.az % 360, 0, 1e-6) && near(g1.pos, 90, 0.01), `${g1.az} ${g1.pos}`);
  const T = SH.planToXY(P, 338, 3, 4), R = P.floors[0].ring.map(T), g = SH.wallAt(R, T([2275, 5460])), pw = SH.placeWindow(R, g.az, g.pos / 100, g.edge), c = T([2275, 5460]);
  check('間取り 上が338°なら下の窓は158°向き。窓の位置は図面の点から壁の外へ30cm', near(g.az, 158, 1e-6) && near(Math.hypot(pw.x - c[0], pw.y - c[1]), 0.3, 1e-3), `${g.az}`);
  { // 道路の線：図面（上が338°）でなぞった線と、地図の同じ線から、図面の上の方位を出す。なぞる順番は逆でもよい
    const A = [0, 9000], B = [9100, 9300], Z = [4000, 3000], F0 = (p) => [p[0], -p[1]], im = SH.roadBearing(F0(A), F0(B), F0(Z)), g = (q) => SH.roadBearing(...q.map(T)), ok = (v) => near((((v - im) % 360) + 360) % 360, 338, 1e-6);
    check('間取り 道路の線から向きを出す（なぞる順番・建物のある側）', ok(g([A, B, Z])) && ok(g([B, A, Z])) && SH.roadBearing([0, 0], [1, 1], [2, 2]) === null); }
  { const Q = SH.parsePlan({ ...raw, pin: [-1000, 7000] }), p = [12, -7], c = SH.pinCenter(Q, 333, p), z = SH.planToXY(Q, 333, ...c)([-1000, 7000]); check('間取り 基準点が、地図でクリックした場所に来る', near(z[0], 12, 1e-9) && near(z[1], -7, 1e-9) && SH.pinCenter(P, 333, p)[0] === 12); }
  { // 目印の2点：地図でクリックした2点に、図面の2点が来る（長さが少し違っても真ん中どうしが合う）。逆向きは180°回る
    const Q = SH.parsePlan({ ...raw, pin: [-1000, 7000], pin2: [6000, 7500] }), T0 = SH.planToXY(Q, 20, 3, 4), a = T0(Q.pin), b = T0(Q.pin2), r = SH.pinPlace(Q, a, b), z = SH.planToXY(Q, r.up, ...r.c);
    const f = SH.pinPlace(Q, a, b, true), zf = SH.planToXY(Q, f.up, ...f.c);
    check('間取り 目印の2点で位置と向きが決まる', near(r.up, 20, 1e-6) && near(z(Q.pin)[0], a[0], 1e-6) && near(z(Q.pin2)[1], b[1], 1e-6) && near(r.dPlan, r.dMap, 1e-6) && near(f.up, 200, 1e-6) && near(zf(Q.pin)[0], b[0], 1e-6) && SH.parsePlan({ ...raw, pin: [0, 0], pin2: [100, 0] }).pin2 === null, `${r.up.toFixed(2)}°`); }
  { // 壁の外に描いた四角 → バルコニーの位置（壁の上の点・幅・出幅）。壁から離れた四角は付けない
    const R = [[0, 0], [8, 0], [8, 6], [0, 6]], o = SH.boxOnWall(R, [2, -1.1], [5, 0.05]), v = SH.boxOnWall(R, [8.02, 1], [9, 4]);
    check('間取り 四角からバルコニーの位置を出す', near(o.x, 3.5, 1e-9) && o.y === 0 && near(o.w, 3, 1e-9) && near(o.d, 1.1, 1e-9) && v.x === 8 && near(v.y, 2.5, 1e-9) && near(v.d, 1, 1e-9) && SH.boxOnWall(R, [2, -5], [4, -3]) === null && SH.parsePlan({ ...raw, parapets: [{ f: 0, x: 0, y: 0, w: 2000, d: 900, h: 0.8 }] }).parapets[0].h === 0.8 && SH.parsePlan(raw).parapets.length === 0); }
  { const R = [[0, 0], [8, 0], [8, 6], [0, 6]], o = SH.lineOnWall(R, [3, -2.5], [3.1, 0.1]), v = SH.lineOnWall(R, [8.1, 2], [11, 2]);
    check('間取り 線から袖壁の位置を出す', near(o.x, 3, 1e-9) && o.y === 0 && near(o.d, 2.5, 1e-9) && v.x === 8 && near(v.d, 3, 1e-9) && SH.lineOnWall(R, [3, -5], [3, -3]) === null && SH.parsePlan({ ...raw, wings: [{ f: 0, x: 0, y: 0, d: 2000 }] }).wings[0].h === null); }
  check('間取り 向きは、建物の傾きの90°ごとのうち近い方に合わせる', near(SH.alignUp(338, 70), 340, 1e-9) && near(SH.alignUp(10, 355), 355, 1e-9));
}
// ---------- 間取り図（画像）の読み取り ----------
{
  const SH = await import('./shadow.js'), w = 700, h = 480, m = 60, d = new Uint8Array(w * h).fill(250), T = 10; // 1マス60px、基準 (80,60)
  const bar = (x0, y0, x1, y1, v = 20) => { for (let j = Math.round(y0); j < y1; j++) for (let i = Math.round(x0); i < x1; i++) d[j * w + i] = v; };
  const X = (v) => 80 + v * m, Y = (v) => 60 + v * m, hz = (a, b, y) => bar(X(a) - T / 2, Y(y) - T / 2, X(b) + T / 2, Y(y) + T / 2), vt = (x, a, b) => bar(X(x) - T / 2, Y(a) - T / 2, X(x) + T / 2, Y(b) + T / 2);
  const win = (a, b, y) => { bar(X(a), Y(y) - T / 2, X(b), Y(y) + T / 2, 250); bar(X(a), Y(y) - 5, X(b), Y(y) - 4); bar(X(a), Y(y) + 4, X(b), Y(y) + 5); };
  hz(0, 8, 0); vt(8, 0, 4); hz(5, 8, 4); vt(5, 4, 6); hz(0, 5, 6); vt(0, 0, 6); vt(2, 0, 2); hz(0, 2, 2); win(3, 4.5, 0); win(1, 1.5, 6); win(1.75, 2.25, 6);
  const g = { w, h, d }, s = SH.snapWall(g, X(0) + 4, Y(1) + 7, 12), o = SH.readOutline(g, { masu: m, ref: [X(0), Y(0)], gray: 20 }), r = SH.snapMasu(o.ring), W = SH.readOpenings(o, r);
  check('間取り図 クリックした点を壁の中心に合わせる', Math.abs(s.x - X(0)) <= 1 && s.gray === 20, `${s.x}`);
  check('間取り図 外周（へこみのある形）を読む', near(SH.masuArea(r) / 0.8281, 8 * 4 + 5 * 2, 1e-9) && r.length === 6, JSON.stringify(r));
  check('間取り図 窓の位置と横幅（並んだ窓は分ける）', W.length === 3 && W.every((v) => [[3.75, 0, 1365], [1.25, 6, 455], [2, 6, 455]].some(([x, y, l]) => Math.abs(v.x - x) < 0.06 && v.y === y && Math.abs(v.w - l) <= 40)), JSON.stringify(W));
  { const q = [[0, 0], [8.75, 0], [8.75, 5.25], [3.25, 5.25], [3.25, 5.75], [0, 5.75]], z = (k) => q.map((p) => p.map((v) => v * k));
    check('間取り図 縮尺：合っていれば動かさず、ずれは面積か1/4マスで直す', SH.fitScale(z(1.002)) === 1 && Math.abs(SH.fitScale(z(1.05), SH.masuArea(q)) - 1.05) < 0.012 && Math.abs(SH.masuArea(SH.snapMasu(z(1.05).map((p) => p.map((v) => v / SH.fitScale(z(1.05), SH.masuArea(q)))))) / SH.masuArea(q) - 1) < 0.006); }
  { // 右下の角が文字などで隠れても、外壁を角まで延ばして読む（へこみは四角で読むので、画面で確かめてもらう）
    const d2 = d.slice(), w2 = { w, h, d: d2 }; for (let j = Math.round(Y(2.6)); j < Y(4) + 8; j++) for (let i = Math.round(X(6)); i < X(8) + 8; i++) d2[j * w + i] = 250;
    const o2 = SH.readOutline(w2, { masu: m, ref: [X(0), Y(0)], gray: 20 }); check('間取り図 隠れた外壁の角をつなぐ', o2.joined === true && !o2.part && SH.masuArea(SH.snapMasu(o2.ring)) / 0.8281 >= 40 && !o.joined, JSON.stringify(o2.ring && SH.snapMasu(o2.ring))); }
  { const P = SH.readPartitions(o, r), has = (x0, y0, x1, y1) => P.some((v) => [v[0] - x0, v[1] - y0, v[2] - x1, v[3] - y1].every((t) => Math.abs(t) < 0.06));
    check('間取り図 間仕切り（内側の太い線）を読む', P.length === 2 && has(2, 0, 2, 2) && has(0, 2, 2, 2), JSON.stringify(P)); }
  { const d3 = d.slice(); for (let j = Math.round(Y(2) - T / 2); j < Y(2) + T / 2; j++) for (let i = Math.round(X(0.8)); i < X(1.4); i++) d3[j * w + i] = 250; // ドアの所（壁の切れ目）
    const o3 = SH.readOutline({ w, h, d: d3 }, { masu: m, ref: [X(0), Y(0)], gray: 20 }), P3 = SH.readPartitions(o3, SH.snapMasu(o3.ring));
    check('間取り図 ドアの所で間仕切りが分かれる', P3.filter((v) => v[1] === 2 && v[3] === 2).length === 2, JSON.stringify(P3)); }
  check('間取り図 外周に四角を足す・引く', near(SH.masuArea(SH.editRing(r, [{ add: false, a: [7, 0], b: [9, 1] }, { add: true, a: [8, 2], b: [9, 4] }])) / 0.8281, 42 - 1 + 2, 1e-6) && near(SH.masuArea(SH.editRing(null, [{ add: true, a: [0, 0], b: [3, 2] }])) / 0.8281, 6, 1e-6));
}
// ---------- A3資料のお金の計算 ----------
{
  const { computeMoney, exteriorPlan, dueYears, quakeOf } = A3;
  { const T = '日当たりと住まいにかかるお金のシミュレーション'; check('A3 PDFの名前は「日当たりと住まいにかかるお金のシミュレーション 住所」', A3.a3FileName('東京都北区西ケ原四丁目２０番', '山田 太郎') === `${T} 北区西ケ原四丁目２０番` && A3.a3FileName('西ケ原/4') === `${T} 西ケ原4` && A3.a3FileName('') === `${T} 物件`); }
  check('A3 所在地は大きな物件名と同じなら繰り返さない', A3.a3Place('西ケ原４-20', '名前', '西ケ原4-20') === '' && A3.a3Place('西ケ原4-20', '名前', '西ケ原3-48') === '西ケ原3-48' && A3.a3Place('', '名前', '住所') === '名前');
  
  const q = { perim: 36, eave: 6, floors: 3, wall: 180, roof: 60, sloped: true, bal: 3.6, lowerRoof: 0, winPerim: 50, corner: 36 };
  const m = computeMoney({ kind: 'custom', q, landVal: 28e6, bldVal: 14e6, newRed: 5, fire: 45000, elec: 49600, fireAmt: 28e6, struct: 'ro', seismic: 'g3', buy: [] });
  check('A3 外装1回あたり（見本と同じ）', m.pack === 2299924, m.pack); // 防護管・目隠しボードの初期値を0円にした（以前の見本は各3万円で2365924）
  check('A3 新築は15年後に塗装・30年後に更新（更新後は金属の20年周期。50年後の塗装は入れない。費用は16・31年目）', JSON.stringify(m.ev.map((e) => e.y)) === '[16,31]', m.ev.map((e) => e.y).join());
  const u = computeMoney({ kind: 'used', age0: 18, lastPaint: 0, lastRoof: 0, lastWater: 10, q, landVal: 0, bldVal: 0, fire: 0, elec: 0, buy: [] });
  check('A3 中古の時期を過ぎた修繕は1年目', u.ev[0].y === 1 && u.soon === u.ev[0].cost + u.equip.reduce((t, q2) => t + (q2.ys[0] === 1 ? q2.amt : 0), 0) && JSON.stringify(u.wy) === '[8,23,38]', JSON.stringify(u.ev));
  check('A3 外壁12年・屋根（ガルバ）30年で更新は別の回', JSON.stringify(exteriorPlan(0, { w: 0, r: 0 }, { w: 'nuri', r: 'galva' }, { hasRoof: true }, 35).map((e) => [e.y, e.w, e.r])) === JSON.stringify([[13, 'paint', null], [25, 'paint', null], [31, null, 'renew']]));
  { const f = (w, o = {}) => JSON.stringify(exteriorPlan(0, { w: 0, r: 0 }, { w, r: 'galva' }, { hasRoof: true, ...o }).map((e) => [e.y, e.w, e.r]));
    check('A3 親水コート16mm：15年・25年に塗装、30年に更新', f('sinsui16') === JSON.stringify([[16, 'paint', null], [26, 'paint', null], [31, 'renew', 'renew']]), f('sinsui16'));
    check('A3 親水パワーコート：18年に塗装、30年に更新', f('power') === JSON.stringify([[19, 'paint', null], [31, 'renew', 'renew']]), f('power'));
    check('A3 光セラ：15年 シーリングのみ、30年 専用下塗りで塗装、45年 塗装', f('hikari') === JSON.stringify([[16, 'seal', null], [31, 'paintS', 'renew'], [46, 'paint', null]]), f('hikari'));
    check('A3 光セラ＋高耐久シーリング：15年のシーリングなし', f('hikari', { hiSeal: true }) === JSON.stringify([[31, 'paintS', 'renew'], [46, 'paint', null]]), f('hikari', { hiSeal: true })); }
  check('A3 スイス漆喰・ガルバ屋根：15年 簡易補修、30年 塗り替え＋屋根の更新、45年 簡易補修、60年 塗り替え＋屋根の更新', JSON.stringify(exteriorPlan(0, { w: 0, r: 0 }, { w: 'swiss', r: 'galva' }, { hasRoof: true, }, 61).map((e) => [e.y, e.w, e.r])) === JSON.stringify([[16, 'patch', null], [31, 'paint', 'renew'], [46, 'patch', null], [61, 'paint', 'renew']]));
  check('A3 スレート・サイディングは築30年でまとめて更新', JSON.stringify(exteriorPlan(0, { w: 0, r: 0 }, { w: 'siding', r: 'slate' }, { hasRoof: true }).map((e) => [e.y, e.w, e.r])) === JSON.stringify([[16, 'paint', 'paint'], [31, 'renew', 'renew']]));
  check('A3 周期を12年にしても更新は築30年（前倒ししない）', JSON.stringify(exteriorPlan(0, { w: 0, r: 0 }, { w: 'siding', r: 'slate' }, { hasRoof: true, cW: 12, cR: 12 }).map((e) => [e.y, e.w, e.r])) === JSON.stringify([[13, 'paint', 'paint'], [31, 'renew', 'renew']]));
  check('A3 塗装が大きく遅れている中古は、更新を待たずに塗装', exteriorPlan(17, { w: 0, r: 0 }, { w: 'siding', r: 'slate' }, { hasRoof: true })[0].w === 'paint');
  { const qk = { perim: 30, eave: 6, floors: 2, wall: 150, roof: 60, sloped: true, bal: 0, winPerim: 40, corner: 20 }; const mk = computeMoney({ kind: 'custom', q: qk, opt: { wallMat: 'metal', roofMat: 'galva' }, landVal: 0, bldVal: 0, fire: 0, elec: 0, buy: [] });
    { const mh = computeMoney({ kind: 'custom', noAnt: true, q: qk, opt: {}, landVal: 0, bldVal: 0, fire: 0, elec: 0, buy: [] }), ah = mh.equip.find((e) => e.k === 'ant'); check('A3 ホウ酸処理は防蟻の再処理0円', ah.ys.length === 0 && ah.amt === 0 && mh.R === mk.R - 150000 * 9 + (mh.ev.reduce((t, e) => t + e.cost, 0) - mk.ev.reduce((t, e) => t + e.cost, 0))); }
    check('A3 防蟻処理は5年ごと（50年後は入れない）', JSON.stringify(mk.equip.find((e) => e.k === 'ant').ys) === '[6,11,16,21,26,31,36,41,46]' && mk.equip.find((e) => e.k === 'ant').amt === 150000);
    check('A3 金属サイディングのシーリングは窓まわりだけ', mk.items.find((x) => x.name === 'シーリング打替え').qty === 40); }
  check('A3 中古築30年は購入後すぐ更新', computeMoney({ kind: 'used', age0: 30, lastPaint: 15, lastRoof: 15, q, landVal: 0, bldVal: 0, fire: 0, elec: 0, buy: [] }).ev[0].w === 'renew');
  check('A3 外壁15年・屋根15年は一緒', exteriorPlan(0, { w: 0, r: 0 }, { w: 'siding', r: 'slate' }, { hasRoof: true, renew: false }).every((e) => e.w && e.r));
  check('A3 dueYears', JSON.stringify(dueYears(18, 10)) === '[8,23,38]' && JSON.stringify(dueYears(20, 0)) === '[1,16,31,46]' && JSON.stringify(dueYears(0, 0)) === '[16,31,46]');
  const qk = quakeOf({ fireAmt: 20e6, struct: 'i', seismic: 'g2', used: false });
  check('A3 地震保険 イ構造・等級2', qk.year === Math.round(1 * 27500 * 0.7), qk.year);
  const qk2 = quakeOf({ fireAmt: 20e6, struct: 'ro', seismic: 'g1', used: true, after1981: true });
  check('A3 地震保険 割引は高い方1つ', qk2.disc === 0.1 && qk2.year === Math.round(41100 * 0.9), qk2.year);
}
  { const L = A3.loanOf({ amount: 40e6, rate: 3.85, years: 35, cat: 'zeh' }); check('A3 ローン 4,000万円・3.85%・35年は毎月約17.4万円', Math.abs(L.pay - 174000) < 1500, L.pay); check('A3 ローン減税 ZEH新築は13年・3,500万円まで', L.dy === 13 && L.lim === 35e6 && L.deduct[0] === Math.round(Math.min(35e6, 40e6) * 0.007) && L.deduct[13] === 0, L.deduct[0]); }
  { const L = A3.loanOf({ amount: 30e6, rate: 1.5, years: 35, cat: 'other', used: true }); check('A3 ローン減税 中古その他は10年・2,000万円', L.dy === 10 && L.lim === 20e6 && L.deduct[9] > 0 && L.deduct[10] === 0); }
  { // 計算の年数（50年）より長いローンでも合計が数字になる（以前は51年以上で NaN）
    const L = A3.loanOf({ amount: 40e6, rate: 1.5, years: 60, cat: 'zeh' });
    check('A3 ローン 60年でも利息は50年分の数字', L.interest.length === 50 && L.interest.every(Number.isFinite), L.interest.length);
    const q = { perim: 30, eave: 6, floors: 2, wall: 150, roof: 60, sloped: true, bal: 5, winPerim: 40, corner: 20 };
    const m = A3.computeMoney({ kind: 'new', q, fa: 100, landArea: 80, rosenka: 400000, loan: { amount: 40e6, rate: 1.5, years: 60, cat: 'zeh' }, buy: [] });
    check('A3 ローン 60年でも総計が数字', Number.isFinite(m.total) && Number.isFinite(m.LN), m.total);
    // 修繕・交換は、建て替えの目安に関係なく、どの物件も同じ条件で入れる（50年後の工事は入れない）
    { const mk = (o) => A3.computeMoney({ q, fa: 100, landArea: 80, rosenka: 400000, fire: 45000, elec: 50000, buy: [], ...o });
      const c50 = mk({ kind: 'custom', rebuildAge: 50 }), c75 = mk({ kind: 'custom', rebuildAge: 75 });
      check('A3 建て替えの目安が築50年でも築75年でも、50年の総計は同じ', c50.total === c75.total && c50.total35 === c75.total35 && JSON.stringify(c50.rep) === JSON.stringify(c75.rep), `${c50.total} / ${c75.total}`);
      check('A3 計算は50年まで・35年の総計より50年の総計が大きい', c75.Y === 50 && c75.cat.rep.length === 50 && c75.total35 < c75.total && Math.abs(c75.total - c75.cum[49]) < 1);
      const u30 = mk({ kind: 'used', age0: 30, rebuildAge: 50, lastPaint: 25, lastWet: 25, lastWater: 25 });
      check('A3 中古も50年目まで修繕・交換を入れる', u30.Y === 50 && u30.rbY === 20 && u30.ev.some((e) => e.y > 20) && u30.equip.every((e) => e.ys.some((y) => y > 20)), u30.ev.map((e) => e.y).join());
      check('A3 50年後の修繕・交換はどの物件にも入れない', [c50, c75, u30, mk({ kind: 'used', age0: 20, rebuildAge: 50 }), mk({ kind: 'new', rebuildAge: 50 })].every((x) => x.rep.length === 50 && x.ev.every((e) => e.y <= 50) && x.equip.every((e) => e.ys.every((y) => y <= 50))));
      const base = { wins: [], dayNames: [], monthly: Array.from({ length: 12 }, (_, k) => ({ mo: k + 1, cost: 0 })), loss: [], lossTot: 1, lossMax: 1, envTotal: 1, ua: 0.5, buy: [], badges: [], q: { perim: 30, eave: 6, floors: 2 }, optNote: '', price: 32, perfLine: '', gradeName: '', fileTitle: 't', sub: '', staff: '', date: '' };
      const h50 = A3.buildA3Html(base, c50), h75 = A3.buildA3Html({ ...base, badges: ['長期優良住宅'] }, c75), hu = A3.buildA3Html(base, u30), ho = A3.buildA3Html(base, mk({ kind: 'used', age0: 55, rebuildAge: 50 }));
      check('A3 75年の計を出さない', [h50, h75, hu, ho].every((h) => !h.includes('75年の計') && !h.includes('75年で') && !h.includes('＋建替え費用') && h.includes('50年の計') && !/undefined|NaN/.test(h)));
      check('A3 築50年が目安の家：グラフに線・文章で検討時期', h50.includes('建て替え？（築50年）') && h50.includes('築50年ごろ（購入から50年後）が建て替えの検討時期です。建替え費用は総計に含みません。') && hu.includes('購入から20年後') && hu.includes('住み続けた場合の金額'));
      check('A3 長期優良：線は出さず、築75年は文章で', !h75.includes('建て替え？') && h75.includes('長期優良住宅のため、築75年が建て替えの目安です') && h75.includes('その費用は総計に含みません'));
      { const ax = (h) => [...h.matchAll(/class="ax" text-anchor="end">([\d,]+)万</g)].map((x) => x[1]).join(' '), four = '0 1,000 2,000 3,000 4,000';
        const big = A3.buildA3Html(base, mk({ kind: 'custom', rebuildAge: 50, elec: 1.2e6 }));
        check('A3 グラフの縦軸は全物件4,000万円まで（超える物件だけ伸ばす）', ax(h50) === four && ax(h75) === four && ax(hu) === four && ax(big).startsWith('0 2,000 4,000 6,000 8,000'), `${ax(h50)} / ${ax(big)}`); }
      check('A3 目安の築年数を過ぎた中古', ho.includes('目安（築50年）を過ぎています') && !ho.includes('建て替え？')); }
    const html = A3.buildA3Html({ wins: [], dayNames: [], monthly: Array.from({ length: 12 }, (_, k) => ({ mo: k + 1, cost: 0 })), loss: [], lossTot: 1, lossMax: 1, envTotal: 1, ua: 0.5, buy: [], badges: [], q: { perim: 30, eave: 6, floors: 2 }, optNote: '', price: '<img src=x onerror=alert(1)>', perfLine: '', gradeName: '', fileTitle: 't', sub: '', staff: '', date: '' }, m);
    check('A3 注記の年数は計算と同じ', html.includes(`${m.Y}年後の工事は${m.Y}年の計に含みません`) && html.includes('15年後') && !/\d年目/.test(html.replace(/>1年目</g, '')));
    { const base = { wins: [], dayNames: [], monthly: Array.from({ length: 12 }, (_, k) => ({ mo: k + 1, cost: 0 })), loss: [], lossTot: 1, lossMax: 1, envTotal: 1, ua: 0.5, buy: [], badges: [], q: { perim: 30, eave: 6, floors: 2 }, optNote: '', price: 32, perfLine: '', gradeName: '', fileTitle: 't', sub: '', staff: '', date: '' };
      const h2 = A3.buildA3Html({ ...base, cond: { tH: 20, tC: 27, copH: 4, copC: 4, h1: 11, h2: 4, c1: 6, c2: 9 } }, m);
      check('A3 冷暖房費の前提（設定温度・COP・期間）を書く', h2.includes('設定温度は暖房20℃・冷房27℃') && h2.includes('COPは暖房4・冷房4') && h2.includes('暖房11〜4月・冷房6〜9月') && h2.includes('家全体を冷暖房'));
      check('A3 UA値は概算と書く', h2.includes('概算UA値') && !/[^算]UA値/.test(h2));
      check('A3 前提の値は数字だけを出す', !A3.buildA3Html({ ...base, cond: { tH: '<b>x', tC: 27 } }, m).includes('<b>x')); }
    check('A3 電気の単価は数字だけを出す', !html.includes('<img src=x'));
    check('A3 毎月の返済は万円・小数1桁', /毎月 約\d+\.\d万円/.test(html));
    // 新築は建築年割引（10%）の対象
    const qn = A3.quakeOf({ fireAmt: 20e6, struct: 'ro', used: false });
    check('A3 地震保険 新築は建築年割引', qn.disc === 0.1 && qn.year === Math.round(41100 * 0.9), qn.year);
    const qu = A3.quakeOf({ fireAmt: 20e6, struct: 'ro', used: true, after1981: false });
    check('A3 地震保険 1981年5月以前の中古は割引なし', qu.disc === 0 && qu.year === 41100, qu.year);
  }
  { // ガラスの入射角特性
    const { glassAngle, GLASS_DIFFUSE } = await import('./sun.js');
    const g = (deg) => glassAngle(Math.cos((deg * Math.PI) / 180));
    check('ガラスの入射角：正面は1、真横は0', Math.abs(g(0) - 1) < 1e-3 && g(90) < 1e-9);
    check('ガラスの入射角：60°で約0.89、80°で約0.47', Math.abs(g(60) - 0.89) < 0.01 && Math.abs(g(80) - 0.47) < 0.01, [g(60), g(80)]);
    let ok2 = true; for (let d = 0; d < 90; d++) if (g(d + 1) > g(d) + 1e-9) ok2 = false;
    check('ガラスの入射角：斜めになるほど小さくなる', ok2);
    let sInt = 0; const n = 20000; for (let k = 0; k < n; k++) { const t = ((k + 0.5) / n) * Math.PI / 2; sInt += glassAngle(Math.cos(t)) * Math.cos(t) * Math.sin(t) * (Math.PI / 2 / n); }
    check('ガラスの入射角：散乱光の値は同じ式の全方向の平均', Math.abs(2 * sInt - GLASS_DIFFUSE) < 0.002, 2 * sInt);
  }
// 画面側のファイル（このテストでは読み込まないもの）の構文チェック。エラーがあると公開されず、開かなくなるのを防ぐ
// 周辺の家から見る：計画建物の方を向いた壁と、その壁の上の位置（外周の向きが逆でも同じ結果）
{
  const house = [[-4, 6], [4, 6], [4, 14], [-4, 14]]; // 道路をはさんだ北側の家（南の壁は y=6）
  for (const [nm, r] of [['反時計回り', house], ['時計回り', house.slice().reverse()]]) {
    const f = facingWall(r, [1, 0]);
    check(`向かいの家の壁（${nm}）は南向き`, !!f && near(f.normalAz, 180, 0.01) && near(f.y, 6, 1e-9) && near(f.x, 1, 1e-9), f && `向き${f.normalAz.toFixed(0)}° 位置(${f.x.toFixed(2)}, ${f.y.toFixed(2)})`);
    const w = f && placeWindow(r, f.normalAz, f.pos, f.edge);
    check(`置いた位置は壁の0.3m外（${nm}）`, !!w && near(w.x, 1, 1e-6) && near(w.y, 5.7, 1e-6), w && `(${w.x.toFixed(2)}, ${w.y.toFixed(2)})`);
  }
  const far = facingWall(house, [30, 0]); // 斜め向こう：東の壁の、端から0.6m内側に置く
  check('壁の端から0.6m離して置く', !!far && near(far.normalAz, 90, 0.01) && near(far.x, 4, 1e-9) && near(far.y, 6.6, 1e-9), far && `向き${far.normalAz.toFixed(0)}° (${far.x.toFixed(2)}, ${far.y.toFixed(2)})`);
  check('家の中の点には向いた壁がない', facingWall(house, [0, 10]) === null);
  { // 高さの足りない部分の壁は外す：南の壁を使えないことにすると、次に近い向いた壁（なければ null）
    const f2 = facingWall(house, [10, 0], 0.6, (x, y, az) => !near(az, 180, 1));
    check('使えない壁を外して選ぶ', !!f2 && near(f2.normalAz, 90, 0.01), f2 && `向き${f2.normalAz.toFixed(0)}°`);
    check('使える壁がなければ null', facingWall(house, [1, 0], 0.6, () => false) === null);
  }
  for (const [nm, r] of [['反時計回り', house], ['時計回り', house.slice().reverse()]]) { // 壁に沿って動かす：端まで来たら隣の壁へ
    const f = facingWall(r, [0, 0]); // 南の壁の真ん中（x=0）
    const a = walkWall(r, f.edge, f.pos, 0.5), wa = placeWindow(r, a.normalAz, a.pos, a.edge); // 外から見て右へ：南の壁を外から（北向きに）見ると右は東
    check(`壁に沿って右へ0.5m（${nm}）`, !a.hop && near(wa.x, 0.5, 1e-6) && near(wa.y, 5.7, 1e-6), `(${wa.x.toFixed(2)}, ${wa.y.toFixed(2)})`);
    { let c = { edge: f.edge, pos: f.pos, end: false }; for (let k = 0; k < 40 && !c.end; k++) c = walkWall(r, c.edge, c.pos, 0.5, 0.3, true); check(`壁の端で止まる（${nm}）`, c.end === true && c.edge === f.edge); }
    let c = { edge: f.edge, pos: f.pos }, hops = 0;
    for (let k = 0; k < 12 && !hops; k++) { c = walkWall(r, c.edge, c.pos, 0.5); if (c.hop) hops++; }
    const wc = placeWindow(r, c.normalAz, c.pos, c.edge);
    check(`端まで来たら隣（東）の壁へ（${nm}）`, hops === 1 && near(c.normalAz, 90, 0.01) && near(wc.x, 4.3, 1e-6) && near(wc.y, 6.3, 1e-6), `向き${c.normalAz.toFixed(0)}° (${wc.x.toFixed(2)}, ${wc.y.toFixed(2)})`);
    let l = { edge: f.edge, pos: f.pos }; hops = 0;
    for (let k = 0; k < 12 && !hops; k++) { l = walkWall(r, l.edge, l.pos, -0.5); if (l.hop) hops++; }
    check(`左へ進むと西の壁へ（${nm}）`, hops === 1 && near(l.normalAz, 270, 0.01), `向き${l.normalAz.toFixed(0)}°`);
  }
  { // 室内から直接見える窓だけ、壁に穴をあける。L字の建物：南へ出っ張った部分（x 6〜10・y -6〜0）と本体（x 0〜10・y 0〜8）
    const L = [[0, 0], [6, 0], [6, -6], [10, -6], [10, 8], [0, 8]], eye = [2, 0.2]; // 本体の南の壁（y=0）のすぐ内側に立つ
    check('目の前の窓は室内から見える', seenFromInside(L, eye, 2.5, 0, 180));
    check('同じ部屋の北の壁の窓も見える', seenFromInside(L, eye, 4, 8, 0));
    check('出っ張りの西の壁（外から見ている窓）は穴にしない', !seenFromInside(L, eye, 6, -3, 270));
    check('出っ張りの東の壁（手前の壁に隠れる窓）は穴にしない', !seenFromInside(L, [2, 1], 10, -3, 90));
    check('時計回りの外周でも同じ', seenFromInside(L.slice().reverse(), eye, 2.5, 0, 180) && !seenFromInside(L.slice().reverse(), [2, 1], 10, -3, 90));
  }
  { // 室内の日だまり：4m角の部屋（x 0〜4・y 0〜4）の南の壁（y=0）の窓。床は高さ0、マスの中心は高さ1.5m
    const room = [[0, 0], [4, 0], [4, 4], [0, 4]], cell = { x: 2, y: 0, z: 1.5, hw: 0.1, hh: 0.1, normalAz: 180 };
    const f = sunPatch(cell, { azimuth: 180, altitude: 45 }, room, 0); // 真南・高さ45°：窓から1.5m奥の床
    const cy = f && f.pts.reduce((t, p) => t + p[1], 0) / 4, cx = f && f.pts.reduce((t, p) => t + p[0], 0) / 4;
    check('高い太陽は床に当たる（窓から1.5m奥）', !!f && f.on === 'floor' && near(cx, 2, 1e-9) && near(cy, 1.5, 1e-9) && f.pts.every((p) => p[2] === 0), f && `${f.on} (${cx.toFixed(2)}, ${cy.toFixed(2)})`);
    const w = sunPatch(cell, { azimuth: 180, altitude: 10 }, room, 0); // 低い太陽：床より先に北の壁（y=4）に当たる。高さ 1.5−4×tan10°
    const wz = w && w.pts.reduce((t, p) => t + p[2], 0) / 4;
    check('低い太陽は奥の壁に当たる', !!w && w.on === 'wall' && w.pts.every((p) => near(p[1], 4, 1e-9)) && near(wz, 1.5 - 4 * Math.tan((10 * Math.PI) / 180), 1e-9), w && `${w.on} 高さ${wz.toFixed(2)}`);
    const e = sunPatch(cell, { azimuth: 135, altitude: 20 }, room, 0); // 南東の太陽：光は北西へ進み、西の壁（x=0）に当たる
    check('斜めの太陽は横の壁に当たる', !!e && e.on === 'wall' && e.pts.every((p) => near(p[0], 0, 1e-9)), e && `${e.on} x=${e.pts[0][0].toFixed(2)}`);
    const pz = sunPatch(cell, { azimuth: 180, altitude: 45 }, room, 0, [[[0, 1], [4, 1]]]); // 窓から1m奥に間仕切り：床（1.5m奥）より先に当たる
    check('間仕切りで日だまりが止まる', !!pz && pz.on === 'wall' && pz.pts.every((p) => near(p[1], 1, 1e-9)) && near(pz.pts.reduce((t, p) => t + p[2], 0) / 4, 0.5, 1e-9), pz && pz.on);
    const ez = sunPatch(cell, { azimuth: 150, altitude: 12 }, room, 0, [[[2.3, 1], [2.5, 1]]]); // 短い間仕切りの端：はみ出す角は端に寄せる
    check('間仕切りの日だまりは端からはみ出さない', !ez || ez.on !== 'wall' || ez.pts[0][1] !== 1 || ez.pts.every((p) => p[1] !== 1 || (p[0] >= 2.3 - 1e-9 && p[0] <= 2.5 + 1e-9)), ez && JSON.stringify(ez.pts.map((p) => p.map((v) => +v.toFixed(2)))));
    check('ドアの開口（間仕切りのない所）は通る', sunPatch(cell, { azimuth: 180, altitude: 45 }, room, 0, [[[0, 1], [1.5, 1]], [[2.5, 1], [4, 1]]])?.on === 'floor');
    check('夜は日だまりなし', sunPatch(cell, { azimuth: 180, altitude: -5 }, room, 0) === null);
  }
  check('外周までの距離', near(ringDistance(house, [1, 0]), 6, 1e-9) && near(ringDistance(house, [7, 2]), 5, 1e-9));
}

{
  const { execFileSync } = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const here = path.dirname(new URL(import.meta.url).pathname), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-'));
  for (const f of ['features.js', 'view3d.js', 'app.js', 'a3report.js', 'shadow.js', 'sun.js']) {
    const t = path.join(tmp, f.replace('.js', '.mjs')); fs.copyFileSync(path.join(here, f), t);
    let err = ''; try { execFileSync(process.execPath, ['--check', t], { stdio: 'pipe' }); } catch (e) { err = String(e.stderr || e.message).split('\n').slice(0, 4).join(' / '); }
    check(`構文 ${f}`, !err, err);
  }
}

// 敷地の形を、入力した辺の長さ・面積に合わせる
{
  const { fitSite } = await import('./shadow.js');
  // おおよそで囲んだ四角（約10.3×14.6m）を、間口10m・奥行15m・面積150㎡に合わせる → 長方形になる
  const q0 = [[0.2, -0.1], [10.4, 0.3], [10.1, 14.8], [-0.3, 14.5]];
  const a = fitSite(q0, [10, 15, 10, 15], 150);
  check('敷地：4辺と面積に合わせる', a.lens.every((v, i) => near(v, [10, 15, 10, 15][i], 0.002)) && near(a.area, 150, 0.01), `${a.lens.map((v) => v.toFixed(3)).join('・')}m ${a.area.toFixed(3)}㎡`);
  check('敷地：位置はほぼそのまま', a.xy.every((p, i) => Math.hypot(p[0] - q0[i][0], p[1] - q0[i][1]) < 0.8), a.xy.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' '));
  // 面積だけ：辺は成り行きで、面積が合う
  const b = fitSite(q0, [null, null, null, null], 160);
  check('敷地：面積だけ合わせる', near(b.area, 160, 0.01), `${b.area.toFixed(3)}㎡`);
  // 1辺だけ（間口）：その辺だけ合い、ほかの角はほとんど動かない
  const c = fitSite(q0, [9.5, null, null, null], null);
  check('敷地：1辺だけ合わせる', near(c.lens[0], 9.5, 0.002) && Math.hypot(c.xy[2][0] - q0[2][0], c.xy[2][1] - q0[2][1]) < 0.05, `${c.lens[0].toFixed(3)}m`);
  // 時計回りに囲んだ敷地・5角形でも合う
  const p0 = [[0, 0], [0, 12], [6, 15], [11, 12], [11, 0]];
  const d = fitSite(p0, [12, null, null, 12, 11], 150);
  check('敷地：5角形・時計回り', near(d.lens[0], 12, 0.002) && near(d.lens[4], 11, 0.002) && near(d.area, 150, 0.01), `${d.lens.map((v) => v.toFixed(2)).join('・')}m ${d.area.toFixed(2)}㎡`);
  // 合わない数字（3辺が10mの三角形で面積60㎡）：いちばん近い形（どちらもぴったりにはならない）
  const e = fitSite([[0, 0], [10, 0], [5, 8.7]], [10, 10, 10], 60);
  check('敷地：合わない数字は近い形', Number.isFinite(e.area) && e.area > 43 && e.area < 60, `${e.lens.map((v) => v.toFixed(2)).join('・')}m ${e.area.toFixed(2)}㎡`);
}

// へこんだ所のバルコニー：壁のある横の面には手すりを付けない
{
  const { attachPieces } = await import('./shadow.js');
  // 反時計回りの外周。右上（x 6〜10、y 4〜8）がへこんでいて、へこみの底の壁（y=4 の x 6〜10）にバルコニーを付ける
  const L = [[0, 0], [10, 0], [10, 4], [6, 4], [6, 8], [0, 8]];
  const e = L.findIndex((p, i) => { const q = L[(i + 1) % L.length]; return p[1] === 4 && q[1] === 4; });
  const pcs = attachPieces(L, e, 0.5, 4, 1.5, 'balcony', 3, 1.1);
  const rails = pcs.slice(1);
  check('へこみのバルコニー：壁側の横の手すりなし', rails.length === 2, `手すり ${rails.length}枚（前と、壁のない横）`);
  const flat = attachPieces([[0, 0], [10, 0], [10, 8], [0, 8]], 0, 0.5, 4, 1.5, 'balcony', 3, 1.1);
  check('ふつうのバルコニー：手すり3面', flat.length === 4, `部品 ${flat.length}`);
  const pp = attachPieces(L, e, 0.5, 4, 1.5, 'parapet', 3, 0.6);
  check('へこみのパラペット：壁側の立ち上がりなし', pp.length === 2, `立ち上がり ${pp.length}面`);
  const pf = attachPieces([[0, 0], [10, 0], [10, 8], [0, 8]], 0, 0.5, 4, 1.5, 'parapet', 3, 0.6);
  check('ふつうのパラペット：立ち上がり3面', pf.length === 3, `立ち上がり ${pf.length}面`);
}

// 部屋ごとの室温：部屋の切り分け・ドアの読み取り・室温の計算
{
  const RM = await import('./rooms.js');
  const ring = [[0, 0], [9.1, 0], [9.1, 6.37], [0, 6.37]];
  const p1 = [[[5.46, 0], [5.46, 2.0]], [[5.46, 2.8], [5.46, 6.37]], [[5.46, 3.64], [7.28, 3.64]], [[8.1, 3.64], [9.1, 3.64]]];
  const p2 = [[[4.55, 0], [4.55, 2.5]], [[4.55, 3.3], [4.55, 6.37]], [[4.55, 3.64], [5.5, 3.64]], [[6.3, 3.64], [9.1, 3.64]]];
  const R = RM.detectRooms([{ k: 0, xy: ring, parts: p1, h: 2.9 }, { k: 1, xy: ring, parts: p2, h: 2.9 }], { names: [{ k: 0, x: 2, y: 3, name: 'LDK' }, { k: 0, x: 7, y: 5, name: '階段' }, { k: 0, x: 7, y: 1, name: 'トイレ' }, { k: 1, x: 2, y: 3, name: '洋室' }, { k: 1, x: 7, y: 1, name: '洋室' }] });
  check('部屋の切り分け：1階3部屋・2階3部屋', R.rooms.filter((r) => r.k === 0).length === 3 && R.rooms.filter((r) => r.k === 1).length === 3, R.rooms.map((r) => `${r.k + 1}階${r.label}${r.area.toFixed(1)}㎡`).join('・'));
  check('少し傾いた間仕切りの切れ目もドアとして読む', RM.findGaps(ring, [[[5.46, 0], [5.4601, 2.0]], [[5.4602, 2.8], [5.4605, 6.37]]]).some((g) => g.kind === 'door'));
  check('間仕切りの切れ目をドアとして読む（4か所）', R.doors.length === 4, R.doors.map((d) => d.w.toFixed(2)).join('・'));
  check('チラシの「洋室」は広い順に寝室1・寝室2', R.rooms.find((r) => r.name === '寝室1')?.area > R.rooms.find((r) => r.name === '寝室2')?.area);
  { const rg = [[0, 0], [6, 0], [6, 4], [0, 4]];
    const T3 = RM.detectRooms([{ k: 0, xy: rg, parts: [], h: 2.9 }, { k: 1, xy: rg, parts: [[[2, 0], [2, 4]]], h: 2.9 }], { names: [{ k: 0, x: 3, y: 2, name: 'LDK' }, { k: 1, x: 1, y: 2, name: '階段' }, { k: 1, x: 4, y: 2, name: 'ホール' }] });
    check('上の階の階段の下（LDKの中の階段）も上下が開いている', T3.links.some((L) => L.vert && L.openA > 0 && T3.rooms[L.hi].name === '階段'), T3.links.filter((L) => L.vert).map((L) => `${T3.rooms[L.lo].name}→${T3.rooms[L.hi].name} ${L.openA.toFixed(1)}㎡`).join('・'));
  }
  { const rg = [[0, 0], [8, 0], [8, 4], [0, 4]], dz = [[5, 2], [8, 2], [8, 4], [5, 4]], w = [[[5, 2], [8, 2]], [[5, 4], [5, 2]]];
    const D = RM.detectRooms([{ k: 0, xy: rg, parts: [], h: 2.9 }, { k: 1, xy: rg, parts: w, deads: [dz], holes: [[[4, 1], [7, 1], [7, 3], [4, 3]]], h: 2.9 }], { names: [] }), d = D.rooms.find((r) => r.dead), L = D.links.find((q) => q.vert && q.hi === d?.id);
    { const V = RM.detectRooms([{ k: 0, xy: rg, parts: [], h: 2.9 }, { k: 1, xy: rg, parts: [[[4, 0], [4, 4]]], holes: [[[0.02, 0.02], [3.98, 0.02], [3.98, 3.98], [0.02, 3.98]]], h: 2.9 }], { names: [{ k: 0, x: 2, y: 2, name: 'LDK' }] }), q = V.rooms.filter((r) => r.k === 1), L2 = V.links.find((z) => z.vert && z.openA > 0);
      check('吹き抜けの上の階の部分は、名前がなければ「吹き抜け」になり、下の部屋とつながる', q.find((r) => r.lx < 4)?.name === RM.VOID && !q.find((r) => r.lx > 4)?.name && L2?.openA > 14, q.map((r) => `${r.label || r.name || 'なし'}${r.area.toFixed(1)}㎡`).join('・')); }
    check('デッドスペース：部屋から分かれ、名前の推定・ドア・吹き抜けの対象にならない', D.rooms.length === 3 && d?.name === RM.DEAD && Math.abs(d.area - 6) < 0.3 && !D.doors.length && L?.openA === 0 && L.vA > 5 && RM.roomKind(d.name) === 'dead' && D.rooms.filter((r) => r.name === 'LDK').length === 1, D.rooms.map((r) => `${r.k + 1}階${r.label}${r.area.toFixed(1)}㎡`).join('・'));
  }
  check('階段の上は上下の階が開いている', R.links.some((L) => L.vert && L.openA > 0 && R.rooms[L.lo].name === '階段'));
  { // 手で描いたドア：切れ目のない壁の途中・広い切れ目
    const rg = [[0, 0], [8, 0], [8, 5], [0, 5]];
    const A = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]]], mdoors: [[[4, 2], [4, 2.8]]], h: 2.9 }]);
    check('手で描いたドア：続いた壁の途中でも2部屋をつなぐ', A.rooms.length === 2 && A.doors.length === 1 && A.doors[0].man && Math.abs(A.doors[0].w - 0.8) < 0.01, `部屋${A.rooms.length}・ドア${A.doors.length}`);
    const N = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]]], mdoors: [[[4, 2], [4, 2.45]]], h: 2.9 }, { k: 1, xy: rg, parts: [[[4, 0], [4, 5]]], h: 2.9 }], { names: [{ k: 0, x: 2, y: 2, name: 'ホール' }, { k: 0, x: 6, y: 2, name: '階段' }, { k: 1, x: 2, y: 2, name: '寝室1' }, { k: 1, x: 6, y: 2, name: 'LDK' }], doors: [{ k: 0, x: 4, y: 2.2, t: 'none', st: 'auto' }] });
    check('手で描いたドアを「仕切らない」：続いた壁でも1つの部屋になる', N.rooms.filter((r) => r.k === 0).length === 1 && N.doors.length === 0, `1階${N.rooms.filter((r) => r.k === 0).length}部屋`);
    check('1つになった部屋に、ホールと階段の両方の名前が残る', N.rooms[0].name === 'ホール' && N.rooms[0].marks.map((m) => m.name).join() === '階段' && N.rooms.filter((r) => r.k === 1).every((r) => !r.marks.length));
    { const G = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]]], mdoors: [[[4, 2], [4, 2.45]]], h: 2.9 }], { names: [{ k: 0, x: 2, y: 2, name: 'ホール' }, { k: 0, x: 6, y: 2, name: '収納' }], doors: [{ k: 0, x: 4, y: 2.2, t: 'none', st: 'auto' }] });
      check('「仕切らない」で1つになった収納の名前も残る', G.rooms.length === 1 && G.rooms[0].name === 'ホール' && G.rooms[0].merged && G.rooms[0].marks.map((m) => m.name).join() === '収納'); }
    { const G = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]]], mdoors: [[[4, 2], [4, 2.45]]], h: 2.9 }, { k: 1, xy: rg, parts: [], h: 2.9 }], { names: [{ k: 0, x: 6, y: 2, name: '階段' }, { k: 0, x: 2, y: 2, name: 'LDK' }, { k: 1, x: 2, y: 2, name: 'ホール' }], doors: [{ k: 0, x: 4, y: 2.2, t: 'none', st: 'auto' }] });
      const q = G.rooms[0]; check('LDKと1つになった階段は、入れた順によらずLDKとして扱う', q.name === 'LDK' && q.key === '0:LDK:1' && q.key0 === '0:階段:1' && q.marks.map((m) => m.name).join() === '階段' && G.links.some((L) => L.vert && L.openA > 0));
      const rc = RM.moveAcKeys({ mode: 'room', ac: { '0:階段:1': { on: true, hm: 'x' }, '0:LDK:1': { on: false } }, wpos: { '0:階段:1': { pos: 5 } }, whole: ['0:階段:1', '1:ホール:1'] }, G.rooms);
      check('保存済みのエアコンの設定を、新しい部屋名へ引き継ぐ', rc.ac['0:LDK:1'].hm === 'x' && !rc.ac['0:階段:1'] && rc.wpos['0:LDK:1'].pos === 5 && rc.whole.join() === '0:LDK:1,1:ホール:1');
      rc.ac['0:階段:1'] = { on: false }; RM.moveAcKeys(rc, G.rooms); check('引き継ぎは1回だけ', rc.ac['0:LDK:1'].on === true); }
    check('ホールと1つになった階段も、真上の部屋とだけ上下が開いている', N.links.filter((L) => L.vert && L.openA > 0).map((L) => N.rooms[L.hi].name).join() === 'LDK');
    { // 部屋の外周：点で接する所があっても、外周の線が斜めに欠けない（囲む面積が部屋の広さと合い、辺はすべて縦か横）
      const F1 = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]], [[0, 2.5], [8, 2.5]], [[4, 2.5], [5.5, 2.5]]], mdoors: [[[4, 0.8], [4, 1.25]], [[5.2, 2.5], [5.65, 2.5]], [[4, 3.4], [4, 3.85]]], h: 2.9 }], { doors: [[4, 1.03], [5.43, 2.5], [4, 3.63]].map(([x, y]) => ({ k: 0, x, y, t: 'none', st: 'auto' })) });
      const ar = (q) => Math.abs(q.reduce((s2, p, i2) => { const n2 = q[(i2 + 1) % q.length]; return s2 + p[0] * n2[1] - n2[0] * p[1]; }, 0)) / 2;
      check('部屋の外周の線が斜めに欠けない', F1.rooms.every((r) => ar(r.outline) > r.area - 0.05 && r.outline.every((p, i2) => { const n2 = r.outline[(i2 + 1) % r.outline.length]; return Math.abs(p[0] - n2[0]) < 1e-6 || Math.abs(p[1] - n2[1]) < 1e-6; })), F1.rooms.map((r) => `${r.area.toFixed(1)}/${ar(r.outline).toFixed(1)}㎡`).join('・'));
    }
    const E2 = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 2.5], [4, 5]]], mdoors: [[[2, 2.5], [4, 2.5]], [[4, 2.5], [6, 2.5]], [[6, 2.5], [8, 2.5]], [[0, 2.5], [2, 2.5]]], h: 2.9 }], { doors: [{ k: 0, x: 5, y: 2.5, t: 'none', st: 'auto' }] });
    check('「仕切らない」のドアは、となりのドアの端をあけない', E2.rooms.length === 2, `部屋${E2.rooms.length}`);
    const D2 = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 5]]], mdoors: [[[4, 1], [4, 1.9]], [[4, 1.9], [4, 1]], [[4, 1], [4, 1.9]], [[4, 1.5], [4, 2.8]], [[4, 3.5], [4, 4.3]]], h: 2.9 }]);
    check('同じ場所に二重に描いたドアは1つにまとめ、一部の重なりは知らせる', D2.allDoors.length === 3 && D2.doors.length === 3 && D2.allDoors.map((d) => d.over.join()).join('/') === '2/1/', D2.allDoors.map((d) => `${d.n}:${d.w.toFixed(1)}m`).join('・'));
    const B0 = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 2]]], h: 2.9 }]);
    const B = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 2]]], mdoors: [[[4, 2], [4, 5]]], h: 2.9 }]);
    check('手で描いたドア：3mの切れ目（自動では読まない）で部屋を分ける', B0.rooms.length === 1 && B.rooms.length === 2 && B.doors.length === 1, `描く前${B0.rooms.length}部屋→${B.rooms.length}部屋`);
    const C2 = RM.detectRooms([{ k: 0, xy: rg, parts: [[[4, 0], [4, 2]], [[4, 2.8], [4, 5]]], mdoors: [[[4, 2], [4, 2.8]]], h: 2.9 }]);
    check('手で描いたドア：自動で読んだ切れ目と重なれば1つにまとめる', C2.allDoors.length === 1 && C2.allDoors[0].man, `ドア${C2.allDoors.length}`);
  }
  check('部屋名の読み取り', RM.nameFromLabel('LDK16.5帖') === 'LDK' && RM.nameFromLabel('WIC') === 'WIC' && RM.nameFromLabel('WC') === 'トイレ' && RM.nameFromLabel('洋室') === '洋室');
  { // 左上だけ出っ張ったLDK：西の壁のエアコンは、その高さの実際の壁に付く（囲む長方形の端＝建物の外に置かない）
    const L = { outline: [[1, 0], [8, 0], [8, 5], [0, 5], [0, 4], [1, 4]] }, p = RM.acSpot(L, 'w', 2), q = RM.acSpot(L, 'w', 4.5), s = RM.acSpot(L, 'w', 4.5, 1), n = RM.acSpot(L, 'n', 0.1);
    check('凹凸のある部屋のエアコンは実際の壁に付く', p.c === 1 && p.v === 2 && q.c === 0 && q.v === 4.5 && s.c === 1 && s.v === 3.55 && n.c === 5 && n.v === 0.45, JSON.stringify([p, q, s, n]));
    check('部屋の壁の向き', RM.roomEdges(L).map((e) => e.w + e.c).sort().join() === 'e8,n5,s0,s4,w0,w1');
  }
  { // 建物だけが動いてドアが取り残されたとき：ドアを壁の位置へ合わせ直す
    const W = { 0: [[[0, 0], [8, 0]], [[8, 0], [8, 6]], [[8, 6], [0, 6]], [[0, 6], [0, 0]], [[3, 0], [3, 2]], [[3, 2.8], [3, 6]], [[3, 4], [5, 4]], [[5.9, 4], [8, 4]]] }, D0 = [{ k: 0, a: [3, 2], b: [3, 2.8] }, { k: 0, a: [5, 4], b: [5.9, 4] }];
    const t = 0.11, sh = ([x, y]) => [x * Math.cos(t) - y * Math.sin(t) + 0.4, x * Math.sin(t) + y * Math.cos(t) - 0.3], r = RM.fitDoors(W, D0.map((d) => ({ k: 0, a: sh(d.a), b: sh(d.b) })));
    const e = Math.max(...D0.flatMap((d) => [d.a, d.b]).map((p) => { const q = r.fn(sh(p)); return Math.hypot(q[0] - p[0], q[1] - p[1]); }));
    check('ずれたドアを壁に合わせ直す', r.off.length === 2 && e < 0.02, `${e.toFixed(4)}m`);
    { const Z = RM.detectRooms([{ k: 0, xy: [[0, 0], [8.03, 0], [8.03, 5.04], [0, 5.04]], parts: [[[3.07, 0], [3.07, 5.04]], [[3.07, 2.52], [8.03, 2.52]]], h: 2.7 }]), sum = Z.rooms.reduce((v, q) => v + q.area, 0), ex = [3.07 * 5.04, 4.96 * 2.52, 4.96 * 2.52];
      check('部屋の面積：合計が外周の面積と合う（壁の中心線まで）', Math.abs(sum - 8.03 * 5.04) < 0.6, sum.toFixed(2)); check('部屋の面積：どの部屋も寸法と4%以内', Z.rooms.slice().sort((p, q) => q.area - p.area).every((q, i) => Math.abs(q.area / ex[i] - 1) < 0.04), Z.rooms.map((q) => q.area.toFixed(2)).join()); }
    check('壁の上のドアはずれと見なさない', RM.fitDoors(W, D0) === null);
  }
  { // 階段の範囲：ホールと「仕切らない」でつながっていても、階段の所だけ
    const f = { k: 0, xy: [[0, 0], [6, 0], [6, 5], [0, 5]], parts: [[[2, 0], [2, 5]]], mdoors: [[[2, 2], [6, 2]]], h: 2.7 }, a = (r) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    const s = RM.stairRings({ ...f, mdoors: [[[2, 2], [4, 2]], [[4, 2], [6, 2]]] }, [{ k: 0, x: 4, y: 1, name: '階段' }, { k: 0, x: 4, y: 4, name: 'ホール' }]);
    check('階段の範囲は階段の所だけ（ホールは入らない）', s.length === 1 && Math.abs(a(s[0]) - 8) < 0.9 && s[0].every(([x, y]) => x > 1.9 && y < 2.1), s.map((r) => a(r).toFixed(1)).join());
    check('区切られていない広い所は階段の範囲にしない', RM.stairRings({ ...f, parts: [], mdoors: [] }, [{ k: 0, x: 4, y: 1, name: '階段' }]).length === 0);
  }
  check('エアコンの能力の目安：12㎡（約7.4畳）→8畳用2.5kW', RM.acFor(12)[1] === 2.5);
  { // 人と調理の発熱（建築研究所の標準の生活スケジュール・人体発熱の式）
    const sum = (a) => a.reduce((t, v) => t + v, 0), p4 = RM.briRow(RM.BRI_PEOPLE, 4), v4 = RM.briRow(RM.BRI_COOK_VAPOR, 4);
    check('4人世帯：1日のべ約65人・時間、夜は4人、14時台は0人', Math.abs(sum(p4) - 65.2) < 0.3 && p4[2] === 4 && p4[14] === 0, `${sum(p4).toFixed(1)}人・時間`);
    check('調理の水蒸気：4人世帯で1日 約58g', Math.abs(sum(v4) - 57.7) < 0.5, `${sum(v4).toFixed(1)}g`);
    { const g4 = RM.briHouseGain(4, 120.08), g6 = RM.briHouseGain(6, 120.08), g0 = RM.briHouseGain(0, 120.08), big = RM.briHouseGain(4, 240.16);
      check('家電・調理・照明：4人世帯・120㎡で1日 約8.2kWh、5人以上は4人と同じ、0人は0、照明は床面積で増える', Math.abs(sum(g4) - 8200) < 150 && sum(g6) === sum(g4) && sum(g0) === 0 && sum(big) > sum(g4) + 2500, `${(sum(g4) / 1000).toFixed(2)}kWh・平均${(sum(g4) / 24).toFixed(0)}W`); }
    check('人数：0人は0、6人は4人の1.5倍', sum(RM.briRow(RM.BRI_PEOPLE, 0)) === 0 && Math.abs(sum(RM.briRow(RM.BRI_PEOPLE, 6)) - sum(p4) * 1.5) < 1e-9);
    check('1人の発熱：24℃で顕熱63W・潜熱56W、27℃で51W・68W、20℃で79W・40W', RM.psnS(24) === 63 && RM.psnL(24) === 56 && RM.psnS(27) === 51 && RM.psnL(27) === 68 && RM.psnS(20) === 79 && RM.psnL(20) === 40);
  }
  { // パイプファン
    const f = RM.okFan({ q: 100 }), f2 = RM.okFan({ q: 9999, tm: 'x', op: [22, 6] });
    check('パイプファン100㎥/hは約33W/K', Math.abs(RM.fanG(f) - 33.3) < 0.1 && f2.q === 100 && f2.tm === 'ac');
    check('ファンの時間：エアコンと同じ・24時間・夜をまたぐ時間帯・止める', RM.fanRuns(f, 3, 1) && !RM.fanRuns(f, 3, 0) && RM.fanRuns({ ...f, tm: 'all' }, 3, 0) && RM.fanRuns({ ...f2, tm: 'hm' }, 3, 0) && !RM.fanRuns({ ...f2, tm: 'hm' }, 12, 1) && !RM.fanRuns({ ...f, tm: 'all', off: true }, 3, 1));
  }
  // 2部屋（閉めたドアでつながる）。外気温0℃、Aだけエアコン（暖房20℃、0〜24時）
  const temp = new Float32Array(8760).fill(0);
  const M = { n: 2, rooms: [{ id: 0, name: 'LDK' }, { id: 1, name: '寝室1' }], doors: [{ id: 0, r1: 0, r2: 1, t: 'swing', st: 'closed' }], UA: [30, 30], C: [2e6, 2e6], vf: [0.5, 0.5], ventH: () => 10, gain: () => 0, links: [{ a: 0, b: 1, G: 20, door: { id: 0, w: 0.8 } }], temp, season: () => ({ heat: true, cool: false }), tH: 20, tC: 27, tUp: 25, ac: [{ r: 0, capH: 5000, capC: 4000, slots: () => true }] };
  const op = RM.simulateRooms({ ...M, mode: 'op' }), fr = RM.simulateRooms({ ...M, mode: 'free' });
  { // 換気の分け方：給気は居室、居室を通った空気は排気の部屋へ。排気の部屋（B）は外気でなく居室の空気が入るので、容積で分けたときより暖かい
    const base = { ...M, links: [], gain: (i, r) => (r === 0 ? 1500 : 0), mode: 'free', season: () => ({ heat: false, cool: false }) };
    const old = RM.simulateRooms({ ...base, ventH: () => 40 });
    const sp = RM.simulateRooms({ ...base, ventH: () => 40, ventM: 40, ventT: 40, vfM: [1, 0], vfX: [0, 1], vfL: [0.5, 0.5], leakH: () => 0 });
    check('換気の分け方：排気の部屋は居室を通った空気が入る', sp.T[1][5000] > old.T[1][5000] + 1 && sp.T[0][5000] < old.T[0][5000], `排気の部屋 ${old.T[1][5000].toFixed(1)}→${sp.T[1][5000].toFixed(1)}℃・居室 ${old.T[0][5000].toFixed(1)}→${sp.T[0][5000].toFixed(1)}℃`);
  }
  { // 換気扇が引く空気をドアのつながりどおりに流す：2部屋で居室→排気の部屋だけなら、居室の平均で入れる計算と同じ結果
    const base = { ...M, links: [], gain: (i, r) => (r === 0 ? 1500 : 0), mode: 'free', season: () => ({ heat: false, cool: false }), ventH: () => 40, ventM: 40, ventT: 40, vfM: [1, 0], vfX: [0, 1], vfL: [0.5, 0.5], leakH: () => 0 };
    const a = RM.simulateRooms(base), b = RM.simulateRooms({ ...base, flows: [{ a: 0, b: 1, f: 1 }] });
    check('換気の通り道：居室→排気の部屋だけなら、今までの計算と同じ', near(a.T[1][5000], b.T[1][5000], 1e-6) && near(a.T[0][5000], b.T[0][5000], 1e-6));
  }
  { // 換気の通り道：居室（発熱あり）→廊下→洗面室。廊下にも居室の空気が入り、洗面室は廊下を通って少し冷めた空気が入る。階段の開口（hole）も通り道になる
    const rooms = [{ id: 0, name: 'LDK' }, { id: 1, name: '廊下' }, { id: 2, name: '洗面室' }], base = { ...M, n: 3, rooms, doors: [], ac: [], UA: [30, 30, 30], C: [2e6, 2e6, 2e6], vf: [1 / 3, 1 / 3, 1 / 3], links: [], gain: (i, r) => (r === 0 ? 1500 : 0), mode: 'free', season: () => ({ heat: false, cool: false }), ventH: () => 40, ventM: 40, ventT: 40, vfM: [1, 0, 0], vfX: [0, 0, 1], vfL: [1 / 3, 1 / 3, 1 / 3], leakH: () => 0 };
    const F = RM.ventFlows(rooms, [{ a: 0, b: 1, door: {} }, { a: 1, b: 2, hole: 1 }], base.vfM, base.vfX), old = RM.simulateRooms(base), nw = RM.simulateRooms({ ...base, flows: F }), t = (y, r) => y.T[r][5000];
    check('換気の通り道：居室→廊下→洗面室の順に流れ、廊下も暖まる', F.length === 2 && near(old.T[1][5000], 0, 0.01) && t(nw, 1) > 5 && t(nw, 0) > t(nw, 1) && t(nw, 1) > t(nw, 2) && t(nw, 2) > 1 && near(t(nw, 0), t(old, 0), 1e-6), `居室 ${t(nw, 0).toFixed(1)}℃・廊下 ${t(old, 1).toFixed(1)}→${t(nw, 1).toFixed(1)}℃・洗面室 ${t(old, 2).toFixed(1)}→${t(nw, 2).toFixed(1)}℃`);
    { // レンジフード：回す時間は外気が余分に入り、居室（給気）が冷える。コンロの部屋には居室の空気が流れてくる
      const sr = rooms[1], hd = RM.hoodOf(rooms, [{ a: 0, b: 1, door: {} }, { a: 1, b: 2, hole: 1 }], sr, base.vfM, 4), hy = RM.simulateRooms({ ...base, flows: F, hood: hd }), at = (y, r, h) => y.T[r][5000 - (5000 % 24) + h];
      check('レンジフード：4人の18時台は約56㎥/h（約19W/K）。回した後は、外気が入る給気の部屋の室温が下がる', near(hd.h[18], 18.99, 0.05) && hd.h[3] === 0 && hd.flows.map((e) => `${e.a}>${e.b}`).join() === '0>1' && at(hy, 0, 20) < at(nw, 0, 20) - 0.5 && RM.hoodOf(rooms, [], null, base.vfM, 4) === null && RM.briHood(0).every((v) => v === 0), `居室の20時 ${at(nw, 0, 20).toFixed(1)}→${at(hy, 0, 20).toFixed(1)}℃・廊下（コンロ） ${at(nw, 1, 20).toFixed(1)}→${at(hy, 1, 20).toFixed(1)}℃`);
    }
    check('換気の通り道：つながりがなければ、居室から換気扇の部屋へじかに流す', RM.ventFlows(rooms, [], base.vfM, base.vfX).map((e) => `${e.a}>${e.b}`).join() === '0>2');
  }
  const tA = op.T[0][5000], tB = op.T[1][5000];
  { // エアコンごとの設定温度：Aだけ23℃にすると、Aは23℃、設定なしなら全体の20℃のまま
    const hi = RM.simulateRooms({ ...M, mode: 'op', ac: [{ ...M.ac[0], tH: 23 }] });
    check('エアコンごとの設定温度：その部屋だけ23℃になる', near(hi.T[0][5000], 23, 0.05) && near(tA, 20, 0.05) && hi.T[1][5000] > tB, `A ${tA.toFixed(1)}→${hi.T[0][5000].toFixed(1)}℃・となり ${tB.toFixed(1)}→${hi.T[1][5000].toFixed(1)}℃`);
  }
  check('エアコンのある部屋は設定温度', Math.abs(tA - 20) < 0.05, `${tA.toFixed(2)}℃`);
  check('エアコンのない部屋は、外気と暖かい部屋の間', tB > 0 && tB < 20 && Math.abs(tB - (20 * 30.4) / (30 + 5 + 30.4)) < 1.5, `${tB.toFixed(2)}℃`);
  check('エアコンなしは外気温に近づく', Math.abs(fr.T[0][5000]) < 0.05 && Math.abs(fr.T[1][5000]) < 0.05, `${fr.T[0][5000].toFixed(2)}℃`);
  { // 冷房の動き：能力の範囲では設定温度。熱の入りが小さい朝は、最小の出力より絞れずに設定より下がる（1℃まで）。能力が足りないと上がる
    const c = { ...M, mode: 'op', temp: new Float32Array(8760).fill(28), season: () => ({ heat: false, cool: true }), tC: 25, gain: (i, r) => (r === 0 && i % 24 >= 12 && i % 24 < 17 ? 900 : 100) }, a = RM.simulateRooms(c).T[0], b = RM.simulateRooms({ ...c, acK: RM.AC_K }).T[0], w = RM.simulateRooms({ ...c, acK: RM.AC_K, ac: [{ ...M.ac[0], capC: 800 }] }).T[0], n = 200 * 24, mn = (y, h0, h1) => { let v = 0; for (let h = h0; h < h1; h++) v += y[n + h]; return v / (h1 - h0); }, lo = Math.min(...Array.from({ length: 24 }, (_, h) => b[n + h]));
    check('冷房：熱の入りが小さい朝は設定より少し下がり（1℃まで）、日中は設定温度', Math.abs(a[n + 5] - 25) < 0.05 && Math.abs(b[n + 15] - 25) < 0.05 && Math.abs(b[n + 16] - 25) < 0.05 && mn(b, 0, 10) < 24.9 && lo >= 24 - 1e-6, `朝の平均 ${mn(b, 0, 10).toFixed(2)}℃（最低 ${lo.toFixed(2)}℃）・16時 ${b[n + 16].toFixed(2)}℃`);
    check('冷房：能力が足りないと、日中は設定温度より上がる', w[n + 16] > 25.5 && w[n + 16] < 28 && mn(w, 0, 10) < 25.05, `能力0.8kW：16時 ${w[n + 16].toFixed(1)}℃`);
    check('エアコンの能力：上限は最大能力（14畳用は冷房5.3・暖房9.5kW、最小0.4kW）。どの大きさも最大は定格以上・最小は定格より小さい', JSON.stringify(RM.acCaps(RM.AC_SIZES[4])) === JSON.stringify({ capC: 5300, capH: 9500, minC: 400 }) && RM.AC_SIZES.every((z) => { const c = RM.acCaps(z); return c.capC >= z[1] * 1000 && c.capH >= z[2] * 1000 && c.minC < z[1] * 1000 && c.minC >= 300; }) && RM.acCool(25.2, 1000, 25, 5300, RM.AC_K, false, 400)[0] === 400);
    const one = (t, run) => RM.acCool(t, 1000, 25, 4000, RM.AC_K, run);
    check('冷房の出力：設定以下は止まったまま・少し上は最小の出力・上がると必要な分・足りないと上限・冷えすぎたら止まる', one(24.9, false)[0] === 0 && one(25.2, false)[0] === 500 && one(24.6, true)[0] === 500 && one(26, false)[0] === 1000 && one(31, false)[0] === 4000 && one(24.0, true)[1] === false && one(24.3, true)[1] === false && one(24.8, true)[1] === true);
  }
  { // サーキュレーターの道と空気の量：LDK→廊下→寝室1・2。閉まったドアの先には送らない
    const P = { rooms: ['LDK', 'ホール', '寝室1', '寝室2'].map((name, id) => ({ id, name })), doors: [{ id: 0, r1: 0, r2: 1 }, { id: 1, r1: 1, r2: 2 }, { id: 2, r1: 3, r2: 1 }] }, L = [2, 3].map((r) => RM.airPath(P, 0, r)), a = RM.airShare(200, L, () => false), b = RM.airShare(200, L, (id) => id === 2);
    check('サーキュレーター：廊下を通って寝室2つに等分', L.join('|') === '0,1|0,2' && a.get(0) === 200 && a.get(1) === 100 && a.get(2) === 100 && b.get(1) === 200 && !b.has(2));
  }
  { // 季節の外の月の冷房（mild）：外が設定温度より暑い時間だけ冷房し、涼しい時間は窓を開ける
    const run = (to) => RM.simulateRooms({ ...M, mode: 'op', temp: new Float32Array(8760).fill(to), season: () => ({ heat: false, cool: true, mild: true }), tC: 25, gain: () => 600 }), hot = run(29), cool = run(20);
    check('季節の外の月：暑い時間だけ冷房', hot.Q[0][5000] < -100 && cool.Q[0][5000] === 0 && cool.T[0][5000] <= 25.01, `29℃ ${Math.round(hot.Q[0][5000])}W・20℃ ${Math.round(cool.Q[0][5000])}W`);
  }
  const small = RM.simulateRooms({ ...M, mode: 'op', ac: [{ r: 0, capH: 300, capC: 300, slots: () => true }] });
  check('能力が足りないと設定温度まで上がらない', small.T[0][5000] < 19, `${small.T[0][5000].toFixed(2)}℃`);
  { // 空気と、熱をためる部分（外壁・家具など）を分ける計算。熱の逃げ（合計30W/K）と熱容量（合計2e6 J/K）は、まとめる計算と同じ
    const nodes = () => [{ C: 1.2e6, Kin: 100, Kout: 1 / (1 / 20 - 1 / 100), sf: 0 }, { C: 0.7e6, Kin: 150, Kout: 0, sf: 0.6 }]; // 日射は、外に面していない部分に6割、空気に4割
    const MM = { ...M, UA: [10, 10], Cair: [1e5, 1e5], mass: [nodes(), nodes()] };
    const g = { gain: (i, r) => (r === 0 ? 500 : 0), mode: 'free', season: () => ({ heat: false, cool: false }) };
    const s1 = RM.simulateRooms({ ...M, ...g }), s2 = RM.simulateRooms({ ...MM, ...g });
    check('熱をためる部分を分けても、落ち着いた先の室温は同じ', Math.abs(s1.T[0][8000] - s2.T[0][8000]) < 0.05 && Math.abs(s1.T[1][8000] - s2.T[1][8000]) < 0.05 && s2.T[0][8000] > 5, `${s1.T[0][8000].toFixed(2)}・${s2.T[0][8000].toFixed(2)}℃`);
    check('体感の温度：外気0℃で落ち着いたとき、外に面した部分と窓が冷たい分だけ空気の温度より低い', (() => { const o = RM.simulateRooms({ ...MM, ...g, mass: [nodes().map((x, k) => ({ ...x, aw: k === 0 ? 20 : 0, ks: 0.8 })), nodes()], winS: [{ A: 2, ua: 5 }, { A: 0, ua: 0 }] }), t = o.T[0][8000], p = o.Top[0][8000]; return p < t - 0.3 && p > t - 3 && Math.abs(o.Top[1][8000] - o.T[1][8000]) < 1e-6; })());
    const on = { mode: 'op', ac: [{ r: 0, capH: 1500, capC: 1500, slots: (h) => h >= 6 && h < 9 }] };
    const h1 = RM.simulateRooms({ ...M, ...on }), h2 = RM.simulateRooms({ ...MM, ...on }), d0 = 200 * 24, day = (o) => { let e = 0; for (let h = 0; h < 24; h++) e += o.Q[0][d0 + h]; return e; };
    check('暖房をつけて1時間後：空気を分けた方が早く暖まる（つける前は同じくらい）', h2.T[0][d0 + 7] > h1.T[0][d0 + 7] + 1 && Math.abs(h2.T[0][d0 + 6] - h1.T[0][d0 + 6]) < 2, `つける前 ${h1.T[0][d0 + 6].toFixed(1)}・${h2.T[0][d0 + 6].toFixed(1)}℃ → 1時間後 ${h1.T[0][d0 + 7].toFixed(1)}・${h2.T[0][d0 + 7].toFixed(1)}℃`);
    check('1日の暖房の量は、まとめる計算と大きく変わらない（2割以内）', Math.abs(day(h2) / day(h1) - 1) < 0.2, `${(day(h1) / 1000).toFixed(2)}・${(day(h2) / 1000).toFixed(2)}kWh`);
    const sun = (i) => (i % 24 >= 10 && i % 24 < 14 ? 1200 : 0), fr = { mode: 'free', season: () => ({ heat: false, cool: false }), gain: () => 0 };
    const p1 = RM.simulateRooms({ ...M, ...fr, gain: (i, r) => (r === 0 ? sun(i) : 0) }), p2 = RM.simulateRooms({ ...MM, ...fr, solM: (i, r) => (r === 0 ? sun(i) : 0) });
    const mean = (o) => { let t = 0; for (let h = 0; h < 24; h++) t += o.T[0][d0 + h]; return t / 24; };
    check('窓からの日射を家具に入れても、1日の平均室温は同じ（熱の出入りが合っている）', Math.abs(mean(p1) - mean(p2)) < 0.15, `${mean(p1).toFixed(2)}・${mean(p2).toFixed(2)}℃`);
  }
  { // 省エネ基準の暖冷房スケジュール（平日・休日）
    const hrs = (m) => [...m].filter((c) => c === '1').length, S = RM.STD_AC;
    check('省エネ基準の時間割：1年は平日251日・休日114日、1月1日は休日・1月2日は平日', RM.STD_HOL.length === 365 && [...RM.STD_HOL].filter((c) => c === '1').length === 114 && RM.isHol(0) && !RM.isHol(24) && RM.isHol(8759) === (RM.STD_HOL[364] === '1'));
    check('省エネ基準の時間割：LDKは平日14時間（6〜10・12〜14・16〜24時）・休日13時間（8〜14・16〜23時）', hrs(S.main.h[0]) === 14 && hrs(S.main.h[1]) === 13 && S.main.h[0][5] === '0' && S.main.h[0][6] === '1' && S.main.h[0][10] === '0' && S.main.h[1][7] === '0' && S.main.h[1][23] === '0', `${hrs(S.main.h[0])}・${hrs(S.main.h[1])}`);
    check('省エネ基準の時間割：寝室・子供部屋は、冬は20〜24時だけ暖房し（当社の設定。1時間だけの停止はどの部屋もなし）、夏は就寝中も冷房する', ['bed', 'kid'].every((k) => [0, 1].every((d) => !S[k].h[d].slice(0, 7).includes('1') && S[k].c[d].slice(0, 7) === '1111111')) && S.bed.h[0] === '000000000000000000001111' && S.kid.h[0] === S.bed.h[0] && S.bed.h[1] === S.bed.h[0] && S.kid.h[1] === '000000000000000011111111' && Object.values(S).every((k) => [...k.h, ...k.c].every((m) => !m.includes('101'))) && hrs(S.bed.c[0]) === 8 && hrs(S.bed.c[1]) === 9);
    const seen = new Set(); RM.simulateRooms({ ...M, mode: 'op', ac: [{ r: 0, capH: 300, capC: 300, slots: (h, cool, hol) => { if (h === 0) seen.add(hol); return !hol; } }] });
    check('部屋ごとの計算：運転するかの判定に、その日が休日かどうかを渡している', seen.has(true) && seen.has(false));
  }
  { // 冷房：能力のうち顕熱に使える割合（顕熱比）を掛ける。外気温35℃、Aだけ冷房27℃
    const hot = { ...M, temp: new Float32Array(8760).fill(35), season: () => ({ heat: false, cool: true }), tC: 27, mode: 'op', ac: [{ r: 0, capH: 300, capC: 300, slots: () => true }] };
    const c1 = RM.simulateRooms(hot).T[0][5000], c2 = RM.simulateRooms({ ...hot, shf: () => 0.5 }).T[0][5000], c3 = RM.simulateRooms({ ...hot, ac: [{ r: 0, capH: 300, capC: 150, slots: () => true }] }).T[0][5000];
    check('冷房の顕熱比：顕熱に使える分が減ると室温が上がる（能力を半分にしたのと同じ）', c2 > c1 + 0.5 && Math.abs(c2 - c3) < 0.01, `${c1.toFixed(2)}→${c2.toFixed(2)}℃`);
  }
}

// ---------- 間取り図の日なた ----------
{
  const s = sunPosition(jstDate('2025-12-22', 11 * 60 + 40), 35.75, 139.71), ring = [[0, 0], [8, 0], [8, 8], [0, 8]];
  const top = sunPatch({ x: 4, y: 0, z: 1.99, hw: 0.8, hh: 0.01, normalAz: 180 }, s, ring, 0);
  const deep = Math.max(...top.pts.map((p) => p[1]));
  check('冬至の南中：高さ2mの掃き出し窓の日は床の約3.3m奥まで', top.on === 'floor' && Math.abs(deep - 3.3) < 0.15, `${deep.toFixed(2)}m`);
  check('直達日射の割合：快晴は1に近く、曇りの基準120W/㎡は小さい', clearRate(850, s.altitude) > 0.9 && clearRate(SUNSHINE_W, s.altitude) < 0.2 && clearRate(0, s.altitude) === 0, `${clearRate(850, s.altitude).toFixed(2)}・${clearRate(SUNSHINE_W, s.altitude).toFixed(2)}`);
}

// ---------- 道路の幅 ----------
{
  const SH = await import('./shadow.js');
  const r = SH.roadWidth([0, 0], [3, 4], [-0.2, 7.4]), r2 = SH.roadWidth([0, 0], [10, 0], [25, -4]);
  check('道路の幅：斜めの道路・線の延長でも直角に測る', near(r.w, 4.6, 1e-9) && near(r2.w, 4, 1e-9) && near(r2.foot[0], 25, 1e-9) && SH.roadWidth([0, 0], [0.2, 0], [1, 1]) === null, `${r.w.toFixed(2)}m・${r2.w.toFixed(2)}m`);
}

// ---------- 1つ戻す・やり直すの内容 ----------
{
  const { undoUnits, undoDiff, undoText } = await import('./features.js');
  const base = () => ({ edits: {}, scenarios: ['a', 'b'].map((id) => ({ id, name: id, changes: {}, added: [{ id: `plan-${id}`, name: '計画建物1', H: 6, ring: [[0, 0], [6, 0], [6, 8], [0, 8]] }] })), windows: { scopes: { a: { 'plan-a': [{ id: 'w', name: '南の窓1', t: 'haki', ww: 1.69, wh: 2.03, h: 1.4, pos: 50 }] } } }, attach: {}, nbr: {}, extra: [], trash: [], load: { 'plan-a': { n: 4, specV: 1 } }, a3: {} });
  const T = (f, plan = 'a') => { const B = base(); f(B); return undoText(undoDiff(undoUnits(base()), undoUnits(B)), plan); };
  const w = T((s) => { s.windows.scopes.a['plan-a'][0].ww = 1.2; }), m = T((s) => { s.scenarios[0].added[0].ring = [[0.5, 0], [6.5, 0], [6.5, 8], [0.5, 8]]; }), o = T((s) => { s.scenarios[1].name = 'c'; });
  check('戻す内容：窓の幅・建物の移動・ほかのプラン', w[0] === '窓「南の窓1」の幅 1.69m→1.20m' && m[0] === '建物を0.50m移動' && o[0] === 'ほかの検討プラン1件の変更', `${w}／${m}／${o}`);
  const B = base(); B.windows.scopes.a['plan-a'][0].heat = 1; B.load['plan-a'].specV = 3;
  check('戻す内容：計算済みの印・目印だけの違いは数えない', undoDiff(undoUnits(base()), undoUnits(B)).size === 0);
}

{ // 浸水：区画コードは建物データの変換と同じ
  const { meshCode, floodDepth } = await import('./flood.js'), { halfMeshCode } = await import('../converter/parse.mjs');
  check('浸水：深さは水面−地面。公表の区分から外れるときは区分の端に合わせる', near(floodDepth(18.11, 16, 2).d, 2.11, 1e-9) && !floodDepth(18.11, 16, 2).fix && floodDepth(24.38, 17, 1).d === 0.5 && floodDepth(24.38, 17, 1).fix && floodDepth(10, 9, 3).d === 3);
  check('浸水：区画コードが建物データと同じ', [[139.7103478, 35.7580282], [139.679, 35.7845], [139.73653, 35.74386], [139.7012, 35.7391]].every(([x, y]) => meshCode(x, y) === halfMeshCode(x, y)));
}

{ // 既存マンションのバルコニー：外周をへこませる
  const { recessRing, ringArea } = await import('./shadow.js');
  const R = [[0, 0], [12, 0], [24, 0], [24, 10], [0, 10]], r = recessRing(R, [{ edge: 1, d: 1.8 }]), rv = recessRing(R.slice().reverse(), [{ edge: 2, d: 1.8 }]);
  check('マンションのバルコニー：途中に点のある壁もまとめて奥行の分だけ下がる', near(Math.abs(ringArea(r.xy)), 24 * 8.2, 1e-9) && near(Math.abs(ringArea(rv.xy)), 24 * 8.2, 1e-9) && r.strips.length === 2 && r.strips.reduce((t, s) => t + s.sides.length, 0) === 2 && near(r.strips.reduce((t, s) => t + Math.abs(ringArea(s.quad)), 0), 24 * 1.8, 1e-9));
  const Lr = recessRing([[0, 0], [10, 0], [10, 5], [20, 5], [20, 15], [0, 15]], [{ edge: 2, d: 2 }]);
  check('マンションのバルコニー：入り隅は手すりなし・出隅は手すりあり', Lr.strips[0].sides.length === 1 && near(Math.abs(ringArea(Lr.xy)), 250 - 20, 1e-9), `${Lr.strips[0].sides.length}か所`);
  check('マンションのバルコニー：角の2面', near(Math.abs(ringArea(recessRing([[0, 0], [20, 0], [20, 10], [0, 10]], [{ edge: 0, d: 2 }, { edge: 1, d: 1 }]).xy)), 19 * 8, 1e-9));
  const sr = recessRing([[0, 0], [10, 0], [10, 1], [20, 1], [20, 12], [0, 12]], [{ edge: 0, d: 1.8 }]);
  check('マンションのバルコニー：となりの段より深くへこませられる', near(Math.abs(ringArea(sr.xy)), 230 - 18, 1e-9));
  { const { recessPartitions } = await import('./shadow.js'), xs = (R, run, e, pos) => recessPartitions(R, run, e, pos, 6, 1.8).map((q) => +((q.quad[0][0] + q.quad[1][0]) / 2).toFixed(6)).sort((a, b) => a - b).join();
    const Q = [[0, 0], [24, 0], [24, 10], [0, 10]], a = recessPartitions(Q, [0], 0, 0.5, 6, 1.8), S2 = [[0, 0], [12, 0], [24, 0], [24, 10], [0, 10]];
    check('マンションの仕切り板：住戸の左右と、同じ間隔で端まで', xs(Q, [0], 0, 0.5) === '3,9,15,21' && xs(Q, [0], 0, 0.125) === '6,12,18' && Math.min(...a[0].quad.map((p) => p[1])) === -1.7, xs(Q, [0], 0, 0.5));
    check('マンションの仕切り板：外周が逆回り・壁が途中で分かれていても同じ位置', xs(Q.slice().reverse(), [2], 2, 0.25) === xs(Q, [0], 0, 0.25) && xs(S2, [0, 1], 1, 0.5) === xs(Q, [0], 0, 0.75)); }
  for (const Q of [[[0, 0], [24, 0], [24, 10], [0, 10]], [[0, 10], [24, 10], [24, 0], [0, 0]]]) {
    const { splitStrip } = await import('./shadow.js'), e = Q[0][1] === 0 ? 0 : 2, st = recessRing(Q, [{ edge: e, d: 1.8 }]).strips[0];
    const g = splitStrip(st, (x) => (x > 9 && x < 15 ? 12 : 30)), one = splitStrip(st, () => 30), ar = (l) => l.reduce((t, s) => t + Math.abs(ringArea(s.quad)), 0);
    check(`マンションのバルコニー：一部の高さを変えた所で区切る（${e ? '逆' : '順'}回り）`, g.map((s) => s.H).join() === '30,12,30' && near(Math.abs(g[1].s1 - g[1].s0), 6, 0.01) && near(ar(g), 24 * 1.8, 1e-6) && g[0].ends.length === 2 && g[0].ends.some((q) => q.over === 12) && g[1].ends.length === 0 && one.length === 1 && one[0].ends.length === 2 && near(ar(one), 24 * 1.8, 1e-9));
  }
  check('マンションのバルコニー：建物より深い奥行は作らない', recessRing([[0, 0], [20, 0], [20, 6], [0, 6]], [{ edge: 0, d: 5 }]) === null);
}

{ // 図面から作ったマンションの形（板橋ハイタウン）
  const d = JSON.parse((await import('node:fs')).readFileSync(new URL('./media/itabashi-hightown.json', import.meta.url))), { wallAt, ringArea } = await import('./shadow.js');
  const rooms = d.units.reduce((t, u) => t + u.f[1] - u.f[0] + 1, 0);
  check('マンションの図面：住戸の数は概要の130戸と同じ', rooms === 130, `${rooms}戸`);
  const bad = d.units.flatMap((u) => [u.f[0], u.f[1]].flatMap((k) => u.win.map((w) => ({ u: u.type, k, w, g: wallAt(d.levels[k - 1].ring, w.p) })).filter((x) => !x.g || x.g.dist > 0.05)));
  check('マンションの図面：すべての窓が外壁の上にある', bad.length === 0, bad.map((x) => `${x.u}${x.k}F${x.w.name}`).join());
  check('マンションの図面：高さは立面図の34.4m', near(d.levels.reduce((t, l) => t + l.h, 0), 34.37, 0.01) && d.levels.length === 12);
}

{ // 図面から作ったマンションの形（サンライン板橋本町）
  const d = JSON.parse((await import('node:fs')).readFileSync(new URL('./media/sunline-itabashi-honcho.json', import.meta.url))), { wallAt, ringArea } = await import('./shadow.js');
  const rooms = d.units.reduce((t, u) => t + u.f[1] - u.f[0] + 1, 0), on = (k) => d.units.filter((u) => u.f[0] <= k && k <= u.f[1]).map((u) => u.no).sort((a, b) => a - b).join();
  check('サンライン板橋本町：住戸の数は概要の94戸と同じ', rooms === 94, `${rooms}戸`);
  check('サンライン板橋本町：各階の部屋番号は平面図と同じ', on(1) === '1,2' && on(2) === '1,2,3,4,5,6' && [3, 6, 7, 8, 9, 10, 11, 12, 13, 14].every((k) => on(k) === '1,2,3,4,5,6,7') && [4, 5].every((k) => on(k) === '1,2,3,4,5,6,7,8'));
  const bad = d.units.flatMap((u) => { const o = []; for (let k = u.f[0]; k <= u.f[1]; k++) for (const w of u.win) { const R = d.levels[k - 1].ring, g = wallAt(R, w.p); if (!g || g.dist > 0.05) { o.push(`${k}F${u.no} ${w.name}`); continue; } const p = R[g.edge], q = R[(g.edge + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.hypot(w.p[0] - p[0], w.p[1] - p[1]), s = ringArea(R) > 0 ? 1 : -1, nx = (s * (q[1] - p[1])) / L, ny = (-s * (q[0] - p[0])) / L, dir = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'E' : 'W') : ny > 0 ? 'S' : 'N'; if (t < w.w / 2 - 0.02 || L - t < w.w / 2 - 0.02 || dir !== w.n) o.push(`${k}F${u.no} ${w.name} はみ出し・向き ${dir}`); } return o; });
  check('サンライン板橋本町：すべての窓が、外壁の幅の中にあり、向きも合う', bad.length === 0, bad.join());
  const X = d.levels.flatMap((l, i) => { const R = l.ring, n = R.length, o = [], c = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) { if (a === 0 && b === n - 1) continue; const p = R[a], q = R[a + 1], r = R[b], s = R[(b + 1) % n]; if (c(p, q, r) * c(p, q, s) < 0 && c(r, s, p) * c(r, s, q) < 0) o.push(`${i + 1}F`); } return o; });
  check('サンライン板橋本町：外周の線が交わらない', X.length === 0, X.join());
  check('サンライン板橋本町：高さは立面図の41.3m', near(d.levels.reduce((t, l) => t + l.h, 0), 41.3, 0.01) && d.levels.length === 14);
}

{ // 図面から作ったマンションの形（グローリオ板橋本町）
  const d = JSON.parse((await import('node:fs')).readFileSync(new URL('./media/glorio-itabashi-honcho.json', import.meta.url))), { wallAt, ringArea } = await import('./shadow.js');
  const rooms = d.units.reduce((t, u) => t + u.f[1] - u.f[0] + 1, 0), on = (k) => d.units.filter((u) => u.f[0] <= k && k <= u.f[1]).map((u) => u.no).sort((a, b) => a - b).join();
  check('グローリオ板橋本町：住戸の数は概要の100戸と同じ', rooms === 100, `${rooms}戸`);
  check('グローリオ板橋本町：各階の部屋番号は平面図と同じ', on(1) === '1,2,3,4' && [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].every((k) => on(k) === '1,2,3,4,5,6,7,8'));
  const bad = d.units.flatMap((u) => { const o = []; for (let k = u.f[0]; k <= u.f[1]; k++) for (const w of u.win) { const R = d.levels[k - 1].ring, g = wallAt(R, w.p); if (!g || g.dist > 0.05) { o.push(`${k}F${u.no} ${w.name}`); continue; } const p = R[g.edge], q = R[(g.edge + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.hypot(w.p[0] - p[0], w.p[1] - p[1]), s = ringArea(R) > 0 ? 1 : -1, nx = (s * (q[1] - p[1])) / L, ny = (-s * (q[0] - p[0])) / L, dir = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'E' : 'W') : ny > 0 ? 'S' : 'N'; if (t < w.w / 2 - 0.02 || L - t < w.w / 2 - 0.02 || dir !== w.n) o.push(`${k}F${u.no} ${w.name} はみ出し・向き ${dir}`); } return o; });
  check('グローリオ板橋本町：すべての窓が、外壁の幅の中にあり、向きも合う', bad.length === 0, bad.join());
  const X = d.levels.flatMap((l, i) => { const R = l.ring, n = R.length, o = [], c = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) { if (a === 0 && b === n - 1) continue; const p = R[a], q = R[a + 1], r = R[b], s = R[(b + 1) % n]; if (c(p, q, r) * c(p, q, s) < 0 && c(r, s, p) * c(r, s, q) < 0) o.push(`${i + 1}F`); } return o; });
  check('グローリオ板橋本町：外周の線が交わらない', X.length === 0, X.join());
  check('グローリオ板橋本町：高さは立面図の41.9m（低い側の地面から）', near(d.levels.reduce((t, l) => t + l.h, 0), 41.91, 0.01) && d.levels.length === 13);
}

{ // 図面から作ったマンション：屋上の庇・ひさしの上端は、最上階の床から見て屋上（パラペットの上端）を越えず、窓の上端より上にある
  const fs = await import('node:fs');
  for (const n of ['sunline-itabashi-honcho', 'glorio-itabashi-honcho']) {
    const d = JSON.parse(fs.readFileSync(new URL(`./media/${n}.json`, import.meta.url))), N = d.levels.length, h = d.levels[N - 1].h, up = d.levels[1].h, e = d.items.filter((i) => i.f[0] === N + 1);
    check(`${d.name}：最上階の庇が正しい高さにある`, e.length > 0 && e.every((i) => up + i.b <= h + 0.01 && up + i.a > d.winTop + 0.4), e.map((i) => (up + i.a).toFixed(2)).join());
  }
}

{ // 図面から作ったマンションの形（グランアルト加賀：2棟）
  const fs = await import('node:fs'), rd = (n) => JSON.parse(fs.readFileSync(new URL(`./media/${n}.json`, import.meta.url))), A = rd('grandalto-kaga'), B = rd('grandalto-kaga-river');
  const on = (d, k) => d.units.filter((u) => u.f[0] <= k && k <= u.f[1]).map((u) => u.no).sort((a, b) => a - b), seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i).join(), type = (d, k, no) => d.units.find((u) => u.no === no && u.f[0] <= k && k <= u.f[1])?.type;
  const N = [16, 23, 25, 25, 24, 23, 23, 22, 21, 20, 20, 18, 16, 14, 13], M = [0, 5, 6, 6, 6, 6, 6, 5, 5, 4, 3];
  check('グランアルト加賀：各階の部屋番号は平面図と同じ', N.every((n, i) => on(A, i + 1).join() === seq(1, n)) && M.every((n, i) => on(B, i + 1).join() === (n ? seq(N[i] + 1, N[i] + n) : '')));
  check('グランアルト加賀：部屋番号とタイプの組み合わせが図面と同じ', type(A, 14, 11) === 'F-Db' && type(A, 5, 1) === 'S-J' && type(A, 8, 14) === 'C-E' && type(A, 12, 18) === 'F-H' && type(A, 15, 13) === 'F-J' && type(A, 1, 16) === 'F-Dc' && type(B, 2, 26) === "R-D'ℓ" && type(B, 5, 30) === 'R-Eℓ' && type(B, 10, 24) === 'R-Ds' && type(B, 11, 23) === 'R-Df');
  for (const [d, h] of [[A, 44.41], [B, 36.37]]) {
    const X = d.levels.flatMap((l, i) => { const R = l.ring, n = R.length, o = [], c = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) { if (a === 0 && b === n - 1) continue; const p = R[a], q = R[a + 1], r = R[b], s = R[(b + 1) % n]; if (c(p, q, r) * c(p, q, s) < 0 && c(r, s, p) * c(r, s, q) < 0) o.push(`${i + 1}F`); } return o; });
    check(`${d.name}：外周の線が交わらない`, X.length === 0, X.join()); check(`${d.name}：高さは立面図から測った${h}m`, near(d.levels.reduce((t, l) => t + l.h, 0), h, 0.01));
  }
}

{ // 図面から作ったマンションの形（パークホームズ志村坂上フォレストヒル：フォレスト棟とガーデン棟を1つの建物にする）
  const d = JSON.parse((await import('node:fs')).readFileSync(new URL('./media/parkhomes-shimurasakaue.json', import.meta.url))), { ringArea } = await import('./shadow.js');
  const on = (k) => d.units.filter((u) => u.f[0] <= k && k <= u.f[1]).map((u) => u.no).sort((a, b) => a - b).join(), seq = (n) => Array.from({ length: n }, (_, i) => i + 1).join(), type = (k, no) => d.units.find((u) => u.no === no && u.f[0] <= k && k <= u.f[1])?.type;
  check('パークホームズ志村坂上：各階の部屋番号は平面図と同じ（2棟を通しで86戸）', [8, 10, 10, 10, 9, 9, 9, 7, 6, 4, 4].every((n, i) => on(i + 1) === seq(n)));
  check('パークホームズ志村坂上：部屋番号とタイプの組み合わせが図面と同じ', type(1, 1) === 'Cg' && type(1, 8) === 'Ig' && type(4, 10) === 'I' && type(5, 9) === 'Ir' && type(8, 1) === 'N' && type(8, 7) === 'K' && type(9, 1) === 'J' && type(9, 6) === 'Ir' && type(10, 1) === 'Er' && type(10, 4) === 'L' && type(11, 1) === 'E' && type(11, 4) === 'M');
  const ar = d.units.map((u) => Math.abs(ringArea(u.poly)));
  check('パークホームズ志村坂上：住戸の面積の幅が概要（60.02〜84.50㎡）に近い', Math.abs(Math.min(...ar) / 60.02 - 1) < 0.03 && Math.abs(Math.max(...ar) / 84.5 - 1) < 0.03, `${Math.min(...ar).toFixed(1)}〜${Math.max(...ar).toFixed(1)}㎡`);
  const X = d.levels.flatMap((l, i) => { const R = l.ring, n = R.length, o = [], c = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) { if (a === 0 && b === n - 1) continue; const p = R[a], q = R[a + 1], r = R[b], s = R[(b + 1) % n]; if (c(p, q, r) * c(p, q, s) < 0 && c(r, s, p) * c(r, s, q) < 0) o.push(`${i + 1}F`); } return o; });
  check('パークホームズ志村坂上：外周の線が交わらない', X.length === 0, X.join());
  check('パークホームズ志村坂上：高さは立面図から測った33.3m', near(d.levels.reduce((t, l) => t + l.h, 0), 33.33, 0.01) && d.levels.length === 11);
}

{ // マンションの住戸の断熱：面の分け方・UA値・隣との損失
  const fs = await import('node:fs'), R = await import('./rooms.js'), rd = (n) => JSON.parse(fs.readFileSync(new URL(`./media/${n}.json`, import.meta.url)));
  const box = (x) => [[x, 0], [x + 6, 0], [x + 6, 12], [x, 12]], L = { ring: [[0, 0], [18, 0], [18, 12], [0, 12]], h: 3 }, D = { levels: [L, L, L], units: [1, 2, 3].map((n) => ({ no: n, f: [1, 3], poly: box((n - 1) * 6), win: [] })) };
  const m = R.mmSurf(D, D.units[1], 2), c = R.mmSurf(D, D.units[0], 3), g = R.mmSurf(D, D.units[1], 1);
  check('マンションの断熱：中住戸は間口の2面だけが外気、上下左右は住戸', near(m.wall.ext, 36, 0.01) && near(m.wall.adj, 72, 0.01) && near(m.up.adj, 72, 0.01) && near(m.dn.adj, 72, 0.01) && m.up.ext + m.dn.ext + m.wall.com === 0 && m.faces.length === 2);
  check('マンションの断熱：最上階の端は3面と屋上が外気、1階の床は地面の側', near(c.wall.ext, 72, 0.01) && near(c.up.ext, 72, 0.01) && near(g.dn.com, 72, 0.01) && c.faces.length === 3);
  const sp = { wall: 1.25, roof: 1, base: 1, door: 4.07, winU: 4.65 }, a = R.mmLoss(m, sp, 0, 9, 1.8, false), b = R.mmLoss(m, sp, 0.15, 9, 1.8, false);
  check('マンションの断熱：UA値の手計算（隣との損失0・0.15）', near(a.tot, 9 * 4.65 + 1.8 * 4.07 + 25.2 * 1.25, 1e-6) && near(b.tot - a.tot, 216 * 4.12 * 0.15, 1e-6) && near(b.ua, b.tot / 252, 1e-9), `${a.ua.toFixed(2)}・${b.ua.toFixed(2)}`);
  check('マンションの断熱：築年からの想定と、隣との損失を0にできる条件', R.mmEra('1980-07').win === 'single' && R.mmEra('1980-07').wall === 2.8 && R.mmEra('1998-07').wall === 1.25 && R.mmEra('2006-02').win === 'single' && R.mmEra('2014-04').wall === 0.85 && R.mmAdj0({ wall: 0.85, winU: 4.07 }) && !R.mmAdj0({ wall: 1.25, winU: 4.07 }) && !R.mmAdj0({ wall: 0.85, winU: 6.51 }));
  const z = new Float32Array(8760), k0 = Array(24).fill(0), base = { H: 100, winH: 0, cutK: z, sol: z, opq: z, inS: [k0, k0, k0], inL: [k0, k0, k0], temp: z.map(() => 2), hum: z, V: 0, ach: 0, leak: () => 0, C: 8000, month: () => 1, tr: () => 22, cool: () => false, tH: 22, tC: 24, xC: 10, on: () => true, tUp: 25 };
  { const hd = R.briHood(4).map((q) => q / 0.83), add = (hd.reduce((x, y) => x + y, 0) * 1.006 * 20 * 365) / 3600; // レンジフードの分：1日の合計 kg × 比熱 × 温度差
    check('マンションの冷暖房：レンジフードを入れると、暖房はその外気を暖める分だけ増える', near(R.mmYear({ ...base, hood: hd }).heat - R.mmYear(base).heat, add, add * 0.02), `＋${add.toFixed(0)}kWh/年`); }
  check('マンションの冷暖房：外が2℃で一定なら、暖房は 100W/K×20℃×8760時間', near(R.mmYear(base).heat, 17520, 5) && R.mmYear({ ...base, on: (i) => i % 24 >= 16 }).heat < 17520);
  const bad = [];
  { // 603号室（Cタイプ）の間取り：部屋の広さが図面の畳数に近い・窓とドアの部屋・外壁の長さの合計
    const d = rd('parkhomes-shimurasakaue'), t = (d.place.az * Math.PI) / 180, P = ([u, v]) => [u * Math.sin(t) + v * Math.cos(t), u * Math.cos(t) - v * Math.sin(t)], u = d.units.find((q) => q.type === 'C' && q.f[0] <= 6 && q.f[1] >= 6), sf = R.mmSurf(d, u, 6), M = R.mmPlanRooms(d, u, 6, P, 2.4), jo = (n) => M.rooms.find((r) => r.label === n).area / 1.62, sum = (a) => a.reduce((x, y) => x + y, 0);
    check('マンションの間取り：部屋の広さが図面の畳数に近い', M.rooms.length === 11 && Math.abs(jo('洋室1') - 6) < 0.4 && Math.abs(jo('洋室2') - 5) < 0.4 && Math.abs(jo('洋室3') - 4.6) < 0.4 && Math.abs(jo('LDK') - 15.2) < 1.2);
    check('マンションの間取り：ドア11か所と窓の部屋', M.doors.length === 11 && M.rooms.find((r) => r.label === 'LDK').wins.length === 1 && M.rooms.find((r) => r.label === '洋室1').wins.length === 1 && M.rooms.find((r) => r.label === '玄関・廊下').wins[0]?.door);
    check('マンションの間取り：外壁の長さの合計が住戸の外壁と同じ', Math.abs(sum(R.mmExtLen(M, u, sf.faces)) - sum(sf.faces.map((f) => f.L))) < 0.1);
    { // 窓から眺めるときの室内に出す間仕切り：ドアの幅だけ抜けている・住戸の中に収まっている
      const Wl = R.mmPlanWalls(M), pl = d.plans.C, len = (v) => Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]), l4 = (q) => Math.hypot(q[2] - q[0], q[3] - q[1]), poly = u.poly.map(P);
      const inP = ([x, y]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
      const dist = (z, [p, q]) => { const L = len([p, q]), t = Math.max(0, Math.min(1, ((z[0] - p[0]) * (q[0] - p[0]) + (z[1] - p[1]) * (q[1] - p[1])) / (L * L))); return Math.hypot(p[0] + (q[0] - p[0]) * t - z[0], p[1] + (q[1] - p[1]) * t - z[1]); };
      const mid = (v) => [(v.p[0] + v.q[0]) / 2, (v.p[1] + v.q[1]) / 2];
      check('マンションの室内の間仕切り：ドア11か所の幅だけ壁が抜ける', Wl.doors.length === 11 && Math.abs(sum(Wl.parts.map(len)) - (sum(pl.parts.map(l4)) - sum(pl.doors.map(l4)))) < 0.05 && Wl.doors.every((v) => Wl.parts.every((w) => dist(mid(v), w) > 0.3)), `壁 ${sum(Wl.parts.map(len)).toFixed(2)}m`);
      { const ty = (n) => { const x = M.allDoors.find((q) => [M.rooms[q.r1].label, M.rooms[q.r2].label].sort().join() === n.split('|').sort().join()); return x?.t; }, cnt = (t) => M.allDoors.filter((q) => q.t === t).length;
        check('マンションの室内ドア：引き戸は洋室1・洋室2・洗面室と洋室3の2か所、ほかは開き戸', cnt('slide') === 5 && cnt('swing') === 6 && ty('洋室1|玄関・廊下') === 'slide' && ty('洋室2|玄関・廊下') === 'slide' && ty('洗面室|玄関・廊下') === 'slide' && ty('トイレ|玄関・廊下') === 'swing' && ty('浴室|洗面室') === 'swing'); }
      check('マンションの室内の間仕切り：住戸の中に収まっている', Wl.parts.length >= pl.parts.length && Wl.parts.every((w) => inP([(w[0][0] + w[1][0]) / 2, (w[0][1] + w[1][1]) / 2])) && Wl.doors.every((v) => inP(mid(v))));
    }
    const N = R.mmNbr(M, d, u, 6), nm = (v) => d.units.indexOf(v.u) >= 0 && v.u.no;
    check('マンションの隣の住戸：602・604と、上下の住戸', N.side.map(nm).sort().join() === '2,4' && Math.abs(sum(N.up[0].A) - 69.4) < 1.5 && Math.abs(sum(N.dn[0].A) - 69.4) < 1.5 && N.side.find((v) => v.u.no === 4).L[M.rooms.find((r) => r.label === '洋室1').id] > 3 && N.cor[M.rooms.find((r) => r.label === '洋室1').id] && !N.cor[M.rooms.find((r) => r.label === 'LDK').id]);
    check('マンションの間取り：データのない部屋は null', R.mmPlanRooms(d, d.units.find((q) => q.type === 'A'), 6, P, 2.4) === null);
  }
  { // 板橋ハイタウン：Gタイプ（襖は引き戸、洗面所の入口は開口）と1007号室（トイレは引き戸）
    const d = rd('itabashi-hightown'), t = (d.place.az * Math.PI) / 180, P = ([u, v]) => [u * Math.sin(t) + v * Math.cos(t), u * Math.cos(t) - v * Math.sin(t)], cnt = (M, t2) => M.allDoors.filter((q) => q.t === t2).length;
    const G = R.mmPlanRooms(d, d.units.find((q) => q.type === 'G' && !q.plan && q.f[0] <= 5 && q.f[1] >= 5), 5, P, 2.4), X = R.mmPlanRooms(d, d.units.find((q) => q.plan === '1007'), 10, P, 2.4);
    check('マンションの室内ドア：板橋ハイタウンのGタイプと1007号室の種類', cnt(G, 'slide') === 4 && cnt(G, 'open') === 1 && cnt(G, 'swing') === 4 && cnt(X, 'slide') === 1 && cnt(X, 'swing') === 6, `G 引き戸${cnt(G, 'slide')}・開口${cnt(G, 'open')}／1007 引き戸${cnt(X, 'slide')}`);
  }
  { // 板橋ハイタウン1007号室（Gタイプ・10階だけ販売図面の間取り）：部屋の広さがチラシの畳数に近い・窓とドアの部屋・ほかの階は間取りなし
    const d = rd('itabashi-hightown'), t = (d.place.az * Math.PI) / 180, P = ([u, v]) => [u * Math.sin(t) + v * Math.cos(t), u * Math.cos(t) - v * Math.sin(t)], at = (k) => d.units.filter((q) => q.no === 7 && q.f[0] <= k && q.f[1] >= k), u = at(10)[0], sf = R.mmSurf(d, u, 10), M = R.mmPlanRooms(d, u, 10, P, 2.4), rm = (n) => M.rooms.find((r) => r.label === n), jo = (n) => rm(n).area / 1.62, sum = (a) => a.reduce((x, y) => x + y, 0), wn = (n) => rm(n).wins.map((w) => u.win[w.i].name).join();
    check('1007号室の間取り：部屋の広さがチラシの畳数に近い', M.rooms.length === 9 && Math.abs(jo('LDK') - 11.5) < 0.5 && Math.abs(jo('洋室') - 7) < 0.5 && Math.abs(jo('納戸') - 4) < 0.3 && Math.abs(sum(M.rooms.map((r) => r.area)) - 50.4) < 0.01, `LDK ${jo('LDK').toFixed(1)}畳・洋室 ${jo('洋室').toFixed(1)}畳・納戸 ${jo('納戸').toFixed(1)}畳`);
    check('1007号室の間取り：ドア7か所と窓の部屋', M.doors.length === 7 && wn('LDK') === 'LDK' && wn('洋室') === '洋室' && wn('納戸') === '納戸' && rm('玄関・廊下').wins[0]?.door && !rm('浴室').wins.length);
    check('1007号室の間取り：外壁の長さの合計が住戸の外壁と同じ', Math.abs(sum(R.mmExtLen(M, u, sf.faces)) - sum(sf.faces.map((f) => f.L))) < 0.1);
    const N = R.mmNbr(M, d, u, 10);
    check('1007号室の隣の住戸：1006・1008と、上下の住戸', N.side.map((v) => v.u.no).sort().join() === '6,8' && Math.abs(sum(N.up[0].A) - 50.4) < 1.5 && Math.abs(sum(N.dn[0].A) - 50.4) < 1.5);
    { // 換気扇が引く空気の通り道：LDK・洋室・納戸 → 玄関・廊下 → 洗面室 → トイレ・浴室（洋室の空気はLDKを通る）
      const A = (f) => { const v = M.rooms.map((r) => (f(r) ? r.area : 0)), t = sum(v); return v.map((x) => x / t); }, vM = A((r) => R.isLiving(r.name)), vX = A((r) => R.roomKind(r.name) === 'wet'), F = R.ventFlows(M.rooms, M.doors.map((q) => ({ a: q.r1, b: q.r2, door: q })), vM, vX), id = (n) => rm(n).id, fl = (p, q) => F.find((e) => e.a === id(p) && e.b === id(q))?.f || 0, into = (n) => sum(F.filter((e) => e.b === id(n)).map((e) => e.f)), out = (n) => sum(F.filter((e) => e.a === id(n)).map((e) => e.f));
      check('1007号室の換気の通り道：居室→廊下→洗面室→トイレ・浴室', near(into('玄関・廊下'), 1, 1e-9) && near(fl('玄関・廊下', '洗面室'), 1, 1e-9) && near(fl('洗面室', 'トイレ'), vX[id('トイレ')], 1e-9) && near(fl('洗面室', '浴室'), vX[id('浴室')], 1e-9) && near(fl('洋室', 'LDK'), vM[id('洋室')], 1e-9) && near(fl('LDK', '玄関・廊下'), vM[id('洋室')] + vM[id('LDK')], 1e-9) && near(into('洗面室') - out('洗面室'), vX[id('洗面室')], 1e-9) && !F.some((e) => e.a === id('クローゼット') || e.b === id('クローゼット') || e.b === id('MB')));
    }
    check('換気扇のある部屋：初期値は浴室・洗面室・トイレ。付け外しができ、収納・MBには付けられない', M.rooms.filter((r) => R.exhOn(null, r)).map((r) => r.label).sort().join() === 'トイレ,洗面室,浴室' && R.exhOn({ [rm('LDK').key]: true }, rm('LDK')) && !R.exhOn({ [rm('浴室').key]: false }, rm('浴室')) && !R.exhOk(rm('クローゼット')) && !R.exhOk(rm('MB')) && R.exhOk(rm('LDK')));
    { // 給気口・換気扇・コンロを間取り図で置く
      const L = rm('LDK'), Y = rm('洋室'), B = rm('浴室'), mk = (c) => R.ventMarks(M, 9, c).map((v) => v.id).sort().join(), all0 = mk(null), inR = R.ventMarks(M, 9, null).every((v) => R.roomAtPoint(M, 9, v.x, v.y) === rm(M.rooms.find((r) => r.key === v.id.slice(4)).label).id);
      check('給気口・コンロの初期値：給気口は居室（LDK・洋室・納戸）、コンロはLDK。印は部屋の中', M.rooms.filter((r) => R.supOn(null, r)).map((r) => r.label).sort().join() === 'LDK,洋室,納戸' && R.stoveRoom(M.rooms, null) === L && R.ventMarks(M, 9, null).length === 7 && inR, all0);
      const p1 = R.ventPut({}, 'exh', L, L.lx, L.ly, null, M.rooms), p2 = R.ventPut(p1, 'exh', Y, Y.lx, Y.ly, L.key, M.rooms), p3 = R.ventDel({}, 'exh', B.key, M.rooms), p4 = R.ventDel(p3, 'sup', Y.key, M.rooms), p5 = R.ventPut({}, 'ckn', Y, Y.lx, Y.ly, null, M.rooms);
      check('間取り図で置く・動かす・外す：換気扇をLDKに置く→洋室へ動かす、浴室の換気扇と洋室の給気口を外す、コンロを洋室へ', R.exhOn(p1.vx, L) && Number.isFinite(p1.vx[L.key].x) && R.exhOn(p2.vx, Y) && !R.exhOn(p2.vx, L) && !(L.key in p2.vx) && !R.exhOn(p3.vx, B) && R.exhOn(p3.vx, rm('トイレ')) && !R.supOn(p4.vs, Y) && R.supOn(p4.vs, L) && R.stoveRoom(M.rooms, p5.ck) === Y && R.ventDel(p5, 'ckn', Y.key, M.rooms).ck === null && R.ventDel({ vx: { [L.key]: true } }, 'exh', L.key, M.rooms).vx === null);
      check('調理の顕熱：家電の表（主たる居室）に含まれる分より小さく、4人の夕食どきは約147W', [1, 2, 3, 4].every((n) => R.briCook(n).every((v, h) => v <= R.briRooms(R.BRI_APP, n)[0][h] + 1e-9)) && R.briCook(4)[19] === 146.5 && R.briCook(6) === R.briCook(4) && sum(R.briCook(0)) === 0);
    }
    check('1007号室の間取り：納戸は寝室2の扱い・どの階もGタイプは1戸ずつ', rm('納戸').name === '寝室2' && [2, 9, 10, 11, 12].every((k) => at(k).length === 1));
    for (const k of [2, 12]) { // ほかの階：図面集のGタイプ（分譲時）
      const v = at(k)[0], G = R.mmPlanRooms(d, v, k, P, 2.4), g = (n) => G.rooms.find((r) => r.label === n), j = (n) => g(n).area / 1.62, w = (n) => g(n).wins.map((q) => v.win[q.i].name).join(), sg = R.mmSurf(d, v, k);
      check(`Gタイプ（${k}階）の間取り：部屋の広さが図面の畳数に近い・ドア9か所・窓の部屋`, G.rooms.length === 10 && Math.abs(j('台所・食堂') - 6.7) < 0.5 && Math.abs(j('洋室') - 4.5) < 0.3 && Math.abs(j('納戸') - 4) < 0.3 && Math.abs(j('和室') - 6) < 0.6 && G.doors.length === 9 && w('洋室') === '洋室4.5畳' && w('和室') === '和室' && w('納戸') === '廊下側の納戸' && g('玄関・廊下').wins[0]?.door && Math.abs(sum(R.mmExtLen(G, v, sg.faces)) - sum(sg.faces.map((q) => q.L))) < 0.1, `台所・食堂 ${j('台所・食堂').toFixed(1)}畳・和室 ${j('和室').toFixed(1)}畳`);
    }
  }
  for (const n of ['itabashi-hightown', 'sunline-itabashi-honcho', 'glorio-itabashi-honcho', 'grandalto-kaga', 'grandalto-kaga-river', 'parkhomes-shimurasakaue']) { const d = rd(n); for (const u of d.units) for (let k = u.f[0]; k <= u.f[1]; k++) { const s = R.mmSurf(d, u, k), aw = u.win.filter((w) => w.t !== 'door').reduce((t, w) => t + w.w * (w.h ?? d.winH[w.t]), 0); if (!(s.wall.ext > aw + 1) || Math.abs(s.up.ext + s.up.adj + s.up.com - s.A) > 0.01 || Math.abs(s.dn.ext + s.dn.adj + s.dn.com - s.A) > 0.01) bad.push(`${n} ${k}F${u.no}`); } }
  check('マンションの断熱：登録した全765戸で、外壁が窓より広く、天井・床の合計が床面積と合う', !bad.length, bad.slice(0, 6).join());
}

{ // 首都高の高架：浮いた板の下は光が抜け、路面・側壁は光を止める
  const d = JSON.parse((await import('node:fs')).readFileSync(new URL('./media/shutoko.json', import.meta.url))), { sunBlocker, ringArea } = await import('./shadow.js');
  const all = d.r.flatMap((r) => r.p.map((p) => ({ r, g: p[0], b: p[1], t: p[2] })));
  check('首都高：すべての部品が、下端より上端が高く、形がある', all.every((p) => p.g.length >= 3 && p.t > p.b && p.g.flat().every(Number.isFinite)), `${all.length}部品`);
  check('首都高：路面の高さが、地面から4〜40mの間', d.r.every((r) => { const h = r.p[0][2] - r.b; return h > 4 && h < 40; }));
  const nr = (la, lo) => { let m = 1e9, z = null; for (const r of d.r) { const g = r.p[0][0], h = Math.hypot((g[0][0] - lo) * 90200, (g[0][1] - la) * 111000); if (h < m) { m = h; z = r; } } return { m, h: z.p[0][2] - z.b }; };
  check('首都高：サンライン・グローリオ・ハイタウンの80m以内にある', [[35.758958, 139.706995], [35.757528, 139.707532], [35.752533, 139.709431]].every(([a, o]) => nr(a, o).m < 80));
  const q = [[-60, -100], [-45, -100], [-45, 100], [-60, 100]], part = (b, t) => ({ xy: q, base: b, top: t, bbox: [-60, -100, -45, 100] }), R = [{ id: 'road', base: 13, top: 18, parts: [part(13, 15), part(14.8, 18)] }], at = (alt) => sunBlocker(0, 0, 1.5, { altitude: alt, azimuth: 270 }, R);
  check('首都高：下を抜ける低い光は通し、路面・側壁の高さの光は止め、上の光は通す', at(8) === null && at(15)?.id === 'road' && at(25) === null);
}

{ // 点群・LOD2の屋根：データの復元と、屋根の面どおりの日影
  const { decodeRoof } = await import('./shadow.js'), xy = (x, y) => [(x - 139.71) * 1e5, (y - 35.758) * 1e5];
  // 南北に10m・東西に10mの部分。1つ目は平らで6m、2つ目は北へ上がる勾配（3m→8m）
  const R = decodeRoof([139.71, 35.758], [0, [[600, 0, [0, 0, 100, 0, 0, 100, -100, 0]], [800, [300, 0, 500], [100, 0, 100, 0, 0, 100, -100, 0]], [10, 0, [0, 0, 10, 0, 0, 10]]]], xy);
  check('屋根データ：部分の外周と高さを戻す（ごく低い部分は捨てる）', R.length === 2 && R[0].h === 6 && R[0].pl === null && near(R[0].xy[2][0], 10, 1e-6) && near(R[0].xy[2][1], 10, 1e-6));
  check('屋根データ：勾配のある面の高さ', near(planeZ(R[1].pl[0], 15, 0), 3, 1e-6) && near(planeZ(R[1].pl[0], 15, 10), 8, 1e-6));
  const L = slopeLayers(R[1].xy, R[1].h, R[1].pl), b = { id: 'r', base: 0, top: 8, parts: L.map((l) => ({ xy: l.xy, top: l.h, bbox: [10, 0, 20, 10] })) };
  // 北へ5m離れた地面の点に、南からの光：棟（8m）の下は影、上は日なた
  const at = (alt) => isSunlit(15, 15, 0, { altitude: alt, azimuth: 180 }, [b]);
  check('屋根データ：勾配屋根のいちばん高い所で日影が決まる', !at(55) && at(60));
}

{ // 図面から作ったマンション：住戸の範囲・戸境壁・玄関ドア
  const { wallAt, ringArea, pointInRing } = await import('./shadow.js'), fs = (await import('node:fs')).default;
  for (const [id, n, tol] of [['itabashi-hightown', 130, 0.03], ['sunline-itabashi-honcho', 94, 0.045], ['glorio-itabashi-honcho', 100, 0.045], ['grandalto-kaga', 303, 0.03], ['grandalto-kaga-river', 52, 0.03], ['parkhomes-shimurasakaue', 86, 0.03]]) {
    const d = JSON.parse(fs.readFileSync(new URL(`./media/${id}.json`, import.meta.url))), bad = [], dr = [], ar = [], ov = [], op = [];
    let rooms = 0;
    for (const u of d.units) for (let k = u.f[0]; k <= u.f[1]; k++) {
      rooms++; const R = d.levels[k - 1].ring, no = `${k}${String(u.no).padStart(2, '0')}`;
      for (const w of u.win) { const g = wallAt(R, w.p); if (!g || g.dist > 0.05) { bad.push(`${no} ${w.name}`); continue; } const p = R[g.edge], q = R[(g.edge + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.hypot(w.p[0] - p[0], w.p[1] - p[1]); if (t < w.w / 2 - 0.02 || L - t < w.w / 2 - 0.02) bad.push(`${no} ${w.name} はみ出し`); if (!(wallAt(u.poly, w.p)?.dist < 0.06)) bad.push(`${no} ${w.name} 住戸の外`); }
      for (const [i, w] of u.win.entries()) for (const x of u.win.slice(0, i)) { const D = Math.hypot(w.p[0] - x.p[0], w.p[1] - x.p[1]), same = wallAt(R, w.p)?.edge === wallAt(R, x.p)?.edge; if (same && D < (w.w + x.w) / 2 - 0.03) bad.push(`${no} ${w.name}と${x.name}が重なる`); }
      const m = u.win.filter((w) => w.t === 'door').length + (u.door ? 1 : 0); if (m !== 1) dr.push(`${no} ${m}`);
      if (u.area && Math.abs(Math.abs(ringArea(u.poly)) / u.area - 1) > tol + 0.03) ar.push(`${no} ${Math.abs(ringArea(u.poly)).toFixed(1)}/${u.area}`);
    }
    for (let k = 1; k <= d.levels.length; k++) {
      const us = d.units.filter((u) => u.f[0] <= k && k <= u.f[1]), ps = d.party.filter((p) => p.f[0] <= k && k <= p.f[1]).flatMap((p) => p.s);
      const cross = (a, b, s) => { const c = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), p = [s[0], s[1]], q = [s[2], s[3]]; return c(a, b, p) * c(a, b, q) < 0 && c(p, q, a) * c(p, q, b) < 0; };
      // 隣り合う住戸の中の点どうしを結ぶ線は、必ず戸境壁か外壁を横切る（すき間がない）
      const R = d.levels[k - 1].ring, ed = R.map((p, i) => [...p, ...R[(i + 1) % R.length]]), dz = us.filter((u) => u.door).map((u) => u.door), c = (u) => { const X = u.poly.map((p) => p[0]), Y = u.poly.map((p) => p[1]); for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const q = [Math.min(...X) + ((Math.max(...X) - Math.min(...X)) * i) / 12 + 0.013, Math.min(...Y) + ((Math.max(...Y) - Math.min(...Y)) * j) / 12 + 0.017]; if (pointInRing(q[0], q[1], u.poly)) (u.pt ||= []).push(q); } return u.pt; };
      const P = us.map((u) => c({ poly: u.poly }));
      for (let i = 0; i < us.length; i++) for (let j = 0; j < i; j++) { if (P[i].some((q) => pointInRing(q[0], q[1], us[j].poly))) ov.push(`${k}F ${us[i].no}/${us[j].no}`); if (P[i].some((a) => P[j].some((b) => !ps.concat(ed, dz).some((s) => cross(a, b, s))))) op.push(`${k}F ${us[i].no}/${us[j].no}`); }
    }
    check(`${d.name}：全${n}戸の窓・玄関ドアが、その住戸の外壁の上にある`, rooms === n && !bad.length, bad.slice(0, 6).join());
    check(`${d.name}：玄関ドアは1戸に1つ`, !dr.length, dr.slice(0, 6).join());
    check(`${d.name}：住戸の範囲の面積が図面集の専有面積に近い`, !ar.length, ar.slice(0, 6).join());
    check(`${d.name}：住戸が重ならず、隣の住戸との間に戸境壁のすき間がない`, !ov.length && !op.length, ov.concat(op).slice(0, 8).join());
  }
}

console.log(`\n結果: OK ${ok} / NG ${ng}`);
process.exit(ng ? 1 : 0);

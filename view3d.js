// 3D表示：three.js で建物を立体にし、太陽を光源とした影（シャドウマップ）を描く。
// 壁・屋根・地面のうち、ほかの建物の影に入っている部分が暗くなる。MapLibre の地図に重ねて表示する。
import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { roofFacets, planeZ, roofZ, seenFromInside, ringDistance } from './shadow.js?v=653';
import { sunLight } from './sun.js?v=653';

const SUN_DAY = new THREE.Color(0xfff1d6), SUN_DUSK = new THREE.Color(0xffa860); // 昼と夕方の日光の色
const COLORS = { plateau: '#ece6d8', est: '#e2e2de', edit: '#f8cf8f', scen: '#bcd5f0', plan: '#f6c9cf', added: '#f3cc9c', target: '#f0a8b0', attach: '#d6cfbf', road: '#c3c6c9' };
export const RADIUS_3D = 300; // 立体にする範囲（対象地点からの半径 m）
/** 立体（three.js）で描く建物か：300m以内と、それより遠くても、選んでいる建物・窓やバルコニーを付けた建物（簡易の箱ではバルコニー・窓・壁の色が見えないため） */
export function in3d(S, b) {
  if (Math.hypot(b.cx, b.cy) <= (b.road ? 800 : RADIUS_3D)) return true; // 首都高の高架は、遠くまで続けて描く
  const id = b.host || b.id; return S.selected?.id === id || !!S.windows?.[id]?.length || !!S.attach?.[id]?.length;
}

export function createView3D(C) {
  const { S, map } = C;
  let renderer, scene, camera, sun, amb, ground, mesh, winGroup, hlGroup, enabled = false, quality = 2048, lastMat = null, lastWins = [], pickTris = null, garGroup, inId = null, inZ = null, inRoom = null, inHoles = new Set(), inHoleSig = '', inGroup, inFloor; // inId：室内から眺めている建物（窓を抜いて描く）。inZ：そのとき立っている階の床の高さ（対象地点の地面から）
  const hlMat = new THREE.MeshBasicMaterial({ color: 0x1e7bd6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const hlLine = new THREE.LineBasicMaterial({ color: 0x0b4f99 });
  const sunDir = new THREE.Vector3(0, 0, 1); // 太陽の方向（単位ベクトル）
  let shadowKey = '';
  const winLit = new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const winDark = new THREE.MeshBasicMaterial({ color: 0x6f767c, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const winPart = new THREE.MeshBasicMaterial({ color: 0xf3e3a6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }); // 窓の一部に日が当たる
  const winGeo = new THREE.PlaneGeometry(1, 1); // 窓ごとに幅・高さへ拡大する
  const winEdge = new THREE.EdgesGeometry(winGeo);
  const winFrame = new THREE.LineBasicMaterial({ color: 0x2b3135 });
  const markMat = new THREE.MeshBasicMaterial({ color: 0xf08c00, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }); // 周辺の家に置いた窓の位置の印
  const markLine = new THREE.LineBasicMaterial({ color: 0x7a3e00 });
  let markGroup = null, lastMarks = [];
  let patchGroup = null, lastPatches = null; // 室内の日だまり
  let peekGroup = null, peek = new Map(); // 外から室内が見えるように描く建物（ID → 階ごとの床・天井・外周）
  let inEye = null, inRing = null; // 室内から眺めている目の位置と、その階の外周
  let skyGroup = null, lastSky = null, skyKey = '', skySun = null; // 眺めている間の空：太陽と、その日の通り道
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const shBox = new THREE.MeshLambertMaterial({ color: 0x8f989e }); // シャッターボックス
  const sudMat = new THREE.MeshBasicMaterial({ color: 0xb8925a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }); // すだれ・オーニング
  const ebMat = new THREE.MeshLambertMaterial({ color: 0x7d878d, side: THREE.DoubleSide }); // 外付けブラインドの羽根
  const accIn = new THREE.MeshBasicMaterial({ color: 0x8e44ad, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }); // 内側を個別に設定した窓の印
  const accOut = new THREE.MeshBasicMaterial({ color: 0x16a085, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }); // 外側を個別に設定した窓の印
  const winSel = new THREE.MeshBasicMaterial({ color: 0x1e7bd6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }); // 選んでいる窓の縁取り

  // 浸水（flood.js）：水面と、水面より下の壁に重ねる水の色
  const FN = 132, FS = 5; let floodData = null, floodDrop = 0, floodGroup = null; const FU = { wtex: { value: null }, wdrop: { value: 0 }, won: { value: 0 } };
  const wet = (m) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, FU);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;uniform sampler2D wtex;uniform float wdrop,won;').replace('#include <opaque_fragment>', `#include <opaque_fragment>
      if(won>.5){float wz=texture2D(wtex,vWp.xy/${(FN * FS).toFixed(1)}+.5).r-wdrop,d=wz-vWp.z;if(wz>.03&&wz>-50.){if(d>0.)gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.05,.33,.52),clamp(.42+d*.03,0.,.58));if(abs(d)<.045)gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.),.85);}}`);
    };
    return m;
  };
  for (const m of [winLit, winDark, winPart]) wet(m);
  let surMat = null;
  function buildFlood() {
    if (!floodGroup) return; floodGroup.traverse((o) => o.geometry?.dispose()); floodGroup.clear(); FU.won.value = floodData ? 1 : 0; if (!floodData) return;
    const a = floodData.a, at = (i, j) => (i < 0 || j < 0 || i >= FN || j >= FN ? -999 : a[j * FN + i]);
    FU.wtex.value?.dispose(); const t = new THREE.DataTexture(a, FN, FN, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; FU.wtex.value = t;
    const pos = [], vz = (i, j) => { let s = 0, n = 0; for (const [x, y] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { const v = at(x, y); if (v > -50) { s += v; n++; } } return s / n; }, X = (i) => (i - FN / 2) * FS;
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) { if (at(i, j) < 0.03) continue; const P = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([x, y]) => [X(x), X(y), vz(x, y)]); for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...P[k]); }
    if (!pos.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const clip = (m, flat) => { m.onBeforeCompile = (s) => { s.uniforms.wdrop = FU.wdrop; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vZz;uniform float wdrop;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvZz=position.z-wdrop;transformed.z=${flat ? '.06' : 'vZz'};`); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vZz;').replace('void main() {', 'void main() {\nif(vZz<.03)discard;'); }; return m; };
    surMat = clip(new THREE.MeshBasicMaterial({ color: 0x2f86ab, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), false);
    const sur = new THREE.Mesh(g, surMat), bed = new THREE.Mesh(g, clip(new THREE.MeshBasicMaterial({ color: 0x3f8fb0, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), true));
    sur.renderOrder = 41; bed.renderOrder = 5; sur.frustumCulled = bed.frustumCulled = false; floodGroup.add(bed, sur);
    if (floodData.pole) for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 12).rotateX(Math.PI / 2), wet(new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffffff : 0xd6432f }))); m.position.set(floodData.pole[0], floodData.pole[1], i + 0.5); floodGroup.add(m); } // 1mごとに色が変わるものさし
  }
  function setFlood(o) { if (o === floodData) return; floodData = o; floodDrop = 0; FU.wdrop.value = 0; buildFlood(); map.triggerRepaint(); }
  function setFloodLevel(d) { floodDrop = d; FU.wdrop.value = d; map.triggerRepaint(); }

  const layer = {
    id: 'three3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      camera = new THREE.Camera();
      scene = new THREE.Scene();
      amb = new THREE.HemisphereLight(0xeef2f7, 0xcfc8b8, 1.2); // 影の部分の明るさ（空からの光）
      scene.add(amb);
      sun = new THREE.DirectionalLight(0xfff1d6, 3.0); // 直射日光
      sun.castShadow = true;
      sun.shadow.camera.up.set(0, 0, 1);
      setQuality(quality);
      scene.add(sun, sun.target);
      ground = new THREE.Mesh(new THREE.PlaneGeometry(RADIUS_3D * 2.6, RADIUS_3D * 2.6), new THREE.ShadowMaterial({ opacity: 0.45 }));
      ground.position.z = 0.05;
      ground.receiveShadow = true;
      scene.add(ground);
      winGroup = new THREE.Group();
      scene.add(winGroup);
      hlGroup = new THREE.Group();
      scene.add(hlGroup);
      markGroup = new THREE.Group();
      scene.add(markGroup);
      setMarks(lastMarks);
      skyGroup = new THREE.Group();
      scene.add(skyGroup);
      setSky(lastSky);
      peekGroup = new THREE.Group();
      scene.add(peekGroup);
      buildPeek();
      patchGroup = new THREE.Group();
      scene.add(patchGroup);
      setSunPatches(lastPatches);
      acGroup = new THREE.Group();
      scene.add(acGroup);
      setACs(lastACs);
      floodGroup = new THREE.Group(); scene.add(floodGroup); buildFlood();
      garGroup = new THREE.Group();
      scene.add(garGroup);
      inGroup = new THREE.Group();
      scene.add(inGroup);
      inFloor = new THREE.Group();
      scene.add(inFloor);
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    },
    render(gl, args) {
      const matrix = args?.defaultProjectionData?.mainMatrix ?? args; // MapLibre 5系は引数がまとめて渡される（4系は行列そのもの）
      if (!enabled || !S.target || !mesh) return;
      fitShadow();
      const mc = maplibregl.MercatorCoordinate.fromLngLat([S.target.lng, S.target.lat], 0);
      const s = mc.meterInMercatorCoordinateUnits();
      const m = new THREE.Matrix4().fromArray(matrix);
      const l = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z).scale(new THREE.Vector3(s, -s, s));
      camera.projectionMatrix = m.multiply(l);
      lastMat = camera.projectionMatrix.clone(); // 窓を押したときの判定に使う
      if (floodData && surMat) { let h = 99; try { h = map.transform.getCameraAltitude(); } catch { /* 高さが分からないときは上からの見え方 */ } const n = FN / 2, w = floodData.a[n * FN + n] - floodDrop; surMat.opacity = h < w ? 0.16 : 0.55; } // 目より上に水面があるときは、水を透かす
      renderer.resetState();
      // 地図の描画バッファ（高解像度画面の倍率込み）と同じ範囲に描く
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (renderer.getPixelRatio() !== 1) renderer.setPixelRatio(1);
      const sz = renderer.getSize(new THREE.Vector2());
      if (sz.x !== w || sz.y !== h) renderer.setSize(w, h, false);
      renderer.setViewport(0, 0, w, h);
      renderer.render(scene, camera);
    },
  };
  map.on('load', () => map.addLayer(layer));

  // 眺めている間の影：目のまわり300mを、1024の影の画像で描く（画面の部品の負担は標準の4分の1）。
  // 日当たりの時間・日だまりは別の計算（影の画像は使わない）なので、結果は変わらない
  let lookShadow = null, userQ = 2048, lookCap = 1024;
  /** 控えめなグラフィック機能のパソコン：眺めている間の影の画像を一段小さくする（512） */
  function setLookLite(on) { const c = on ? 512 : 1024; if (c === lookCap) return; lookCap = c; if (lookShadow) applyQuality(Math.min(lookCap, userQ)); }
  function setLookShadow(eye) {
    const same = (!eye && !lookShadow) || (eye && lookShadow && Math.hypot(eye[0] - lookShadow.x, eye[1] - lookShadow.y) < 0.01);
    if (same) return; // 目の位置が変わらなければ何もしない（向きを変えるだけなら影は描き直さない）
    lookShadow = eye ? { x: eye[0], y: eye[1] } : null;
    const q = lookShadow ? Math.min(lookCap, userQ) : userQ;
    if (q !== quality) applyQuality(q); else { shadowKey = ''; if (enabled) map.triggerRepaint(); }
  }
  function setQuality(q) { userQ = q; applyQuality(lookShadow ? Math.min(lookCap, q) : q); }
  function applyQuality(q) {
    quality = q;
    if (!sun) return;
    sun.shadow.mapSize.set(q, q);
    sun.shadow.map?.dispose(); sun.shadow.map = null;
    const c = sun.shadow.camera;
    c.left = -RADIUS_3D * 1.3; c.right = RADIUS_3D * 1.3; c.top = RADIUS_3D * 1.3; c.bottom = -RADIUS_3D * 1.3;
    c.near = 600; c.far = 2400; c.updateProjectionMatrix(); // 光源は1500m先。対象地点のまわり（高さ300m程度まで）が入る範囲
    shadowKey = '';
    map.triggerRepaint();
  }
  /**
   * 影を描く範囲を地図の表示に合わせる。拡大しているときは狭い範囲を細かく（約10cm単位）、
   * 広く見ているときは対象地点から半径約390mまで（立体にする範囲300mを含む）
   */
  function fitShadow() {
    const c = map.getCenter(), z = map.getZoom(), cv = map.getCanvas();
    const mpp = (156543.03 * Math.cos((c.lat * Math.PI) / 180)) / 2 ** z; // 1画素あたりのm
    const full = RADIUS_3D * 1.3;
    let r = Math.max(40, Math.min(full, Math.hypot(cv.clientWidth, cv.clientHeight) * mpp * (1 + map.getPitch() / 45)));
    let [cx, cy] = S.proj.toXY(c.lng, c.lat);
    if (r >= full) { cx = 0; cy = 0; } // 広く見ているときは対象地点を中心に
    if (lookShadow) { cx = lookShadow.x; cy = lookShadow.y; r = 300; } // 眺めている間は、目のまわり300m（近くの高い建物の影も入る。影の細かさは約0.6m）
    const key = `${Math.round(cx)},${Math.round(cy)},${Math.round(r)},${sunDir.x.toFixed(4)},${sunDir.y.toFixed(4)},${sunDir.z.toFixed(4)},${quality}`;
    if (key === shadowKey) return;
    shadowKey = key;
    sun.target.position.set(cx, cy, 0);
    sun.position.set(cx + sunDir.x * 1500, cy + sunDir.y * 1500, sunDir.z * 1500);
    sun.target.updateMatrixWorld();
    const sc = sun.shadow.camera;
    sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.updateProjectionMatrix();
    // 影の判定の余裕は、影の1画素の大きさに合わせる（小さすぎると縞模様、大きすぎると小さな出っ張りの影が消える）
    const texel = (2 * r) / quality;
    sun.shadow.bias = -Math.max(0.05, texel * 2) / (sc.far - sc.near);
    sun.shadow.normalBias = Math.max(0.05, Math.min(0.6, texel * 2));
  }

  /** 建物（対象地点から半径300m）を1つの立体にまとめる。座標は対象地点を原点に 東=x・北=y・上=z（m） */
  /** 室内から眺めている建物の窓（ポーチの奥のものは除く）：壁の上の位置（対象地点からの座標）・向き・大きさ */
  function holeWins() {
    if (!inId) return [];
    const g0 = S.groundZ ?? 0;
    return lastWins.filter((w) => w.bid === inId && !w.inner && Number.isFinite(w.x) && Number.isFinite(w.z)).map((w) => {
      const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
      return { id: w.id, x: w.x - nx * 0.3, y: w.y - ny * 0.3, nx, ny, zc: w.z - g0, hw: (w.ww || 1.69) / 2, hh: (w.wh || 2.03) / 2 };
    });
  }
  const holeSig = (hw) => hw.map((w) => [w.id, w.x.toFixed(2), w.y.toFixed(2), w.zc.toFixed(2), w.hw.toFixed(2), w.hh.toFixed(2)].join(',')).join(';');
  const inPoly = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const p = r[i], q = r[j]; if ((p[1] > y) !== (q[1] > y) && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0]) c = !c; } return c; };
  function update() {
    if (!scene) return;
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); [].concat(mesh.material).forEach((m) => m.dispose()); mesh = null; }
    let inT0 = -1, inT1 = -1; // 室内から眺めている建物の三角形の範囲
    if (!S.target) return;
    const g0 = S.groundZ ?? 0;
    const pos = [], nor = [], col = [];
    const c = new THREE.Color();
    const owners = []; // 三角形ごとの建物のID（3D表示で建物を押したときの判定用）
    // 室内から眺めている建物の、今いる階の床より低い屋上・屋根の面（ルーフバルコニーの床など）。窓の形に抜かずに描くので、建物の列のあとにまとめて足す
    const late = { pos: [], nor: [], col: [] }, lateC = new THREE.Color(COLORS.attach);
    // 室内から眺めている建物の窓：壁のその場所に本当の穴をあける（画面で重なった奥の壁まで消さないように）。穴をあけられた窓は inHoles に入れ、窓の印・板は描かない
    const hw = holeWins(); inHoleSig = holeSig(hw); inHoles = new Set();
    for (const b of S.buildings) {
      if (b.deleted || !in3d(S, b)) continue;
      const t0 = pos.length / 9;
      try { build1(b); } finally { for (let k = t0; k < pos.length / 9; k++) owners[k] = b.id; if (b.id === inId) { inT0 = t0; inT1 = pos.length / 9; } } // バルコニー・庇も選べるように（ダブルクリックで変更欄を開く）
    }
    if (late.pos.length) { for (let k = 0; k < late.pos.length / 9; k++) owners.push(inId); for (const v of late.pos) pos.push(v); for (const v of late.nor) nor.push(v); for (const v of late.col) col.push(v); }
    pickTris = { pos: Float32Array.from(pos), owners };
    setSel3d();
    function build1(b) {
      { const h = b.kind === 'attach' && b.item?.kind === 'lroof' ? S.byId?.get(b.host) : null; const cb = h || b; c.set(cb === S.targetBldg ? COLORS.target : COLORS[cb.state] || COLORS.plateau); } // 下屋・パラペットは付いている建物と同じ色
      const push = (x, y, z, nx, ny, nz) => { pos.push(x, y, z); nor.push(nx, ny, nz); col.push(c.r, c.g, c.b); };
      // 高さの違う部分ごとに立体にする。斜線をかけた建物は、上限の面どおりの斜めの屋根で描く
      let pieces;
      if (b.roofPieces) {
        const flatTop = (rp) => (x, y) => b.base + Math.min(rp.h, ...rp.planes.map((pl) => planeZ(pl, x, y))); // 点群の屋根：となりの部分の屋根の高さ
        pieces = b.roofPieces.flatMap((rp) => roofFacets(rp.xy, rp.h, rp.planes).map((f) => ({
          ring: f.xy, holes: [], base: rp.base, th: rp.th, outer: rp.xy, // outer：屋根の面で分ける前の外周
          nb: b.usePc ? b.roofPieces.filter((q) => q !== rp).map((q) => ({ xy: q.xy, z: flatTop(q) })) : null, // となりの部分
          z: f.pl ? (x, y) => b.base + Math.min(rp.h, planeZ(f.pl, x, y)) : () => b.base + rp.h,
          n: f.pl ? new THREE.Vector3(-f.pl.bx, -f.pl.by, 1).normalize() : new THREE.Vector3(0, 0, 1),
        })));
      } else {
        pieces = (b.parts ? b.parts.map((p) => ({ ring: p.xy, top: p.top, base: p.base, holes: [] }))
          : [{ ring: b.xy, top: b.top, holes: (b.r.g || []).slice(1).map((h) => h.map(([lng, lat]) => S.proj.toXY(lng, lat))) }])
          .map((pc) => ({ ...pc, z: () => pc.top, n: new THREE.Vector3(0, 0, 1) }));
      }
      for (const pc of pieces) {
        let ring = pc.ring;
        let area = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; }
        if (Math.abs(area) < 0.05) continue;
        if (area < 0) ring = ring.slice().reverse(); // 反時計回りにそろえる
        const z0 = (pc.base ?? b.base) - g0; // 階ごとの建物の上の階は、その階の床から
        const zt = (x, y) => pc.z(x, y) - g0, zb = pc.th ? (x, y) => zt(x, y) - pc.th : () => z0; // zb：下端（th：屋根の板の厚さ。勾配に沿って下も斜めにする）
        if (Math.max(...ring.map(([x, y]) => zt(x, y) - zb(x, y))) < (b.kind === 'attach' ? 0.05 : 0.2)) continue; // バルコニー・庇の薄い板も描く
        // 壁（外向きの法線）。上端は屋根の高さに合わせる
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length];
          const ex = q[0] - p[0], ey = q[1] - p[1], len = Math.hypot(ex, ey);
          if (len < 1e-3) continue;
          // 屋根の面で分けた境目（棟の真下など）は壁にしない。外からは見えないが、室内から眺めると部屋の中に壁が立って見えるため
          if (pc.outer && ringDistance(pc.outer, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]) > 0.02) continue;
          const nx = ey / len, ny = -ex / len;
          const zp = zt(p[0], p[1]), zq = zt(q[0], q[1]);
          let zNb = null; // 点群の屋根：となりの部分に隠れる高さまでは壁を描かない（建物の中に壁が立たないように）
          if (pc.nb) { const mx = (p[0] + q[0]) / 2 + nx * 0.12, my = (p[1] + q[1]) / 2 + ny * 0.12, o = pc.nb.find((k) => inPoly(mx, my, k.xy)); if (o) zNb = Math.min(o.z(p[0], p[1]), o.z(q[0], q[1])) - g0 - 0.05; if (zNb != null && zNb >= Math.max(zp, zq)) continue; }
          // この壁にある窓（室内から眺めている建物だけ）：壁の線の上にあり、向きが同じで、高さがこの壁の中に入るもの
          const hs = [];
          if (b.id === inId) for (const w of hw) {
            if (w.nx * nx + w.ny * ny < 0.9) continue;
            const s = ((w.x - p[0]) * ex + (w.y - p[1]) * ey) / len, d = Math.abs((w.x - p[0]) * nx + (w.y - p[1]) * ny);
            const s0 = Math.max(0, s - w.hw), s1 = Math.min(len, s + w.hw), hz = (v) => zp + ((zq - zp) * v) / len, top = Math.min(hz(s0), hz(s1)); // top：窓のある所の壁の上端（勾配屋根の妻壁は、壁の端の低い高さで切らない）
            if (d > 0.12 || s1 - s0 < 0.05 || w.zc < z0 || w.zc > top) continue;
            hs.push({ s0, s1, zb: Math.max(z0, w.zc - w.hh), zt: Math.min(top - 0.02, w.zc + w.hh) }); inHoles.add(w.id);
          }
          if (!hs.length) {
            const bp = zNb == null ? zb(p[0], p[1]) : Math.min(zp, Math.max(z0, zNb)), bq = zNb == null ? zb(q[0], q[1]) : Math.min(zq, Math.max(z0, zNb));
            push(p[0], p[1], bp, nx, ny, 0); push(q[0], q[1], bq, nx, ny, 0); push(q[0], q[1], zq, nx, ny, 0);
            push(p[0], p[1], bp, nx, ny, 0); push(q[0], q[1], zq, nx, ny, 0); push(p[0], p[1], zp, nx, ny, 0);
          } else { // 壁を縦の帯に分け、窓のある帯は窓の下と上だけを描く
            const cuts = [...new Set([0, len, ...hs.flatMap((h) => [h.s0, h.s1])])].sort((a, c) => a - c);
            const at = (sv, z) => push(p[0] + (ex * sv) / len, p[1] + (ey * sv) / len, z, nx, ny, 0), topAt = (sv) => zp + ((zq - zp) * sv) / len;
            const quad = (sa, sb, la, lb, ha, hb) => { if (ha - la < 1e-3 && hb - lb < 1e-3) return; at(sa, la); at(sb, lb); at(sb, hb); at(sa, la); at(sb, hb); at(sa, ha); };
            for (let i = 0; i + 1 < cuts.length; i++) {
              const sa = cuts[i], sb = cuts[i + 1]; if (sb - sa < 1e-4) continue;
              let lo = z0;
              for (const h of hs.filter((h) => h.s0 <= sa + 1e-4 && h.s1 >= sb - 1e-4).sort((a, c) => a.zb - c.zb)) { if (h.zb > lo) quad(sa, sb, lo, lo, h.zb, h.zb); lo = Math.max(lo, h.zt); }
              quad(sa, sb, lo, lo, topAt(sa), topAt(sb));
            }
          }
        }
        // 屋根（中庭の穴も反映）
        const contour = ring.map(([x, y]) => new THREE.Vector2(x, y));
        // 室内から眺めている建物：階の境目の面（下の階の箱の上面・上の階の箱の底面）にも、吹き抜けの範囲に穴をあける（床の板だけ穴があいていても、この面が残ると穴がふさがって見える）
        const voidAt = (z) => (b.id === inId && inRoom?.floors ? inRoom.floors.filter((f) => Math.abs(f.z0 - z) < 0.3).flatMap((f) => f.fh || []).filter((h) => h?.length >= 3 && h.every(([x, y]) => inPoly(x, y, ring))) : []);
        const zs = ring.map(([x, y]) => zt(x, y)), flat = Math.max(...zs) - Math.min(...zs) < 1e-3;
        const holes = pc.holes.concat(flat ? voidAt(zs[0]) : []).map((h) => h.map(([x, y]) => new THREE.Vector2(x, y)));
        const pts = contour.concat(...holes);
        const tris = THREE.ShapeUtils.triangulateShape(contour, holes);
        // 室内から眺めている建物：今いる階の床より低い屋上・屋根（ルーフバルコニーの床・下の階の屋根）は、窓ごしに見えるように別に描く（色は手すり壁・バルコニーと同じ）
        const low = b.id === inId && inZ != null && Math.min(...ring.map(([x, y]) => zt(x, y))) <= inZ + 0.3;
        for (const [a, bb, cc] of tris) {
          for (const k of [a, bb, cc]) {
            if (low) { late.pos.push(pts[k].x, pts[k].y, zt(pts[k].x, pts[k].y)); late.nor.push(pc.n.x, pc.n.y, pc.n.z); late.col.push(lateC.r, lateC.g, lateC.b); }
            else push(pts[k].x, pts[k].y, zt(pts[k].x, pts[k].y), pc.n.x, pc.n.y, pc.n.z);
          }
        }
        // 宙に浮いた部分（階ごとの建物の張り出し・バルコニー・庇）は底面も描く
        if (z0 > b.base - g0 + 0.01 || b.kind === 'attach') {
          const hb = pc.holes.concat(voidAt(z0)).map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))), pb = contour.concat(...hb);
          for (const [a, bb, cc] of THREE.ShapeUtils.triangulateShape(contour, hb)) for (const k of [a, cc, bb]) push(pb[k].x, pb[k].y, zb(pb[k].x, pb[k].y), 0, 0, -1);
        }
      }
    }
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat0 = wet(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    if (inT1 > inT0 && stencilOk()) { // 室内から眺めている建物だけ、窓の印（ステンシル）のある所には描かない
      const n = pos.length / 3; geo.addGroup(0, inT0 * 3, 0); geo.addGroup(inT0 * 3, (inT1 - inT0) * 3, 1); geo.addGroup(inT1 * 3, n - inT1 * 3, 0);
      const mat1 = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xb4b4b0, side: THREE.DoubleSide }); // 窓は壁に本当の穴をあけるので、印（ステンシル）では抜かない（地図の地面の描画と印が重なり、壁が消えることがあるため） // 室内の壁は白（影の中でも暗くなりすぎないように、少し自分で光らせる）
      mesh = new THREE.Mesh(geo, [mat0, mat1]);
    } else mesh = new THREE.Mesh(geo, mat0);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    map.triggerRepaint();
  }

  /** 太陽の位置に光源を合わせる */
  function setSun(s) {
    if (!sun) return;
    const up = s.altitude > 0;
    const a = (s.azimuth * Math.PI) / 180, h = (Math.max(0.5, s.altitude) * Math.PI) / 180;
    sunDir.set(Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h));
    shadowKey = ''; // 次の描画で、表示範囲に合わせて光源の位置を決める
    // 太陽が低いほど直射日光を弱く・夕日の色にする（夕方に壁が昼より明るく写らないように）
    const L = sunLight(s.altitude);
    sun.intensity = up ? 3.8 * L.strength : 0; // 日が当たる面をはっきり明るく
    sun.color.copy(SUN_DAY).lerp(SUN_DUSK, L.warm);
    sun.castShadow = up;
    amb.intensity = up ? 1.2 : 1.0 - 0.6 * Math.min(1, -s.altitude / 6); // 日影の面の明るさ（日が当たる面との差が分かるように）。夜は建物も暗く
    ground.visible = up;
    if (enabled) map.triggerRepaint();
  }

  // 室内から眺めるとき用：窓の形の印を付ける・消す材質（奥行きは見ない。壁より先に描くため）
  const inFloorMat = new THREE.MeshBasicMaterial({ color: 0x8f5f36, side: THREE.DoubleSide }); // 床：茶色（周辺の建物から見るときと同じ色）
  const inCeilMat = new THREE.MeshBasicMaterial({ color: 0xd8c29a, side: THREE.DoubleSide }); // 天井：明るい木の色（白い壁と見分けられるように）
  const inRimMat = new THREE.MeshBasicMaterial({ color: 0xdedcd6, side: THREE.DoubleSide }); // 吹き抜けのふち（天井から上の階の床までの立ち上がり）
  /** 外周 xy の形の水平な板（holes：あける穴の外周の並び）を、高さ z に作る */
  function plateGeo(xy, holes, z) {
    const sh = new THREE.Shape(xy.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes || []) if (h?.length >= 3) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ShapeGeometry(sh); g.translate(0, 0, z); return g;
  }
  /**
   * いちばん上の階の天井：外周 xy（holes：さらに上へ続く吹き抜けの穴）の範囲を細かい三角形に分け、平らな天井の高さ z と屋根の裏（少し下）の低いほうに合わせる。
   * 屋根の勾配で天井が下がる部分（勾配天井）にも色が付くようにする。b：その建物（屋根の形を調べる）
   */
  /** 屋根に沿って下がる天井の高さの関数（いちばん上の階）。z：平らな天井の高さ、drop：屋根の面から天井まで */
  function ceilFn(z, b, drop = 0.04) {
    const g0 = S.groundZ ?? 0;
    // この階の屋根だけを見る（下の階の箱は外す。壁ぎわの点が下の階の高さを拾うと、天井が垂れ下がって穴があいたように見える）
    const tops = b.roofPieces.filter((rp) => b.base + rp.h - g0 > z - 0.5), rps = tops.length ? tops : b.roofPieces;
    return (x, y) => { // その場所の天井の高さ
      let top = null;
      for (const rp of rps) if (inPoly(x, y, rp.xy)) { const t = b.base + roofZ(rp.planes || [], x, y, rp.h) - g0; if (top == null || t > top) top = t; }
      if (top == null) { let bd = Infinity; for (const rp of rps) { const d = ringDistance(rp.xy, [x, y]); if (d < bd) { bd = d; top = b.base + roofZ(rp.planes || [], x, y, rp.h) - g0; } } } // 外周の線の上の点：いちばん近い屋根の面で
      return top == null ? z : Math.min(z, top - drop);
    };
  }
  function slopeCeilGeo(xy, holes, z, b, drop = 0.04) {
    const zAt = ceilFn(z, b, drop);
    const V = (r) => r.map(([x, y]) => new THREE.Vector2(x, y));
    const con = V(xy), hs = (holes || []).filter((h) => h?.length >= 3).map(V), pts = con.concat(...hs), pos = [];
    const put = (A, B, C, d) => { // 辺が30cmより長い三角形は4つに分ける
      const L = Math.max(Math.hypot(A[0] - B[0], A[1] - B[1]), Math.hypot(B[0] - C[0], B[1] - C[1]), Math.hypot(C[0] - A[0], C[1] - A[1]));
      if (L <= 0.3 || d >= 6) { for (const p of [A, B, C]) pos.push(p[0], p[1], zAt(p[0], p[1])); return; }
      const ab = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], bc = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2], ca = [(C[0] + A[0]) / 2, (C[1] + A[1]) / 2];
      put(A, ab, ca, d + 1); put(ab, B, bc, d + 1); put(ca, bc, C, d + 1); put(ab, bc, ca, d + 1);
    };
    for (const [a, bb, c] of THREE.ShapeUtils.triangulateShape(con, hs)) put([pts[a].x, pts[a].y], [pts[bb].x, pts[bb].y], [pts[c].x, pts[c].y], 0);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
  }
  /** 外周 r.xy に沿った、高さ r.z0〜r.z1 の立ち上がり（壁） */
  function rimGeo(r) {
    const pos = [], n = r.xy.length; if (!(n >= 3) || !(r.z1 > r.z0)) return null;
    for (let i = 0; i < n; i++) { const p = r.xy[i], q = r.xy[(i + 1) % n]; pos.push(p[0], p[1], r.z0, q[0], q[1], r.z0, q[0], q[1], r.z1, p[0], p[1], r.z0, q[0], q[1], r.z1, p[0], p[1], r.z1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
  }
  const inPartA = new THREE.MeshBasicMaterial({ color: 0xe9e6df, side: THREE.DoubleSide }), inPartB = new THREE.MeshBasicMaterial({ color: 0xd4d0c7, side: THREE.DoubleSide }); // 間仕切り（向きで2色にして、奥行きが分かるように）
  /** 間仕切り（[[x,y],[x,y]] の線）を、厚さ t・高さ z0〜z1 の薄い板にする。返り値 [A, B]（面の向きで分けた2つ）（ないときは null） */
  function partGeo(parts, z0, z1, t = 0.1) {
    const fn = typeof z1 === 'function' ? z1 : null; // z1 が関数のとき：勾配天井に沿わせる（30cmごとに分ける）
    if (!parts?.length || (!fn && !(z1 > z0))) return [null, null];
    const A = [], B = [], quad1 = (arr, a, b) => { const ta = fn ? Math.max(z0, fn(a[0], a[1])) : z1, tb = fn ? Math.max(z0, fn(b[0], b[1])) : z1; arr.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], tb, a[0], a[1], z0, b[0], b[1], tb, a[0], a[1], ta); };
    const quad = (arr, a, b) => { const n = fn ? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3)) : 1, at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; for (let i = 0; i < n; i++) quad1(arr, at(i / n), at((i + 1) / n)); };
    for (const [p, q] of parts) {
      const ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.05) continue;
      const nx = (-ey / L) * t / 2, ny = (ex / L) * t / 2, P1 = [p[0] + nx, p[1] + ny], Q1 = [q[0] + nx, q[1] + ny], P2 = [p[0] - nx, p[1] - ny], Q2 = [q[0] - nx, q[1] - ny];
      const side = Math.abs(ny) >= Math.abs(nx) ? A : B, cap = side === A ? B : A; // 面の向き（法線）で色を分ける（外周の壁と同じ：東西に延びる面がA）
      quad(side, P1, Q1); quad(side, P2, Q2); quad(cap, P1, P2); quad(cap, Q1, Q2);
    }
    const mk = (pos) => { if (!pos.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; };
    return [mk(A), mk(B)];
  }
  // 室内ドア：開き戸は青みのグレー、引き戸はくすんだ緑（床・天井の茶色、壁の白、日差しの黄色と見分けられるように）。向きで濃淡を分けて縁が分かるように
  const doorMats = { swing: [new THREE.MeshBasicMaterial({ color: 0x5d7389, side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ color: 0x46596c, side: THREE.DoubleSide })], slide: [new THREE.MeshBasicMaterial({ color: 0x7d9a83, side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ color: 0x627d67, side: THREE.DoubleSide })] };
  const DOOR_HT = 2.0, DOOR_T = 0.04;
  /** 室内ドアの板：ds：[{ p, q（切れ目の両端）, t: 'swing'|'slide', closed }]。閉めていれば切れ目をふさぎ、開けていれば開き戸は直角に開き、引き戸は横へずらす */
  // 垂れ壁：ドア・開口の上（高さ2.0mから天井まで）は壁。部屋ごとの室温の計算も、開口の高さを2.0mとしている。zc：天井の高さ、wm：壁の2色
  function doorMeshes(ds, z0, add, zc, wm) {
    for (const d of ds || []) {
      const [p, q] = [d.p, d.q], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.2) continue;
      if (wm && (typeof zc === 'function' ? zc((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) : zc) > z0 + DOOR_HT + 0.02) { const [la, lb] = partGeo([[p, q]], z0 + DOOR_HT, zc); if (la) add(la, wm[0]); if (lb) add(lb, wm[1]); }
      if (d.t === 'open') continue; // 開口（建具なし）は板を描かない
      const sw = d.sw === -1 ? -1 : 1, ux = ex / L, uy = ey / L, nx = -uy * sw, ny = ux * sw, z1 = z0 + DOOR_HT, lines = []; // sw：開く向き、d.hg：つり元（q側）。引き戸は引き込む側
      if (d.closed) lines.push([p, q]);
      else if (d.t === 'slide' && d.sl) lines.push(d.sl); // 引き込む先が決まっている引き戸（マンションの間取り：壁のある側へ、壁の長さまで）
      else if (d.t === 'slide') { const o = 0.06; lines.push(d.hg ? [[p[0] + nx * o + ux * 0.05, p[1] + ny * o + uy * 0.05], [p[0] - ex + nx * o, p[1] - ey + ny * o]] : [[q[0] + nx * o - ux * 0.05, q[1] + ny * o - uy * 0.05], [q[0] + ex + nx * o, q[1] + ey + ny * o]]); } // 横の壁に重ねて引き込む
      else if (L > 1.0) { const h = L / 2; lines.push([p, [p[0] + nx * h, p[1] + ny * h]], [q, [q[0] + nx * h, q[1] + ny * h]]); } // 両開き
      else { const o = d.hg ? q : p; lines.push([o, [o[0] + nx * L, o[1] + ny * L]]); } // 片開き：つり元から直角に開いた形
      const [ga, gb] = partGeo(lines, z0, z1, DOOR_T), mats = doorMats[d.t === 'slide' ? 'slide' : 'swing'];
      if (ga) add(ga, mats[0]); if (gb) add(gb, mats[1]);
    }
  }
  // 室内の間仕切りを押して選ぶ（当社用）：inParts：[{ i（保存の並びの番号）, p, q, z0, z1 }]
  let inParts = [], partSelG = null;
  const partSelMat = new THREE.MeshBasicMaterial({ color: 0xd62828, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  /** 画面の点 pt で押した間仕切りの番号（手前のもの）。なければ null */
  function pickPart(pt) {
    if (!enabled || !lastMat || !inParts.length) return null;
    const cv = map.getCanvas(), cw = cv.clientWidth, ch = cv.clientHeight, v = new THREE.Vector3();
    const scr = (x, y, z) => { v.set(x, y, z).applyMatrix4(lastMat); return [(v.x + 1) / 2 * cw, (1 - v.y) / 2 * ch, v.z]; };
    const inside = (q, x, y) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    let best = null, bz = Infinity;
    for (const o of inParts) {
      const ex = o.q[0] - o.p[0], ey = o.q[1] - o.p[1], L = Math.hypot(ex, ey) || 1, nx = (-ey / L) * 0.08, ny = (ex / L) * 0.08; // 少し厚めに（真横から見ても押せるように）
      for (const sg of [1, -1]) {
        const q = [[o.p, o.z0], [o.q, o.z0], [o.q, o.z1], [o.p, o.z1]].map(([c, z]) => scr(c[0] + nx * sg, c[1] + ny * sg, z));
        if (q.some((c) => !(c[2] > -1 && c[2] < 1))) continue; // カメラの後ろ・すぐ近くにかかる面は判定しない
        if (!inside(q, pt.x, pt.y)) continue;
        const zm = (o.z0 + o.z1) / 2, a = scr(o.p[0], o.p[1], zm), b = scr(o.q[0], o.q[1], zm), dx = b[0] - a[0], dy = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((pt.x - a[0]) * dx + (pt.y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const z = a[2] + (b[2] - a[2]) * t; // 押した位置のおおよその奥行き（手前のものを選ぶ）
        if (z < bz) { bz = z; best = o.i; }
      }
    }
    return best;
  }
  /** 選んだ間仕切り（番号。null で消す）を赤く重ねて表示する */
  function setPartSel(i) {
    if (partSelG) { for (const o of partSelG.children) o.geometry.dispose(); partSelG.clear(); }
    const o = i == null ? null : inParts.find((x) => x.i === i);
    if (o && scene) {
      if (!partSelG) { partSelG = new THREE.Group(); scene.add(partSelG); }
      for (const g of partGeo([[o.p, o.q]], o.z0, o.z1, 0.14)) if (g) { const m = new THREE.Mesh(g, partSelMat); m.renderOrder = 23.5; m.frustumCulled = false; partSelG.add(m); }
    }
    if (enabled) map.triggerRepaint();
  }
  let stOk = null;
  const stencilOk = () => { if (stOk == null && renderer) stOk = !!renderer.getContext().getContextAttributes()?.stencil; return !!stOk; };
  /** 室内から眺める建物を決める（null で終える）。その建物の窓を抜いて、外が見えるように描く */
  function setInside(id, floor) { // floor：{ z（床の高さ。対象地点の地面から）, zc（天井の高さ。省くと天井なし）, xy（その階の外周） }
    inRing = id && floor?.xy?.length >= 3 ? floor.xy : null; // 壁に穴をあける窓の判定に使う（その階の外周）
    if (inFloor) { for (const o of inFloor.children) o.geometry.dispose(); inFloor.clear(); }
    inParts = []; setPartSel(null);
    if (id && floor?.room?.floors?.length && inFloor) { // 全部の階の床と天井（吹き抜けの穴つき）と、吹き抜けのふちの立ち上がり。今いる階から見えるのは、吹き抜けの穴ごしだけ
      const fls = floor.room.floors, hb = S.byId?.get(id);
      for (const f of fls) {
        inFloor.add(new THREE.Mesh(plateGeo(f.xy, f.fh, f.z0 + 0.02), inFloorMat));
        // 天井：いちばん上の階は、屋根の勾配で下がっている部分（勾配天井）まで同じ色にする。ほかの階は平らな板
        const sl = f === fls[fls.length - 1] && hb?.roofPieces?.length, zt = sl ? ceilFn(f.z1, hb, f.drop) : f.z1;
        inFloor.add(new THREE.Mesh(sl ? slopeCeilGeo(f.xy, f.ch, f.z1, hb, f.drop) : plateGeo(f.xy, f.ch, f.z1), inCeilMat));
        const [pa, pb] = partGeo(f.parts, f.z0 + 0.02, zt); if (pa) inFloor.add(new THREE.Mesh(pa, inPartA)); if (pb) inFloor.add(new THREE.Mesh(pb, inPartB)); // 間仕切り（床から天井まで）
        for (const s of f.parts || []) inParts.push({ i: s.i, p: s[0], q: s[1], z0: f.z0 + 0.02, z1: sl ? Math.min(zt(...s[0]), zt(...s[1])) : f.z1 }); // 押して選ぶ判定用
        doorMeshes(f.doors, f.z0 + 0.02, (g, m) => inFloor.add(new THREE.Mesh(g, m)), zt, [inPartA, inPartB]); // 室内ドアと、その上の垂れ壁
      }
      for (const r of floor.room.rims || []) { const g = rimGeo(r); if (g) inFloor.add(new THREE.Mesh(g, inRimMat)); }
    } else if (id && floor?.xy?.length >= 3 && inFloor) { // 床：その階の外周の形の板（木の床の色。光の計算はしない）
      inFloor.add(new THREE.Mesh(plateGeo(floor.xy, null, floor.z + 0.02), inFloorMat));
      if (Number.isFinite(floor.zc) && floor.zc > floor.z + 1) inFloor.add(new THREE.Mesh(plateGeo(floor.xy, null, floor.zc), inCeilMat)); // 天井：上の階や屋根の裏まで見通せないように
    }
    const z = id && Number.isFinite(floor?.z) ? floor.z : null;
    inRoom = (id && floor?.room) || null; // 吹き抜けの範囲（階の境目の面に穴をあけるのに使う）
    if (inId !== (id || null) || inZ !== z) { const same = inId === (id || null); inId = id || null; inZ = z; update(); setWindows(lastWins); } else map.triggerRepaint(); // 階が変わったら、描く屋上の面も決め直す
  }
  /** ポーチの中に描くもの用：開口の印（ステンシル）がある所だけに描く材質（元の材質ごとに1つ作って使い回す） */
  const stCache = new Map();
  function inStencil(mat) {
    if (!stCache.has(mat)) {
      const m = mat.clone();
      Object.assign(m, { stencilWrite: true, stencilRef: 0x80, stencilFuncMask: 0x80, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc });
      stCache.set(mat, m);
    }
    return stCache.get(mat);
  }
  /** 窓を壁に描く（日が当たっている窓は黄色、当たらない窓は灰色） */
  const solidDoor = new THREE.MeshBasicMaterial({ color: 0x7a5230, side: THREE.DoubleSide });
  function setWindows(list) {
    if (!winGroup) return;
    lastWins = list;
    if (inId && scene && holeSig(holeWins()) !== inHoleSig) update(); // 眺めている建物の窓の位置・大きさが変わったら、壁の穴も作り直す
    winGroup.clear(); inGroup.clear();
    const g0 = S.groundZ ?? 0;
    for (const w of list) {
      if (inId && w.bid === inId && inHoles.has(w.id)) { // 壁に本当の穴をあけた窓：ガラスは描かない。外側から見える窓（いる部屋の壁にない窓）だけ、枠の線を描く
        const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), x = w.x - nx * 0.3, y = w.y - ny * 0.3, z = w.z - g0;
        if (w.solid) { const m = new THREE.Mesh(winGeo, solidDoor); m.position.set(x, y, z); m.up.set(0, 0, 1); m.lookAt(x + nx, y + ny, z); m.scale.set(w.ww || 0.92, w.wh || 2, 1); inGroup.add(m); } // マンションの玄関ドア：外が見通せないように、閉まった板を描く
        if (inSeen(w)) continue; // いる部屋の壁の窓は、枠も描かない（目のすぐ前に線が出ないように）
        const fr = new THREE.LineSegments(winEdge, winFrame); fr.position.set(x, y, z); fr.up.set(0, 0, 1); fr.lookAt(x + nx, y + ny, z); fr.scale.set(w.ww || 1.69, w.wh || 2.03, 1); inGroup.add(fr);
        continue;
      }
      if (inId && w.bid === inId && w.inner) continue; // 室内から眺めている建物の、ポーチの奥の窓・ドアは描かない。壁に穴をあけられなかった窓は、ふつうの窓として描く
      if (!inId && peek.has(w.bid) && !w.inner && !w.solid && stencilOk()) { // 外から室内を見る建物の窓：窓の形に壁をくり抜いて、中（peekGroup）を見せる。窓枠の線だけ残す
        const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), x = w.x - nx * 0.26, y = w.y - ny * 0.26, z = w.z - g0, W = w.ww || 1.69, H = w.wh || 2.03;
        const plate = (obj, ord) => { obj.position.set(x, y, z); obj.up.set(0, 0, 1); obj.lookAt(x + nx, y + ny, z); obj.scale.set(W, H, 1); obj.renderOrder = ord; winGroup.add(obj); return obj; };
        plate(new THREE.Mesh(garGeo, garMask), 20); // 1. 窓の見えている部分に印を付ける
        plate(new THREE.Mesh(garGeo, garDepth), 21); // 2. 印の部分だけ奥行きを消す（外壁の面を消す）。3. 中は peekGroup（順番22）
        plate(new THREE.Mesh(garGeo, garClear), 23); // 4. 印を消す
        const fr = new THREE.LineSegments(winEdge, winFrame); fr.renderOrder = 24; plate(new THREE.Object3D(), 24).add(fr); // 窓の枠
        continue;
      }
      const n0 = winGroup.children.length;
      drawWin(w);
      for (const o of winGroup.children.slice(n0)) o.userData.wid = w.id; // 窓ごとの部品に印を付ける
    }
    function drawWin(w) {
      const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
      const W = w.ww || 1.69, H = w.wh || 2.03;
      const px = w.x - nx * 0.22, py = w.y - ny * 0.22, pz = w.z - g0; // 壁面のすぐ外側
      const place = (o, x, y, z, sx, sy) => { o.position.set(x, y, z); o.up.set(0, 0, 1); o.lookAt(x + nx, y + ny, z); o.scale.set(sx, sy, 1); return o; };
      if (w.sel) winGroup.add(place(new THREE.Mesh(winGeo, winSel), w.x - nx * 0.18, w.y - ny * 0.18, pz, W + 0.5, H + 0.5)); // 選んでいる窓：窓の後ろに青い板（窓のまわり25cmが青く見える）
      { // 外側の付属部材：シャッターは窓の上のシャッターボックス、すだれは窓の前の薄い面、外付けブラインドは窓の前の横縞
        const ox = w.x - nx * 0.1, oy = w.y - ny * 0.1; // 壁から20cm外
        if (w.shK || w.outK === 'shutter') { const bx = new THREE.Mesh(boxGeo, shBox); bx.position.set(w.x - nx * 0.16, w.y - ny * 0.16, pz + H / 2 + 0.14); bx.up.set(0, 0, 1); bx.lookAt(bx.position.x + nx, bx.position.y + ny, bx.position.z); bx.scale.set(W + 0.12, 0.26, 0.26); winGroup.add(bx); }
        if (w.outK === 'sudare') winGroup.add(place(new THREE.Mesh(winGeo, sudMat), ox, oy, pz, W + 0.1, H + 0.05));
        else if (w.outK === 'eblind') { const n = Math.max(3, Math.round(H / 0.12)); for (let k = 0; k < n; k++) winGroup.add(place(new THREE.Mesh(winGeo, ebMat), ox, oy, pz - H / 2 + (k + 0.5) * (H / n), W + 0.06, (H / n) * 0.55)); }
      }
      { // 付属部材を個別に設定した窓：窓の上の縁に小さな四角（紫＝内側、緑＝外側）
        const tx = Math.cos(a), ty = -Math.sin(a), q = 0.28, zt = pz + H / 2 + 0.05 + q / 2;
        if (w.manIn) winGroup.add(place(new THREE.Mesh(winGeo, accIn), px - tx * (W / 2 - q / 2), py - ty * (W / 2 - q / 2), zt, q, q));
        if (w.manOut) winGroup.add(place(new THREE.Mesh(winGeo, accOut), px - tx * (W / 2 - q / 2 - (w.manIn ? q + 0.06 : 0)), py - ty * (W / 2 - q / 2 - (w.manIn ? q + 0.06 : 0)), zt, q, q));
      }
      if (w.part && w.cells?.length === 9) {
        // 一部に日が当たる窓：9マス（横3×縦3）ごとに、日が当たるマスは黄色、影のマスは暗くする
        const tx = Math.cos(a), ty = -Math.sin(a); let k = 0;
        for (const u of [-1 / 3, 0, 1 / 3]) for (const v of [-1 / 3, 0, 1 / 3]) {
          const lit = w.cells[k++];
          winGroup.add(place(new THREE.Mesh(winGeo, lit ? winLit : winDark), px + tx * u * W, py + ty * u * W, pz + v * H, W / 3 + 0.01, H / 3 + 0.01));
        }
        const f = place(new THREE.Object3D(), px, py, pz, W, H); f.add(new THREE.LineSegments(winEdge, winFrame)); winGroup.add(f); // 窓の枠
        return;
      }
      const m = place(new THREE.Mesh(winGeo, w.lit ? winLit : w.part ? winPart : winDark), px, py, pz, W, H);
      m.add(new THREE.LineSegments(winEdge, winFrame)); // 窓の枠
      winGroup.add(m);
    }
    // ポーチの奥の壁の窓・ドア：ポーチの中を描いたあと、開口から見える部分だけに描く
    for (const w of list) if (w.inner) winGroup.children.filter((o) => o.userData.wid === w.id).forEach((o) => o.traverse((c) => { if (c.material) { c.material = inStencil(c.material); c.renderOrder = c.isLineSegments ? 22.6 : 22.5; } }));

    if (enabled) map.triggerRepaint();
  }

  // ---------- 眺めている間の空：太陽（黄色い丸）と、その日の太陽の通り道（点と1時間ごとの目印） ----------
  // 目の位置から見た太陽の方向に置き、奥行きはいちばん奥にするので、建物の後ろに回ると隠れる。
  // どれも「点」として描く（画面上の大きさが決まった点。この地図の描き方では、板を視線に向ける部品が使えないため）
  const SKY_D = 700;
  const skyTex = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  let sunTex = null, dotTex = null; const hourTex = new Map();
  const getSunTex = () => (sunTex ||= skyTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,235,1)'); r.addColorStop(0.3, 'rgba(255,226,74,1)'); r.addColorStop(0.42, 'rgba(255,196,40,0.95)'); r.addColorStop(0.5, 'rgba(255,200,60,0.35)'); r.addColorStop(1, 'rgba(255,200,60,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }));
  const getDotTex = () => (dotTex ||= skyTex(32, 32, (g) => { g.beginPath(); g.arc(16, 16, 13, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); }));
  const getHourTex = (h) => { if (!hourTex.has(h)) hourTex.set(h, skyTex(128, 128, (g) => { g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(`${h}時`, 64, 66); g.fillStyle = '#9a4a00'; g.fillText(`${h}時`, 64, 66); })); return hourTex.get(h); };
  const skyPts = (list, size, opt) => { // list：[[x, y, z]]、size：画面上の大きさ（px）
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    const mat = new THREE.PointsMaterial({ size: size * (window.devicePixelRatio || 1), sizeAttenuation: false, transparent: true, depthWrite: true, ...opt }); // 奥行きも書く（あとから空を塗る描き方でも、上書きされないように）
    // 奥行きは「いちばん奥」にする：地図の描ける距離の外でも切れず、どの建物よりも後ろになる（建物の後ろに回ると隠れる）
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position.z = gl_Position.w * 0.9999;'); };
    const m = new THREE.Points(g, mat);
    m.frustumCulled = false; return m;
  };
  /** o：{ eye: [x, y, z]（目の位置。z は対象地点の地面から）, sun: { azimuth, altitude }, path: [{ az, alt, hour }], showPath, key（通り道が変わる目印：日付など） }。null で消す */
  function setSky(o) {
    lastSky = o;
    if (!skyGroup) return;
    const RAD = Math.PI / 180;
    const P = (az, alt, d) => { const a = az * RAD, h = alt * RAD; return [o.eye[0] + Math.sin(a) * Math.cos(h) * d, o.eye[1] + Math.cos(a) * Math.cos(h) * d, o.eye[2] + Math.sin(h) * d]; };
    const key = o ? `${o.key}|${o.eye.map((v) => v.toFixed(1)).join(',')}|${o.showPath ? 1 : 0}` : '';
    if (key !== skyKey) { // 通り道は、日付・目の位置・表示の切り替えが変わったときだけ作り直す
      skyKey = key;
      for (const c of skyGroup.children) { c.geometry.dispose(); c.material.dispose(); }
      skyGroup.clear(); skySun = null;
      if (o) {
        if (o.showPath && o.path?.length) {
          const hours = o.path.filter((p) => p.hour != null);
          // 建物に隠れている部分も、薄く（透けた色で）建物の上に重ねて描く（奥行きを見ない）。そのあと、隠れていない部分を今までどおりの濃さで描く
          for (const [ghost, order] of [[true, 3], [false, 4]]) {
            const g = ghost ? { depthTest: false, depthWrite: false } : {}, add = (m) => { m.renderOrder = order; skyGroup.add(m); };
            add(skyPts(o.path.map((p) => P(p.az, p.alt, SKY_D)), 4, { map: getDotTex(), color: 0xe8890c, alphaTest: ghost ? 0.05 : 0.4, ...(ghost ? { opacity: 0.4 } : {}), ...g }));
            if (hours.length) add(skyPts(hours.map((p) => P(p.az, p.alt, SKY_D)), 9, { map: getDotTex(), color: 0xc55a00, alphaTest: ghost ? 0.05 : 0.4, ...(ghost ? { opacity: 0.45 } : {}), ...g }));
            for (const p of hours) add(skyPts([P(p.az, p.alt + 2.8, SKY_D)], 34, { map: getHourTex(p.hour), alphaTest: ghost ? 0.02 : 0.05, ...(ghost ? { opacity: 0.45 } : {}), ...g })); // 目印の少し上に「9時」など
          }
        }
        skySun = skyPts([[0, 0, 0]], 46, { map: getSunTex(), alphaTest: 0.02 }); skySun.renderOrder = 5;
        skyGroup.add(skySun);
      }
    }
    if (o && skySun) { skySun.visible = o.sun?.altitude > -0.5; if (skySun.visible) skySun.position.set(...P(o.sun.azimuth, o.sun.altitude, SKY_D * 0.985)); } // 夜は太陽を描かない
    if (enabled) map.triggerRepaint();
  }

  /** 周辺の家の壁に、置いた窓の位置の印（橙色の四角）を描く。list：{ id, bid（その家）, x, y（壁の0.3m外）, z（対象地点の地面からの高さ）, normalAz（壁の向き） } */
  function setMarks(list) {
    lastMarks = list || [];
    if (!markGroup) return;
    markGroup.clear();
    for (const w of lastMarks) {
      const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), x = w.x - nx * 0.22, y = w.y - ny * 0.22;
      const m = new THREE.Mesh(winGeo, markMat); m.position.set(x, y, w.z); m.up.set(0, 0, 1); m.lookAt(x + nx, y + ny, w.z); m.scale.set(1.3, 1.3, 1);
      m.add(new THREE.LineSegments(winEdge, markLine));
      markGroup.add(m);
    }
    if (enabled) map.triggerRepaint();
  }

  /** 画面の点（地図の左上からのpx）にある印（周辺の家に置いた窓の位置）を返す：{ id, bid }。なければ null（手前の建物に隠れているかは呼ぶ側で確かめる） */
  function pickMark(pt) {
    if (!enabled || !lastMat || !lastMarks.length) return null;
    const cv = map.getCanvas(), cw = cv.clientWidth, ch = cv.clientHeight;
    const v = new THREE.Vector3();
    const scr = (x, y, z) => { v.set(x, y, z).applyMatrix4(lastMat); return [(v.x + 1) / 2 * cw, (1 - v.y) / 2 * ch, v.z]; };
    const inside = (q, x, y) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    let best = null, bz = Infinity;
    for (const w of lastMarks) {
      const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), tx = Math.cos(a), ty = -Math.sin(a);
      const R = 0.65 + 0.2, px = w.x - nx * 0.22, py = w.y - ny * 0.22; // 少し大きめに（押しやすく）
      const q = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([u, h]) => scr(px + tx * u, py + ty * u, w.z + h));
      if (q.some((c) => !(c[2] > -1 && c[2] < 1))) continue; // カメラの後ろ
      const c0 = scr(px, py, w.z);
      if (!inside(q, pt.x, pt.y) && Math.hypot(c0[0] - pt.x, c0[1] - pt.y) > 14) continue; // 小さく見える印は、中心から14px以内も当たりにする
      const z = q.reduce((t, c) => t + c[2], 0) / 4;
      if (z < bz) { bz = z; best = { id: w.id, bid: w.bid }; }
    }
    return best;
  }

  /** 室内から眺めている目の位置（[x, y, z]。null で消す）。動いたら、壁に穴をあける窓を決め直す */
  function setEye(e) {
    const same = (!e && !inEye) || (e && inEye && Math.hypot(e[0] - inEye[0], e[1] - inEye[1]) < 0.01);
    inEye = e ? [e[0], e[1], e[2]] : null;
    if (!same && inId) setWindows(lastWins);
    if (!same && peek.size) buildPeek(); // 外から室内を見ているとき：描く壁を決め直す
  }
  /** 室内から眺めている建物の窓 w が、今の目の位置から室内側から直接見えるか（目の位置が分からないときは見えることにする） */
  function inSeen(w) {
    const ring = inRing || S.byId?.get(inId)?.xy; if (!inEye || !ring) return true;
    const a = (w.normalAz * Math.PI) / 180;
    return seenFromInside(ring, inEye, w.x - Math.sin(a) * 0.3, w.y - Math.cos(a) * 0.3, w.normalAz);
  }

  /** 窓を付ける壁を青く塗る。seg：{ p, q（壁の両端の平面座標）, nx, ny（外向き）, z0, z1（標高）}、null で消す */
  function setWallHighlight(seg) {
    if (!hlGroup) return;
    for (const o of hlGroup.children) o.geometry?.dispose(); // 前の強調の部品を片付ける
    hlGroup.clear();
    if (seg) {
      const g0 = S.groundZ ?? 0, o = 0.12; // 壁面のすぐ外側に描く
      const [px, py] = [seg.p[0] + seg.nx * o, seg.p[1] + seg.ny * o], [qx, qy] = [seg.q[0] + seg.nx * o, seg.q[1] + seg.ny * o];
      const z0 = seg.z0 - g0, z1 = seg.z1 - g0;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([px, py, z0, qx, qy, z0, qx, qy, z1, px, py, z0, qx, qy, z1, px, py, z1], 3));
      const hm = new THREE.Mesh(geo, seg.inner ? inStencil(hlMat) : hlMat); if (seg.inner) hm.renderOrder = 22.5; hlGroup.add(hm); // ポーチの中の壁は開口から見える所だけ
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute([px, py, z0, qx, qy, z0, qx, qy, z1, px, py, z1, px, py, z0], 3));
      const hl = new THREE.Line(lg, seg.inner ? inStencil(hlLine) : hlLine); if (seg.inner) hl.renderOrder = 22.6; hlGroup.add(hl);
    }
    if (enabled) map.triggerRepaint();
  }

  /** 画面の点（地図の左上からのpx）にある窓のIDを返す（いちばん手前の窓。なければ null） */
  function pickWindow(pt) {
    if (!enabled || !lastMat || !lastWins.length) return null;
    const cv = map.getCanvas(), cw = cv.clientWidth, ch = cv.clientHeight, g0 = S.groundZ ?? 0;
    const v = new THREE.Vector3();
    const scr = (x, y, z) => { v.set(x, y, z).applyMatrix4(lastMat); return [(v.x + 1) / 2 * cw, (1 - v.y) / 2 * ch, v.z]; };
    const inside = (q, x, y) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    let best = null, bz = Infinity;
    for (const w of lastWins) {
      const a = (w.normalAz * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a), tx = Math.cos(a), ty = -Math.sin(a);
      const W = (w.ww || 1.69) / 2 + 0.15, H = (w.wh || 2.03) / 2 + 0.15; // 少し大きめに（押しやすく）
      const px = w.x - nx * 0.22, py = w.y - ny * 0.22, pz = w.z - g0;
      const q = [[-W, -H], [W, -H], [W, H], [-W, H]].map(([u, h]) => scr(px + tx * u, py + ty * u, pz + h));
      if (q.some((c) => !(c[2] > -1 && c[2] < 1))) continue; // カメラの後ろ
      const c0 = scr(px, py, pz);
      if (!inside(q, pt.x, pt.y) && Math.hypot(c0[0] - pt.x, c0[1] - pt.y) > 10) continue; // 小さく見える窓は、中心から10px以内も当たりにする
      const z = q.reduce((t, c) => t + c[2], 0) / 4;
      if (z < bz) { bz = z; best = w.id; }
    }
    return best;
  }

  /** ビルトインガレージ：シャッター側の開口から中（奥の壁・横の壁・天井・土間）が見えるように描く。
   *  建物本体はそのままで、開口の部分だけステンシルで「のぞき窓」にする（見た目だけ。日影の計算は変えない）。
   *  list：{ x, y, z（開口の中心の高さ）, az（外向き）, w, h, xy（ガレージの平面形）, z0（床）, z1（天井）, oi（開口の辺の番号） } */
  const garMat = new THREE.MeshLambertMaterial({ color: 0x2f3438, side: THREE.DoubleSide });
  const garGeo = new THREE.PlaneGeometry(1, 1);
  const SB = 0x80; // 地図側が使わない上の桁
  const garMask = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: SB, stencilFuncMask: SB, stencilWriteMask: SB, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const garDepth = new THREE.ShaderMaterial({ colorWrite: false, depthWrite: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide,
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main(){ gl_FragDepth = 1.0; }',
    stencilWrite: true, stencilRef: SB, stencilFuncMask: SB, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc });
  // 中の面は光の計算をせず、面ごとに明るさを変えて奥行きがわかるようにする（建物の中なので影の計算では真っ暗になるため）
  const garShade = (hex) => new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: SB, stencilFuncMask: SB, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc });
  const garBack = garShade(0x9c978e), garSide = garShade(0xb9b3a8), garCeil = garShade(0x7d7973), garFloor = garShade(0xc4c0b6);
  const garClear = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide, transparent: true, // 半透明の物（壁の青い印など）を描き終えてから印を消す
    stencilWrite: true, stencilRef: 0, stencilFuncMask: SB, stencilWriteMask: SB, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp });
  let hasStencil = null;
  function garInside(o, g0) {
    const xy = o.xy, n = xy.length, z0 = o.z0 - g0 + 0.02, z1 = o.z1 - g0, out = [];
    const a = (o.az * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
    for (let i = 0; i < n; i++) {
      if (i === o.oi) continue; // 開口の辺は壁にしない
      const p = xy[i], q = xy[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.05) continue;
      const pos = [p[0], p[1], z0, q[0], q[1], z0, q[0], q[1], z1, p[0], p[1], z0, q[0], q[1], z1, p[0], p[1], z1];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const par = Math.abs((ex * ny - ey * nx) / L) > 0.7; // 開口と平行なら奥の壁
      out.push([g, par ? garBack : garSide]);
    }
    const shape = new THREE.Shape(xy.map(([x, y]) => new THREE.Vector2(x, y)));
    const flat = (z) => { const g = new THREE.ShapeGeometry(shape); g.translate(0, 0, z); return g; };
    out.push([flat(z1), garCeil], [flat(z0), garFloor]);
    return out;
  }
  function setGarages(list) {
    if (!garGroup) return;
    for (const o of garGroup.children) if (o.geometry && o.geometry !== garGeo) o.geometry.dispose(); // 前の中の床・壁の部品を片付ける（時刻を動かすたびに作り直すため。共通の板は残す）
    garGroup.clear();
    if (hasStencil == null && renderer) hasStencil = !!renderer.getContext().getContextAttributes()?.stencil;
    const g0 = S.groundZ ?? 0;
    for (const o of list || []) {
      const a = (o.az * Math.PI) / 180, nx = Math.sin(a), ny = Math.cos(a);
      const plate = (mat, ord) => {
        const m = new THREE.Mesh(garGeo, mat);
        const x = o.x + nx * 0.04, y = o.y + ny * 0.04, z = o.z - g0;
        m.position.set(x, y, z); m.up.set(0, 0, 1); m.lookAt(x + nx, y + ny, z); m.scale.set(o.w, o.h, 1);
        m.renderOrder = ord; garGroup.add(m); return m;
      };
      if (!hasStencil || !(o.xy?.length >= 3)) { plate(garMat, 0); continue; }
      plate(garMask, 20); // 1. 開口の見えている部分に印を付ける
      plate(garDepth, 21); // 2. 印の部分だけ奥行きを消す（外壁の面を消す）
      for (const [g, mat] of garInside(o, g0)) { const m = new THREE.Mesh(g, mat); m.renderOrder = 22; garGroup.add(m); } // 3. 中を描く
      plate(garClear, 23); // 4. 印を消す（地図側の描画に残さない）
    }
    map.triggerRepaint();
  }
  // ---------- 外から室内を見る（周辺の建物からプランの家を眺めるとき）：窓をくり抜いて、その階全体の室内を描く ----------
  // 間仕切り壁のデータはないので、階ごとに1つの広い部屋として描く（床は茶色、天井と壁は白っぽい色。光の計算はしない）
  const peekFloor = garShade(0x8f5f36), peekCeil = garShade(0xe9e6df), peekWallA = garShade(0xf3f0ea), peekWallB = garShade(0xd9d5cc);
  /** list：[{ id（建物）, floors: [{ z0（床）, z1（天井）。どちらも対象地点の地面から, xy（その階の外周）, fh・ch（床・天井にあける吹き抜けの穴） }], rims（吹き抜けのふち） }]。null・空でやめる */
  function setPeek(list) {
    peek = new Map((list || []).filter((o) => o?.id && o.floors?.length).map((o) => [o.id, { floors: o.floors, rims: o.rims || [] }]));
    buildPeek(); setWindows(lastWins); setSunPatches(lastPatches); // 日だまりの描き方（窓の穴の中だけ・室内）も合わせる
  }
  function buildPeek() {
    if (!peekGroup) return;
    for (const o of peekGroup.children) o.geometry.dispose();
    peekGroup.clear();
    const add = (g, mat) => { const m = new THREE.Mesh(g, mat); m.renderOrder = 22; m.frustumCulled = false; peekGroup.add(m); };
    for (const pk of peek.values()) for (const r of pk.rims) { const g = rimGeo(r); if (g) add(g, peekWallB); } // 吹き抜けのふち
    for (const [pid, pk] of peek) for (const f of pk.floors) {
      const hb = S.byId?.get(pid), sl = f === pk.floors[pk.floors.length - 1] && hb?.roofPieces?.length, zt = sl ? ceilFn(f.z1, hb, f.drop) : null; // いちばん上の階：屋根に沿った天井
      const xy = f.xy, n = xy.length; if (!(n >= 3) || !(f.z1 - f.z0 > 0.5)) continue;
      const z0 = f.z0 + 0.02, z1 = f.z1, A = [], B = [];
      let area = 0; for (let i = 0; i < n; i++) { const p = xy[i], q = xy[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
      const sign = area > 0 ? 1 : -1;
      for (let i = 0; i < n; i++) { // 壁：向きで2色に分けて、奥行きが分かるようにする
        const p = xy[i], q = xy[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1]; if (Math.hypot(ex, ey) < 0.05) continue;
        // 目の位置から外側の面が見えている壁（窓の付いている手前の壁など）は描かない。描くと、窓の穴をその壁がふさいでしまう
        if (inEye && (inEye[0] - p[0]) * sign * ey + (inEye[1] - p[1]) * -sign * ex > 0) continue;
        const arr = Math.abs(ex) >= Math.abs(ey) ? A : B, m = zt ? Math.max(1, Math.ceil(Math.hypot(ex, ey) / 0.3)) : 1;
        for (let u = 0; u < m; u++) { const a = [p[0] + (ex * u) / m, p[1] + (ey * u) / m], c = [p[0] + (ex * (u + 1)) / m, p[1] + (ey * (u + 1)) / m], za = zt ? Math.max(z0, zt(...a)) : z1, zc = zt ? Math.max(z0, zt(...c)) : z1; arr.push(a[0], a[1], z0, c[0], c[1], z0, c[0], c[1], zc, a[0], a[1], z0, c[0], c[1], zc, a[0], a[1], za); }
      }
      for (const [pos, mat] of [[A, peekWallA], [B, peekWallB]]) if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); add(g, mat); }
      add(zt ? slopeCeilGeo(xy, f.ch, z1, hb, f.drop) : plateGeo(xy, f.ch, z1), peekCeil); add(plateGeo(xy, f.fh, z0), peekFloor); // 吹き抜けの範囲は穴をあける
      { const [pa, pb] = partGeo(f.parts, z0, zt || z1); if (pa) add(pa, peekWallA); if (pb) add(pb, peekWallB); } // 間仕切り
      doorMeshes(f.doors, z0, add, zt || z1, [peekWallA, peekWallB]); // 室内ドアと、その上の垂れ壁
    }
    if (enabled) map.triggerRepaint();
  }

  // ---------- 室内の日だまり：窓を通った日差しが当たる床・壁を、明るい黄色で描く ----------
  const patchOpt = { color: 0xffe033, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
  const patchMat = new THREE.MeshBasicMaterial(patchOpt); // 室内から眺めるとき
  const patchPeek = new THREE.MeshBasicMaterial({ ...patchOpt, stencilWrite: true, stencilRef: SB, stencilFuncMask: SB, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc }); // 外から窓ごしに見るとき（窓の穴の中だけ）
  /** list：[{ floor（床に当たるなら true）, pts: [[x, y, z] ×4]（z は対象地点の地面から） }]。null・空で消す */
  function setSunPatches(list) {
    lastPatches = list || null;
    if (!patchGroup) return;
    for (const o of patchGroup.children) o.geometry.dispose();
    patchGroup.clear();
    if (list?.length) {
      const pos = [];
      for (const q of list) { const up = q.floor ? 0.05 : 0, [a, b, c, d] = q.pts; for (const p of [a, b, c, a, c, d]) pos.push(p[0], p[1], p[2] + up); } // 床の日だまりは、床の板より少し上に
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.Mesh(g, peek.size && stencilOk() ? patchPeek : patchMat); m.renderOrder = 22.5; m.frustumCulled = false; // 室内（順番22）のあと、印を消す（23）前
      patchGroup.add(m);
    }
    if (enabled) map.triggerRepaint();
  }

  // ---------- エアコン（部屋ごとの室温の設定で置いた部屋の内壁に、白い箱で表示する） ----------
  let acGroup = null, lastACs = null;
  const acMat = new THREE.MeshLambertMaterial({ color: 0xf4f4f2 }), acEdge = new THREE.LineBasicMaterial({ color: 0x9a9a9a });
  /** list：[{ x, y（平面座標）, z（箱の中心の高さ。対象地点の地面から）, nx, ny（室内へ向く向き） }]。null・空で消す */
  function setACs(list) {
    lastACs = list || null;
    if (!acGroup) return;
    for (const o of acGroup.children) o.geometry?.dispose();
    acGroup.clear();
    for (const a of list || []) {
      const g = new THREE.BoxGeometry(0.8, 0.25, 0.3), m = new THREE.Mesh(g, acMat), e = new THREE.LineSegments(new THREE.EdgesGeometry(g), acEdge);
      for (const o of [m, e]) { o.position.set(a.x + a.nx * 0.05, a.y + a.ny * 0.05, a.z); /* 壁の内側に収める（奥行0.3mの箱の背が壁から約0.15m内側。外壁からはみ出して外から見えないように） */ o.rotation.z = Math.atan2(a.ny, a.nx) - Math.PI / 2; o.renderOrder = 22.4; }
      acGroup.add(m, e);
    }
    if (enabled) map.triggerRepaint();
  }

  /** 画面の点にある建物のIDを返す（いちばん手前の建物。なければ null） */
  // 3Dでダブルクリックして選んだもの（S.sel3d）を青く重ねて表示する：{ host, aid }＝バルコニー・庇など、{ host, rail }＝ルーフバルコニーの手すり壁、{ host, roof }＝屋根の面
  let selGroup = null;
  const selMat = new THREE.MeshBasicMaterial({ color: 0x1e7bd6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const isTop = (P, o) => { // 上を向いた面（屋根・屋上）か
    const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; return nz > 0.25 * Math.hypot(nx, ny, nz);
  };
  function setSel3d() {
    if (selGroup) { for (const o of selGroup.children) o.geometry.dispose(); selGroup.clear(); }
    const sel = S.sel3d;
    if (sel && scene && pickTris) {
      const P = pickTris.pos, out = [], memo = new Map();
      const want = (id) => { if (!memo.has(id)) { const b = S.byId?.get(id); memo.set(id, !!b && (sel.roof ? id === sel.host : b.kind === 'attach' && b.host === sel.host && (sel.aid ? b.item?.id === sel.aid : !b.item))); } return memo.get(id); };
      for (let k = 0; k < pickTris.owners.length; k++) {
        const id = pickTris.owners[k]; if (!id || !want(id)) continue;
        const o = k * 9; if (sel.roof && !isTop(P, o)) continue;
        for (let j = 0; j < 9; j++) out.push(P[o + j]);
      }
      if (out.length) {
        if (!selGroup) { selGroup = new THREE.Group(); scene.add(selGroup); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
        const m = new THREE.Mesh(g, selMat); m.renderOrder = 23.6; m.frustumCulled = false; selGroup.add(m);
      }
    }
    if (enabled) map.triggerRepaint();
  }
  /** 画面の点 pt で押した建物（手前のもの）と、押した面が屋根・屋上（上向きの面）か。なければ null */
  function pickFace(pt) { return pickBuilding(pt, true); }
  function pickBuilding(pt, face = false) {
    if (!enabled || !lastMat || !pickTris) return null;
    const cv = map.getCanvas(), x = (pt.x / cv.clientWidth) * 2 - 1, y = 1 - (pt.y / cv.clientHeight) * 2;
    const inv = lastMat.clone().invert();
    const a = new THREE.Vector3(x, y, -1).applyMatrix4(inv), b = new THREE.Vector3(x, y, 1).applyMatrix4(inv);
    const ray = new THREE.Ray(a, b.clone().sub(a).normalize());
    const P = pickTris.pos, v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), hit = new THREE.Vector3();
    let best = null, bd = Infinity, bo = 0;
    for (let k = 0; k < pickTris.owners.length; k++) {
      const id = pickTris.owners[k]; if (!id) continue;
      const o = k * 9;
      v0.set(P[o], P[o + 1], P[o + 2]); v1.set(P[o + 3], P[o + 4], P[o + 5]); v2.set(P[o + 6], P[o + 7], P[o + 8]);
      if (!ray.intersectTriangle(v0, v1, v2, false, hit)) continue;
      const d = hit.distanceTo(a); if (d < bd) { bd = d; best = id; bo = o; }
    }
    return face ? (best ? { id: best, top: isTop(P, bo) } : null) : best;
  }

  return {
    setWindows, setWallHighlight, pickWindow, pickPart, setPartSel, pickBuilding, pickFace, setSel3d, setGarages, setInside, setMarks, pickMark, setSky, setEye, setPeek, setSunPatches, setACs, setLookShadow, setLookLite, setFlood, setFloodLevel,
    debugWin() { if (!lastMat || !lastWins.length) return null; const w = lastWins[0], cv = map.getCanvas(), v = new THREE.Vector3(w.x, w.y, w.z - (S.groundZ ?? 0)).applyMatrix4(lastMat); return [(v.x + 1) / 2 * cv.clientWidth, (1 - v.y) / 2 * cv.clientHeight, v.z]; },
    setEnabled(on) { enabled = on; if (on) update(); map.triggerRepaint(); },
    get enabled() { return enabled; },
    update() { if (enabled) update(); },
    setSun, setQuality,
    _dbg() { return { THREE, scene, renderer, garGroup, map }; }, // 確認用（?debug のときだけ外から使う）
  };
}

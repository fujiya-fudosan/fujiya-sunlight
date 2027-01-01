// 富士屋不動産 日当たり・日影シミュレーター（第2段階）
import { sunPosition, sunTimes, seasonalPoints, jstDate, toJst, fmtTime, sunLight } from './sun.js?v=650';
import { decodeRoof, makeProjector, buildingShadow, isSunlit, dayTimeline, minRect, ringArea } from './shadow.js?v=650';
import { initFeatures, noteSaved } from './features.js?v=650';
import { initFlood } from './flood.js?v=650';
import { createView3D, RADIUS_3D, in3d } from './view3d.js?v=650';
// お客様用URLの圧縮・復元（ブラウザの圧縮機能がない古いスマートフォンでも同じように動くよう、ライブラリを使う）
import { deflateSync, inflateSync } from 'https://unpkg.com/fflate@0.8.2/esm/browser.js';

const DATA = './'; // 建物データ（同じ GitHub Pages から配信）
const HALF = 700; // 日影を描く範囲（対象地点から東西南北 700m）
const MIN_ALT_FOR_RANGE = 6; // 取得範囲の決定に使う最小太陽高度（°）
const EDIT_KEY = 'fujiya-sunlight-edits-v1';
const USAGE = { 401: '業務施設', 402: '商業施設', 403: '宿泊施設', 404: '商業系複合施設', 411: '住宅', 412: '共同住宅', 413: '店舗等併用住宅', 414: '店舗等併用共同住宅', 415: '作業所併用住宅', 421: '官公庁施設', 422: '文教厚生施設', 431: '運輸倉庫施設', 441: '工場', 451: '農林漁業用施設', 452: '供給処理施設', 453: '防衛施設', 454: 'その他', 461: '不明' };
const CITY = { 13104: '新宿区', 13105: '文京区', 13114: '中野区', 13116: '豊島区', 13117: '北区', 13118: '荒川区', 13119: '板橋区', 13120: '練馬区', 13121: '足立区' };

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const loadEdits = () => { try { return JSON.parse(localStorage.getItem(EDIT_KEY) || '{}'); } catch { return {}; } };
const saveEdits = () => { if (document.body.classList.contains('viewer')) return; try { localStorage.setItem(EDIT_KEY, JSON.stringify(S.edits)); } catch { /* 保存できない環境では保存しない */ } noteSaved(); };

const S = {
  index: null, target: null, proj: null, groundZ: null, groundSrc: '',
  ymd: toJst(new Date()).ymd, minutes: 720, hm: 1.5, step: 15,
  basis: 'lod1', includeTarget: false, base: 'pale', view3d: false,
  meshCache: new Map(), roofCache: new Map(), buildings: [], byId: new Map(), targetBldg: null, selected: null,
  edits: loadEdits(), times: null, timeline: null,
};

const anim = { on: false, last: 0, id: 0 }; // 日影アニメーションの状態

// ---------- 地図 ----------
const GSI = (id, ext, max) => ({ type: 'raster', tiles: [`https://cyberjapandata.gsi.go.jp/xyz/${id}/{z}/{x}/{y}.${ext}`], tileSize: 256, maxzoom: max, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル</a>' });
const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    sources: { pale: GSI('pale', 'png', 18), std: GSI('std', 'png', 18), photo: GSI('seamlessphoto', 'jpg', 18) },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#fbfaf7' } },
      { id: 'pale', type: 'raster', source: 'pale' },
      { id: 'std', type: 'raster', source: 'std', layout: { visibility: 'none' } },
      { id: 'photo', type: 'raster', source: 'photo', layout: { visibility: 'none' } },
    ],
  },
  center: [139.7089, 35.7565], zoom: 16.5, maxZoom: 20, minZoom: 11, maxPitch: 70,
  customAttribution: '国土交通省 PLATEAU（加工）',
  preserveDrawingBuffer: true, // 地図の部品 4系用
  canvasContextAttributes: { preserveDrawingBuffer: true, stencil: true }, // 画像保存・表示確認のため描画内容を保持する（ステンシルはガレージの開口に使う）
  centerClampedToGround: false, // 3D表示で水平より上を向けるように、回る中心を地面より上にも置けるようにする
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
// 3D表示で水平より上を向いたときの空（地図の部品 5系だけ）
map.on('load', () => { try { map.setSky?.({ 'sky-color': '#9cc9f0', 'horizon-color': '#e6f0f8', 'fog-color': '#eef3f7', 'fog-ground-blend': 1, 'horizon-fog-blend': 0.5, 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0 }); } catch (e) { console.warn(e); } });
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
map.on('rotate', () => { $('north').querySelector('i').style.transform = `rotate(${-map.getBearing()}deg)`; });

// 2D表示の日影は、地図の上に重ねた描画面に直接描く。
// 影は不透明で塗ってから描画面全体を半透明にするため、複数の建物の影が重なっても濃くならない。
// 建物の部分はくり抜き、建物と対象物件の枠が見えるようにする。
const overlay = document.createElement('canvas');
overlay.className = 'shadow-overlay';
map.getCanvasContainer().appendChild(overlay);
const octx = overlay.getContext('2d');
// 3D表示で、立体にする範囲（半径300m）より外の建物の影を地面に描く描画面（対象地点から東西南北700mを1枚の画像にする）。
// 影は不透明で塗り、地図に重ねるときに半透明にするため、2D表示と同じく重なっても濃くならない
// 大きさは2のべき乗（1024・2048など）にしない。2のべき乗だと地図側が縮小用の画像を求め、それがないため全体が黒く写る
const OUTER_PX = 2000;
const outerCanvas = Object.assign(document.createElement('canvas'), { width: OUTER_PX, height: OUTER_PX });
const gctx = outerCanvas.getContext('2d');
let outerKey = '';
// 対象地点の赤い印：ふだんは隠し、「表示」欄のチェックで出す（この端末に覚えておく）
const PIN_KEY = 'fujiya-sunlight-showpin';
const setPin = (on) => { document.body.classList.toggle('show-pin', on); $('showPin').checked = on; };
setPin((() => { try { return localStorage.getItem(PIN_KEY) === '1'; } catch { return false; } })());
$('showPin').addEventListener('change', (e) => { setPin(e.target.checked); try { localStorage.setItem(PIN_KEY, e.target.checked ? '1' : '0'); } catch { /* 保存できない環境 */ } });
const targetMarker = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'target-marker' }) });

// 第3段階の機能（検討プラン・新築・窓・累積日影図・画像保存）
const F = initFeatures({ reveal: (n) => reveal(n), loadShown: () => loadShown(), loadHidden: () => tabsOn && !tabAll && !loadShown(),
  S, map, $, el, toast: (m) => toast(m), overlay,
  applyHeights: () => applyHeights(), refreshAll: () => refreshAll(), draw: () => draw(), scheduleDraw: () => scheduleDraw(),
  selectBuilding: (id) => selectBuilding(id), openSheet: (o) => openSheet(o),
  // 眺めている間の操作盤から、日付・時刻を変える（0〜24時・どの日でも）
  setMinutes: (m) => { if (anim.on) pauseAnim(); setMinutes(m); },
  setYmd: (v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return; if (anim.on) pauseAnim(); S.ymd = v; refreshAll(); },
  // 眺めている間の操作盤から再生する。morning：朝（日の出）から。そうでなければ、再生中は一時停止・止まっていれば今の時刻から続ける
  playDay: (morning) => { if (anim.on) { pauseAnim(); if (!morning) return; } if (morning) S.minutes = Math.ceil(S.times?.sunrise ?? 360); playAnim(); },
  get animOn() { return anim.on; },
  z0: () => z0(), excludeId: () => excludeId(), screenTransform: () => screenTransform(),
  get lastSun() { return S.lastSun; },
  describe: (b) => describe(b), setDrawView: (on) => setDrawView(on),
  setSel3d: (o) => setSel3d(o),
  mapPadding: () => mapPadding(), updateBuildingLayer: () => updateBuildingLayer(),
  setTarget: (lat, lng, info) => setTarget(lat, lng, info),
  // 作業データの読み込み：建物の修正（高さ・除外・一部の高さ・斜線）を今のデータに追加する
  saveEdits: () => saveEdits(),
  importEdits: (edits) => { Object.assign(S.edits, edits); saveEdits(); },
  // 現況のデータ修正を1棟だけ元に戻す（変更の一覧から）
  revertEdit: (id) => { delete S.edits[id]; saveEdits(); applyHeights(); refreshAll(); },
  // 既存建物の一部の高さの変更は、現況のデータ修正として保存する（すべての検討プランに反映）
  setCuts: (id, cuts, shape) => {
    const cur = { ...(S.edits[id] || {}) };
    if (cuts.length) { cur.cuts = cuts; if (shape) cur.shape = shape; } else { delete cur.cuts; if (cur.shape === 'pc') delete cur.shape; }
    if (cur.H == null && !cur.deleted && !cur.cuts && !cur.slope && !cur.shape) delete S.edits[id]; else S.edits[id] = cur;
    saveEdits(); applyHeights(); refreshAll();
  },
  // 既存建物の屋根の斜線（箱型の建物を実際の屋根の形に近づける）も、現況のデータ修正として保存する
  setSlope: (id, slope) => {
    const cur = { ...(S.edits[id] || {}) };
    if (slope) cur.slope = slope; else delete cur.slope;
    if (cur.H == null && !cur.deleted && !cur.cuts && !cur.slope && !cur.shape) delete S.edits[id]; else S.edits[id] = cur;
    saveEdits(); applyHeights(); refreshAll();
  },
  // 現況のデータ修正として、点群・LOD2の屋根を使うか（'pc'）・箱の形にするか（'box'）を決める
  setShape: (id, shape) => {
    const cur = { ...(S.edits[id] || {}) }; if (shape === 'pc') { delete cur.cuts; delete cur.slope; delete cur.shape; } else cur.shape = shape;
    if (cur.H == null && !cur.deleted && !cur.cuts && !cur.slope && !cur.shape) delete S.edits[id]; else S.edits[id] = cur;
    saveEdits(); applyHeights(); refreshAll();
  },
  get V() { return V; },
});

// 3D表示（three.js による建物どうしの影）
const V = createView3D({ S, map });
const FL = initFlood({ S, map, V, F, $, el, toast: (m) => toast(m), openSheet: (o) => openSheet(o) }); // 浸水を見る（当社用）
if (new URLSearchParams(location.search).has('debug')) window.__V = V; // 動作確認用

// 動作確認用（ブラウザの開発者ツールから状態を確認できるようにする）
window.__sim = { get state() { return S; }, map, overlay, F, V };

map.on('load', async () => {
  const empty = { type: 'FeatureCollection', features: [] };
  // 3D表示用の日影（地面に描き、その上に立体の建物を表示）
  map.addSource('shadow3d', { type: 'geojson', data: empty });
  map.addLayer({ id: 'shadow3d', type: 'fill', source: 'shadow3d', layout: { visibility: 'none' }, paint: { 'fill-color': '#2b2b2b', 'fill-opacity': 0.3, 'fill-antialias': false } });
  // 3D表示：半径300mより外の建物の影（地面）。位置は対象物件を指定したときに合わせる
  const c0 = map.getCenter(), dd = 0.001;
  map.addSource('shadowOuter', { type: 'canvas', canvas: outerCanvas, animate: false,
    coordinates: [[c0.lng - dd, c0.lat + dd], [c0.lng + dd, c0.lat + dd], [c0.lng + dd, c0.lat - dd], [c0.lng - dd, c0.lat - dd]] });
  map.addLayer({ id: 'shadowOuter', type: 'raster', source: 'shadowOuter', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.45, 'raster-fade-duration': 0 } }, map.getLayer('three3d') ? 'three3d' : undefined); // 立体（three.js）の下に敷く
  map.addSource('bldg', { type: 'geojson', data: empty, promoteId: 'id' });
  map.addLayer({ id: 'bldg-fill', type: 'fill', source: 'bldg', paint: {
    'fill-color': ['match', ['get', 'st'], 'edit', '#f6c27a', 'est', '#e6e6e3', 'scen', '#a9c8ea', 'plan', '#f2b8c0', 'added', '#f0c08a', ['interpolate', ['linear'], ['get', 'H'], 3, '#f3eee2', 10, '#ddd2ba', 20, '#b9c2ae', 45, '#7f9a8c', 90, '#2f5d50']],
    'fill-opacity': 0.88 } });
  map.addLayer({ id: 'bldg-line', type: 'line', source: 'bldg', filter: ['!=', ['get', 'st'], 'est'], paint: { 'line-color': '#8a8a84', 'line-width': 0.6 } });
  map.addLayer({ id: 'bldg-line-est', type: 'line', source: 'bldg', filter: ['==', ['get', 'st'], 'est'], paint: { 'line-color': '#777', 'line-width': 0.8, 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'bldg-3d', type: 'fill-extrusion', source: 'bldg', layout: { visibility: 'none' }, paint: {
    'fill-extrusion-color': ['match', ['get', 'st'], 'edit', '#f8cf8f', 'est', '#e8e8e4', 'scen', '#bcd5f0', 'plan', '#f6c9cf', 'added', '#f3cc9c', ['interpolate', ['linear'], ['get', 'H'], 3, '#f6f2e8', 20, '#d3dacb', 90, '#7f9a8c']],
    'fill-extrusion-base': ['get', 'B'], 'fill-extrusion-height': ['+', ['get', 'B'], ['get', 'H']], 'fill-extrusion-opacity': 0.95,
    'fill-extrusion-vertical-gradient': false } });
  map.addLayer({ id: 'bldg-sel', type: 'line', source: 'bldg', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#1e7bd6', 'line-width': 7, 'line-opacity': 0.85 } });
  map.addLayer({ id: 'bldg-plan', type: 'line', source: 'bldg', filter: ['==', ['get', 'st'], 'plan'], paint: { 'line-color': '#c8102e', 'line-width': 2, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'bldg-target', type: 'line', source: 'bldg', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#c8102e', 'line-width': 3.5 } });

  try { S.index = await (await fetch(DATA + 'index.json')).json(); } catch { toast('建物データの一覧を読み込めませんでした'); }
  renderDataInfo();
  await applyUrlParams();
  // 最初から3D表示にする（お客様用の画面は、URLを作ったときの表示に従う）
  if (!S.viewOnly && !S.view3d) $('view3d').click();
});

map.on('click', (e) => {
  if (S.viewOnly) { // お客様用（見るだけ）の画面：3Dで窓を1回押したら選ぶだけ（青く囲む）。眺めるのは2回続けて押したとき。ほかは何も変えない
    if (S.view3d && !F.isLooking?.()) { const wid = V.pickWindow(e.point); if (wid && F.pickWin(wid)) toast('窓を選びました。もう一度続けてタップ（ダブルクリック）すると、この窓から外を眺めます'); }
    return;
  }
  if (F.onMapClick(e)) return; // 外周の描画中
  if (F.isLooking?.() && !S.pickTarget && F.pickPart?.(e)) return; // 室内から眺めている間：間仕切りを押したら選ぶ（当社用）
  if (F.isLooking?.() && !S.pickTarget) return; // 窓・バルコニーから眺めている間は、押しても建物・窓を選ばない（「元の視点に戻る」で終える）
  if (S.view3d && !S.pickTarget && S.target) return; // 3D表示では1回押しても選ばない（見回すときに選び直さないように）。選ぶのはダブルクリック
  if (!map.getLayer('bldg-fill')) return;
  // 「地図で位置を指定し直す」を押したあと、またはまだ対象物件がないときだけ、クリックした地点を対象物件にする
  const pick = S.pickTarget || !S.target;
  if (S.pickTarget) { setPickTarget(false); selectBuilding(null); }
  else {
    const f = map.queryRenderedFeatures(e.point, { layers: ['bldg-fill'] })[0];
    if (f) { selectBuilding(f.properties.id); return; }
    selectBuilding(null);
  }
  if (!pick) return; // 対象物件の指定後は、建物のない所をクリックしても選択を外すだけ
  // 検討プランの地点から100m以内なら、同じ物件の位置の直しとしてプランの地点も直す（物件名・住所はそのまま）
  const t = moveScenarioTarget(e.lngLat.lat, e.lngLat.lng, 100);
  setTarget(e.lngLat.lat, e.lngLat.lng, t ? { name: t.name, address: t.address, keepView: true } : { name: '地図で指定した地点' });
});
// 3D表示：ダブルクリックで、押した窓（その窓を直す）・建物の箱を選ぶ
map.on('dblclick', (e) => {
  if (!S.view3d || S.drawMode || S.pickTarget) return;
  e.preventDefault();
  pick3d(e);
});
// タッチ（iPadなど）：同じ場所を続けて2回タップしたら、ダブルクリックと同じに選ぶ（3D表示では2回タップの拡大は、もともと止めてある）
{
  let last = null, hold = null; // last：前のタップ（時刻と位置）、hold：2回目のタップの位置
  map.on('touchstart', (e) => {
    hold = null;
    if (!S.view3d || S.drawMode || S.pickTarget || e.originalEvent.touches.length !== 1) { last = null; return; }
    if (last && e.originalEvent.timeStamp - last.t < 400 && Math.hypot(e.point.x - last.x, e.point.y - last.y) < 30) hold = { x: e.point.x, y: e.point.y };
  });
  map.on('touchend', (e) => {
    const t = e.originalEvent.timeStamp;
    if (hold) {
      const moved = Math.hypot(e.point.x - hold.x, e.point.y - hold.y) > 30; hold = null; last = null;
      if (!moved && S.view3d && !S.drawMode && !S.pickTarget) pick3d(e);
      return;
    }
    last = e.originalEvent.touches.length === 0 && e.originalEvent.changedTouches.length === 1 ? { t, x: e.point.x, y: e.point.y } : null;
  });
  map.on('touchcancel', () => { hold = null; last = null; });
}
/** 周辺の家に置いた窓の位置（橙色の印）を押していたら、そこから眺める。手前の建物に隠れている印は押したことにしない */
function pickNbrMark(e) {
  const mk = V.pickMark?.(e.point); if (!mk) return false;
  const hit = V.pickBuilding(e.point), hb = hit && S.byId.get(hit);
  if (hit && hit !== mk.bid && hb?.host !== mk.bid) return false;
  return !!F.lookNbr?.(mk.id);
}
/** 3Dで選んだバルコニー・庇・屋根などを青く表示する（null で消す） */
function setSel3d(o) { S.sel3d = o || null; V.setSel3d?.(); F.roofBar?.(S.sel3d); }
/** 3D表示で、押した窓（その窓を直す）・建物の箱を選ぶ */
function pick3d(e) {
  if (F.isLooking?.()) return; // 眺めている間は、選び直さない
  if (S.viewOnly) { const wid = V.pickWindow(e.point); if (wid) F.lookWindow?.(wid); else pickNbrMark(e); return; } // お客様用：2回続けて押した窓・周辺の家の印から眺める（ほかは何も変えない）
  if (pickNbrMark(e)) return; // 周辺の家に置いた窓の位置（橙色の印）：そこから眺める
  setSel3d(null); // 前に選んだバルコニー・庇・屋根の青い表示は消す
  const wid = V.pickWindow(e.point); if (wid && F.openWindow(wid)) return; // 窓をダブルクリック：その窓の変更欄を開く（眺めるのは窓の欄の「この窓から眺める」）
  F.clearWin?.(); // 窓でない所を押したら、窓の青い選択を外す
  const face = V.pickFace(e.point), bid = face?.id;
  const ab = bid && S.byId.get(bid);
  if (ab?.road) { toast(describe(ab)); return; } // 首都高の高架は、選んで直すものではない
  const toRoof = () => { const box = $('roofBox'); if (box && !box.hidden) reveal(box); if (!box || box.hidden || !box.offsetParent) return false; requestAnimationFrame(() => box.scrollIntoView({ block: 'start', behavior: 'smooth' })); return true; }; // 「屋根」の欄が出ていれば、そこまで送る
  if (ab?.kind === 'attach') { // バルコニー・庇・袖壁・パラペット・下屋：青く表示して、その変更欄を開く。ルーフバルコニーの手すり壁は付いている建物の「屋根」の欄（手すり壁の設定）を開く
    if (ab.item && F.openAttach(ab.host, ab.item.id)) { setSel3d({ host: ab.host, aid: ab.item.id }); return; }
    if (ab.host && S.byId.get(ab.host)) { selectBuilding(ab.host); if (!ab.item && toRoof()) setSel3d({ host: ab.host, rail: true }); return; }
  }
  if (ab) { selectBuilding(bid); if (face.top && toRoof()) setSel3d({ host: bid, roof: true }); return; } // 屋根・屋上の面：屋根を青く表示して「屋根」の欄を開く（壁は今までどおり建物を選ぶ）
  const f = map.getLayer('bldg-fill') && map.queryRenderedFeatures(e.point, { layers: ['bldg-fill'] })[0];
  selectBuilding(f ? f.properties.id : null);
}
/** 同じ地点（1m以内）の検討プランと、いま選んでいる検討プランの対象物件の情報（name・address）をそろえて保存する */
function syncScenTargets(key, val) {
  let n = 0;
  for (const sc of S.scenarios || []) {
    const t = sc.target; if (!t) continue;
    const d = Math.hypot((S.target.lat - t.lat) * 111000, (S.target.lng - t.lng) * 111000 * Math.cos((S.target.lat * Math.PI) / 180));
    if (d <= 1 || (sc === S.scenario)) { t[key] = val; n++; }
  }
  if (n) F.saveScenarios();
}
/** 左上の所在地（当社用は緯度・経度も）を出す */
function showTargetSub() {
  $('targetSub').textContent = S.viewOnly ? S.target.address : [S.target.address, `${S.target.lat.toFixed(6)}, ${S.target.lng.toFixed(6)}`].filter(Boolean).join('　');
}
/** 対象物件の所在地の文字を変える（位置は変えない）。空欄にすると所在地を出さない */
$('readdrTarget').addEventListener('click', () => {
  if (!S.target || S.viewOnly) return;
  const v = window.prompt('対象物件の所在地（地図・お客様用URL・A3資料に出ます。位置は変わりません）', S.target.address || '');
  if (v == null) return;
  const address = v.trim().slice(0, 200);
  S.target.address = address;
  showTargetSub();
  syncScenTargets('address', address);
  F.onRefresh?.();
  toast(address ? `所在地を「${address}」に変えました` : '所在地を空欄にしました');
});
/** 対象物件の名前を変える（位置は変えない）。同じ地点の検討プランの物件名もそろえて保存する */
$('renameTarget').addEventListener('click', () => {
  if (!S.target || S.viewOnly) return;
  const v = window.prompt('対象物件の名前（地図・お客様用URL・A3資料に出ます）', S.target.name || '');
  if (v == null) return;
  const name = v.trim().slice(0, 60) || '対象物件', old = S.target.name;
  S.target.name = name; S.urlName = name;
  $('targetName').textContent = name;
  syncScenTargets('name', name);
  F.onRefresh?.();
  toast(`物件名を「${name}」に変えました${old && old !== name ? `（前：${old}）` : ''}`);
});
/** 選んでいる検討プランの地点を (lat, lng) に直して保存する（maxDist m より離れていれば直さない）。直したらその地点を返す */
function moveScenarioTarget(lat, lng, maxDist = Infinity) {
  const t = S.scenario?.target;
  if (S.viewOnly || !t) return null;
  const d = Math.hypot((lat - t.lat) * 111000, (lng - t.lng) * 111000 * Math.cos((lat * Math.PI) / 180));
  if (d > maxDist) return null;
  t.lat = lat; t.lng = lng;
  F.saveScenarios();
  return t;
}
/** 「地図で位置を指定し直す」の待ち状態を切り替える */
function setPickTarget(on) {
  S.pickTarget = on;
  const btn = $('targetPick');
  btn.textContent = on ? '地図をクリックしてください（取り消す）' : '地図で位置を指定し直す';
  btn.classList.toggle('primary', on);
}
$('targetPick').addEventListener('click', () => {
  setPickTarget(!S.pickTarget);
  if (S.pickTarget) toast('地図で対象物件の位置をクリックしてください');
});
map.on('mousemove', (e) => {
  if (!map.getLayer('bldg-fill')) return; // 地図の準備ができる前は何もしない
  if (S.pickTarget) { map.getCanvas().style.cursor = 'crosshair'; return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['bldg-fill'] })[0];
  map.getCanvas().style.cursor = f ? 'pointer' : 'crosshair';
});

// ---------- 対象地点の設定と建物の読み込み ----------
const inArea = (lat, lng) => lat > 35.4 && lat < 36.0 && lng > 139.4 && lng < 140.1;

let targetSeq = 0;
async function setTarget(lat, lng, info = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inArea(lat, lng)) { toast('東京23区周辺の地点を指定してください'); return; }
  S.target = { lat, lng, name: info.name || '対象物件', address: info.address || '', id: info.id || '' };
  S.proj = makeProjector(lat, lng);
  $('targetName').textContent = S.target.name;
  $('renameTarget').hidden = $('readdrTarget').hidden = !!S.viewOnly;
  showTargetSub();
  targetMarker.setLngLat([lng, lat]).addTo(map);
  if (info.jump) map.jumpTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 17.3), padding: mapPadding() });
  else if (!info.keepView) map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 17.3), duration: 600, padding: mapPadding() });
  const seq = ++targetSeq; // 続けて別の地点を指定したとき、先の問い合わせの結果で上書きしないための番号
  await loadBuildings();
  if (seq !== targetSeq) return;
  S.groundZ = null;
  await fetchGround(lat, lng, seq);
}

async function fetchGround(lat, lng, seq = targetSeq) {
  // 対象地点が既存建物の中なら、その建物の地盤の標高（PLATEAU）を使う。建物外は国土地理院の標高を使う
  if (S.targetBldg && !S.targetBldg.userItem) { S.groundZ = S.targetBldg.base; S.groundSrc = '対象建物の地盤（PLATEAU）'; applyHeights(); refreshAll(); return; }
  try {
    const r = await (await fetch(`https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${lng}&lat=${lat}&outtype=JSON`)).json();
    if (seq !== targetSeq) return; // 待っている間に別の地点が指定された
    const z = Number(r.elevation);
    if (Number.isFinite(z)) { S.groundZ = z; S.groundSrc = `国土地理院 標高（${r.hsrc || ''}）`; }
  } catch { /* 下の代替値を使う */ }
  if (seq !== targetSeq) return;
  if (S.groundZ == null) {
    const near = S.buildings.filter((b) => b.kind !== 'attach').map((b) => ({ b, d: Math.hypot(b.cx, b.cy) })).sort((a, b) => a.d - b.d).slice(0, 7).map((x) => x.b.base).sort((a, b) => a - b);
    S.groundZ = near.length ? near[near.length >> 1] : 0; S.groundSrc = '周辺建物の地盤（推定）'; // バルコニー・下屋などの宙に浮いた部分は除いて数える
  }
  applyHeights(); // 計画建物の地盤を対象地点の地盤にそろえる
  refreshAll();
}

function meshDistance(m) { // 対象地点から区画の外接矩形までの距離（m）
  const [x1, y1] = S.proj.toXY(m.bbox[0], m.bbox[1]), [x2, y2] = S.proj.toXY(m.bbox[2], m.bbox[3]);
  const dx = Math.max(x1 - 0, 0, 0 - x2), dy = Math.max(y1 - 0, 0, 0 - y2);
  return Math.hypot(dx, dy);
}

/** 首都高の高架（media/shutoko.json）：路面の板と側壁。東京都の点群から作ったもの。読めなくても、ほかの計算は続ける */
let roadWait = null;
const loadRoad = () => (roadWait ||= fetch('./media/shutoko.json?v=650').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => { S.road = d; }).catch((e) => { roadWait = null; console.error(e); toast('首都高の高架のデータを読み込めませんでした。高架の影は入っていません。通信の状態を確かめて、読み込み直してください'); }));

/** 点群とLOD2から作った屋根（roof/区画.json）を読む範囲：対象地点からこの距離まで */
const ROOF_R = 400;
async function loadBuildings() {
  if (!S.index) return;
  const road = loadRoad();
  // 表示範囲（700m）に加え、背の高い建物は太陽高度6°の影が届く距離まで取得する
  const need = S.index.meshes.filter((m) => { const d = meshDistance(m); return d <= HALF || d <= Math.min(2500, m.maxH / Math.tan(MIN_ALT_FOR_RANGE * Math.PI / 180)); });
  const missing = need.filter((m) => !S.meshCache.has(m.m));
  if (missing.length) {
    $('loading').hidden = false;
    $('loading').textContent = `建物データを読み込み中…（${missing.length}区画）`;
    await Promise.all(missing.map(async (m) => {
      try { S.meshCache.set(m.m, await (await fetch(`${DATA}bldg/${m.m}.json`)).json()); } catch { S.meshCache.set(m.m, []); }
    }));
    $('loading').hidden = true;
  }
  // 近くの区画の屋根（点群・LOD2）。読めない区画は、今までの箱の形で計算する
  await Promise.all(need.filter((m) => meshDistance(m) <= ROOF_R && !S.roofCache.has(m.m)).map(async (m) => {
    try { const r = await fetch(`${DATA}roof/${m.m}.json?v=650`); S.roofCache.set(m.m, r.ok ? await r.json() : null); } catch { /* 次に読むときにやり直す */ }
  }));
  S.baseList = []; const seen = new Set();
  // 手で修正した建物・検討プランで変えた建物・窓のある建物は、遠くても必ず残す
  const keepIds = new Set([...Object.keys(S.edits || {}), ...Object.keys(S.windows || {})]);
  for (const sc of S.scenarios || []) for (const id of Object.keys(sc.changes || {})) keepIds.add(id);
  const reach = 1 / Math.tan(MIN_ALT_FOR_RANGE * Math.PI / 180);
  for (const m of need) for (const r of S.meshCache.get(m.m) || []) {
    if (seen.has(r.i)) continue;
    seen.add(r.i);
    const xy = r.g[0].map(([lng, lat]) => S.proj.toXY(lng, lat));
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, cx = 0, cy = 0;
    for (const [x, y] of xy) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); cx += x; cy += y; }
    // 表示範囲（東西南北700m）の外にあり、太陽高度6°の影でも範囲に届かない建物は計算に使わない
    const out = Math.hypot(Math.max(0, minx - HALF, -HALF - maxx), Math.max(0, miny - HALF, -HALF - maxy));
    if (out > 0 && !keepIds.has(r.i)) {
      let h = Math.max(r.t - r.b, r.h ?? 0);
      if (Array.isArray(r.p)) for (const p of r.p) h = Math.max(h, p.t - r.b);
      if (out > Math.min(2500, h * reach) + 30) continue;
    }
    const b = { id: r.i, r, xy, bbox: [minx, miny, maxx, maxy], cx: cx / xy.length, cy: cy / xy.length, base: r.b };
    // LOD2の屋根面から取り出した高さの違う部分（実測高さとLOD1が大きく違う建物だけ）
    if (Array.isArray(r.p) && r.p.length) b.lod2 = r.p.map((p) => ({ xy: p.g.map(([lng, lat]) => S.proj.toXY(lng, lat)), h: Math.round((p.t - r.b) * 100) / 100 }));
    { const R = S.roofCache.get(m.m), rec = R?.b?.[r.i]; if (rec && Math.hypot(b.cx, b.cy) <= ROOF_R) { const ps = decodeRoof(R.o, rec, S.proj.toXY); if (ps.length) { b.pc = ps; b.pcSrc = rec[0] ? 'lod2' : 'pc'; } } }
    S.baseList.push(b);
  }
  await road;
  applyHeights();
  S.meshesUsed = need.length;
}

// 高さの基準・手動修正を反映して、各建物の上端標高（top）を決める
function applyHeights() {
  for (const b of S.baseList || []) {
    const r = b.r, ed = S.edits[b.id];
    const lod1H = Math.round((r.t - r.b) * 100) / 100;
    const estimated = r.h == null; // 実測高さがない建物は一律値（推定）
    let H = S.basis === 'measured' && r.h != null ? r.h : lod1H;
    b.state = estimated ? 'est' : 'plateau';
    // LOD2の部分がある建物は、部分ごとの高さで計算する（高さを手で入力したときは、その高さの1つの箱にする）
    b.useLod2 = !!b.lod2 && !(ed && Number.isFinite(ed.H));
    if (b.useLod2) H = Math.max(...b.lod2.map((p) => p.h));
    if (ed && Number.isFinite(ed.H)) { H = ed.H; b.state = 'edit'; }
    b.deleted = !!(ed && ed.deleted);
    b.H = H; b.top = r.b + H; b.lod1H = lod1H; b.estimated = estimated;
    b.cuts = ed?.cuts?.length ? ed.cuts : null; // 一部の高さの変更（ポーチ・下屋など）
    b.slopeEdit = ed?.slope || null; // 屋根の斜線（現況のデータ修正）
    if ((b.cuts || b.slopeEdit) && b.state !== 'edit') b.state = 'edit';
    { const z = S.road?.up?.[b.id]; b.parts = z != null && z < b.top - 0.5 && b.state !== 'edit' ? [{ xy: b.xy, base: z, top: b.top, bbox: b.bbox }] : undefined; } // 高架の上に建つ建物：地図のデータでは地面まで伸びた箱なので、路面から上だけにする
  }
  F.compose(); // 検討プラン・新築建物を反映した一覧（S.buildings）を作る
  updateBuildingLayer();
}

function updateBuildingLayer() {
  const g0 = S.targetBldg ? S.targetBldg.base : 0;
  const fc = { type: 'FeatureCollection', features: S.buildings.filter((b) => !b.deleted && b.kind !== 'attach').map((b) => ({
    type: 'Feature', properties: { id: b.id, H: b.H, B: Math.max(0, Math.round((b.base - (S.groundZ ?? g0)) * 10) / 10), st: b.state, d: in3d(S, b) ? 0 : Math.max(RADIUS_3D + 1, Math.round(Math.hypot(b.cx, b.cy))) }, // d：0 は three.js の立体で描く建物
    geometry: { type: 'Polygon', coordinates: b.r.g.map((ring) => ring.concat([ring[0]])) },
  })) };
  if (!map.getLayer('bldg-target')) return;
  map.getSource('bldg').setData(fc);
  V.update(); // 3D表示中なら立体を作り直す
  map.setFilter('bldg-target', ['==', ['get', 'id'], S.targetBldg ? S.targetBldg.id : '']);
}

// ---------- 計算と描画 ----------
const curDate = () => jstDate(S.ymd, S.minutes);
const z0 = () => (S.groundZ ?? 0) + S.hm;
const excludeId = () => (S.includeTarget ? null : S.targetBldg?.id);

let raf = 0, lastShadowAt = 0;
function scheduleDraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

function draw() {
  const ll = S.target ?? { lat: map.getCenter().lat, lng: map.getCenter().lng };
  const sun = sunPosition(curDate(), ll.lat, ll.lng);
  $('sunAlt').textContent = sun.altitude > -1 ? `${sun.altitude.toFixed(1)}°` : '日没後';
  $('sunAz').textContent = `${sun.azimuth.toFixed(1)}°`;
  renderClock(sun);
  S.lastSun = sun;
  if (S.view3d) { applySunLight(sun); V.setSun(sun); }
  if (!S.target) return;
  // 3D表示の再生中は、300mより外の地面の影の描き直しを0.25秒ごとに間引く（一時停止すると描き直す）
  const now = performance.now();
  if (!(S.view3d && anim.on && now - lastShadowAt < 250)) { lastShadowAt = now; buildShadow(sun); }
  paintOverlay();

  // 対象地点の現在の状態
  const st = $('statusNow');
  st.hidden = false;
  if (sun.altitude <= 0) { st.className = 'status-now shade'; st.textContent = '太陽が出ていない時間です（直射日光なし）'; }
  else if (isSunlit(0, 0, z0(), sun, S.buildings, excludeId())) { st.className = 'status-now sun'; st.textContent = `いま日が当たっています（高さ${S.hm}m）`; }
  else { st.className = 'status-now shade'; st.textContent = `いま日影です（高さ${S.hm}m）`; }
  if (sun.altitude > 0 && sun.altitude < MIN_ALT_FOR_RANGE) st.textContent += '　※太陽が低く、遠くの建物の影が含まれない場合があります';
  drawTimelineNow();
  F.onDraw(sun);
}

// 3D表示の照明を太陽の方位・高度に合わせる（太陽を向いた側面が明るく、反対側が暗くなる）
let lastLight = '', lastNight = 0;
function applySunLight(sun) {
  const up = sun.altitude > 0;
  const pos = [1.5, Math.round(sun.azimuth), Math.round(up ? Math.max(5, 90 - sun.altitude) : 90)];
  const L = sunLight(sun.altitude); // 太陽が低いほど弱く・夕日の色に（300mより外の立体）
  const st = Math.round(L.strength * 20) / 20, wm = Math.round(L.warm * 10) / 10;
  // 夜の空：太陽が地平線より下のときは空を暗くする（高さ0°〜−6°の間でなめらかに。昼の色は今までどおり）
  const nt = Math.round(Math.min(1, Math.max(0, -sun.altitude / 6)) * 20) / 20;
  const key = pos.join() + up + st + wm + '|' + nt;
  if (key === lastLight) return;
  lastLight = key;
  if (nt !== lastNight) {
    lastNight = nt;
    const hx = (a, b) => `rgb(${[0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * nt)).join(',')})`;
    try {
      map.setSky?.({ 'sky-color': hx([156, 201, 240], [9, 15, 32]), 'horizon-color': hx([230, 240, 248], [30, 42, 70]), 'fog-color': hx([238, 243, 247], [22, 30, 48]), 'fog-ground-blend': 1, 'horizon-fog-blend': 0.5, 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0 });
      for (const id of ['pale', 'std', 'photo']) if (map.getLayer(id)) map.setPaintProperty(id, 'raster-brightness-max', 1 - 0.7 * nt); // 地面（地図）も暗く
      if (map.getLayer('bg')) map.setPaintProperty('bg', 'background-color', hx([251, 250, 247], [40, 44, 52]));
    } catch (e) { console.warn(e); }
  }
  const mix = (a, b, t) => Math.round(a + (b - a) * t);
  const color = up ? `rgb(${mix(255, 255, wm)},${mix(246, 196, wm)},${mix(229, 140, wm)})` : '#c9d2dc';
  map.setLight({ anchor: 'map', position: pos, color, intensity: up ? 0.25 + 0.5 * st : 0.25 });
}

// 影の形を計算する（時刻・高さ・建物が変わったときだけ）。建物ごとに外接矩形と多角形の配列を持つ
function buildShadow(sun) {
  const groups = [], outer = [];
  S.night = !(sun.altitude > 0);
  if (!S.night) {
    const zz = z0(), ex = excludeId();
    // 再生中（2D表示）は、画面に見えている範囲に影が届く建物だけ計算する（一時停止すると全範囲を計算し直す）
    const view = anim.on && !S.view3d ? viewRect(60) : null;
    const t = Math.tan(sun.altitude * Math.PI / 180), sdx = -Math.sin(sun.azimuth * Math.PI / 180), sdy = -Math.cos(sun.azimuth * Math.PI / 180);
    for (const b of S.buildings) {
      if (b.deleted || b.id === ex) continue;
      if (view) {
        const L = Math.min(Math.max(0, b.top - Math.min(zz, b.base)) / t, 5000), ox = sdx * L, oy = sdy * L;
        const bb = b.bbox;
        if (!hit([bb[0] + Math.min(0, ox), bb[1] + Math.min(0, oy), bb[2] + Math.max(0, ox), bb[3] + Math.max(0, oy)], view)) continue;
      }
      // 影を受ける面の高さ：対象地点の近く（100m以内）は対象地点の地盤＋測定高さ、
      // 遠く（200m以上）は各建物の足元の地盤＋測定高さ。間はなめらかに切り替える（台地・低地の高低差で影が不自然に伸びないように）
      const d = Math.hypot(b.cx, b.cy), w = Math.max(0, Math.min(1, (d - 100) / 100));
      if (S.view3d && d <= RADIUS_3D) continue; // 3D表示では半径300m以内の影は立体（three.js）が描く
      const sh = buildingShadow(b, (1 - w) * zz + w * ((b.ground ?? b.base) + S.hm), sun);
      if (!sh) continue;
      const { bbox, polys } = sh;
      if (bbox[2] < -HALF || bbox[0] > HALF || bbox[3] < -HALF || bbox[1] > HALF) continue;
      groups.push({ bbox, polys });
      // 3D表示で立体にしない建物（対象地点から300mより外）は、影を地面に描く
      if (d > RADIUS_3D && !(d <= RADIUS_3D * 1.1 && in3d(S, b))) outer.push(polys); // 立体で描く建物の影は、影を受ける地面（約390m四方まで）の中なら立体のほうで描く
    }
  }
  S.shadowGroups = groups;
  if (S.view3d) paintOuter(outer);
}

// 3D表示：半径300mより外の建物の影を地面の画像に描く（300m以内は three.js の立体の影）
function paintOuter(outer) {
  const src = map.getSource('shadowOuter');
  if (!src || !S.target) return;
  const key = `${S.target.lat},${S.target.lng}`;
  if (key !== outerKey) { // 対象地点が変わったら、画像を置く位置を合わせ直す
    outerKey = key;
    src.setCoordinates([S.proj.toLL(-HALF, HALF), S.proj.toLL(HALF, HALF), S.proj.toLL(HALF, -HALF), S.proj.toLL(-HALF, -HALF)]);
  }
  const px = anim.on ? OUTER_PX / 2 : OUTER_PX; // 再生中は解像度を抑えて軽くする
  if (outerCanvas.width !== px) { outerCanvas.width = px; outerCanvas.height = px; }
  const k = px / (2 * HALF);
  gctx.setTransform(1, 0, 0, 1, 0, 0);
  gctx.clearRect(0, 0, px, px);
  gctx.setTransform(k, 0, 0, -k, HALF * k, HALF * k); // メートル（東=x・北=y）→ 画像の画素
  gctx.fillStyle = '#2b2b2b';
  gctx.beginPath();
  for (const polys of outer) for (const p of polys) { gctx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) gctx.lineTo(p[i][0], p[i][1]); }
  gctx.fill('nonzero');
  // 描き直した画像を地図に送る（animate:false のため、play→pause で1回だけ更新する）
  src.play?.(); src.pause?.();
  map.triggerRepaint();
}

const hit = (bb, v) => !(bb[2] < v[0] || bb[0] > v[2] || bb[3] < v[1] || bb[1] > v[3]);

// 画面に見えている範囲（メートル座標の外接矩形、margin m の余白つき）
function viewRect(margin = 0) {
  const T = screenTransform();
  if (!T) return null;
  const cw = map.getCanvas().clientWidth, ch = map.getCanvas().clientHeight;
  const { a, b, c, d } = T, det = a * d - b * c;
  const inv = (sx, sy) => { const X = sx - T.e, Y = sy - T.f; return [(d * X - c * Y) / det, (-b * X + a * Y) / det]; };
  const cs = [inv(0, 0), inv(cw, 0), inv(0, ch), inv(cw, ch)];
  return [Math.min(...cs.map((q) => q[0])) - margin, Math.min(...cs.map((q) => q[1])) - margin, Math.max(...cs.map((q) => q[0])) + margin, Math.max(...cs.map((q) => q[1])) + margin];
}

// ※ closePath() は図形が多いと Chrome で極端に遅くなるため使わない（塗りは自動で閉じる。枠線は始点に戻る線で閉じる）
// 地図の表示に合わせて描画面に影を描く（地図を動かすたびに実行。画面に見えている範囲の建物だけを描く）
function paintOverlay() {
  const cw = map.getCanvas().clientWidth, ch = map.getCanvas().clientHeight;
  const dpr = anim.on ? 1 : Math.min(2, window.devicePixelRatio || 1); // 再生中は解像度を抑えて軽くする
  if (overlay.width !== Math.round(cw * dpr) || overlay.height !== Math.round(ch * dpr)) {
    overlay.width = Math.round(cw * dpr); overlay.height = Math.round(ch * dpr);
    overlay.style.width = `${cw}px`; overlay.style.height = `${ch}px`;
  }
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  if (!S.target || !S.shadowGroups || S.view3d || S.drawView) { F.paintExtra(); return; }
  const T = screenTransform();
  const p0 = { x: T.e, y: T.f }, { a, b, c, d } = T;
  // 画面の四隅をメートル座標に戻して、描く範囲を決める
  const det = a * d - b * c;
  const inv = (sx, sy) => { const X = sx - p0.x, Y = sy - p0.y; return [(d * X - c * Y) / det, (-b * X + a * Y) / det]; };
  const cs = [inv(0, 0), inv(cw, 0), inv(0, ch), inv(cw, ch)];
  const view = [Math.min(...cs.map((q) => q[0])), Math.min(...cs.map((q) => q[1])), Math.max(...cs.map((q) => q[0])), Math.max(...cs.map((q) => q[1]))];
  octx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, p0.x * dpr, p0.y * dpr);
  octx.fillStyle = '#2b2b2b';
  if (S.night) octx.fillRect(-HALF, -HALF, 2 * HALF, 2 * HALF);
  else {
    octx.beginPath();
    for (const g of S.shadowGroups) {
      if (!hit(g.bbox, view)) continue;
      for (const p of g.polys) { octx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) octx.lineTo(p[i][0], p[i][1]); }
    }
    octx.fill('nonzero');
  }
  // 建物の部分をくり抜く（建物と枠線が見えるように）
  octx.globalCompositeOperation = 'destination-out';
  octx.beginPath();
  for (const bd of S.buildings) {
    if (bd.deleted || bd.kind === 'attach' || !hit(bd.bbox, view)) continue; // バルコニー・庇の下は影をくり抜かない
    const R = bd.xyOuter || bd.xy; octx.moveTo(R[0][0], R[0][1]); for (let i = 1; i < R.length; i++) octx.lineTo(R[i][0], R[i][1]); octx.lineTo(R[0][0], R[0][1]);
  }
  octx.fill('nonzero');
  octx.lineWidth = 1.5 / Math.hypot(a, b);
  octx.stroke();
  octx.globalCompositeOperation = 'source-over';
  { // 首都高の高架：影と見分けがつくように、路面を明るい灰色で上に重ねる
    octx.beginPath();
    for (const bd of S.buildings) if (bd.road && hit(bd.bbox, view)) for (const p of bd.parts) { if (p.top - p.base < 1.9 || p.top - p.base > 2.1) continue; const R = ringArea(p.xy) > 0 ? p.xy : p.xy.slice().reverse(); octx.moveTo(R[0][0], R[0][1]); for (let i = 1; i < R.length; i++) octx.lineTo(R[i][0], R[i][1]); }
    octx.fillStyle = '#c3c6c9'; octx.fill('nonzero');
  }
  F.paintExtra(T);
}
map.on('render', paintOverlay);

// メートル座標 → 画面座標（CSS px）の変換。真上から見た表示では、狭い範囲は一次変換で正確に表せる
function screenTransform() {
  if (!S.target) return null;
  const p0 = map.project([S.target.lng, S.target.lat]);
  const pe = map.project(S.proj.toLL(100, 0)), pn = map.project(S.proj.toLL(0, 100));
  return { a: (pe.x - p0.x) / 100, b: (pe.y - p0.y) / 100, c: (pn.x - p0.x) / 100, d: (pn.y - p0.y) / 100, e: p0.x, f: p0.y };
}

function computeTimeline() {
  if ($('timelineSection').hidden) { S.timeline = null; return; } // 「この地点の1日の日照」欄は表示しない
  if (!S.target || !S.times || S.times.sunrise == null) { S.timeline = null; return; }
  const { lat, lng } = S.target, zz = z0(), ex = excludeId();
  S.timeline = dayTimeline(S.times.sunrise, S.times.sunset, 5, (m) => sunPosition(jstDate(S.ymd, m), lat, lng), (sun) => isSunlit(0, 0, zz, sun, S.buildings, ex));
  const bar = $('timelineBar'), list = $('timelineList');
  bar.replaceChildren(); list.replaceChildren();
  const span = S.times.sunset - S.times.sunrise;
  let sunMin = 0, shadeMin = 0;
  for (const seg of S.timeline) {
    const s = el('span', seg.sun ? 'sun' : 'shade'); s.style.width = `${((seg.to - seg.from) / span) * 100}%`; bar.append(s);
    const li = el('li', seg.sun ? 's' : 'd', `${fmtTime(seg.from)}〜${fmtTime(seg.to)}　${seg.sun ? '日照' : '日影'}`); list.append(li);
    if (seg.sun) sunMin += seg.to - seg.from; else shadeMin += seg.to - seg.from;
  }
  bar.append(el('i', 'now'));
  const hm = (m) => `${Math.floor(Math.round(m) / 60)}時間${Math.round(m) % 60}分`;
  const first = S.timeline.find((x) => x.sun), last = [...S.timeline].reverse().find((x) => x.sun);
  $('timelineSum').textContent = sunMin
    ? `合計日照時間 ${hm(sunMin)}（日影 ${hm(shadeMin)}）　日照 ${fmtTime(first.from)}〜${fmtTime(last.to)}`
    : `終日日影です（日影 ${hm(shadeMin)}）`;
  drawTimelineNow();
}
function drawTimelineNow() {
  const now = $('timelineBar').querySelector('.now');
  if (!now || !S.times || S.times.sunrise == null) return;
  const p = (S.minutes - S.times.sunrise) / (S.times.sunset - S.times.sunrise);
  now.style.left = `${Math.max(0, Math.min(1, p)) * 100}%`;
  now.hidden = p < 0 || p > 1;
}

function refreshDay() {
  const ll = S.target ?? { lat: 35.7565, lng: 139.7089 };
  S.times = sunTimes(S.ymd, ll.lat, ll.lng);
  $('sunrise').textContent = S.times.sunrise != null ? fmtTime(S.times.sunrise) : '—';
  $('sunset').textContent = S.times.sunset != null ? fmtTime(S.times.sunset) : '—';
  const sl = $('slider'), step = S.step;
  sl.step = step;
  // スライダーは日の出〜日の入りの間だけ（日の出前・日の入り後は真っ暗で見にくいため）
  sl.min = Math.ceil(S.times.sunrise / step) * step;
  sl.max = Math.floor(S.times.sunset / step) * step;
  if (!anim.on && !S.looking && (S.minutes < S.times.sunrise || S.minutes > S.times.sunset)) S.minutes = 720; // 窓から眺めている間は、夜の時刻もそのままにする（操作盤で0〜24時を動かせる）
  $('sliderMin').textContent = `日の出 ${fmtTime(S.times.sunrise)}`;
  $('sliderMax').textContent = `日の入り ${fmtTime(S.times.sunset)}`;
  // お客様用の画面のスライダー（5分刻み）
  const vs = $('vSlider'); vs.min = Math.ceil(S.times.sunrise / 5) * 5; vs.max = Math.floor(S.times.sunset / 5) * 5;
  $('vSliderMin').textContent = `日の出 ${fmtTime(S.times.sunrise)}`;
  $('vSliderMax').textContent = `日の入り ${fmtTime(S.times.sunset)}`;
}

function refreshAll() {
  anim.resume = false; // 日付・高さなどを変えたら、次の再生は日の出から
  refreshDay();
  syncInputs();
  updateBuildingLayer();
  computeTimeline();
  scheduleDraw();
  if (S.selected) { try { renderBuilding(); } catch (e) { console.error(e); toast(`建物の欄の表示でエラー：${e.message}`); } } // 建物の欄で止まっても、窓などの欄は作り直す
  renderDataInfo();
  F.onRefresh();
  FL.sync(); // 浸水を見る
  if (S.viewOnly) renderViewer();
}

function syncInputs() {
  $('date').value = S.ymd;
  const mm = Math.min(1439, Math.round(S.minutes));
  $('time').value = `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
  $('slider').value = mm;
  $('vSlider').value = mm;
  $('mpSlider').min = $('vSlider').min; $('mpSlider').max = $('vSlider').max; $('mpSlider').value = mm; $('mpDate').value = S.ymd;
  $('vDateInput').value = S.ymd;
  const spv = seasonalPoints(Number(S.ymd.slice(0, 4)));
  document.querySelectorAll('[data-vday]').forEach((b) => { const k = b.dataset.vday; b.classList.toggle('on', k === 'today' ? S.ymd === toJst(new Date()).ymd : spv[k]?.ymd === S.ymd); });
  $('hm').value = S.hm;
  document.querySelectorAll('[data-hm]').forEach((b) => b.classList.toggle('on', Number(b.dataset.hm) === S.hm));
  document.querySelectorAll('[data-time]').forEach((b) => b.classList.toggle('on', Number(b.dataset.time) === S.minutes));
  const sp = seasonalPoints(Number(S.ymd.slice(0, 4)));
  document.querySelectorAll('[data-day]').forEach((b) => {
    const k = b.dataset.day;
    b.classList.toggle('on', k === 'today' ? S.ymd === toJst(new Date()).ymd : sp[k]?.ymd === S.ymd);
    if (sp[k]) b.title = sp[k].ymd;
  });
}

// ---------- 建物情報・編集 ----------
// 建物の短い説明（影の原因の一覧などで使う）
function describe(b) {
  if (b.road) return `首都高速道路の高架（路面の高さ ${b.H.toFixed(0)}m前後）`;
  if (b.kind === 'attach') { const h = S.byId?.get(b.host); return `${!b.item ? 'ルーフバルコニーの手すり壁' : b.item.kind === 'lroof' ? (b.item.type === 'parapet' ? 'パラペット' : '下屋') : b.item.kind === 'shedroof' ? '下屋' : b.item.kind === 'parapet' ? 'パラペット' : b.item.kind === 'wing' ? '袖壁' : b.item.kind === 'eave' ? '庇' : 'バルコニー'}（${h ? describe(h) : '建物'}）`; } // 手すり壁（ルーフバルコニー）は item がない
  if (b.kind === 'extra') return `地図にない既存建物「${b.userItem.name}」（${b.H.toFixed(1)}m）`;
  if (b.kind === 'plan') return S.viewOnly ? `建て替え後の建物（${b.H.toFixed(1)}m）` : `計画建物「${b.userItem.name}」（${b.H.toFixed(1)}m）`;
  const u = USAGE[b.r.u] || '建物';
  return `${u}${b.r.s ? `・${b.r.s}階` : ''}（${b.H.toFixed(1)}m${b.state === 'scen' ? (S.viewOnly ? '・建て替え後の想定' : '・検討プランで変更') : ''}）`;
}
let mapDownAt = 0; // 地図・3Dを最後に押した時刻
$('mapWrap').addEventListener('pointerdown', () => { mapDownAt = Date.now(); }, true);
function selectBuilding(id) {
  { const ab = id ? S.byId.get(id) : null; if (ab?.kind === 'attach' && ab.item?.kind === 'lroof' && S.byId.get(ab.host)) id = ab.host; } // 下屋・パラペットを押したら付いている建物を選ぶ
  const was = S.selected; S.selected = id ? S.byId.get(id) : null;
  if (was?.id !== S.selected?.id && [was, S.selected].some((b) => b && Math.hypot(b.cx, b.cy) > RADIUS_3D)) updateBuildingLayer(); // 300mより遠い建物：選んでいる間は立体で描く
  if (S.sel3d && S.sel3d.host !== id) setSel3d(null); // 別の建物を選んだら、バルコニー・庇・屋根の青い表示は消す
  disarmBldgTarget();
  map.setFilter('bldg-sel', ['==', ['get', 'id'], id || '']);
  $('bldgSection').hidden = !S.selected;
  placeBuildingSection();
  if (S.selected) { try { renderBuilding(); } catch (e) { console.error(e); toast(`建物の欄の表示でエラー：${e.message}`); F.onRefresh(); } openSheet(true); if (Date.now() - mapDownAt < 1500 && (['plan', 'out'].includes(tabNow) || (tabNow === 'room' && S.selected.kind !== 'plan'))) setTab('bldg', true); /* 地図・3Dで建物を押したとき */ $('bldgSection').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  else F.onRefresh();
  drawTabs();
  scheduleDraw(); // 選んだ建物の影の強調を描き直す
}

// 「選択した建物」欄の表示位置：計画建物は「検討プラン」の下、地図にない既存建物は「建物の追加」の下、それ以外は元の位置
function placeBuildingSection() {
  const sec = $('bldgSection'), b = S.selected;
  const anchor = tabsOn && b?.kind !== 'extra' ? $('siteSection') : b?.kind === 'plan' ? $('scenSection') : b?.kind === 'extra' ? $('addSection') : $('bldgHome');
  if (anchor.nextElementSibling !== sec) anchor.after(sec);
}

// 高度地区（PLATEAU 都市計画決定情報 key 105 のコード）
const KODO = { 1: '第1種高度地区', 2: '第2種高度地区', 3: '第3種高度地区', 4: '最高限度・最低限度の指定のみ', 9: '不明' };
const ABS_TXT = (v) => (v ? `、絶対高さ ${v}m` : '');
function slopeRows(b, row) {
  if (b.cutCount) row('一部の高さ', `${b.cutCount}か所を変更（最も高い部分 ${(b.top - b.base).toFixed(1)}m）`, ['edit', '手動入力']);
  const sl = b.slope; if (!sl) return;
  const top = Math.max(...(b.parts || [b]).map((p) => p.top)) - b.base;
  if (sl.roof) row('屋根の形', sl.roof.type === 'flat' ? '陸屋根（平ら）' : `${{ gable: '切妻', shed: '片流れ', hip: '寄棟' }[sl.roof.type] || ''}・軒 ${sl.roof.eave}m・${sl.roof.type === 'shed' ? '高い側' : '棟'} ${sl.roof.ridge}m`, ['edit', '手動入力']);
  if (sl.rail) row('ルーフバルコニー', `手すり壁 ${sl.rail.h}m（${sl.rail.wall === false ? '格子・ガラス' : '壁'}）`, ['edit', '手動入力']);
  if (![1, 2, 3].includes(sl.kind)) return;
  row('斜線の反映', `${KODO[sl.kind]}・北側境界線まで ${sl.north}m${sl.road ? '（北側は道路のため斜線なし）' : sl.roadAz?.length ? `（道路に面する壁 ${sl.roadAz.length}面は斜線なし）` : ''}${ABS_TXT(sl.abs)}（最も高い部分 ${top.toFixed(1)}m）`, ['scen', '斜線カット']);
}

// 「選択した建物」の欄：各階の床面積と外皮面積（計算に少し時間がかかるので、あとから入れる）
function envRows(b, dl) {
  const add = (k) => { const dt = el('dt', null, k), dd = el('dd', null, '計算中…'); dl.append(dt, dd); return dd; };
  const dF = add('各階の床面積'), dE = add('外皮面積');
  F.envInfo(b).then((r) => {
    if (S.selected !== b) return;
    const f1 = (v) => v.toFixed(1);
    dF.textContent = r.floors.map((a, i) => `${i + 1}階 ${f1(a)}㎡`).join('・') + `・延床 ${f1(r.floors.reduce((t, a) => t + a, 0))}㎡` + (r.gA ? `（${r.gName === 'ガレージ' ? 'ビルトインガレージ' : r.gName} ${f1(r.gA)}㎡を除く）` : '');
    const e = r.env;
    dE.textContent = [
      `外壁 ${f1(e.walls)}㎡（${r.wd.map(([k, v]) => `${k} ${f1(v)}`).join('・')}${r.gable > 0.05 ? `・妻壁 ${f1(r.gable)}` : ''}。うち窓 ${f1(r.aWin)}・ドア ${f1(r.aDoor)}）`,
      `${e.roofIns ? '屋根（勾配面）' : '天井'} ${f1(e.top)}㎡`,
      e.lowerRoof > 0.05 ? `下の階の屋上の天井 ${f1(e.lowerRoof)}㎡` : '',
      e.gCeil > 0.05 ? `${r.gName}との間の壁 ${f1(e.gWall)}㎡${r.aWinP + r.aDoorP > 0.05 ? `（うち窓 ${f1(r.aWinP)}・ドア ${f1(r.aDoorP)}）` : ''}／${r.gName}の上の床（天井断熱） ${f1(e.gCeil)}㎡` : '',
      `床 ${f1(e.floor)}㎡`,
      e.ovh > 0.05 ? `張り出した床（ポーチの上など・天井断熱） ${f1(e.ovh)}㎡` : '',
      `合計 ${f1(e.total)}㎡` + (r.aWinP + r.aDoorP > 0.05 ? `（窓・ドアの合計：窓 ${f1(r.aWin + r.aWinP)}㎡・ドア ${f1(r.aDoor + r.aDoorP)}㎡）` : ''), // ポーチの壁にも窓・ドアがあるときは合計も出す
    ].filter(Boolean).join('／');
  }).catch((err) => { console.error(err); dF.textContent = dE.textContent = '計算できませんでした'; });
}
function renderBuilding() {
  const b = S.selected; if (!b) return;
  $('bldgTargetRow').hidden = !!(S.targetBldg && S.targetBldg.id === b.id); // すでに対象物件の建物なら出さない
  const r = b.r, dl = $('bldgInfo');
  dl.replaceChildren();
  const row = (k, v, tag) => { dl.append(el('dt', null, k)); const dd = el('dd', null, v); if (tag) dd.append(el('span', `tag ${tag[0]}`, tag[1])); dl.append(dd); };
  // 外形の大きさ（外周を囲む最小の長方形の辺）と建築面積（外周の面積）
  const sizeRows = () => {
    if (!(b.xy?.length >= 3) || b.levelParts) return; // 階ごとの建物は「階ごとの形」に階ごとの大きさを出す
    const mr = minRect(b.xy);
    let ar = 0; for (let i = 0; i < b.xy.length; i++) { const p = b.xy[i], q = b.xy[(i + 1) % b.xy.length]; ar += p[0] * q[1] - q[0] * p[1]; }
    row('外形の大きさ', `約 ${mr.w.toFixed(1)} m × ${mr.d.toFixed(1)} m（長い辺×短い辺）`);
    row('建築面積', `約 ${(Math.abs(ar) / 2).toFixed(1)} ㎡（外周の面積）`);
    // 1辺ずつの長さ（壁の向き）と外周の合計
    const DIR8 = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'], sg = ar > 0 ? 1 : -1;
    let per = 0; const sides = [];
    for (let i = 0; i < b.xy.length; i++) {
      const p = b.xy[i], q = b.xy[(i + 1) % b.xy.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
      if (L < 0.05) continue;
      per += L;
      const az = ((Math.atan2(sg * ey, -sg * ex) * 180) / Math.PI + 360) % 360;
      sides.push(`${DIR8[Math.round(az / 45) % 8]} ${L.toFixed(2)}m`);
    }
    row('辺の長さ（壁の向き）', sides.join('・'));
    row('外周の合計', `${per.toFixed(2)} m`);
  };
  if (b.userItem) {
    const it = b.userItem;
    row('建物', it.name, b.kind === 'extra' ? ['added', '地図にない既存建物（手動追加）'] : ['plan', '計画建物']);
    row('高さ', `${b.H.toFixed(1)} m（約${it.floors}階相当）`);
    if (it.rect) row('間口・奥行', `${it.rect.w} m × ${it.rect.d} m（回転 ${it.rect.rot}°）`);
    else sizeRows();
    row('地盤の標高', `${b.base.toFixed(2)} m（${b.kind === 'extra' && Number.isFinite(it.base) ? '国土地理院の標高' : '対象地点の地盤'}）`);
    if (S.groundZ != null && b.kind === 'extra') row('対象地点との地盤差', `${(b.base - S.groundZ >= 0 ? '+' : '') + (b.base - S.groundZ).toFixed(2)} m`);
    slopeRows(b, row);
    envRows(b, dl);
    $('bldgH').value = b.H.toFixed(1);
    F.renderBuildingExtra(b);
    return;
  }
  const src = b.state === 'scen' ? ['scen', '検討プランで変更'] : b.state === 'edit' ? ['edit', '手動入力'] : ['src', 'PLATEAU'];
  row('計算に使う高さ', `${b.H.toFixed(1)} m`, b.state === 'est' ? ['est', '推定（一律3m）'] : src);
  row('LOD1の高さ', `${b.lod1H.toFixed(1)} m（屋根の中央値）`);
  row('実測高さ', r.h != null ? `${r.h.toFixed(1)} m（最も高い部分）` : '未取得');
  if (b.usePc) row('形', `${b.pcSrc === 'lod2' ? 'LOD2の屋根（点群と照合済み）' : '点群で測った屋根'}（${b.pc.length}部分、最も高い部分 ${(b.top - b.base).toFixed(1)} m）`, ['src', b.pcSrc === 'lod2' ? 'PLATEAU LOD2' : '東京都 点群 2023年']);
  else if (b.useLod2) row('形', `LOD2から取り出した形（${b.lod2.length}部分、最も高い部分 ${Math.max(...b.lod2.map((p) => p.h)).toFixed(1)} m）`, ['src', 'PLATEAU LOD2']);
  else if (r.h != null && b.state !== 'edit' && r.h - b.H >= 20) row('要確認', `実測高さが計算に使う高さより${(r.h - b.H).toFixed(1)}m高いため、高い部分がある可能性があります。必要なら「一部の高さを変える」で直してください`, ['warn', '要確認']);
  row('地上階数', r.s != null ? `${r.s}階` : '未取得');
  sizeRows();
  row('用途', USAGE[r.u] || (r.u ? `コード ${r.u}` : '未取得'));
  row('地盤の標高', `${r.b.toFixed(2)} m`);
  if (S.groundZ != null) row('対象地点との地盤差', `${(r.b - S.groundZ >= 0 ? '+' : '') + (r.b - S.groundZ).toFixed(2)} m`);
  row('調査年', r.y && r.y !== '0001' ? `${r.y}年` : '不明');
  row('データ作成日', r.c || '不明');
  row('所在区', CITY[r.w] || r.w || '不明');
  row('高度地区', KODO[r.k] || (r.k != null ? `コード ${r.k}` : '未取得'));
  slopeRows(b, row);
  envRows(b, dl);
  row('建物ID', b.id);
  if (b.deleted) row('状態', '計算から除外中', ['edit', '手動']);
  $('bldgH').value = b.H.toFixed(1);
  $('bldgDelete').textContent = b.deleted ? '除外を取り消す' : 'この建物を除外';
  F.renderBuildingExtra(b);
}

function editSelected(patch) {
  const b = S.selected; if (!b) return;
  if (F.editBuilding(b, patch)) return; // 検討プラン中は検討プランに保存
  if (b.userItem) return;
  const cur = S.edits[b.id] || {};
  const next = { ...cur, ...patch };
  if (next.H == null && !next.deleted && !next.cuts?.length && !next.slope && !next.shape) delete S.edits[b.id]; else S.edits[b.id] = next;
  saveEdits(); applyHeights(); refreshAll();
  if (patch.deleted) toast('現況のデータ修正として除外しました（すべての検討プランに反映されます）');
}

$('bldgApply').addEventListener('click', () => {
  const v = Number($('bldgH').value);
  if (!Number.isFinite(v) || v < 0 || v > 400) { toast('高さは0〜400mで入力してください'); return; }
  editSelected({ H: Math.round(v * 10) / 10 });
  toast('建物の高さを変更しました');
});
$('bldgDelete').addEventListener('click', () => editSelected({ deleted: !S.selected?.deleted }));
$('bldgReset').addEventListener('click', () => { if (!S.selected) return; if (F.resetBuilding(S.selected)) { toast('検討プランでの変更を元に戻しました'); return; } delete S.edits[S.selected.id]; saveEdits(); applyHeights(); refreshAll(); toast('元のデータに戻しました'); });
// 「この建物を対象物件にする」は押し間違えで変わらないよう、3秒以内にもう一度押したときだけ変更する
let bldgTargetTimer = null;
function disarmBldgTarget() {
  clearTimeout(bldgTargetTimer); bldgTargetTimer = null;
  const btn = $('bldgTarget'); btn.textContent = 'この建物を対象物件にする'; btn.classList.remove('primary');
}
$('bldgTarget').addEventListener('click', () => {
  const b = S.selected; if (!b) return;
  if (!bldgTargetTimer) {
    const btn = $('bldgTarget'); btn.textContent = 'もう一度押すと対象物件を変更します'; btn.classList.add('primary');
    bldgTargetTimer = setTimeout(disarmBldgTarget, 3000);
    return;
  }
  disarmBldgTarget();
  const [lng, lat] = S.proj.toLL(b.cx, b.cy);
  selectBuilding(null);
  moveScenarioTarget(lat, lng); // 検討プランを開き直しても、この建物が対象物件になるように
  setTarget(lat, lng, { name: S.target?.name || '対象物件', address: S.target?.address, id: S.target?.id, keepView: true });
});
$('resetAll').addEventListener('click', () => { S.edits = {}; saveEdits(); applyHeights(); refreshAll(); toast('手動修正をすべて元に戻しました'); });

// ---------- 住所検索 ----------
$('searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('address').value.trim();
  if (!q) return;
  S.urlName = ''; S.urlId = '';
  await searchAddress(q, true);
});
async function searchAddress(q, pickFirst) {
  const ul = $('searchResults'); ul.replaceChildren(el('li', 'hint', '検索中…'));
  try {
    const res = await (await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`)).json();
    ul.replaceChildren();
    if (!res.length) { ul.append(el('li', 'hint', '見つかりませんでした。番地を省くか、地図をクリックしてください。')); return; }
    res.slice(0, 6).forEach((r, i) => {
      const [lng, lat] = r.geometry.coordinates;
      const btn = el('button', null, r.properties.title); btn.type = 'button';
      btn.addEventListener('click', () => { S.urlName = ''; setTarget(lat, lng, { name: r.properties.title, address: r.properties.title }); });
      const li = el('li'); li.append(btn); ul.append(li);
      if (i === 0 && pickFirst) setTarget(lat, lng, { name: S.urlName || r.properties.title, address: r.properties.title, id: S.urlId || '' });
    });
    if (res.length > 1) ul.prepend(el('li', 'hint', '候補が複数あります。違う場合は選び直してください。'));
  } catch { ul.replaceChildren(el('li', 'hint', '住所検索に接続できませんでした。')); }
}
$('llForm').addEventListener('submit', (e) => { e.preventDefault(); setTarget(Number($('lat').value), Number($('lng').value), { name: '緯度・経度で指定した地点' }); });

// ---------- 日付・時刻・高さの操作 ----------
const setMinutes = (m) => { anim.resume = false; S.minutes = Math.max(0, Math.min(1439, Math.round(m))); syncInputs(); scheduleDraw(); };
$('slider').addEventListener('input', (e) => setMinutes(Number(e.target.value)));
$('time').addEventListener('change', (e) => { const [h, m] = e.target.value.split(':').map(Number); if (Number.isFinite(h)) setMinutes(h * 60 + (m || 0)); });
$('date').addEventListener('change', (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { S.ymd = e.target.value; refreshAll(); } });
document.querySelectorAll('[data-time]').forEach((b) => b.addEventListener('click', () => setMinutes(Number(b.dataset.time))));
document.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.day;
  if (k === 'today') S.ymd = toJst(new Date()).ymd;
  else S.ymd = seasonalPoints(Number(S.ymd.slice(0, 4)))[k].ymd;
  refreshAll();
}));
$('step').addEventListener('change', (e) => { S.step = Number(e.target.value); refreshDay(); });
const setHm = (v) => { if (!Number.isFinite(v) || v < 0 || v > 100) { toast('測定高さは0〜100mで入力してください'); return; } S.hm = Math.round(v * 10) / 10; refreshAll(); };
document.querySelectorAll('[data-hm]').forEach((b) => b.addEventListener('click', () => setHm(Number(b.dataset.hm))));
$('hm').addEventListener('change', (e) => setHm(Number(e.target.value)));

// ---------- 日影アニメーション ----------
// 日の出から日の入りまでを再生する。再生速度は「1秒あたり何分進むか」で指定する
function animFrame(ts) {
  if (!anim.on) return;
  // 1秒あたり最大30コマ程度にする（速い画面でも余計な計算をしない）
  if (anim.last && ts - anim.last < 30) { anim.id = requestAnimationFrame(animFrame); return; }
  const dt = anim.last ? Math.min(0.6, (ts - anim.last) / 1000) : 0; // 描画が遅い端末でも再生速度を保つ
  anim.last = ts;
  const end = S.times?.sunset ?? 1439;
  const next = S.minutes + dt * Number($('animSpeed').value);
  if (next >= end) {
    setMinutes(end); pauseAnim();
    // 日の入りで真っ暗になるので、2秒後に正午の明るい状態へ戻す（その間に操作されたら戻さない）
    clearTimeout(anim.backTimer);
    anim.backTimer = setTimeout(() => { anim.backTimer = 0; if (!anim.on) setMinutes(720); }, 2000);
    return;
  }
  S.minutes = next;
  syncInputs();
  draw();
  anim.id = requestAnimationFrame(animFrame);
}
function playAnim() {
  clearTimeout(anim.backTimer); anim.backTimer = 0;
  if (!S.target) { toast('先に対象物件を指定してください'); return; }
  const rise = S.times?.sunrise ?? 0, set = S.times?.sunset ?? 1439;
  if (S.minutes < rise || S.minutes >= set - 1) S.minutes = Math.ceil(rise);
  anim.on = true; anim.last = 0;
  $('animPlay').textContent = '❚❚ 一時停止'; $('animPlay').setAttribute('aria-label', '一時停止'); $('animPlay').classList.add('on');
  $('mpPlay').textContent = '❚❚ 一時停止'; $('mpPlay').setAttribute('aria-label', '一時停止'); $('mpPlay').classList.add('on');
  $('vPlay').textContent = '❚❚ 一時停止'; $('vPlay').setAttribute('aria-label', '一時停止'); $('vPlay').classList.add('on');
  anim.id = requestAnimationFrame(animFrame);
}
function pauseAnim() {
  anim.on = false; cancelAnimationFrame(anim.id);
  $('animPlay').textContent = '▶ 再生'; $('animPlay').setAttribute('aria-label', '再生'); $('animPlay').classList.remove('on');
  $('mpPlay').textContent = '▶ 再生'; $('mpPlay').setAttribute('aria-label', '再生'); $('mpPlay').classList.remove('on');
  $('vPlay').textContent = '▶ 再生'; $('vPlay').setAttribute('aria-label', '再生'); $('vPlay').classList.remove('on');
  S.minutes = Math.round(S.minutes); syncInputs(); scheduleDraw();
}
// 「再生」は日の出から。一時停止したあとの「再生」だけは、止めたところから続ける
$('animPlay').addEventListener('click', () => {
  if (anim.on) { pauseAnim(); anim.resume = true; return; }
  if (!anim.resume) S.minutes = Math.ceil(S.times?.sunrise ?? 360);
  anim.resume = false;
  playAnim();
});
$('animStop').addEventListener('click', () => { pauseAnim(); setMinutes(Math.ceil(S.times?.sunrise ?? 360)); });
$('animBack').addEventListener('click', () => setMinutes(Math.max(Math.ceil(S.times?.sunrise ?? 0), S.minutes - 30)));
$('animFwd').addEventListener('click', () => setMinutes(Math.min(Math.floor(S.times?.sunset ?? 1439), S.minutes + 30)));
$('animWinter').addEventListener('click', () => {
  pauseAnim();
  S.ymd = seasonalPoints(Number(S.ymd.slice(0, 4))).winter.ymd;
  refreshAll();
  S.minutes = Math.ceil(S.times.sunrise);
  playAnim();
});
// スライダーや時刻を手で動かしたら再生を止める
['slider', 'time', 'date'].forEach((id) => $(id).addEventListener('pointerdown', () => { clearTimeout(anim.backTimer); anim.backTimer = 0; if (anim.on) pauseAnim(); }));
['slider', 'time', 'date'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(anim.backTimer); anim.backTimer = 0; }));
document.querySelectorAll('[data-vday], #animBack, #animFwd, #animStop').forEach((b) => b.addEventListener('click', () => { clearTimeout(anim.backTimer); anim.backTimer = 0; }));

// スマホで下のパネルを下げているときの日時・再生（「5 日当たり」のタブと同じ動き）
for (const [a, b] of [['mpPlay', 'animPlay'], ['mpBack', 'animBack'], ['mpFwd', 'animFwd']]) $(a).addEventListener('click', () => $(b).click());
for (const id of ['mpSlider', 'mpDate']) $(id).addEventListener('pointerdown', () => { clearTimeout(anim.backTimer); anim.backTimer = 0; if (anim.on) pauseAnim(); });
$('mpSlider').addEventListener('input', (e) => { clearTimeout(anim.backTimer); anim.backTimer = 0; setMinutes(Number(e.target.value)); });
$('mpDate').addEventListener('change', (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { S.ymd = e.target.value; refreshAll(); } });

// 地図上の日時表示（お客様に画面を見せるとき用）
function renderClock(sun) {
  const c = $('clock');
  if (!S.target) { c.hidden = true; return; }
  c.hidden = false;
  const [, mo, d] = S.ymd.split('-').map(Number);
  c.replaceChildren(document.createTextNode(`${mo}月${d}日`), el('b', null, fmtTime(S.minutes)),
    sun.altitude > 0 ? el('span', 'sunv', `太陽高度 ${sun.altitude.toFixed(1)}°`) : el('span', 'night', '日の出前・日没後'));
}

// ---------- 表示の切り替え ----------
// 建物の外周を描いている間は、航空写真（または選んだ地図）にして影と建物の塗りつぶしを消す（塀や道路の端を見ながら描けるように）
let drawKeep = null;
const DRAW_BASE_KEY = 'fujiya-sunlight-drawbase';
S.drawBase = (() => { try { const v = localStorage.getItem(DRAW_BASE_KEY); return ['photo', 'pale', 'std'].includes(v) ? v : 'photo'; } catch { return 'photo'; } })();
/** 描いている間の背景（航空写真・淡色地図・標準地図）と、周りの建物の線の色 */
function applyDrawBase() {
  const ph = S.drawBase === 'photo';
  for (const id of ['pale', 'std', 'photo']) map.setLayoutProperty(id, 'visibility', id === S.drawBase ? 'visible' : 'none');
  map.setPaintProperty('bldg-line', 'line-color', ph ? '#ffe066' : '#4a4a46'); map.setPaintProperty('bldg-line', 'line-width', ph ? 1.4 : 1.1);
  map.setPaintProperty('bldg-line-est', 'line-color', ph ? '#ffe066' : '#4a4a46');
  $('drawBase').value = S.drawBase;
}
$('drawBase').value = S.drawBase;
$('drawBase').addEventListener('change', (e) => {
  S.drawBase = e.target.value; try { localStorage.setItem(DRAW_BASE_KEY, S.drawBase); } catch { /* 保存できない環境 */ }
  if (S.drawView) { applyDrawBase(); map.triggerRepaint(); }
});
function setDrawView(on) {
  if (on && !drawKeep) {
    drawKeep = { view3d: S.view3d };
    if (S.view3d) $('view3d').click(); // 立体は描きにくいので、いったん2Dに戻す
    S.drawView = true;
    map.setPaintProperty('bldg-fill', 'fill-opacity', 0);
    applyDrawBase(); $('drawBaseBox').hidden = false;
  } else if (!on && drawKeep) {
    S.drawView = false; $('drawBaseBox').hidden = true;
    for (const id of ['pale', 'std', 'photo']) map.setLayoutProperty(id, 'visibility', id === S.base ? 'visible' : 'none');
    map.setPaintProperty('bldg-fill', 'fill-opacity', S.view3d ? 0 : 0.88);
    map.setPaintProperty('bldg-line', 'line-color', '#8a8a84'); map.setPaintProperty('bldg-line', 'line-width', 0.6);
    map.setPaintProperty('bldg-line-est', 'line-color', '#777');
    const back3d = drawKeep.view3d; drawKeep = null;
    if (back3d && !S.view3d) $('view3d').click();
  }
  paintOverlay(); map.triggerRepaint();
}
$('basemap').addEventListener('change', (e) => {
  S.base = e.target.value;
  for (const id of ['pale', 'std', 'photo']) map.setLayoutProperty(id, 'visibility', id === S.base ? 'visible' : 'none');
});
// （Ctrl＋ドラッグは地図の部品の標準の動き：中心のまわりを回る。その場で見回すのは眺める小窓のボタン・矢印キー）
$('view3d').addEventListener('click', () => {
  S.view3d = !S.view3d;
  $('view3d').setAttribute('aria-pressed', String(S.view3d));
  $('navView3d').setAttribute('aria-pressed', String(S.view3d)); // 見出しの「3D表示」も同じ状態にする
  $('roadMeasure').hidden = $('siteMeasure').hidden = S.view3d; // 道路の幅・敷地を測るのは2D表示のときだけ
  // 対象地点から半径300m以内は three.js の立体（建物どうしの影あり）、その外側は MapLibre の立体で表示する
  map.setLayoutProperty('bldg-3d', 'visibility', S.view3d ? 'visible' : 'none');
  map.setFilter('bldg-3d', S.view3d ? ['>', ['get', 'd'], RADIUS_3D] : null);
  map.setPaintProperty('bldg-fill', 'fill-opacity', S.view3d ? 0 : 0.88); // 3D表示中もクリックで建物を選べるように残す
  map.setLayoutProperty('shadow3d', 'visibility', 'none');
  map.setLayoutProperty('shadowOuter', 'visibility', S.view3d ? 'visible' : 'none'); // 300mより外の建物の影
  V.setEnabled(S.view3d); FL.sync();
  map.setMaxZoom(S.drawMode ? 23 : S.view3d ? 22 : 20); // 3Dは近くまで寄れる（眺める小窓のときは24まで）
  // 3D表示の拡大・縮小（ピンチ・マウスホイール）は、画面の中心を基準にする。指の真ん中の地面を基準にすると、視点を寝かせたときに遠くの地面へ向かって数十m飛ぶことがあるため。2D表示は指の位置が基準
  try { const o = S.view3d ? { around: 'center' } : {}; map.touchZoomRotate.enable(o); map.scrollZoom.disable(); map.scrollZoom.enable(o); } catch (e) { console.warn(e); } // パソコンのマウスホイール・トラックパッドも同じ
  // 3D表示は水平より上（110°）まで傾けられる。回る中心は目の高さ（選んだ建物の2階の床＋1.5m、なければ地面＋1.5m）
  const up = !!map.setCenterElevation; // 地図の部品 5系だけ（4系は水平まで）
  if (!S.view3d) F.lookEnd?.(false, '2D表示にした'); // 2D表示にしたら眺めるのを終える
  if (S.view3d) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable(); // 3D表示のダブルクリックは建物・窓を選ぶのに使う
  // ふつうの3D表示：水平（90°）まで傾けられる。回る中心は地面から1.5m（水平にしたとき人の目の高さ）。水平より上は眺める小窓のときだけ
  if (S.view3d) { map.setMaxPitch(up ? 90 : 85); if (up) map.setCenterElevation(1.5); } else { map.setMaxPitch(70); if (up) map.setCenterElevation(0); }
  draw();
  map.easeTo({ pitch: S.view3d ? 55 : 0, duration: 700 });
});
$('basis').addEventListener('change', (e) => { S.basis = e.target.value; applyHeights(); refreshAll(); });
$('shadowQ').addEventListener('change', (e) => V.setQuality(Number(e.target.value)));
$('includeTarget').addEventListener('change', (e) => { S.includeTarget = e.target.checked; refreshAll(); });

// ---------- スマートフォンの下部シート ----------
// 下部シートに隠れない位置に対象地点を表示するための余白
function mapPadding() {
  const mobile = window.matchMedia('(max-width: 899px)').matches;
  return { top: 0, left: 0, right: 0, bottom: mobile ? $('panel').getBoundingClientRect().height : 0 };
}
function openSheet(open) {
  const p = $('panel');
  p.classList.toggle('open', open);
  $('sheetToggle').setAttribute('aria-expanded', String(open));
  $('sheetToggle').textContent = open ? '地図を広く表示' : '詳細設定を開く';
}
$('navMap').addEventListener('click', () => { if (!S.view3d) $('view3d').click(); openSheet(false); }); // スマホ：パネルを下げて3Dの地図を出す（いつも見える見出しに置く）
$('sheetToggle').addEventListener('click', () => openSheet(!$('panel').classList.contains('open')));

// ---------- 操作パネルの見出し（押すとその欄までスクロールする） ----------
$('navView3d').addEventListener('click', () => $('view3d').click());
const setNavH = () => document.documentElement.style.setProperty('--nav-h', `${$('panelNav').offsetHeight}px`);
setNavH(); window.addEventListener('resize', setNavH); new ResizeObserver(setNavH).observe($('panelNav'));

// ---------- 操作パネルのタブ（作業の順番に7つ。押したタブの項目だけを出す。お客様用の画面では使わない） ----------
// secs：そのタブに出す欄（この順に並べる）。subs：[ボタンの名前, 移動先のid, 開く details か]
const TABS = [
  { id: 'plan', name: '1 物件', secs: ['targetSection', 'scenSection', 'dispSection'], subs: [['対象物件', 'targetSection'], ['検討プラン', 'scenSection'], ['表示', 'dispSection']] },
  { id: 'bldg', name: '2 敷地・建物', mName: '建物', secs: ['siteSection', 'addSection', 'bldgHome', 'chgSection'], subs: [['敷地', 'siteSection'], ['選択した建物', 'bldgSection'], ['階ごとの形', 'levelBox'], ['屋根', 'roofBox'], ['北側斜線', 'slopeBox'], ['ガレージ・ポーチ', 'garageBox'], ['下屋・パラペット', 'annexBox'], ['建物の追加', 'addSection'], ['変更の一覧', 'chgSection', 1]] },
  { id: 'room', house: 1, name: '3 間取り', secs: ['roomSection'], subs: [['間仕切り・ドア', 'wallBox'], ['部屋の名前', 'roomBox'], ['吹き抜け', 'voidBox'], ['デッドスペース', 'deadBox']] },
  { id: 'win', name: '4 窓', secs: ['winSection'], subs: [['マンションのバルコニー・窓', 'mbDetails', 1], ['窓', 'winDetails', 1], ['バルコニー・庇・下屋', 'attDetails', 1]] },
  { id: 'sun', name: '5 日当たり', secs: ['timeSection', 'elevSection', 'nbrSection', 'heightSection', 'timelineSection'], subs: [['日付・時刻・再生', 'timeSection'], ['面ごとの日照', 'elevSection'], ['周辺からの見え方', 'nbrSection'], ['測定する高さ', 'heightSection']] },
  { id: 'ins', house: 1, name: '6 断熱性能', secs: ['insSection'], subs: [['仕様・断熱等級', 'insPre'], ['窓・玄関ドア', 'insWin'], ['気密（C値）', 'insAir']] },
  { id: 'cost', house: 1, name: '7 電気代・修繕', secs: ['loadSection'], subs: [['冷暖房負荷・室温', '#navLoad'], ['修繕・A3資料', '#navRepair']] },
  { id: 'mins', man: 1, name: '断熱性能', secs: ['mmInsSection'], subs: [] }, // マンション用。一戸建ての「6 断熱性能」「7 電気代・修繕」と同じ場所に出す
  { id: 'mcost', man: 1, name: '電気代', secs: ['mmCostSection'], subs: [['電気代・室温', '#navMCost'], ['修繕・A3資料', '#navMRepair']] },
  { id: 'out', name: '8 お客様用・保存', secs: ['shareSection', 'imgSection', 'dataSection'], subs: [['お客様用のURL', 'shareSection'], ['画像の保存', 'imgSection'], ['データ', 'dataSection']] },
];
let tabNow = 'plan', tabAll = false, tabsOn = false;
const tabUse = (t) => (F.isMansion() ? !t.house : !t.man); // マンションでは、一戸建て用のタブを出さない
const tabOfEl = (n) => { if (n?.closest?.('#bldgSection')) return 'bldg'; return TABS.find((t) => t.secs.some((id) => $(id)?.contains(n)))?.id; };
/** 冷暖房負荷を使うタブ（6 断熱性能・7 電気代・修繕）を見ているか */
const loadShown = () => tabsOn && !tabAll && !S.viewOnly && (tabNow === 'ins' || tabNow === 'cost');
function drawTabs() {
  if (!tabsOn) return;
  if (!TABS.some((t) => t.id === tabNow && tabUse(t))) tabNow = 'plan';
  { const m = F.isMansion(); let n = 0; for (const b of $('navTabs').children) { const t = TABS.find((x) => x.id === b.dataset.tab), use = tabUse(t); b.hidden = !use; if (use) n++; const s = m ? `${n} ${t.mName || t.name.replace(/^\d+ /, '')}` : t.name; if (use && b.textContent !== s) b.textContent = s; } }
  for (const t of TABS) for (const id of t.secs) $(id)?.classList.toggle('tab-off', !tabAll && t.id !== tabNow);
  $('bldgSection').classList.toggle('tab-off', !tabAll && tabNow !== 'bldg');
  const plan = S.selected?.kind === 'plan'; $('roomNone').hidden = plan; $('roomBody').hidden = !plan;
  $('loadNone').hidden = $('insNone').hidden = $('perfHome').hidden = !!$('loadWrap').children.length; // 冷暖房負荷の欄がないとき（窓がまだないとき）だけ、断熱の欄をここに出す
  for (const b of $('navTabs').children) { const on = b.dataset.tab === tabNow && !tabAll; b.setAttribute('aria-selected', String(on)); }
  $('navAll').setAttribute('aria-pressed', String(tabAll));
  document.body.classList.toggle('tab-sun', tabNow === 'sun' && !tabAll);
  $('navSubs').replaceChildren(...TABS.filter((t) => tabUse(t) && (tabAll || t.id === tabNow)).flatMap((t) => t.subs).filter(([, id]) => id[0] === '#' || $(id)?.offsetParent).map(([n, id, open]) => {
    const b = el('button', id[0] === '#' ? 'nav-load' : null, n); b.type = 'button';
    b.addEventListener('click', () => { if (id[0] === '#') { $(id.slice(1)).click(); return; } openSheet(true); const t = $(id); if (open) (t.tagName === 'DETAILS' ? t : t.querySelector('details'))?.setAttribute('open', ''); setNavH(); requestAnimationFrame(() => t.scrollIntoView({ block: 'start', behavior: 'smooth' })); });
    return b;
  }));
  setNavH();
}
/** タブを切り替える。keep：いまのスクロール位置のまま（移動先へは呼び出し側で送る） */
function setTab(id, keep) {
  if (!tabsOn || (id === tabNow && !tabAll && keep)) return;
  tabNow = id; if (id === 'mins' || id === 'mcost') setTimeout(() => F.mmTabs?.(), 0); if (id !== 'room') F.closePlanEd?.(); if (id !== 'win') F.clearWin?.();
  if (id === 'win' && !tabAll) $('winDetails').open = true;
  if ((id === 'ins' || id === 'cost') && S.target) { // 窓を付けた建物を選び、押さなくてもすぐ計算して出す（断熱性能：外皮面積・UA値、電気代：冷暖房負荷）
    F.ensureLoadHost(); if (!$('insWrap').children.length) F.onRefresh();
    const lb = document.querySelector('#loadWrap .load-box'); if (lb) { if (id === 'cost') lb.open = true; lb._start?.(); }
  }
  drawTabs();
  if (!keep) { openSheet(true); const f = TABS.find((t) => t.id === id).secs.map((x) => $(x)).concat(id === 'bldg' ? [$('bldgSection')] : []).filter((x) => x?.offsetParent).sort((a, b) => a.offsetTop - b.offsetTop)[0]; f?.scrollIntoView({ block: 'start' }); }
}
/** その欄が入っているタブに切り替える（3Dで窓・屋根などを押して、欄まで送るとき） */
function reveal(n) { const t = tabsOn && !tabAll && n ? tabOfEl(n) : null; if (t) setTab(t, true); }
function initTabs() {
  const sec = (id, title, ...kids) => { const s = el('section'); s.id = id; s.append(el('h2', null, title), ...kids); return s; };
  const none = el('div'); none.id = 'roomNone'; none.append(el('p', 'hint', '間取りを入れる計画建物を選んでください。'));
  { const b = el('button', 'primary', '計画建物を選ぶ'); b.type = 'button'; b.addEventListener('click', () => { const p = [...S.byId.values()].find((x) => x.kind === 'plan'); if (p) { selectBuilding(p.id); setTab('room'); } else toast('計画建物がありません。「1 物件」で検討プランを選ぶか、「2 敷地・建物」で建物を追加してください'); }); none.append(b); }
  const body = el('div'); body.id = 'roomBody'; body.append($('wallBox'), $('voidBox'), $('deadBox'));
  const lnone = el('p', 'hint', '窓を付けた建物を選ぶと、ここに冷暖房負荷・室温・電気代と、修繕・A3資料の欄が出ます。上の「冷暖房負荷・室温」を押すと、窓を付けた建物を選び直します。'); lnone.id = 'loadNone';
  const ph = el('div'); ph.id = 'perfHome'; ph.append($('scenPerfEdit'));
  $('scenPerfGo').addEventListener('click', () => $('navLoad').click());
  const host = el('p', 'kv1', '対象：'), hb = el('b'), host2 = el('p', 'kv1', '対象：'), hb2 = el('b'); host.append(hb); host2.append(hb2); const wh = $('winHost'), copy = () => { hb.textContent = hb2.textContent = wh.textContent; };
  const insNone = el('p', 'hint', '窓を付けた建物を選ぶと、仕様・熱抵抗・気密（C値）まで設定できます。窓がまだないときは、検討プランの断熱等級・窓・玄関ドアを選べます。'); insNone.id = 'insNone'; const insWrap = el('div'); insWrap.id = 'insWrap'; copy(); new MutationObserver(copy).observe(wh, { childList: true, characterData: true, subtree: true });
  const share = document.querySelector('#scenSection .share-box');
  const mh = (id) => { const x = el('div'); x.id = id; return x; };
  const D = $('details'), notes = D.querySelector('.notes').closest('section');
  for (const s of [sec('roomSection', '間取り（間仕切り・ドア・部屋の名前・吹き抜け）', none, body), sec('winSection', '窓・バルコニー・庇', host, $('winPlanBox'), $('mbDetails'), $('winDetails'), $('attDetails')), sec('insSection', '断熱性能（仕様・断熱等級・窓・玄関ドア・気密）', host2, insNone, ph, insWrap), sec('loadSection', '冷暖房負荷・室温・電気代／修繕', lnone, $('loadWrap'), $('repairWrap')), sec('mmInsSection', '断熱性能（断熱材・窓・UA値）', mh('mmInsHost')), sec('mmCostSection', '冷暖房負荷・室温・電気代', mh('mmCostHost')), sec('shareSection', 'お客様用のURL', share)]) D.insertBefore(s, notes);
  for (const t of TABS) for (const id of t.secs) if ($(id)) D.insertBefore($(id), notes); // 欄を作業の順番に並べ替える
  $('navTabs').replaceChildren(...TABS.map((t) => { const b = el('button', null, t.name); b.type = 'button'; b.dataset.tab = t.id; b.setAttribute('role', 'tab'); b.addEventListener('click', () => { tabAll = false; setTab(t.id); }); return b; }));
  $('navAll').addEventListener('click', () => { tabAll = !tabAll; drawTabs(); F.mmTabs?.(); });
  tabsOn = true; placeBuildingSection(); drawTabs();
  document.addEventListener('fs-kind', () => { drawTabs(); F.mmTabs?.(); });
  let tm = 0; new ResizeObserver(() => { clearTimeout(tm); tm = setTimeout(drawTabs, 120); }).observe(D); // 建物を選ぶ・欄が増えるなどで、出せる項目が変わったとき
}

// 冷暖房負荷：窓の欄を開いて、建物全体の冷暖房負荷の欄まで移動する（欄も開く）
$('navLoad').addEventListener('click', () => {
  setTab('cost', true); openSheet(true);
  const wd = $('winAdd').closest('details'); if (wd) wd.open = true;
  setNavH();
  // 選んでいる建物に窓がないとき（選択が外れて対象建物に戻っているときなど）は、窓を付けた建物を選び直す
  const st = F.ensureLoadHost();
  if (st === 'ok' && !document.querySelector('#loadWrap .load-box')) F.onRefresh(); // 一覧が古いままなら作り直す
  requestAnimationFrame(() => {
    const lb = document.querySelector('#loadWrap .load-box');
    if (lb) { if (!lb.open) lb.querySelector('summary')?.click(); lb.scrollIntoView({ block: 'start', behavior: 'smooth' }); if (st === 'switched') toast(`窓を付けた「${$('winHost').textContent}」の冷暖房負荷を出します`); }
    else { wd?.scrollIntoView({ block: 'start', behavior: 'smooth' }); toast('窓を付けた建物がありません。建物を選んで窓を1か所以上付けると、冷暖房負荷が出ます'); }
  });
});

// 修繕：冷暖房負荷の計算（A3資料の冷暖房費に使う）を始めて、修繕・住まいのお金の欄を開く
$('navRepair').addEventListener('click', () => {
  setTab('cost', true); openSheet(true);
  const wd = $('winAdd').closest('details'); if (wd) wd.open = true;
  setNavH();
  const st = F.ensureLoadHost();
  if (st === 'ok' && !document.querySelector('#loadWrap .load-box')) F.onRefresh();
  const lb = document.querySelector('#loadWrap .load-box');
  if (!lb) { wd?.scrollIntoView({ block: 'start', behavior: 'smooth' }); toast('窓を付けた建物がありません。建物を選んで窓を1か所以上付けると、修繕・住まいのお金の欄が出ます'); return; }
  lb._start?.();
  let n = 0;
  const go = () => {
    const rd = document.querySelector('#repairWrap .repair-box');
    if (rd) { if (!rd.open) rd.querySelector('summary')?.click(); requestAnimationFrame(() => rd.scrollIntoView({ block: 'start', behavior: 'smooth' })); return; }
    if (++n === 1) toast('冷暖房費を計算しています…');
    if (n < 60) setTimeout(go, 250);
  };
  go();
});

// マンション：「電気代」のタブのボタン（戸建ての「冷暖房負荷・室温」「修繕・A3資料」と同じ形）
$('navMCost').addEventListener('click', () => { setTab('mcost', true); openSheet(true); setNavH(); requestAnimationFrame(() => $('mmCostSection')?.scrollIntoView({ block: 'start', behavior: 'smooth' })); });
$('navMRepair').addEventListener('click', () => {
  setTab('mcost', true); openSheet(true); setNavH();
  let n = 0;
  const go = () => {
    const rd = document.querySelector('#mmCostSection .mm-repair');
    if (rd) { if (!rd.open) rd.querySelector('summary')?.click(); requestAnimationFrame(() => rd.scrollIntoView({ block: 'start', behavior: 'smooth' })); return; }
    if (++n < 40) setTimeout(go, 250); else toast('マンションの部屋を選ぶと、修繕・住まいのお金の欄が出ます');
  };
  go();
});

// ---------- データ情報・共有 ----------
function renderDataInfo() {
  const dl = $('dataInfo'); dl.replaceChildren();
  const row = (k, v) => { dl.append(el('dt', null, k)); dl.append(el('dd', null, v)); };
  if (!S.index) { row('建物データ', '読み込めませんでした'); return; }
  row('建物データ', S.index.sources.map((s) => `${s.name}（${s.year}年度）`).join('、'));
  row('データ更新', S.index.generated.slice(0, 10));
  if (S.buildings.length) {
    const years = {}; for (const b of S.buildings) if (b.r.y && b.r.y !== '0001') years[b.r.y] = (years[b.r.y] || 0) + 1;
    const top = Object.entries(years).sort((a, b) => b[1] - a[1])[0];
    row('計算対象の建物', `${S.buildings.filter((b) => !b.road).length.toLocaleString()}棟（${S.meshesUsed}区画）`);
    { const n = S.buildings.filter((b) => b.road).length; if (n) row('首都高の高架', '入れて計算しています（東京都の点群データから作成）'); }
    if (top) row('主な調査年', `${top[0]}年`);
    row('高さ未取得', `${S.buildings.filter((b) => b.estimated).length}棟`);
    row('手動修正', `${Object.keys(S.edits).filter((id) => S.byId.has(id)).length}棟`);
    if (S.scenario) row('検討プラン', `「${S.scenario.name}」：変更${Object.keys(S.scenario.changes).length}棟・計画建物${S.scenario.added.length}棟`);
  }
  if (S.groundZ != null) row('対象地点の地盤', `${S.groundZ.toFixed(2)} m（${S.groundSrc}）`);
}

$('share').addEventListener('click', async () => {
  if (!S.target) { $('shareMsg').textContent = '先に対象物件を指定してください'; return; }
  const p = new URLSearchParams({ lat: S.target.lat.toFixed(6), lng: S.target.lng.toFixed(6), date: S.ymd, time: $('time').value, height: String(S.hm) });
  if (S.target.name) p.set('name', S.target.name);
  if (S.target.address) p.set('address', S.target.address);
  if (S.target.id) p.set('id', S.target.id);
  const url = `${location.origin}${location.pathname}?${p}`;
  try { await navigator.clipboard.writeText(url); $('shareMsg').textContent = 'URLをコピーしました'; }
  catch { $('shareMsg').textContent = url; }
});

// ---------- お客様用（見るだけ）の画面 ----------
// 担当者が作った条件（検討プラン・建物の修正・窓・日時・階）を、URLの「#」以降に圧縮して入れる。
// 「#」以降はサーバーに送られないため、内容はお客様の端末の中だけで読み取られる。
const b64u = { enc: (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec: (t) => { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; } };
async function packView(obj) {
  return b64u.enc(deflateSync(new TextEncoder().encode(JSON.stringify(obj)), { level: 9 }));
}
async function unpackView(t) {
  return JSON.parse(new TextDecoder().decode(inflateSync(b64u.dec(t))));
}
// 短いURL（#s=番号）：画面の内容は当社のスプレッドシート（gas/share.gs）に保存し、URLには番号だけを入れる。保存できるのは合言葉を入れた当社の端末だけ。
// この機能をやめるときは、SHARE_URL を空にする（長いURLに戻る）
const SHARE_URL = 'https://script.google.com/macros/s/AKfycbwWEQzLga32LiUZybU2amfO5v7N-v034FK0q6wVheks8wqK94eQ_D77laqW2N2rnN3H/exec';
const SHARE_KEY = 'fujiya-sunlight-sharekey';
const shareKey = () => { try { return localStorage.getItem(SHARE_KEY) || ''; } catch { return ''; } };
async function shareCall(url, opt) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 40000);
  try { return await (await fetch(url, { ...opt, signal: c.signal, cache: 'no-store' })).json(); } finally { clearTimeout(t); }
}
/** 番号から画面の内容を読む（つながらないときは1回だけやり直す） */
async function shareLoad(id) {
  for (let i = 0; ; i++) { try { return await shareCall(`${SHARE_URL}?s=${id}`); } catch (e) { if (i) return { ok: false, why: 'net' }; await new Promise((r) => setTimeout(r, 1200)); } }
}
const shareSave = (o) => shareCall(SHARE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ k: shareKey(), ...o }) });
function drawShareKey() { $('shareKeyBox').hidden = !SHARE_URL || !!shareKey(); $('viewFreshRow').hidden = !SHARE_URL || !shareKey(); }
$('shareKeySave').addEventListener('click', () => {
  const v = $('shareKey').value.trim(); if (!/^[0-9a-f]{32}$/.test(v)) { toast('合言葉は、保存用シートの「設定」にある32文字です'); return; }
  try { localStorage.setItem(SHARE_KEY, v); } catch { /* 保存できない環境 */ } $('shareKey').value = ''; drawShareKey(); toast('合言葉を保存しました。次から短いURLになります');
});
drawShareKey();
function viewerError(why) {
  const d = el('div', 'viewer-error');
  if (why === 'net') { const b = el('button', 'primary', 'もう一度読み込む'); b.type = 'button'; b.addEventListener('click', () => location.reload()); d.append(el('p', 'v-err-t', '読み込めませんでした'), el('p', null, '電波の状態をご確認のうえ、もう一度お試しください。'), b); document.body.append(d); return; }
  if (why === 'stop') { d.append(el('p', 'v-err-t', 'このページの公開は終了しました'), el('p', null, '詳しくは、株式会社富士屋不動産の担当者にお問い合わせください。'), el('p', null, 'TEL 03-5248-6228')); document.body.append(d); return; }
  d.append(el('p', 'v-err-t', 'このURLは読み取れませんでした'), el('p', null, 'お手数ですが、株式会社富士屋不動産の担当者にお問い合わせください。'), el('p', null, 'TEL 03-5248-6228'));
  document.body.append(d);
}
$('makeViewUrl').addEventListener('click', async () => {
  if (!S.target) { $('viewUrlMsg').textContent = '先に対象物件を指定してください'; return; }
  const near = (id) => S.byId.has(id); // 読み込み済みの範囲（対象物件の周り）の建物だけを入れる
  const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([id]) => near(id)));
  const sc = S.scenario ? { n: S.scenario.name, c: S.scenario.changes, a: S.scenario.added } : null;
  // お客様No（任意）：入れたURLだけ、閲覧が物件紹介マップの「閲覧ログ」に記録される
  const cu = $('viewCustNo').value.trim().toUpperCase().replace(/[Ａ-Ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  if (cu && !/^C\d{1,5}$/.test(cu)) { $('viewUrlMsg').textContent = 'お客様Noは「C002」のように入れてください（記録しない場合は空欄）'; $('viewUrlBox').hidden = true; return; }
  const payload = {
    v: 1, t: { la: +S.target.lat.toFixed(7), ln: +S.target.lng.toFixed(7), n: S.target.name || '', a: S.target.address || '' },
    d: S.ymd, m: Math.round(S.minutes), h: S.hm, b: S.basis, v3: S.view3d ? 1 : 0,
    sc, e: pick(S.edits), x: (S.extra || []).filter((a) => near(a.id)), w: F.viewWindows(), at: Object.fromEntries(Object.entries(pick(S.attach)).map(([k, l]) => [k, Array.isArray(l) ? l.map(({ prev, ...a }) => a) : l])), // prev：図面の形に置き換える前の控え（お客様用には入れない）
    ...(F.isMansion() ? { mn: 1 } : { ld: F.viewLoad() }), ct: F.viewTypes(), fl: F.floorSet([...Object.keys(F.viewWindows()), S.targetBldg?.id].filter(Boolean)),
    nv: F.viewNbr(), // 周辺の家に置いた窓の位置（周辺の家からの見え方）
    ...(cu ? { cu } : {}),
  };
  try {
    const tok = await packView(payload), base = `${location.origin}${location.pathname}`;
    let url = `${base}#view=${tok}`, note = '';
    if (SHARE_URL && shareKey()) { // 短いURL：同じプラン・同じお客様Noなら、同じURLのまま中身を入れ替える
      const bt = $('makeViewUrl'); bt.disabled = true; $('viewUrlBox').hidden = true; $('viewUrlMsg').textContent = '保存しています…（数秒かかります）';
      let r; try { r = await shareSave({ v: tok, pid: sc ? S.scenario.id : `now:${payload.t.la},${payload.t.ln}`, n: `${payload.t.n || payload.t.a || '物件'}｜${sc ? sc.n : '現況'}`, cu, fresh: $('viewFresh').checked }); } catch { r = { ok: false, why: 'net' }; } finally { bt.disabled = false; }
      if (r?.ok) { url = `${base}#s=${r.id}`; note = r.upd ? '前と同じURLのまま、中身を新しくしました（送り直しは不要です）。' : '短いURLを作りました。'; $('viewFresh').checked = false; }
      else if (r?.why === 'key') { try { localStorage.removeItem(SHARE_KEY); } catch { /* */ } drawShareKey(); note = '合言葉が違うため、長いURLで作りました。合言葉を入れ直してください。'; }
      else note = '保存できなかったため、長いURLで作りました。時間をおいて、もう一度お試しください。';
    }
    $('viewUrlOut').value = url; $('viewUrlOpen').href = url; $('viewUrlBox').hidden = false;
    const big = url.length > 49000; // スプレッドシートの1つのセルには50,000文字まで
    $('viewUrlMsg').textContent = `${note}${sc ? `検討プラン「${sc.n}」` : '現況'}・${S.ymd.slice(5).replace('-', '月')}日 ${fmtTime(S.minutes)}・高さ${S.hm}mで作成しました（${url.length.toLocaleString()}文字）。${cu ? `お客様No「${cu}」の閲覧記録を取るURLです（お名前は入っていません）。` : 'お客様の名前などは入っていません（閲覧記録なし）。'}`;
    if (!cu) $('viewUrlMsg').textContent += big ? ' このURLは長すぎて、物件チェック表のセル（50,000文字まで）には入りません。' : ' お客様用マップの物件チェック表の「日当たりシミュレーション」の列に貼ると、マップの物件詳細にボタンが出ます。';
    try { await navigator.clipboard.writeText(url); $('viewUrlMsg').textContent += ' URLをコピーしました。'; } catch { /* コピーできない環境では欄から選んでコピー */ }
  } catch { $('viewUrlMsg').textContent = 'URLを作成できませんでした（このブラウザでは圧縮機能が使えません）'; }
});
$('viewUrlCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('viewUrlOut').value); $('viewUrlMsg').textContent = 'URLをコピーしました'; } catch { $('viewUrlOut').select(); }
});
const SEASON = { spring: '春分', summer: '夏至', autumn: '秋分', winter: '冬至' };
function renderViewer() {
  const sp = seasonalPoints(Number(S.ymd.slice(0, 4)));
  const key = Object.keys(SEASON).find((k) => sp[k].ymd === S.ymd);
  const isToday = S.ymd === toJst(new Date()).ymd;
  const [, mo, d] = S.ymd.split('-').map(Number);
  const floor = S.hm === 0 ? '地面' : `高さ${S.hm}m（${S.hm < 3 ? '1階' : `${Math.floor(S.hm / 3) + 1}階`}の窓のあたり）`;
  $('vCond').textContent = S.scenario ? `条件：${S.scenario.name}` : '条件：現在の周りの建物のまま';
  $('vDate').textContent = `${mo}月${d}日${key ? `（${SEASON[key]}）` : isToday ? '（本日）' : ''}の日当たり・${floor}`;
  document.querySelectorAll('[data-vday]').forEach((b) => b.classList.toggle('on', b.dataset.vday === 'today' ? isToday : b.dataset.vday === key));
  // 窓のある建物（なければ計画建物・対象建物）について、窓ごと・面ごと・階ごとの日当たり（想定）を表示する
  const host = F.winHost(), list = host ? S.windows[host.id] : null;
  const vw = $('vWin');
  vw.hidden = !list?.length;
  if (list?.length && $('winList').parentElement !== vw) vw.append($('winList'));
  if (list?.length && $('loadWrap').parentElement !== vw) vw.prepend($('loadWrap')); // 冷暖房の電気代の目安は、お客様用の画面では「窓ごとの日当たり」の上に
  const ve = $('vElev');
  ve.hidden = !host;
  if (host && $('elevBox').parentElement !== ve) ve.append($('elevBox'));
  $('vNote').hidden = !host;
}
document.querySelectorAll('[data-vday]').forEach((b) => b.addEventListener('click', () => {
  pauseAnim();
  S.ymd = b.dataset.vday === 'today' ? toJst(new Date()).ymd : seasonalPoints(Number(S.ymd.slice(0, 4)))[b.dataset.vday].ymd;
  refreshAll();
  viewLogSend('日付切替', SEASON[b.dataset.vday] || '本日');
}));
// お客様用の画面：再生・一時停止（止めたところから続ける）、±30分、スライダー、朝から再生
$('vPlay').addEventListener('click', () => { if (anim.on) pauseAnim(); else { playAnim(); viewLogSend('再生', '再生'); } });
$('vMorning').addEventListener('click', () => { if (anim.on) pauseAnim(); S.minutes = Math.ceil(S.times?.sunrise ?? 360); playAnim(); viewLogSend('再生', '朝から夕方まで再生'); });
$('vBack').addEventListener('click', () => { if (anim.on) pauseAnim(); $('animBack').click(); });
$('vFwd').addEventListener('click', () => { if (anim.on) pauseAnim(); $('animFwd').click(); });
// お客様用の画面：見出しを押すと、窓の一覧・面ごと階ごと・周辺からの見え方をまとめて閉じる（窓の一覧の上の冷暖房の電気代・部屋ごとの室温の欄は閉じない）。窓の一覧は、はじめは閉じておく
for (const id of ['vWin', 'vElev', 'vNbr']) {
  const box = $(id), h = box?.querySelector('h2'); if (!h) continue;
  h.classList.add('v-fold'); h.tabIndex = 0; h.setAttribute('role', 'button'); if (id === 'vWin') box.classList.add('v-closed');
  h.setAttribute('aria-expanded', String(id !== 'vWin'));
  const tog = () => { const closed = box.classList.toggle('v-closed'); h.setAttribute('aria-expanded', String(!closed)); };
  h.addEventListener('click', tog);
  h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
}
// お客様用の画面：日付を選ぶ
$('vDateInput').addEventListener('change', (e) => {
  const v = e.target.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  if (anim.on) pauseAnim();
  S.ymd = v; refreshAll();
  viewLogSend('日付切替', v);
});
$('vSlider').addEventListener('input', (e) => { if (anim.on) pauseAnim(); setMinutes(Number(e.target.value)); });
// ---------- お客様用画面の閲覧記録 ----------
// お客様No入りのお客様用URLを開いたときだけ、物件紹介マップの管理ブック（「閲覧ログ」シート）へ記録を送る。
// 送るのは、お客様No・操作の種類（開いた／日付切替／再生／窓から眺める／周辺から眺める）・物件名と検討プラン名・端末の種類・閲覧時間だけ。
// 当社の作業データがある端末（当社のパソコン・iPad）では送らない。Noのないお客様用URLでも送らない。
// この機能をやめるときは、この区画と viewLogSend・startViewLog を呼んでいる行を消す。
const VIEWLOG_URL = 'https://script.google.com/macros/s/AKfycbzw_TJlT6ajdJ6wclOxg05jvcJsByGe3i-vHaX7AgiU_H_kAByw7vxZPgQfp3L5DnF-Aw/exec';
const VL = { on: false, no: '', sid: '', device: '', shown: 0, total: 0 };
const isStaffDevice = () => { try { return ['fujiya-sunlight-scenarios-v1', EDIT_KEY, 'fujiya-sunlight-windows-v1', 'fujiya-sunlight-a3'].some((k) => localStorage.getItem(k) != null); } catch { return false; } };
function viewLogSend(type, detail, extra) {
  if (!VL.on) return;
  const body = JSON.stringify({ app: 'sun', no: VL.no, sid: VL.sid, type, detail: String(detail || '').slice(0, 200), device: VL.device, ...extra });
  try { fetch(VIEWLOG_URL, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body }).catch(() => {}); } catch { /* 記録できなくても画面は止めない */ }
}
/** 画面を見ていた秒数を送る（裏に回っている間は数えない） */
function viewLogTime() {
  const now = Date.now();
  if (VL.shown) { VL.total += now - VL.shown; VL.shown = document.visibilityState === 'visible' ? now : 0; }
  if (VL.total < 3 * 3600 * 1000) viewLogSend('閲覧時間', '', { sec: Math.round(VL.total / 1000) });
}
function startViewLog(no, detail) {
  if (typeof no !== 'string' || !/^C\d{1,5}$/.test(no) || isStaffDevice()) return;
  const ua = navigator.userAgent;
  VL.device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'タブレット' : /iPhone|Mobile/.test(ua) ? 'スマホ' : 'PC';
  VL.no = no; VL.sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  VL.shown = document.visibilityState === 'visible' ? Date.now() : 0; VL.on = true;
  viewLogSend('開いた', detail);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') viewLogTime(); else VL.shown = Date.now(); });
  window.addEventListener('pagehide', viewLogTime);
  setInterval(() => { if (document.visibilityState === 'visible') viewLogTime(); }, 60000);
  document.addEventListener('fs-viewlog', (e) => viewLogSend(e.detail?.type, e.detail?.detail)); // 窓から眺める（features.js から）
}
async function openViewer(token) {
  let p;
  try { p = await unpackView(token); } catch { return false; }
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, n) : '');
  if (!isObj(p) || p.v !== 1 || !isObj(p.t) || !Number.isFinite(p.t.la) || !Number.isFinite(p.t.ln) || !inArea(p.t.la, p.t.ln)) return false;
  S.viewOnly = true;
  S.elevOn = true; // 面ごと・階ごとの日当たりを最初から表示する
  document.body.classList.add('viewer');
  document.title = `${str(p.t.n, 60) || '物件'}の日当たり｜株式会社富士屋不動産`;
  // 見るだけの画面では、この端末に保存されたデータは使わず、URLの内容だけで表示する（保存もしない）
  S.edits = isObj(p.e) ? p.e : {};
  S.extra = Array.isArray(p.x) ? p.x : [];
  S.windows = isObj(p.w) ? p.w : {};
  F.setViewTypes(p.ct); // 自分で追加した窓の種類
  F.setViewFloors(Array.isArray(p.fl) ? p.fl.map(Number) : isObj(p.fl) ? p.fl : null); // 床の高さ（URLを作った端末の建物ごとの設定）
  S.attach = isObj(p.at) ? p.at : {};
  F.setViewNbr(p.nv); // 周辺の家に置いた窓の位置（値は features.js で確かめる）
  F.setViewKind(p.mn === 1); // マンション：電気代・室温は出さない
  F.setViewLoad(isObj(p.ld) ? p.ld : null); // 冷暖房負荷の設定（お客様用の画面は結果だけ表示）
  S.scenarios = isObj(p.sc) ? [{ id: 'view', name: str(p.sc.n, 40) || '想定', target: { lat: p.t.la, lng: p.t.ln }, changes: isObj(p.sc.c) ? p.sc.c : {}, added: Array.isArray(p.sc.a) ? p.sc.a : [] }] : [];
  S.scenario = S.scenarios[0] || null;
  if (typeof p.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.d)) S.ymd = p.d;
  S.minutes = 720; // お客様用の画面は、URLを作ったときの時刻にかかわらず12時で開く（朝・夕方は暗くて見にくいため）
  if (Number.isFinite(p.h) && p.h >= 0 && p.h <= 100) S.hm = p.h;
  if (p.b === 'measured' || p.b === 'lod1') { S.basis = p.b; $('basis').value = p.b; }
  openSheet(true);
  await setTarget(p.t.la, p.t.ln, { name: str(p.t.n, 60) || '物件', address: str(p.t.a, 200), jump: true });
  if (!S.view3d) $('view3d').click(); // お客様用の画面はいつも3D表示で開く
  // 3D表示の切り替えで地図が動いても、必ず物件を中心に表示し直す
  map.stop();
  map.jumpTo({ center: [p.t.ln, p.t.la], zoom: Math.max(map.getZoom(), 17.5), pitch: S.view3d ? 55 : 0, padding: mapPadding() });
  // お客様用マップのボタンから開いたときは、マップがお客様Noを「?cu=」で付ける（物件チェック表にはNoなしのURLを貼るため）。付いていればそちらを使う
  const qcu = new URLSearchParams(location.search).get('cu');
  startViewLog(qcu && /^C\d{1,5}$/.test(qcu) ? qcu : p.cu, `${str(p.t.n, 60) || '物件'}｜${S.scenario ? S.scenario.name : '現況'}`);
  return true;
}

// スマートフォン：パネルの高さに合わせて、地図の縮尺・出典の表示位置を上げる
new ResizeObserver(() => {
  const mobile = window.matchMedia('(max-width: 899px)').matches;
  document.documentElement.style.setProperty('--sheet-h', mobile ? `${Math.round($('panel').getBoundingClientRect().height)}px` : '0px');
}).observe($('panel'));

let toastTimer = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600); }

// ---------- URLパラメータ（既存の顧客専用マップからの起動用） ----------
// 同じタブでお客様用URL（#view=…・#s=…）を開いたり、別のお客様用URLに貼り替えたりしたときは、読み込み直して必ずURLの内容で表示する
window.addEventListener('hashchange', () => location.reload());

async function applyUrlParams() {
  const sm = location.hash.match(/^#s=([A-Za-z0-9]{8})$/);
  if (/^#s=/.test(location.hash)) { // 短いURL
    const w = el('div', 'viewer-error viewer-wait'); w.append(el('p', 'v-err-t', '読み込んでいます…'), el('p', null, '数秒お待ちください')); document.body.append(w);
    const r = sm && SHARE_URL ? await shareLoad(sm[1]) : { ok: false };
    const ok = r?.ok && (await openViewer(r.v)); w.remove(); if (!ok) viewerError(r?.why); return;
  }
  const vm = location.hash.match(/^#view=([A-Za-z0-9_-]+)$/);
  if (vm) { if (!(await openViewer(vm[1]))) viewerError(); return; }
  const q = new URLSearchParams(location.search);
  const text = (k, max = 100) => { const v = q.get(k); return v ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, max) : ''; };
  const date = q.get('date'), time = q.get('time'), height = q.get('height');
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && toJst(jstDate(date, 0)).ymd === date) S.ymd = date; // 2月31日のような実在しない日付は無視する
  if (time && /^\d{1,2}:\d{2}$/.test(time)) { const [h, m] = time.split(':').map(Number); if (h < 24 && m < 60) S.minutes = h * 60 + m; }
  if (height != null && height !== '') { const v = Number(height); if (Number.isFinite(v) && v >= 0 && v <= 100) S.hm = Math.round(v * 10) / 10; }
  const name = text('name'), id = text('id', 40), address = text('address', 200) || text('addr', 200);
  S.urlName = name; S.urlId = id;
  const lat = Number(q.get('lat')), lng = Number(q.get('lng'));
  refreshAll();
  if (q.has('lat') && q.has('lng') && Number.isFinite(lat) && Number.isFinite(lng) && inArea(lat, lng)) {
    await setTarget(lat, lng, { name: name || address || '対象物件', address, id });
  } else if (address) {
    $('address').value = address;
    await searchAddress(address, true);
  } else if (q.has('lat') || q.has('lng')) {
    toast('URLの緯度・経度が正しくありません');
  }
}

// 初期表示（パラメータなし）：冬至・12時・1階窓
(() => {
  const sp = seasonalPoints(Number(S.ymd.slice(0, 4)));
  if (!/^#(view|s)=/.test(location.hash)) initTabs(); // お客様用の画面（#view=…・#s=…）では、タブに分けない
  if (!location.search && !location.hash) { S.ymd = sp.winter.ymd; S.minutes = 720; }
  refreshAll();
})();

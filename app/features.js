// 第3段階の機能：建て替えシナリオ、新築建物の配置、窓の日照時間、累積日影図、画像保存
import { sunPosition, jstDate, fmtTime, seasonalPoints } from './sun.js?v=21';
import { buildingShadow, slopeParts, isSunlit, sunBlocker, dayTimeline, pointInRing, placeWindow, windowSunlit, rectRing, wallList, azDiff, minRect } from './shadow.js?v=21';

const SCEN_KEY = 'fujiya-sunlight-scenarios-v1';
const WIN_KEY = 'fujiya-sunlight-windows-v1';
const EXTRA_KEY = 'fujiya-sunlight-added-v1'; // 地図にない既存建物（現況に追加）
const DIRS = [['北', 0], ['北東', 45], ['東', 90], ['南東', 135], ['南', 180], ['南西', 225], ['西', 270], ['北西', 315]];
const dirName = (az) => DIRS.reduce((b, d) => (azDiff(az, d[1]) < azDiff(az, b[1]) ? d : b))[0];
const CUM_CLASSES = [
  { max: 0, label: '日影なし', color: null },
  { max: 60, label: '1時間未満', color: [222, 235, 247] },
  { max: 120, label: '1〜2時間', color: [174, 206, 232] },
  { max: 180, label: '2〜3時間', color: [120, 170, 214] },
  { max: 240, label: '3〜4時間', color: [74, 127, 193] },
  { max: 300, label: '4〜5時間', color: [45, 84, 156] },
  { max: Infinity, label: '5時間以上', color: [28, 40, 100] },
];
const hm = (m) => `${Math.floor(Math.round(m) / 60)}時間${Math.round(m) % 60}分`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境 */ } };
const uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function initFeatures(C) {
  const { S, map, $, el, toast } = C;
  S.scenarios = load(SCEN_KEY, []);
  S.windows = load(WIN_KEY, {});
  S.extra = load(EXTRA_KEY, []);
  S.scenario = null; // 選択中のシナリオ（null は現況）
  S.compare = false;
  S.drawMode = null; // { kind:'plan'|'reshape', pts:[[lng,lat]], bid }
  S.cum = null; // 累積日影図
  const saveScen = () => save(SCEN_KEY, S.scenarios);
  const saveWin = () => save(WIN_KEY, S.windows);
  const saveExtra = () => save(EXTRA_KEY, S.extra);
  const persist = (b) => (b.kind === 'extra' ? saveExtra() : saveScen());

  // ---------- 地図の追加レイヤー ----------
  const cumCanvas = document.createElement('canvas');
  cumCanvas.className = 'cum-overlay';
  map.getCanvasContainer().insertBefore(cumCanvas, C.overlay.nextSibling);
  const cctx = cumCanvas.getContext('2d');
  const winMarkers = [];
  map.on('load', () => {
    const empty = { type: 'FeatureCollection', features: [] };
    map.addSource('draft', { type: 'geojson', data: empty });
    map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': '#c8102e', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    map.addLayer({ id: 'draft-pt', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#c8102e', 'circle-stroke-width': 2 } });
  });

  // ---------- 建物一覧の組み立て（現況＋シナリオ＋新築） ----------
  function mkBuilding(id, r, extra = {}) {
    const xy = r.g[0].map(([lng, lat]) => S.proj.toXY(lng, lat));
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, cx = 0, cy = 0;
    for (const [x, y] of xy) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); cx += x; cy += y; }
    return { id, r, xy, bbox: [minx, miny, maxx, maxy], cx: cx / xy.length, cy: cy / xy.length, base: r.b, ...extra };
  }
  const ringLL = (xy) => xy.map(([x, y]) => S.proj.toLL(x, y));

  /** シナリオを適用した建物一覧を作る（scen が null なら現況） */
  function extraBuildings() {
    return S.extra.map((it) => {
      const base = Number.isFinite(it.base) ? it.base : (S.groundZ ?? 0);
      const r = { g: [it.ring], b: base, t: base + it.H, h: it.H, s: it.floors ?? null, u: 'added', y: null, c: it.created?.slice(0, 10) ?? null, ht: null, l2: 0, w: null };
      const nb = mkBuilding(it.id, r, { userItem: it, kind: 'extra' });
      nb.H = it.H; nb.top = base + it.H; nb.lod1H = it.H; nb.estimated = false; nb.deleted = false; nb.state = 'added';
      return nb;
    });
  }
  /** 高度地区の北側斜線で建物を切り下げる（sl：{ kind, north, abs }）。切った部分は nb.parts に入れる */
  function applySlope(nb, sl) {
    if (!sl || ![1, 2, 3].includes(sl.kind)) return nb;
    const parts = slopeParts(nb.xy, nb.H, sl.kind, sl.north, sl.abs || Infinity).map((p) => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of p.xy) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      return { xy: p.xy, top: nb.base + p.h, bbox: [a, b, c, d] };
    });
    if (!parts.length) return nb;
    nb.parts = parts; nb.slope = sl;
    nb.top = Math.max(...parts.map((p) => p.top));
    return nb;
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
  function composeList(scen) {
    const out = [];
    for (const b of (S.baseList || []).concat(extraBuildings())) {
      const ch = scen?.changes?.[b.id];
      if (!ch) { out.push(b.userItem?.slope ? applySlope({ ...b }, b.userItem.slope) : b); continue; }
      const r = ch.ring ? { ...b.r, g: [ch.ring] } : b.r;
      const nb = ch.ring ? mkBuilding(b.id, r, b.userItem ? { userItem: b.userItem, kind: b.kind } : {}) : { ...b };
      nb.H = Number.isFinite(ch.H) ? ch.H : b.H;
      nb.top = nb.base + nb.H; nb.lod1H = b.lod1H; nb.estimated = b.estimated;
      nb.deleted = !!ch.deleted || b.deleted; nb.state = 'scen'; nb.scenChanged = true;
      out.push(applySlope(nb, ch.slope));
    }
    for (const a of scen?.added || []) {
      const base = S.groundZ ?? 0;
      const r = { g: [a.ring], b: base, t: base + a.H, h: a.H, s: a.floors ?? null, u: 'plan', y: null, c: null, ht: null, l2: 0, w: null };
      const nb = mkBuilding(a.id, r, { planned: true, plan: a, userItem: a, kind: 'plan' });
      nb.H = a.H; nb.top = base + a.H; nb.lod1H = a.H; nb.estimated = false; nb.deleted = false; nb.state = 'plan';
      // 計画地に建っている既存建物は、このシナリオでは取り壊したものとする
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
      out.push(applySlope(nb, a.slope));
    }
    return out;
  }

  function compose() {
    S.buildings = composeList(S.scenario);
    S.byId = new Map(S.buildings.map((b) => [b.id, b]));
    S.baseBuildings = S.compare && S.scenario ? composeList(null) : null;
    S.targetBldg = S.buildings.find((b) => !b.deleted && b.bbox[0] <= 0 && b.bbox[2] >= 0 && b.bbox[1] <= 0 && b.bbox[3] >= 0 && pointInRing(0, 0, b.xy)) || null;
    if (S.selected) S.selected = S.byId.get(S.selected.id) || null;
  }

  // ---------- 建て替えシナリオ ----------
  const scenSelect = $('scenSelect');
  function renderScenList() {
    scenSelect.replaceChildren(el('option', null, '現況（PLATEAUのデータ）'));
    scenSelect.firstChild.value = '';
    for (const sc of S.scenarios) {
      const o = el('option', null, sc.name + (sc.target?.name ? `（${sc.target.name}）` : '')); o.value = sc.id; scenSelect.append(o);
    }
    scenSelect.value = S.scenario?.id || '';
    const on = !!S.scenario;
    $('scenTools').hidden = !on;
    $('scenMode').textContent = on ? `編集先：シナリオ「${S.scenario.name}」` : '編集先：現況のデータ修正';
    $('scenMode').className = on ? 'mode scen' : 'mode';
    $('scenCompare').checked = S.compare;
    renderPlanList();
  }
  function setScenario(id) {
    S.scenario = S.scenarios.find((s) => s.id === id) || null;
    if (!S.scenario) S.compare = false;
    C.applyHeights(); C.refreshAll(); renderScenList();
  }
  scenSelect.addEventListener('change', () => setScenario(scenSelect.value));
  $('scenNew').addEventListener('click', () => {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    const name = ($('scenName').value || '').trim().slice(0, 40) || `建て替え想定${S.scenarios.length + 1}`;
    const sc = { id: uid('sc'), name, created: new Date().toISOString(), target: { lat: S.target.lat, lng: S.target.lng, name: S.target.name }, changes: {}, added: [] };
    S.scenarios.push(sc); saveScen(); $('scenName').value = '';
    setScenario(sc.id); toast(`シナリオ「${name}」を作成しました`);
  });
  $('scenCopy').addEventListener('click', () => {
    if (!S.scenario) return;
    const sc = JSON.parse(JSON.stringify(S.scenario)); sc.id = uid('sc'); sc.name = `${S.scenario.name}のコピー`; sc.created = new Date().toISOString();
    sc.added.forEach((a) => { const old = a.id; a.id = uid('plan'); if (S.windows[old]) S.windows[a.id] = JSON.parse(JSON.stringify(S.windows[old])); });
    S.scenarios.push(sc); saveScen(); saveWin(); setScenario(sc.id);
  });
  $('scenRename').addEventListener('click', () => {
    if (!S.scenario) return;
    const name = ($('scenName').value || '').trim().slice(0, 40);
    if (!name) { toast('新しい名前を入力してください'); return; }
    S.scenario.name = name; saveScen(); $('scenName').value = ''; renderScenList();
  });
  $('scenDelete').addEventListener('click', () => {
    if (!S.scenario) return;
    if ($('scenDelete').dataset.confirm !== '1') { $('scenDelete').dataset.confirm = '1'; $('scenDelete').textContent = 'もう一度押すと削除'; setTimeout(() => { $('scenDelete').dataset.confirm = ''; $('scenDelete').textContent = 'シナリオを削除'; }, 3000); return; }
    S.scenarios = S.scenarios.filter((s) => s !== S.scenario); saveScen();
    $('scenDelete').dataset.confirm = ''; $('scenDelete').textContent = 'シナリオを削除';
    setScenario('');
  });
  $('scenCompare').addEventListener('change', (e) => { S.compare = e.target.checked && !!S.scenario; C.applyHeights(); C.refreshAll(); });

  /** 選択中の建物への変更（シナリオ中ならシナリオへ、現況ならデータ修正へ） */
  function editBuilding(b, patch) {
    if (b.userItem) { // 手で追加した建物（計画建物・地図にない既存建物）は、その建物自体を書き換える
      if (Number.isFinite(patch.H)) { b.userItem.H = patch.H; b.userItem.floors = Math.max(1, Math.round(patch.H / 3)); }
      if (patch.ring) { b.userItem.ring = patch.ring; delete b.userItem.rect; }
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

  // 形状の操作（移動・回転）：平面座標の外周を変形してシナリオに保存
  function transformSelected(fn) {
    const b = S.selected; if (!b) return;
    if (!S.scenario && !b.userItem) { toast('既存建物の形や位置の変更は、シナリオを作成してから行ってください'); return; }
    const it = b.userItem;
    if (it?.rect) { fn(null, it.rect); it.ring = ringLL(rectRing(it.rect.cx, it.rect.cy, it.rect.w, it.rect.d, it.rect.rot)); persist(b); C.applyHeights(); C.refreshAll(); return; }
    const ring = ringLL(fn(b.xy.map((p) => p.slice()), null));
    editBuilding(b, { ring });
  }
  const move = (dx, dy) => transformSelected((xy, rect) => { if (rect) { rect.cx += dx; rect.cy += dy; return; } return xy.map(([x, y]) => [x + dx, y + dy]); });
  const rotate = (deg) => transformSelected((xy, rect) => {
    if (rect) { rect.rot = (rect.rot + deg + 360) % 360; return; }
    const cx = xy.reduce((s, p) => s + p[0], 0) / xy.length, cy = xy.reduce((s, p) => s + p[1], 0) / xy.length;
    const r = (-deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return xy.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
  });
  document.querySelectorAll('[data-move]').forEach((btn) => btn.addEventListener('click', () => {
    const [dx, dy] = btn.dataset.move.split(',').map(Number); const step = Number($('moveStep').value);
    move(dx * step, dy * step);
  }));
  $('rotL').addEventListener('click', () => rotate(-Number($('rotStep').value)));
  $('rotR').addEventListener('click', () => rotate(Number($('rotStep').value)));
  // 長方形で建て替える：今の外周を囲む最小の長方形を初期値にし、寸法・高さを変えて置き換える
  $('rbApply').addEventListener('click', () => {
    const b = S.selected; if (!b || b.userItem) return;
    if (!S.scenario) { toast('建て替えは、シナリオを作成してから行ってください'); return; }
    const w = Number($('rbW').value), d = Number($('rbD').value), rot = Number($('rbRot').value) || 0, H = Number($('rbH').value);
    if (!(w > 0 && w <= 200 && d > 0 && d <= 200)) { toast('間口・奥行は0〜200mで入力してください'); return; }
    if (!(H > 0 && H <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    const base = S.selected.rb || minRect(b.xy);
    editBuilding(b, { ring: ringLL(rectRing(base.cx, base.cy, w, d, rot)), H });
    toast('長方形で建て替えました（シナリオに保存）');
  });
  $('reshape').addEventListener('click', () => {
    if (!S.selected) return;
    if (!S.scenario && !S.selected.userItem) { toast('既存建物の外周の描き直しは、シナリオを作成してから行ってください'); return; }
    startDraw('reshape', S.selected.id);
  });

  // ---------- 新築建物の配置 ----------
  function ensureScenario(defaultName) {
    if (S.scenario) return S.scenario;
    const sc = { id: uid('sc'), name: defaultName, created: new Date().toISOString(), target: { lat: S.target.lat, lng: S.target.lng, name: S.target.name }, changes: {}, added: [] };
    S.scenarios.push(sc); saveScen(); S.scenario = sc;
    toast(`シナリオ「${defaultName}」を作成し、そこに追加します`);
    return sc;
  }
  // 地図にない既存建物を現況に追加する（どのシナリオにも入る）
  async function addExtra(ring, rect, H) {
    const it = { id: uid('ex'), name: `地図にない建物${S.extra.length + 1}`, ring, rect: rect || undefined, H, floors: Math.max(1, Math.round(H / 3)), created: new Date().toISOString() };
    S.extra.push(it); saveExtra();
    C.applyHeights(); C.refreshAll(); C.selectBuilding(it.id);
    toast('地図にない既存建物を追加しました（現況のデータに加わります）');
    // その場所の地盤の高さ（国土地理院の標高）を取得して反映する
    const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
    try {
      const r = await (await fetch(`https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${c[0]}&lat=${c[1]}&outtype=JSON`)).json();
      if (Number.isFinite(Number(r.elevation))) { it.base = Number(r.elevation); saveExtra(); C.applyHeights(); C.refreshAll(); }
    } catch { /* 取得できなければ対象地点の地盤を使う */ }
  }
  const addKind = () => $('addKind').value;
  $('addKind').addEventListener('change', () => { $('placeAt').value = addKind() === 'extra' ? 'center' : 'target'; $('demolishNewRow').hidden = addKind() === 'extra'; });
  function addPlan(ring, rect, H) {
    if (addKind() === 'extra') { addExtra(ring, rect, H); return; }
    const sc = ensureScenario('新築計画');
    const a = { id: uid('plan'), name: `計画建物${sc.added.length + 1}`, ring, rect: rect || undefined, H, floors: Math.max(1, Math.round(H / 3)), demolish: $('demolishNew').checked };
    sc.added.push(a); saveScen();
    C.applyHeights(); C.refreshAll(); renderScenList();
    C.selectBuilding(a.id);
    const n = S.byId.get(a.id)?.demolished?.length || 0;
    if (n) toast(`計画地の既存建物${n}棟を、このシナリオでは取り壊した扱いにしました`);
  }
  $('planRect').addEventListener('click', () => {
    if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; }
    const w = Number($('planW').value), d = Number($('planD').value), H = Number($('planH').value), rot = Number($('planRot').value) || 0;
    if (!(w > 0 && w <= 200 && d > 0 && d <= 200)) { toast('間口・奥行は0〜200mで入力してください'); return; }
    if (!(H > 0 && H <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    // 置く場所：対象地点（赤丸）または地図の中心
    let cx = 0, cy = 0;
    if ($('placeAt').value === 'center') { const c = map.getCenter(); [cx, cy] = S.proj.toXY(c.lng, c.lat); }
    const rect = { cx, cy, w, d, rot };
    addPlan(ringLL(rectRing(cx, cy, w, d, rot)), rect, H);
  });
  $('planDraw').addEventListener('click', () => {
    if (!S.target) { toast('先に対象物件（計画地）を指定してください'); return; }
    startDraw('plan');
  });
  function renderPlanList() {
    const ul = $('planList'); ul.replaceChildren();
    for (const a of S.scenario?.added || []) {
      const li = el('li'); const btn = el('button', null, `${a.name}（高さ${a.H}m）`); btn.type = 'button';
      btn.addEventListener('click', () => { C.selectBuilding(a.id); });
      li.append(btn); ul.append(li);
    }
    if (!S.scenario?.added?.length) ul.append(el('li', 'hint', '計画建物はまだありません'));
  }

  // 地図上で外周を描く
  function startDraw(kind, bid) {
    S.drawMode = { kind, bid, pts: [] };
    $('drawBar').hidden = false;
    $('drawMsg').textContent = kind === 'reshape' ? '建物の角を順にクリックして、新しい外周を描いてください' : addKind() === 'extra' ? '地図にない建物の角を順にクリックしてください' : '計画建物の角を順にクリックしてください';
    updateDraft(); C.openSheet(false);
  }
  function endDraw() { S.drawMode = null; $('drawBar').hidden = true; updateDraft(); }
  function updateDraft() {
    const src = map.getSource('draft'); if (!src) return;
    const pts = S.drawMode?.pts || [];
    const feats = pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
    if (pts.length >= 2) feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.length >= 3 ? [...pts, pts[0]] : pts } });
    src.setData({ type: 'FeatureCollection', features: feats });
    $('drawCount').textContent = `${pts.length}点`;
  }
  $('drawUndo').addEventListener('click', () => { S.drawMode?.pts.pop(); updateDraft(); });
  $('drawCancel').addEventListener('click', endDraw);
  $('drawDone').addEventListener('click', () => {
    const dm = S.drawMode; if (!dm) return;
    if (dm.pts.length < 3) { toast('3点以上クリックしてください'); return; }
    const ring = dm.pts.map((p) => p.slice());
    endDraw();
    if (dm.kind === 'plan') addPlan(ring, null, Number($('planH').value) || 9);
    else { const b = S.byId.get(dm.bid); if (b) editBuilding(b, { ring }); }
  });
  function onMapClick(e) {
    if (!S.drawMode) return false;
    S.drawMode.pts.push([e.lngLat.lng, e.lngLat.lat]); updateDraft();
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
    $('shapeTools').hidden = false;
    $('planTools').hidden = !b.userItem;
    $('bldgDelete').hidden = !!b.userItem;
    $('planRemove').textContent = b.kind === 'extra' ? 'この建物を削除' : '計画建物を削除';
    $('planApply').textContent = b.kind === 'extra' ? 'この建物を更新' : '計画建物を更新';
    if (b.userItem) {
      const a = b.userItem;
      $('planName2').value = a.name;
      $('planH2').value = a.H;
      $('planW2').value = a.rect?.w ?? ''; $('planD2').value = a.rect?.d ?? ''; $('planRot2').value = a.rect?.rot ?? '';
      $('planRectEdit').hidden = !a.rect;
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
    // 高度地区の斜線（建物データの種別を初期値にする）
    const sl = b.slope;
    const dk = kodoOf(b);
    $('slopeKind').value = String(sl?.kind ?? ([1, 2, 3].includes(dk) ? dk : 2));
    $('slopeNorth').value = sl ? sl.north : 0.5;
    $('slopeAbs').value = sl?.abs ? String(sl.abs) : '';
    $('slopeClear').hidden = !sl;
    $('slopeNote').textContent = sl ? `反映中：最も高い部分 ${(b.top - b.base).toFixed(1)}m（入力した高さ ${b.H.toFixed(1)}m）` : ([1, 2, 3].includes(dk) ? `この場所は建物データでは第${dk}種高度地区です。` : dk === 4 ? 'この場所は建物データでは斜線のない高度地区（最高限度・最低限度の指定のみ）です。' : '');
    $('editTarget').textContent = b.kind === 'plan' ? `計画建物（シナリオ「${S.scenario?.name}」）` : b.kind === 'extra' ? '地図にない既存建物（現況のデータに追加、全シナリオ共通）' : S.scenario ? `シナリオ「${S.scenario.name}」で変更` : '現況のデータ修正';
    renderWindows(); renderCauses();
  }
  $('planDemolish').addEventListener('change', (e) => {
    const b = S.selected; if (b?.kind !== 'plan') return;
    editBuilding(b, { demolish: e.target.checked });
  });
  $('slopeApply').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    if (!S.scenario && !b.userItem) { toast('既存建物に斜線を反映するのは、シナリオを作成してから行ってください'); return; }
    const north = Number($('slopeNorth').value);
    if (!(north >= 0 && north <= 50)) { toast('北側の境界線までの距離は0〜50mで入力してください'); return; }
    const abs = Number($('slopeAbs').value) || null;
    editBuilding(b, { slope: { kind: Number($('slopeKind').value), north, abs } });
    const nb = S.byId.get(b.id);
    if (nb) toast(`斜線を反映しました（最も高い部分 ${(nb.top - nb.base).toFixed(1)}m）`);
  });
  $('slopeClear').addEventListener('click', () => {
    const b = S.selected; if (!b) return;
    editBuilding(b, { slope: null });
  });
  $('planApply').addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem) return;
    const a = b.userItem;
    const H = Number($('planH2').value);
    if (!(H > 0 && H <= 300)) { toast('高さは0〜300mで入力してください'); return; }
    a.name = ($('planName2').value || '').trim().slice(0, 30) || a.name; a.H = H; a.floors = Math.max(1, Math.round(H / 3));
    if (a.rect) {
      const w = Number($('planW2').value), d = Number($('planD2').value), rot = Number($('planRot2').value) || 0;
      if (w > 0 && d > 0) { a.rect.w = w; a.rect.d = d; a.rect.rot = rot; a.ring = ringLL(rectRing(a.rect.cx, a.rect.cy, w, d, rot)); }
    }
    persist(b); C.applyHeights(); C.refreshAll(); renderPlanList(); toast('建物を更新しました');
  });
  $('planRemove').addEventListener('click', () => {
    const b = S.selected; if (!b?.userItem) return;
    if (b.kind === 'extra') { S.extra = S.extra.filter((a) => a.id !== b.id); saveExtra(); }
    else if (S.scenario) { S.scenario.added = S.scenario.added.filter((a) => a.id !== b.id); saveScen(); }
    delete S.windows[b.id]; saveWin();
    C.selectBuilding(null); C.applyHeights(); C.refreshAll(); renderScenList(); toast('建物を削除しました');
  });

  // ---------- 窓の日照時間 ----------
  const winHost = () => S.selected || S.targetBldg;
  function windowGeom(b, w) {
    const pw = placeWindow(b.xy, w.az, (w.pos ?? 50) / 100, Number.isInteger(w.edge) ? w.edge : null);
    if (!pw) return null;
    return { ...pw, z: b.base + w.h };
  }
  function fillWallSelect() {
    const b = winHost(); const sel = $('winWall'); sel.replaceChildren();
    const o0 = el('option', null, '向きに最も近い壁（自動）'); o0.value = ''; sel.append(o0);
    if (!b) return;
    const az = Number($('winAz').value);
    for (const w of wallList(b.xy).filter((w) => azDiff(w.az, az) <= 45).sort((p, q) => q.len - p.len)) {
      const o = el('option', null, `${dirName(w.az)}向きの壁（${w.az.toFixed(0)}°・長さ${w.len.toFixed(1)}m）`); o.value = String(w.i); sel.append(o);
    }
  }
  $('winAz').addEventListener('change', fillWallSelect);
  $('winAdd').addEventListener('click', () => {
    const b = winHost();
    if (!b) { toast('窓を付ける建物（対象建物か計画建物）をクリックして選んでください'); return; }
    const h = Number($('winH').value), az = Number($('winAz').value), pos = Number($('winPos').value);
    if (!(h >= 0 && h <= 300)) { toast('窓の高さは0〜300mで入力してください'); return; }
    const list = S.windows[b.id] || (S.windows[b.id] = []);
    const edge = $('winWall').value === '' ? null : Number($('winWall').value);
    list.push({ id: uid('w'), name: ($('winName').value || '').trim().slice(0, 20) || `${dirName(az)}の窓${list.length + 1}`, h, az, pos: Math.max(0, Math.min(100, pos || 50)), edge });
    $('winName').value = ''; saveWin(); renderWindows(); C.scheduleDraw();
  });
  document.querySelectorAll('[data-winh]').forEach((b) => b.addEventListener('click', () => { $('winH').value = b.dataset.winh; }));

  function renderWindows() {
    const b = winHost(); const box = $('winList'); box.replaceChildren();
    $('winHost').textContent = b ? (b.userItem ? b.userItem.name : b === S.targetBldg ? '対象建物' : C.describe(b)) : '建物が選ばれていません（対象建物か計画建物をクリック）';
    fillWallSelect();
    for (const m of winMarkers.splice(0)) m.remove();
    if (!b || !S.times || S.times.sunrise == null) return;
    const list = S.windows[b.id] || [];
    if (!list.length) box.append(el('p', 'hint', 'まだ窓がありません。向きと高さを選んで「窓を追加」を押してください。'));
    const { lat, lng } = S.target;
    for (const w of list) {
      const g = windowGeom(b, w); if (!g) continue;
      const tl = dayTimeline(S.times.sunrise, S.times.sunset, 5, (m) => sunPosition(jstDate(S.ymd, m), lat, lng), (sun) => windowSunlit(g, sun, S.buildings));
      const sunMin = tl.filter((x) => x.sun).reduce((s, x) => s + x.to - x.from, 0);
      const card = el('div', 'win-card');
      const head = el('div', 'win-head');
      head.append(el('b', null, w.name), el('span', null, `壁の向き ${dirName(g.normalAz)}（${g.normalAz.toFixed(0)}°）・高さ${w.h}m`));
      const del = el('button', 'mini', '削除'); del.type = 'button';
      del.addEventListener('click', () => { S.windows[b.id] = list.filter((x) => x !== w); saveWin(); renderWindows(); });
      head.append(del);
      const bar = el('div', 'timeline-bar');
      const span = S.times.sunset - S.times.sunrise;
      for (const seg of tl) { const s = el('span', seg.sun ? 'sun' : 'shade'); s.style.width = `${((seg.to - seg.from) / span) * 100}%`; bar.append(s); }
      const segs = tl.filter((x) => x.sun).map((x) => `${fmtTime(x.from)}〜${fmtTime(x.to)}`).join('、');
      card.append(head, bar, el('div', 'win-sum', sunMin ? `窓に日が当たる時間 ${hm(sunMin)}（${segs}）` : '終日、窓に直射日光は当たりません'));
      card.append(causeList((m) => { const sun = sunPosition(jstDate(S.ymd, m), lat, lng); if (azDiff(sun.azimuth, g.normalAz) >= 90) return 'back'; return sunBlocker(g.x, g.y, g.z, sun, S.buildings, null); }));
      card.dataset.wid = w.id;
      box.append(card);
      // 地図上の窓の印（壁の向きの矢印）
      const mk = el('div', 'win-marker'); mk.title = w.name; mk.dataset.wid = w.id;
      winMarkers.push(new maplibregl.Marker({ element: mk, rotation: g.normalAz, rotationAlignment: 'map' }).setLngLat(S.proj.toLL(g.x, g.y)).addTo(map));
    }
  }
  // すべての窓の「いま日が当たっているか」を3D表示と地図の印に反映する
  function allWindowsNow(sun) {
    const list = [];
    for (const [bid, ws] of Object.entries(S.windows)) {
      const b = S.byId.get(bid); if (!b || b.deleted) continue;
      for (const w of ws) {
        const g = windowGeom(b, w); if (!g) continue;
        list.push({ id: w.id, x: g.x, y: g.y, z: g.z, normalAz: g.normalAz, lit: windowSunlit(g, sun, S.buildings) });
      }
    }
    for (const it of list) document.querySelector(`.win-marker[data-wid="${it.id}"]`)?.classList.toggle('lit', it.lit);
    C.V?.setWindows(list);
  }
  function windowsNow(sun) {
    allWindowsNow(sun);
    const b = winHost(); if (!b) return;
    for (const w of S.windows[b.id] || []) {
      const card = $('winList').querySelector(`[data-wid="${w.id}"]`); if (!card) continue;
      const g = windowGeom(b, w); if (!g) continue;
      let t = '';
      if (sun.altitude <= 0) t = 'いま：太陽が出ていません';
      else if (azDiff(sun.azimuth, g.normalAz) >= 90) t = 'いま：太陽が壁の裏側です';
      else t = windowSunlit(g, sun, S.buildings) ? 'いま：日が当たっています' : 'いま：建物の影になっています';
      let now = card.querySelector('.win-now'); if (!now) { now = el('div', 'win-now'); card.append(now); }
      now.textContent = t;
    }
  }

  // ---------- 面ごと・階ごとの日照時間（立面の色分け図） ----------
  const ELEV_CLASSES = [
    { max: 0, color: '#9aa0a6', ink: '#fff' }, { max: 60, color: '#fde9b8', ink: '#5a4300' }, { max: 120, color: '#fbd27a', ink: '#5a4300' },
    { max: 180, color: '#f6b443', ink: '#4a2f00' }, { max: 240, color: '#ee9420', ink: '#fff' }, { max: Infinity, color: '#d9730d', ink: '#fff' },
  ];
  S.elevOn = false;
  $('elevRun').addEventListener('click', () => { S.elevOn = true; renderElevation(); });
  $('elevClose').addEventListener('click', () => { S.elevOn = false; $('elevBox').replaceChildren(); $('elevClose').hidden = true; });
  /** 斜線で削った建物の、南北位置 y での屋根の高さ（標高） */
  function topAt(b, y) {
    if (!b.parts) return b.top;
    let best = null, bd = Infinity;
    for (const p of b.parts) {
      const d = y < p.bbox[1] ? p.bbox[1] - y : y > p.bbox[3] ? y - p.bbox[3] : 0;
      if (d < bd - 1e-6 || (Math.abs(d - bd) < 1e-6 && p.top < best.top)) { bd = d; best = p; }
    }
    return best.top;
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
    const floors = Math.max(1, Math.min(20, Math.round(b.H / 3)));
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
        const h = f * 3 + 1.5;
        if (h >= b.top - b.base) return null;
        let tot = 0, n = 0;
        for (const pos of poss) {
          const g = placeWindow(b.xy, w.az, pos, w.i); if (!g) continue;
          if (h >= topAt(b, g.y) - b.base) continue; // 斜線で削った部分には階がない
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
    box.append(el('div', 'elev-title', `${name}：面ごと・階ごとの直射日光の時間（${S.ymd.slice(5).replace('-', '月')}日、各階の窓の高さ＝床から1.5m）`));
    const wrap = el('div', 'scroll'); wrap.append(tbl); box.append(wrap);
    const lg = el('div', 'legend elev-legend');
    [['0分', 0], ['1時間未満', 1], ['1〜2時間', 2], ['2〜3時間', 3], ['3〜4時間', 4], ['4時間以上', 5]].forEach(([t, i]) => { const sp = el('span'); const ic = el('i'); ic.style.background = ELEV_CLASSES[i].color; sp.append(ic, document.createTextNode(t)); lg.append(sp); });
    box.append(lg);
    box.append(el('p', 'hint', `階の高さは1階あたり3mとして、各面の壁際（長い面は3か所の平均）で、太陽が面の正面側にあり周辺建物にも建物自身にも遮られない時間を10分刻みで計算しています（計算${Math.round(performance.now() - t0)}ミリ秒）。庇・バルコニーは含みません。`));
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
      btn.addEventListener('click', () => C.selectBuilding(b.id));
      box.append(btn);
    }
    if (list.length > 5) box.append(el('div', 'hint', `ほか${list.length - 5}棟`));
    if (back) box.append(el('div', 'hint', `太陽が壁の裏側にある時間　${hm(back)}`));
    return box;
  }
  function renderCauses() {
    const host = $('shadeCause'); host.replaceChildren();
    if (!S.target) return;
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
  $('cumRun').addEventListener('click', () => runCumulative());
  $('cumClear').addEventListener('click', () => { S.cum = null; $('cumLegend').hidden = true; $('cumInfo').textContent = ''; C.scheduleDraw(); paintExtra(); });
  function runCumulative() {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    const [fh, fm] = $('cumFrom').value.split(':').map(Number), [th, tm] = $('cumTo').value.split(':').map(Number);
    const from = fh * 60 + (fm || 0), to = th * 60 + (tm || 0);
    const res = Number($('cumRes').value), step = Number($('cumStep').value), R = Number($('cumRange').value);
    const h = Number($('cumH').value);
    if (!(to > from)) { toast('終了時刻は開始時刻より後にしてください'); return; }
    if (!(h >= 0 && h <= 100)) { toast('測定面の高さは0〜100mで入力してください'); return; }
    const N = Math.round((2 * R) / res);
    const t0 = performance.now();
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const x = cv.getContext('2d', { willReadFrequently: true });
    const counts = new Uint16Array(N * N);
    const zz = (S.groundZ ?? 0) + h, ex = C.excludeId();
    let steps = 0;
    for (let m = from; m < to; m += step) {
      const sun = sunPosition(jstDate(S.ymd, m + step / 2), S.target.lat, S.target.lng);
      steps++;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, N, N);
      if (sun.altitude <= 0) { for (let i = 0; i < counts.length; i++) counts[i]++; continue; }
      x.setTransform(N / (2 * R), 0, 0, -N / (2 * R), N / 2, N / 2);
      x.beginPath();
      for (const b of S.buildings) {
        if (b.deleted || b.id === ex) continue;
        const sh = buildingShadow(b, zz, sun); if (!sh) continue;
        if (sh.bbox[2] < -R || sh.bbox[0] > R || sh.bbox[3] < -R || sh.bbox[1] > R) continue;
        for (const q of sh.polys) {
          x.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) x.lineTo(q[i][0], q[i][1]); x.closePath();
        }
      }
      x.fillStyle = '#000'; x.fill('nonzero');
      const d = x.getImageData(0, 0, N, N).data;
      for (let i = 0; i < counts.length; i++) if (d[i * 4 + 3] > 127) counts[i]++;
    }
    // 建物の部分（屋上など）は色を付けない
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, N, N);
    x.setTransform(N / (2 * R), 0, 0, -N / (2 * R), N / 2, N / 2);
    x.beginPath();
    for (const b of S.buildings) { if (b.deleted) continue; x.moveTo(b.xy[0][0], b.xy[0][1]); for (let i = 1; i < b.xy.length; i++) x.lineTo(b.xy[i][0], b.xy[i][1]); x.closePath(); }
    x.fillStyle = '#000'; x.fill('nonzero');
    const fp = x.getImageData(0, 0, N, N).data;
    const img = x.createImageData(N, N);
    for (let i = 0; i < counts.length; i++) {
      if (fp[i * 4 + 3] > 127) continue;
      const minutes = counts[i] * step;
      const cls = CUM_CLASSES.find((c) => minutes <= c.max) || CUM_CLASSES.at(-1);
      if (!cls.color) continue;
      img.data[i * 4] = cls.color[0]; img.data[i * 4 + 1] = cls.color[1]; img.data[i * 4 + 2] = cls.color[2]; img.data[i * 4 + 3] = 255;
    }
    x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(img, 0, 0);
    // 対象地点の値はマス目ではなく点として正確に計算する（マス目は細い日なたの帯を取りこぼすことがあるため）
    let center = 0;
    for (let m = from; m < to; m += step) {
      const sun = sunPosition(jstDate(S.ymd, m + step / 2), S.target.lat, S.target.lng);
      if (!isSunlit(0, 0, zz, sun, S.buildings, ex)) center += Math.min(step, to - m);
    }
    S.cum = { canvas: cv, R, res, from, to, h, step, center };
    $('cumLegend').hidden = false;
    $('cumInfo').textContent = `${fmtTime(from)}〜${fmtTime(to)}、測定面 ${h}m、${res}m間隔・${step}分刻みで計算（${Math.round(performance.now() - t0)}ミリ秒）。対象地点の日影時間 ${hm(center)}（地点としての計算）。色はマス目ごとの値で、${res}m より細い日なたや日影は表れないことがあります`;
    C.scheduleDraw(); paintExtra();
  }
  const legend = $('cumLegend');
  legend.replaceChildren(...CUM_CLASSES.map((c) => { const s = el('span'); const i = el('i'); i.style.background = c.color ? `rgb(${c.color.join(',')})` : '#fff'; if (!c.color) i.style.border = '1px solid #ccc'; s.append(i, document.createTextNode(c.label)); return s; }));

  // 地図に重ねる追加描画（累積日影図・比較で新たに日影になる範囲）
  function paintExtra(T) {
    const cw = map.getCanvas().clientWidth, ch = map.getCanvas().clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cumCanvas.width !== Math.round(cw * dpr) || cumCanvas.height !== Math.round(ch * dpr)) { cumCanvas.width = Math.round(cw * dpr); cumCanvas.height = Math.round(ch * dpr); cumCanvas.style.width = `${cw}px`; cumCanvas.style.height = `${ch}px`; }
    cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, cumCanvas.width, cumCanvas.height);
    if (!S.target || S.view3d) return;
    const tr = T || C.screenTransform();
    if (!tr) return;
    cctx.setTransform(tr.a * dpr, tr.b * dpr, tr.c * dpr, tr.d * dpr, tr.e * dpr, tr.f * dpr);
    if (S.cum) {
      cumCanvas.style.opacity = '0.72';
      cctx.imageSmoothingEnabled = false;
      // 画像は上が北（y が大きい側）なので、上下を反転した変換で描く
      cctx.setTransform(tr.a * dpr, tr.b * dpr, -tr.c * dpr, -tr.d * dpr, tr.e * dpr, tr.f * dpr);
      cctx.drawImage(S.cum.canvas, -S.cum.R, -S.cum.R, 2 * S.cum.R, 2 * S.cum.R);
      return;
    }
    if (S.compare && S.baseBuildings && C.lastSun && C.lastSun.altitude > 0) {
      // 新たに日影になる範囲＝シナリオの影 − 現況の影
      cumCanvas.style.opacity = '0.55';
      const sun = C.lastSun, zz = C.z0(), ex = C.excludeId();
      const pathOf = (list) => {
        cctx.beginPath();
        for (const b of list) {
          if (b.deleted || b.id === ex || Math.hypot(b.cx, b.cy) > 350) continue;
          const sh = buildingShadow(b, zz, sun); if (!sh) continue;
          for (const q of sh.polys) {
            cctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) cctx.lineTo(q[i][0], q[i][1]); cctx.closePath();
          }
        }
      };
      cctx.fillStyle = '#d9480f'; pathOf(S.buildings); cctx.fill('nonzero');
      cctx.globalCompositeOperation = 'destination-out'; pathOf(S.baseBuildings); cctx.fill('nonzero');
      cctx.beginPath(); for (const b of S.buildings) { if (b.deleted) continue; cctx.moveTo(b.xy[0][0], b.xy[0][1]); for (let i = 1; i < b.xy.length; i++) cctx.lineTo(b.xy[i][0], b.xy[i][1]); cctx.closePath(); } cctx.fill('nonzero');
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
          cctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) cctx.lineTo(q[i][0], q[i][1]); cctx.closePath();
        }
        cctx.fill('nonzero');
        cctx.globalCompositeOperation = 'destination-out';
        cctx.beginPath(); for (const b of S.buildings) { if (b.deleted || Math.hypot(b.cx - sb.cx, b.cy - sb.cy) > 300) continue; cctx.moveTo(b.xy[0][0], b.xy[0][1]); for (let i = 1; i < b.xy.length; i++) cctx.lineTo(b.xy[i][0], b.xy[i][1]); cctx.closePath(); } cctx.fill('nonzero');
        cctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  // ---------- 画像保存 ----------
  async function waitRender() {
    await new Promise((r) => { map.once('render', r); map.triggerRepaint(); });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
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
  function snapshotPanel(scale) {
    const mc = map.getCanvas(); const cw = mc.clientWidth, ch = mc.clientHeight;
    const cv = document.createElement('canvas'); cv.width = Math.round(cw * scale); cv.height = Math.round(ch * scale);
    const x = cv.getContext('2d');
    x.drawImage(mc, 0, 0, cv.width, cv.height);
    x.globalAlpha = 0.42; x.drawImage(C.overlay, 0, 0, cv.width, cv.height);
    x.globalAlpha = Number(cumCanvas.style.opacity || 0.72); x.drawImage(cumCanvas, 0, 0, cv.width, cv.height);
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
    const mPer100 = S.proj.toXY(c1.lng, c1.lat)[0] - S.proj.toXY(c0.lng, c0.lat)[0];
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
    if (S.cum) notes.push('累積日影図は住宅購入検討用の参考で、建築基準法の日影図ではありません。');
    const srcLine = `出典：国土交通省 Project PLATEAU 3D都市モデル（加工して作成）・国土地理院 地理院タイル　建物データ：${dataYears()}`;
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
        S.scenario ? `シナリオ：${S.scenario.name}` : '', S.cum ? `累積日影図：${fmtTime(S.cum.from)}〜${fmtTime(S.cum.to)}・測定面${S.cum.h}m・${S.cum.res}m間隔` : ''].filter(Boolean).join('\n');
      download(composeImage([snapshotPanel(scale)], null, { scale, info }), fileName(fmtTime(S.minutes).replace(':', '')));
    } catch (e) { toast('画像を保存できませんでした（地図の画像が使えない状態です）'); console.error(e); }
  });
  $('saveCompare').addEventListener('click', async () => {
    if (!S.target) { toast('先に対象物件を指定してください'); return; }
    const keep = { ymd: S.ymd, minutes: S.minutes, cum: S.cum };
    try {
      S.cum = null;
      if ($('cmpWinter').checked) { S.ymd = seasonalPoints(Number(S.ymd.slice(0, 4))).winter.ymd; C.refreshAll(); }
      const scale = Math.min(1.5, window.devicePixelRatio || 1);
      const panels = [], labels = [];
      for (const m of [540, 720, 900]) {
        S.minutes = m; C.draw(); paintExtra(); await waitRender();
        const sun = sunPosition(jstDate(S.ymd, m), S.target.lat, S.target.lng);
        panels.push(snapshotPanel(scale)); labels.push(`${fmtTime(m)}　${sunText(sun)}`);
      }
      const [, mo, d] = S.ymd.split('-').map(Number);
      const info = [S.target.address ? `所在地：${S.target.address}` : '', `${S.ymd.slice(0, 4)}年${mo}月${d}日（日本標準時）　測定面の高さ ${S.hm}m　9時・12時・15時の比較`, S.scenario ? `シナリオ：${S.scenario.name}` : ''].filter(Boolean).join('\n');
      download(composeImage(panels, labels, { scale, info }), fileName('9時12時15時'));
    } catch (e) { toast('画像を保存できませんでした'); console.error(e); }
    S.ymd = keep.ymd; S.minutes = keep.minutes; S.cum = keep.cum; C.refreshAll();
  });

  return {
    compose, onMapClick, renderBuildingExtra, editBuilding, resetBuilding, paintExtra,
    onRefresh() { renderWindows(); renderCompare(); renderScenList(); renderCauses(); renderElevation(); },
    onDraw(sun) { windowsNow(sun); },
  };
}

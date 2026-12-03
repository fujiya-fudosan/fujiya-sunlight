// PLATEAU CityGML（建築物 bldg）を日影計算用の軽量レコードに変換する解析関数。
// Node.js とブラウザの両方で同じコードが動くよう、外部ライブラリを使わない。
// 座標系: EPSG:6697（JGD2011 緯度・経度 + 標高）。高さは海抜の標高（m）。

const one = (s, re) => {
  const m = s.match(re);
  return m ? m[1] : null;
};

// posList "緯度 経度 標高 ..." → [[経度, 緯度, 標高], ...]（閉じ点は除く）
const parsePosList = (str) => {
  const v = str.trim().split(/\s+/).map(Number);
  const p = [];
  for (let i = 0; i + 2 < v.length; i += 3) {
    p.push([Math.round(v[i + 1] * 1e7) / 1e7, Math.round(v[i] * 1e7) / 1e7, v[i + 2]]);
  }
  if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p.pop();
  return p;
};

// lod1Solid 1つ → { rings: [外周, 穴...], base, top }
const parseSolid = (solid) => {
  const polys = [...solid.matchAll(/<gml:Polygon[^>]*>([\s\S]*?)<\/gml:Polygon>/g)].map((m) => {
    const ex = one(m[1], /<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)</);
    const ins = [...m[1].matchAll(/<gml:interior>[\s\S]*?<gml:posList[^>]*>([^<]+)</g)].map((x) => parsePosList(x[1]));
    return ex ? [parsePosList(ex), ...ins] : null;
  }).filter(Boolean);
  if (!polys.length) return null;
  let zmin = Infinity, zmax = -Infinity;
  for (const p of polys) for (const q of p[0]) { if (q[2] < zmin) zmin = q[2]; if (q[2] > zmax) zmax = q[2]; }
  const bottom = polys.find((p) => p[0].every((q) => Math.abs(q[2] - zmin) < 1e-3)) || polys[0];
  return {
    rings: bottom.map((r) => r.map((q) => [q[0], q[1]])),
    base: Math.round(zmin * 100) / 100,
    top: Math.round(zmax * 100) / 100,
  };
};

const num = (v) => (v == null || v === '' ? null : Number(v));

// 平面の面積（m²）。[経度,緯度] の点列を、その場所の緯度で平面に直して計算する
const planArea = (ring) => {
  if (ring.length < 3) return 0;
  const lat0 = ring[0][1] * Math.PI / 180;
  const kx = 111320 * Math.cos(lat0), ky = 110574;
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    a += (x1 * kx) * (y2 * ky) - (x2 * kx) * (y1 * ky);
  }
  return Math.abs(a) / 2;
};

// LOD2を使う条件：実測高さ（最も高い部分）がLOD1の高さより10m以上、かつ1.3倍以上高い建物
export const LOD2_MIN_DIFF = 10, LOD2_MIN_RATIO = 1.3;
export const needsLod2 = (h, lod1H) => h != null && h - lod1H >= LOD2_MIN_DIFF && h >= LOD2_MIN_RATIO * lod1H;

/**
 * LOD2の屋根面（bldg:RoofSurface）→ 高さの違う部分 [{ g: [経度,緯度]の外周, t: 上端の標高 }]
 * 屋根面1枚ごとに平面の形を取り、高さはその面の最も高い点にする（斜めの屋根は高めに＝影は大きめに出る）。
 * 平面で0.5m²未満の面（ほぼ垂直な面や細かい飾り）は除く。取り出せなければ null
 */
export function parseRoofParts(s) {
  const parts = [];
  for (const rs of s.matchAll(/<bldg:RoofSurface[\s>][\s\S]*?<\/bldg:RoofSurface>/g)) {
    for (const m of rs[0].matchAll(/<gml:Polygon[^>]*>([\s\S]*?)<\/gml:Polygon>/g)) {
      const ex = one(m[1], /<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)</);
      if (!ex) continue;
      const pts = parsePosList(ex);
      const ring = pts.map((q) => [q[0], q[1]]);
      if (planArea(ring) < 0.5) continue;
      parts.push({ g: ring, t: Math.round(Math.max(...pts.map((q) => q[2])) * 100) / 100 });
    }
  }
  return parts.length ? parts : null;
}

/**
 * CityGML テキスト → 建物レコード配列
 * i: 建物ID / g: 外周（[外周, 穴...]、[経度,緯度]） / b: 地盤の標高 / t: 上端の標高（LOD1）
 * h: 実測高さ（未取得は null） / s: 地上階数（未取得は null） / u: 用途コード
 * y: 調査年 / c: 作成日 / ht: LOD1高さの取得方法コード / l2: LOD2 の有無（1/0）
 * p: LOD2の屋根面から取り出した高さの違う部分 [{ g, t }]（実測高さとLOD1が大きく違う建物だけ。ない建物は項目なし）
 * k: 高度地区（都市計画決定情報 key 105 のコード。1:第一種 2:第二種 3:第三種 4:最高限度・最低限度のみ 9:不明、なしは null）
 */
export function parseCityGml(text) {
  const out = [];
  const members = text.split('<core:cityObjectMember>').slice(1);
  for (const m0 of members) {
    const s = m0.split('</core:cityObjectMember>')[0];
    if (!s.includes('<bldg:Building ')) continue;
    const solids = [...s.matchAll(/<bldg:lod1Solid>([\s\S]*?)<\/bldg:lod1Solid>/g)].map((x) => parseSolid(x[1])).filter(Boolean);
    if (!solids.length) continue;
    const id = one(s, /<uro:buildingID>([^<]+)</) || one(s, /<bldg:Building gml:id="([^"]+)"/);
    let h = num(one(s, /<bldg:measuredHeight[^>]*>([^<]+)</));
    if (h != null && (h <= 0 || h === -9999)) h = null;
    let st = num(one(s, /<bldg:storeysAboveGround>([^<]+)</));
    if (st != null && (st <= 0 || st === 9999)) st = null;
    const common = {
      h, s: st,
      u: one(s, /<bldg:usage[^>]*>([^<]+)</),
      y: one(s, /<uro:surveyYear>([^<]+)</),
      c: one(s, /<core:creationDate>([^<]+)</),
      ht: one(s, /<uro:lod1HeightType[^>]*>([^<]+)</),
      l2: s.includes('<bldg:lod2Solid>') ? 1 : 0,
      k: num(one(s, /<uro:key[^>]*>105<\/uro:key>\s*<uro:codeValue[^>]*>([^<]+)</)),
    };
    // 1つの箱（LOD1）で、実測高さと大きく違う建物は、LOD2の屋根面から部分ごとの高さを取り出す
    let p = null;
    if (solids.length === 1 && common.l2 && needsLod2(h, solids[0].top - solids[0].base)) {
      p = parseRoofParts(s);
      if (p && Math.max(...p.map((x) => x.t)) <= solids[0].top + 0.5) p = null; // LOD1より高い部分がなければ使わない
    }
    solids.forEach((sd, k) => {
      const rec = { i: solids.length > 1 ? `${id}#${k + 1}` : id, g: sd.rings, b: sd.base, t: sd.top, ...common };
      if (p) rec.p = p;
      out.push(rec);
    });
  }
  return out;
}

// 2分の1地域メッシュ（約500m四方、9桁）のコード。1:南西 2:南東 3:北西 4:北東
export function halfMeshCode(lng, lat) {
  const y = lat * 1.5, x = lng - 100;
  const p = Math.floor(y), u = Math.floor(x);
  const y2 = (y - p) * 8, x2 = (x - u) * 8;
  const q = Math.floor(y2), v = Math.floor(x2);
  const y3 = (y2 - q) * 10, x3 = (x2 - v) * 10;
  const r = Math.floor(y3), w = Math.floor(x3);
  const hy = y3 - r >= 0.5 ? 1 : 0, hx = x3 - w >= 0.5 ? 1 : 0;
  return `${p}${u}${q}${v}${r}${w}${1 + hx + 2 * hy}`;
}

export function centroid(ring) {
  let x = 0, y = 0;
  for (const p of ring) { x += p[0]; y += p[1]; }
  return [x / ring.length, y / ring.length];
}

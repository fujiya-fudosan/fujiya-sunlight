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

/**
 * CityGML テキスト → 建物レコード配列
 * i: 建物ID / g: 外周（[外周, 穴...]、[経度,緯度]） / b: 地盤の標高 / t: 上端の標高（LOD1）
 * h: 実測高さ（未取得は null） / s: 地上階数（未取得は null） / u: 用途コード
 * y: 調査年 / c: 作成日 / ht: LOD1高さの取得方法コード / l2: LOD2 の有無（1/0）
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
    solids.forEach((sd, k) => {
      out.push({ i: solids.length > 1 ? `${id}#${k + 1}` : id, g: sd.rings, b: sd.base, t: sd.top, ...common });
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

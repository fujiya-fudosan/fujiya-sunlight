# 屋根の試作：指定地点のまわりだけ、東京都の点群（CC BY）と PLATEAU の LOD2 を取り出す
import json, math, os, sys, zipfile, urllib.request, time, gzip, re
import numpy as np, shapely
from pyproj import Transformer
from shapely.geometry import shape, Point, Polygon
from shapely.ops import transform
import mapbox_vector_tile as mvt
import xml.etree.ElementTree as ET
LA, LO, R = 35.758034, 139.710403, 200; OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
T = Transformer.from_crs(4326, 6677, always_xy=True).transform; cx, cy = T(LO, LA); area = Point(cx, cy).buffer(R)
def get(u):
    for k in range(5):
        try: return urllib.request.urlopen(u, timeout=180).read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None
        except Exception: pass
        time.sleep(3)
    raise RuntimeError(u)
# --- LOD2
cat = json.loads(get('https://api.plateauview.mlit.go.jp/datacatalog/citygml/13119'))['cities'][0]; out = []
NS = {'bldg': 'http://www.opengis.net/citygml/building/2.0', 'gml': 'http://www.opengis.net/gml', 'gen': 'http://www.opengis.net/citygml/generics/2.0'}
q = lambda a, b: '{%s}%s' % (NS[a], b)
def ring(e): v = list(map(float, e.text.split())); return [[v[i + 1], v[i], v[i + 2]] for i in range(0, len(v), 3)]
for f in cat['files']['bldg']:
    if f['code'] not in ('53395506', '53395507', '53395516', '53395517'): continue
    p = f"/tmp/{f['code']}.gml"; urllib.request.urlretrieve(f['url'], p); n = 0
    for ev, el in ET.iterparse(p, events=('end',)):
        if el.tag != q('bldg', 'Building'): continue
        fp = el.find('.//' + q('bldg', 'lod0RoofEdge') + '//' + q('gml', 'posList')) 
        if fp is None: fp = el.find('.//' + q('bldg', 'lod0FootPrint') + '//' + q('gml', 'posList'))
        if fp is None: fp = el.find('.//' + q('gml', 'posList'))
        g = ring(fp); x, y = T(g[0][0], g[0][1])
        if math.hypot(x - cx, y - cy) < R + 40:
            o = {'id': el.get(q('gml', 'id')), 'g': g, 'h': (el.findtext(q('bldg', 'measuredHeight')) or None), 's': el.findtext(q('bldg', 'storeysAboveGround')), 'roof': [], 'wall': [], 'bid': None}
            s = ET.tostring(el, encoding='unicode'); m = re.search(r'>(13\d{3}-bldg-\d+)<', s); o['bid'] = m and m.group(1)
            m = re.search(r'lodType[^>]*>([^<]+)<', s); o['lt'] = m and m.group(1)
            for k, t in (('roof', 'RoofSurface'), ('wall', 'WallSurface')):
                for r in el.iter(q('bldg', t)):
                    for P in r.iter(q('gml', 'Polygon')): o[k].append([ring(z) for z in P.iter(q('gml', 'posList'))])
            z = [c[2] for e in el.iter(q('bldg', 'lod1Solid')) for z_ in e.iter(q('gml', 'posList')) for c in ring(z_)]; o['l1'] = [min(z), max(z)] if z else None
            out.append(o); n += 1
        el.clear()
    print(f['code'], n, flush=True)
json.dump(out, open(f'{OUT}/lod2.json', 'w'), ensure_ascii=False, separators=(',', ':')); print('建物', len(out), 'LOD2あり', sum(1 for o in out if o['roof']))
# --- 点群
z = 14; n = 2**z; tx = int((LO + 180) / 360 * n); ty = int((1 - math.asinh(math.tan(math.radians(LA))) / math.pi) / 2 * n); sh = {}
for x in (tx - 1, tx, tx + 1):
    for y in (ty - 1, ty, ty + 1):
        b = get(f'https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/Vectortile/23ku/lp/{z}/{x}/{y}.pbf')
        if not b: continue
        try: b = gzip.decompress(b)
        except Exception: pass
        for ly in mvt.decode(b, default_options={'y_coord_down': True}).values():
            e = ly['extent']
            def ll(u, v, w=None): u = np.asarray(u); v = np.asarray(v); return T((x + u / e) / n * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + v / e) / n)))))
            for f in ly['features']:
                if 'Polygon' in f['geometry']['type'] and f['properties'].get('MESH_NO'):
                    if transform(ll, shape(f['geometry'])).buffer(0).intersects(area): sh[f['properties']['MESH_NO']] = 1
print('図郭', sorted(sh)); acc = []
for k in sorted(sh):
    p = f'/tmp/{k}.zip'; urllib.request.urlretrieve(f'https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/lp/{k}.zip', p)
    with zipfile.ZipFile(p) as Z: las = Z.extract([a for a in Z.namelist() if a.lower().endswith('.las')][0], '/tmp')
    h = open(las, 'rb').read(400); off = int.from_bytes(h[96:100], 'little'); fmt = h[104] & 63; rl = int.from_bytes(h[105:107], 'little'); c = int.from_bytes(h[107:111], 'little'); s = np.frombuffer(h[131:179], '<f8')
    m = np.memmap(las, np.uint8, 'r', off, (c, rl)); print(k, c, 'fmt', fmt, flush=True)
    for a in range(0, c, 4000000):
        b = np.asarray(m[a:a + 4000000]); v = b[:, :12].copy().view('<i4').reshape(-1, 3) * s[:3] + s[3:]; i = np.hypot(v[:, 0] - cx, v[:, 1] - cy) < R; b = b[i]
        rgb = (b[:, 28:34].copy().view('<u2').reshape(-1, 3) if fmt == 3 else b[:, 20:26].copy().view('<u2').reshape(-1, 3)) if fmt in (2, 3) else np.zeros((len(b), 3), np.uint16)
        acc.append((v[i], b[:, 15] & 31, b[:, 14], b[:, 12:14].copy().view('<u2').ravel(), rgb))
    os.remove(p); os.remove(las)
v, cl, rt, it, rgb = (np.concatenate(a) for a in zip(*acc)); print('点', len(v), '色の最大', rgb.max())
np.savez_compressed(f'{OUT}/pts.npz', o=np.array([cx, cy]), xyz=np.round((v - [cx, cy, 0]) * 100).astype(np.int16), c=cl, r=rt, i=it, rgb=(rgb >> (8 if rgb.max() > 255 else 0)).astype(np.uint8)); json.dump(sorted(sh), open(f'{OUT}/sheets.json', 'w'))

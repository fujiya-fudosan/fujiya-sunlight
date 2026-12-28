# 首都高の高架：国土地理院の道路中心線の近くだけ、東京都の点群（CC BY）を抜き出して 25cm の升目に間引く
import json, math, os, sys, zipfile, urllib.request, time, gzip
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from pyproj import Transformer
from shapely.geometry import LineString, shape, box
from shapely.ops import unary_union, transform
import mapbox_vector_tile as mvt
BB = (139.615, 35.728, 139.735, 35.822)
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
tx = lambda l, z: int((l + 180) / 360 * 2**z)
ty = lambda a, z: int((1 - math.asinh(math.tan(math.radians(a))) / math.pi) / 2 * 2**z)
def get(u, tries=5):
    for k in range(tries):
        try: return urllib.request.urlopen(u, timeout=120).read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None
            time.sleep(2 * k + 1)
        except Exception: time.sleep(2 * k + 1)
    raise RuntimeError(u)
# 1. 中心線
Z = 16; jobs = [(x, y) for x in range(tx(BB[0], Z), tx(BB[2], Z) + 1) for y in range(ty(BB[3], Z), ty(BB[1], Z) + 1)]
feats = {}
def rd(t):
    b = get(f'https://cyberjapandata.gsi.go.jp/xyz/experimental_rdcl/{Z}/{t[0]}/{t[1]}.geojson'); return json.loads(b)['features'] if b else []
with ThreadPoolExecutor(8) as ex:
    for fs in ex.map(rd, jobs):
        for f in fs:
            p = f['properties']
            if str(p.get('motorway')) == '1' or p.get('rdCtg') == '高速自動車国道等':
                feats[p['rID'] + str(f['geometry']['coordinates'][0])] = {'type': 'Feature', 'geometry': f['geometry'], 'properties': {k: p.get(k) for k in ('rID', 'state', 'rnkWidth', 'lvOrder', 'rdCtg', 'tollSect')}}
json.dump({'type': 'FeatureCollection', 'features': list(feats.values())}, open(f'{OUT}/lines.geojson', 'w'), ensure_ascii=False)
print('中心線', len(feats))
T = Transformer.from_crs(4326, 6677, always_xy=True).transform
L = [transform(T, LineString(f['geometry']['coordinates'])) for f in feats.values() if f['properties']['state'] != 'トンネル']
area = unary_union([l.buffer(22) for l in L])
# 2. 図郭の索引
sheets = {}
for z in (14, 13, 12, 11, 10, 9, 8):
    for x in range(tx(BB[0], z), tx(BB[2], z) + 1):
        for y in range(ty(BB[3], z), ty(BB[1], z) + 1):
            b = get(f'https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/Vectortile/23ku/lp/{z}/{x}/{y}.pbf')
            if not b: continue
            try: b = gzip.decompress(b)
            except Exception: pass
            n = 2**z
            for name, ly in mvt.decode(b, default_options={'y_coord_down': True}).items():
                e = ly['extent']
                def ll(u, v, z=None):
                    u = np.asarray(u); v = np.asarray(v); lon = (x + u / e) / n * 360 - 180; lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + v / e) / n)))); return T(lon, lat)
                for f in ly['features']:
                    if 'Polygon' not in f['geometry']['type']: continue
                    p = f['properties']; k = p.get('MESH_NO') or p.get('URL')
                    if not k: continue
                    g = transform(ll, shape(f['geometry'])).buffer(0)
                    sheets.setdefault(k, {'url': p.get('URL'), 'g': []})['g'].append(g)
    if sheets: print('索引 z', z, len(sheets)); break
need = sorted(k for k, s in sheets.items() if unary_union(s['g']).intersects(area))
print('必要な図郭', len(need), need[:5], sheets[need[0]]['url'] if need else '')
json.dump({k: [sheets[k]['url'], unary_union(sheets[k]['g']).bounds] for k in need}, open(f'{OUT}/sheets.json', 'w'))
# 3. 図郭ごとに抜き出し
import shapely
shapely.prepare(area); log = []
def one(k):
    u = sheets[k]['url'] or f'https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/lp/{k}.zip'
    if not u.startswith('http'): u = f'https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/lp/{k}.zip'
    z = f'/tmp/{k}.zip'
    for t in range(4):
        try: urllib.request.urlretrieve(u, z); break
        except Exception as e:
            if t == 3: log.append(f'{k} 取得できず {e}'); return
            time.sleep(5)
    res = []
    with zipfile.ZipFile(z) as Zf:
        for n in Zf.namelist():
            if not n.lower().endswith('.las'): continue
            q = Zf.extract(n, f'/tmp/{k}')
            h = open(q, 'rb').read(400); off = int.from_bytes(h[96:100], 'little'); fmt = h[104] & 63; rl = int.from_bytes(h[105:107], 'little'); cnt = int.from_bytes(h[107:111], 'little')
            s = np.frombuffer(h[131:179], '<f8'); sc, of = s[:3], s[3:]
            m = np.memmap(q, np.uint8, 'r', off, (cnt, rl)); step = 4000000
            for a in range(0, cnt, step):
                b = np.asarray(m[a:a + step]); xyz = b[:, :12].copy().view('<i4').reshape(-1, 3) * sc + of
                cl = (b[:, 15] & 31) if fmt < 6 else b[:, 16]
                c = np.floor(xyz[:, :2] / 4).astype(np.int64); uq, inv = np.unique(c, axis=0, return_inverse=True)
                ok = shapely.intersects(area, shapely.box(uq[:, 0] * 4, uq[:, 1] * 4, uq[:, 0] * 4 + 4, uq[:, 1] * 4 + 4))[inv.ravel()]
                d = np.c_[xyz[ok], cl[ok]]; 
                if len(d): res.append(d)
            del m; os.remove(q)
    os.remove(z)
    if not res: log.append(f'{k} 0点'); return
    d = np.concatenate(res); d = d[d[:, 3] != 3]
    v = np.floor(np.c_[d[:, 0] * 4, d[:, 1] * 4, d[:, 2] * 5]).astype(np.int64); kk = np.c_[v, d[:, 3].astype(np.int64)]
    uq, ct = np.unique(kk, axis=0, return_counts=True); o = uq[:, :2].min(0)
    np.savez_compressed(f'{OUT}/{k}.npz', o=o, xy=(uq[:, :2] - o).astype(np.uint16), z=uq[:, 2].astype(np.int16), c=uq[:, 3].astype(np.uint8), n=np.minimum(ct, 255).astype(np.uint8))
    log.append(f'{k} {len(d)}点 → {len(uq)}'); print(log[-1], flush=True)
with ThreadPoolExecutor(3) as ex: list(ex.map(one, need))
open(f'{OUT}/log.txt', 'w').write('\n'.join(log))

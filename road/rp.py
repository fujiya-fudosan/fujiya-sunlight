import json,glob,numpy as np
from pyproj import Transformer
from shapely.geometry import LineString
from shapely.ops import transform
D='/home/claude/rp/'; T=Transformer.from_crs(4326,6677,always_xy=True).transform; TI=Transformer.from_crs(6677,4326,always_xy=True).transform
F=[f for f in json.load(open(D+'lines.geojson'))['features'] if f['properties']['state']!='トンネル']
for f in F: f['L']=transform(T,LineString(f['geometry']['coordinates']))
S=json.load(open(D+'sheets.json')); cache={}
def load(b):
    out=[]
    for k,(u,g) in S.items():
        if g[2]<b[0]or g[0]>b[2]or g[3]<b[1]or g[1]>b[3]: continue
        if k not in cache:
            try:q=np.load(D+k+'.npz')
            except FileNotFoundError: cache[k]=np.zeros((0,5),np.float32); continue
            xy=q['xy'].astype(np.float64)+q['o']; cache[k]=np.c_[(xy+.5)/4,(q['z']+.5)/5,q['c'],q['n']]
        d=cache[k]; m=(d[:,0]>b[0])&(d[:,0]<b[2])&(d[:,1]>b[1])&(d[:,1]<b[3]); out.append(d[m])
    return np.concatenate(out) if out else np.zeros((0,5))

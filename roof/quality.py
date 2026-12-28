# 作った屋根と点群の高さを1棟ずつ比べる
import numpy as np,shapely
from shapely.geometry import Polygon
from scipy import ndimage as nd
def model(r,parts,b0):
    """部分の形 → 格子の高さ（標高）。部分のない所は地面"""
    Z=np.full(r['Z'].shape,float(b0));X=np.stack([r['xx']+r['x0'],r['yy']+r['y0']],-1)@r['R'].T+r['c0']
    for p in parts:
        u=(p['xy']-r['c0'])@r['R'];M=shapely.contains_xy(Polygon(u).buffer(.02),r['xx']+r['x0'],r['yy']+r['y0']);h=np.full(M.shape,p['top'])
        if 'z' in p:z=p['z'];h=np.minimum(h,z[0]+(X[...,0]-p['xy'][0][0])*z[1]+(X[...,1]-p['xy'][0][1])*z[2])
        Z[M]=np.maximum(Z[M],h[M])
    return Z
def score(r,parts,b,t):
    """返り値：平均の差、50cm以内の割合、箱のときの平均の差（外周から25cmは除く）"""
    IN=nd.binary_erosion(r['IN'],np.ones((3,3)));IN=IN if IN.sum()>20 else r['IN'];e0=np.abs(t-r['Z'])[IN]
    if not parts:return float(e0.mean()),float((e0<.5).mean()),float(e0.mean())
    e=np.abs(model(r,parts,b)-r['Z'])[IN];return float(e.mean()),float((e<.5).mean()),float(e0.mean())

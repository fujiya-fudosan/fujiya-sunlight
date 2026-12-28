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

def facing(r,parts,b,L):
    """屋根の面の向き：点群の向きと12度以内で合う割合（向きがはっきり測れる所だけ）と、対象の広さ"""
    Z=r['Z'];_,_,_,gx,gy,rs=L.plane_fit(r['xx'],r['yy'],Z,5);ok=nd.binary_erosion(r['IN'],np.ones((3,3)))&(rs<.09+.06*np.hypot(gx,gy))&(Z-b>1.5)
    if ok.sum()<20:return None
    M=model(r,parts,b);_,_,_,mx,my,ms=L.plane_fit(r['xx'],r['yy'],M,3);n1=np.stack([-gx,-gy,np.ones_like(gx)]);n2=np.stack([-mx,-my,np.ones_like(gx)]);c=(n1*n2).sum(0)/np.sqrt((n1**2).sum(0)*(n2**2).sum(0));good=c>np.cos(np.radians(12));return float(good[ok].mean())

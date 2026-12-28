import sys,os;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import build as B,numpy as np
from shapely.geometry import box
n=int(sys.argv[1]);out=sys.argv[2];os.makedirs(out,exist_ok=True);la,lo=map(float,open('roof/spots.txt').read().split('\n')[n].split());cx,cy=B.T(lo,la);R=95;bb=(cx-R,cy-R,cx+R,cy+R)
X=np.concatenate([v for v in (B.load(k,bb) for k in B.sheets(box(*bb))) if v is not None]);np.savez_compressed(f'{out}/s{n:02d}.npz',c=[lo,la,cx,cy],x=np.round((X-[cx,cy,0])*100).astype(np.int16));print(n,len(X))

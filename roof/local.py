import json,math,sys,time,collections,numpy as np;sys.path.insert(0,'/home/claude/roadwork/roof')
import rooflib as L
from pyproj import Transformer
T=Transformer.from_crs(4326,6677,always_xy=True);TI=Transformer.from_crs(6677,4326,always_xy=True)
p=np.load('/home/claude/rfp/pts.npz');o=p['o'];X=p['xyz'][p['c']!=3]/100.
ix=np.floor(X[:,:2]/.25).astype(int)+2000;k=ix[:,0]*4096+ix[:,1];s=np.lexsort((-X[:,2],k));k=k[s];X=X[s][np.r_[True,k[1:]!=k[:-1]]];print('間引き後',len(X))
out={};why=collections.Counter();np_=0;t0=time.time();n=0
for b in json.load(open('/home/claude/rfp/lod2.json')):
    q=np.array([T.transform(a[0],a[1]) for a in b['g'][:-1]])-o
    if np.hypot(*q.mean(0))>140 or not b['l1']:continue
    n+=1;a=q.min(0)-3;c=q.max(0)+3;m=((X[:,:2]>a)&(X[:,:2]<c)).all(1);kd,ps,w=L.decide(q,X[m],b['l1'][0],b['l1'][1],float(b['h'] or 0));why[kd or w]+=1
    if not kd:continue
    r=[]
    for d in ps:
        g=[[round(v,8) for v in TI.transform(*(xy+o))] for xy in d['xy']];e=dict(g=g,t=round(d['top'],2))
        if 'z' in d:e['z']=[*g[0],*[round(v,4) for v in d['z']]]
        r.append(e)
    np_+=len(r);out[b['bid']]=r
print(n,why,'部分',np_,'頂点',sum(len(e['g']) for r in out.values() for e in r),round(time.time()-t0,1),'秒');json.dump(out,open('/home/claude/rfp/roofs.json','w'),separators=(',',':'))

# 点群 → 高架の路面・側壁。路面は中心線の近くから、なめらかに続く面をたどって取り出す
import sys; sys.path.insert(0,'/home/claude/h'); from rp import *; from scipy import ndimage as ni; import collections, time, pickle
G=0.5; t0=time.time()
B=[1e9,1e9,-1e9,-1e9]
for k in S:
    try:q=np.load(D+k+'.npz')
    except FileNotFoundError: continue
    o=q['o']/4; m=q['xy'].max(0)/4; B=[min(B[0],o[0]),min(B[1],o[1]),max(B[2],o[0]+m[0]+1),max(B[3],o[1]+m[1]+1)]
x0,y0=np.floor(B[0]),np.floor(B[1]); W=int((B[2]-x0)/G)+2; Hh=int((B[3]-y0)/G)+2; print(W,Hh)
P=[]
for k in S:
    try:q=np.load(D+k+'.npz')
    except FileNotFoundError: continue
    xy=(q['xy'].astype(np.int64)+q['o']+.5)/4; i=((xy[:,0]-x0)/G).astype(np.int64); j=((xy[:,1]-y0)/G).astype(np.int64); P.append(np.c_[j*W+i,q['z'].astype(np.int64),q['c'],q['n']].astype(np.int64))
P=np.concatenate(P); print('点',len(P))
# 地面（クラス2）→ 粗い格子で補間
gr=P[P[:,2]==2]; gc=((gr[:,0]//W)//20,(gr[:,0]%W)//20); GH,GW=Hh//20+2,W//20+2; g=np.full((GH,GW),np.inf); np.minimum.at(g,gc,gr[:,1]/5)
bad=~np.isfinite(g); idx=ni.distance_transform_edt(bad,return_distances=False,return_indices=True); g=g[tuple(idx)]; g=ni.median_filter(g,5)
gz=lambda cell:g[(cell//W)//20,(cell%W)//20]
# 升目ごとの面の候補（1m以上のすき間で区切った、かたまりの下端）
N=P[P[:,2]!=2]; N=N[np.lexsort((N[:,1],N[:,0]))]; h=N[:,1]/5-gz(N[:,0]); N=N[h>4.0]
new=np.r_[True,(np.diff(N[:,0])!=0)|(np.diff(N[:,1])>5)]; st=np.flatnonzero(new); en=np.r_[st[1:],len(N)]
cid=np.cumsum(new)-1; cell=N[st,0]
# 下端の近く（0.4m）でいちばん点の多い高さ
zb=N[st,1]; near=N[:,1]-zb[cid]<=2; w=N[:,3]*near; zz=np.bincount(cid,w*N[:,1])/np.maximum(1,np.bincount(cid,w))/5+.1; ztop=N[en-1,1]/5+.2
print('候補',len(cell),time.time()-t0)
by=collections.defaultdict(list)
for i,c in enumerate(cell.tolist()): by[c].append(i)
# 種：高架の中心線から 6m 以内で、まわりも平らな面
seed=np.zeros(len(cell),bool); near=np.zeros(Hh*W,bool)
for f in F:
    if f['properties']['state']!='橋・高架': continue
    L=f['L']
    for s in np.arange(0,L.length+.1,.5):
        p=L.interpolate(s); a=int((p.x-x0)/G); b=int((p.y-y0)/G); 
        for d in range(-6,7): 
            for e in range(-6,7):
                if d*d+e*e<=36 and 0<=b+e<Hh and 0<=a+d<W: near[(b+e)*W+a+d]=True
zl=zz.tolist(); cl=cell.tolist()
def nb(i,tol):
    c=cl[i]; z=zl[i]; o=[]
    for d in (1,-1,W,-W,W+1,W-1,-W+1,-W-1):
        for k in by.get(c+d,()):
            if abs(zl[k]-z)<=tol: o.append(k)
    return o
flat=np.array([near[c] and len(nb(i,.12))>=6 for i,c in enumerate(cl)]); print('種',flat.sum(),time.time()-t0)
lab=np.zeros(len(cell),np.int32); n=0; 
core=np.array([len(nb(i,.13))>=5 for i in range(len(cl))]); print('平らな面',core.sum(),time.time()-t0)
for s in np.flatnonzero(flat):
    if lab[s]: continue
    n+=1; lab[s]=n; q=[s]
    while q:
        i=q.pop()
        for k in nb(i,.13):
            if not lab[k] and core[k]: lab[k]=n; q.append(k)
sz=np.bincount(lab)[1:]; print('面',n,'大きい面',(sz>400).sum(),sorted(sz)[-12:]); pickle.dump(dict(x0=x0,y0=y0,W=W,H=Hh,G=G,cell=cell,z=zz,top=ztop,lab=lab,core=core,g=g,sz=sz),open('/home/claude/h/deck.pkl','wb')); print(time.time()-t0)

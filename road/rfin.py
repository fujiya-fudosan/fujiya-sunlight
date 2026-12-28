import sys; sys.path.insert(0,'/home/claude/h'); from rp import *; import pickle,shapely,cv2; from scipy.spatial import cKDTree; from shapely.ops import unary_union
P=pickle.load(open('pieces.pkl','rb')); C=np.array([p['p'].centroid.coords[0] for p in P]); t=cKDTree(C)
# 下の層：前後 60m の区切りの過半数で見えている所だけ。高さは前後の中央値
okl=lambda p:bool(p['lo']) and min(q[0] for q in p['lo'])>.35 and all(q[2]-q[1]<6 for q in p['lo'])
cand=np.array([okl(p) for p in P]); lo1=np.array([np.mean([q[1] for q in p['lo']]) if okl(p) else np.nan for p in P]); lo2=np.array([np.mean([q[2] for q in p['lo']]) if okl(p) else np.nan for p in P]); has=np.array([bool(p['lo']) for p in P])
Z=np.array([p['z'] for p in P]); n=0; ext=0
for i,p in enumerate(P):
    q=[k for k in t.query_ball_point(C[i],60) if abs(Z[k]-Z[i])<2.5 and has[k]]; k=[k for k in q if cand[k]]; p['low']=None; v=Z[k]-lo1[k]
    if q and len(k)/len(q)>.6 and np.std(v)<1.6 and p['p'].area>40: m=float(np.median(v)); p['low']=(p['z']-m,p['z']-m+float(np.clip(np.median(lo2[k]-lo1[k]),.9,5))); n+=1
    # 上の路面の下に入り込んでいる路面：幅が10mに足りない分を、上の路面の下へ延ばす
    p['ext']=None
    if p['ups']:
        L=sum(e.length for e in p['ups']); w=p['p'].area/max(L,6)
        if L>5 and w<9.5:
            U=unary_union([P[k]['p'] for k in t.query_ball_point(C[i],30) if Z[k]>Z[i]+4]); g=unary_union(p['ups']).buffer(9.5-w,cap_style=2).intersection(U)
            if g.area>10: p['ext']=max(getattr(g,'geoms',[g]),key=lambda a:a.area); ext+=1
print('下へ延ばした所',ext)
print('二層',n)
import collections
g=collections.Counter((round(TI(*C[i])[1],3),round(TI(*C[i])[0],3)) for i,p in enumerate(P) if p['low']); print(len(g),sorted(g)[:60])
print('二層の段差',np.percentile([p['z']-p['low'][0] for p in P if p['low']],[5,50,95]))
pickle.dump(P,open('pieces2.pkl','wb'))
d=None
def draw(la,lo,R,fn,z=4):
    x,y=T(lo,la); b=(x-R,y-R,x+R,y+R); q=load(b); N=int(2*R*z); im=np.zeros((N,N),np.float32); o=np.argsort(q[:,2]); q=q[o]; im[N-1-((q[:,1]-b[1])*z).astype(int).clip(0,N-1),((q[:,0]-b[0])*z).astype(int).clip(0,N-1)]=q[:,2]; im=cv2.dilate(im,np.ones((2,2))); v=im[im>0]; I=cv2.applyColorMap(np.uint8(np.clip((im-v.min())/(np.percentile(v,99)-v.min()),0,1)*255),cv2.COLORMAP_VIRIDIS); I[im==0]=255
    f=lambda g:np.int32([[(a-b[0])*z,N-1-(c-b[1])*z] for a,c in g.coords])
    for i,p in enumerate(P):
        if abs(C[i][0]-x)>R or abs(C[i][1]-y)>R: continue
        for h in (p['p'].geoms if hasattr(p['p'],'geoms') else [p['p']]): cv2.polylines(I,[f(h.exterior)],True,(0,0,255) if not p['low'] else (255,0,255),1,cv2.LINE_AA)
        for e,h,_ in p['w']: cv2.polylines(I,[f(e)],False,(0,140,255) if h<2 else (0,0,0),3,cv2.LINE_AA)
    cv2.imwrite(fn,I)
draw(35.7580,139.7068,150,'f1.png'); draw(35.7405,139.7085,190,'f2.png',4); draw(35.7527,139.7088,110,'f3.png',6)

# 点群 → 建物ごとの屋根の面（LOD2相当）。各面：外周＋平面 z=a+bx*x+by*y（標高、x,yは点群の原点から）
import json,math,sys,numpy as np,cv2,shapely
from shapely.geometry import Polygon,MultiPolygon,box
from pyproj import Transformer
from scipy import ndimage as nd
T=Transformer.from_crs(4326,6677,always_xy=True);TI=Transformer.from_crs(6677,4326,always_xy=True)
p=np.load('pts.npz');o=p['o'];X=p['xyz']/100.;ok=p['c']!=3;X=X[ok];cl=p['c'][ok]
G=.25
def build(b,verbose=False):
    q=np.array([T.transform(a[0],a[1]) for a in b['g']])-o; F=Polygon(q).buffer(0)
    if F.area<8:return None
    x0,y0,x1,y1=F.bounds; m=(X[:,0]>x0-1)&(X[:,0]<x1+1)&(X[:,1]>y0-1)&(X[:,1]<y1+1)
    P=X[m];W=int((x1-x0+2)/G)+1;H=int((y1-y0+2)/G)+1
    ix=((P[:,0]-x0+1)/G).astype(int).clip(0,W-1);iy=((P[:,1]-y0+1)/G).astype(int).clip(0,H-1)
    Z=np.full((H,W),np.nan);k=np.argsort(P[:,2]);Z[iy[k],ix[k]]=P[k,2]
    gx=x0-1+(np.arange(W)+.5)*G;gy=y0-1+(np.arange(H)+.5)*G;XX,YY=np.meshgrid(gx,gy)
    IN=shapely.contains_xy(F,XX,YY)
    cov=np.isfinite(Z[IN]).mean()
    d,(a,c)=nd.distance_transform_edt(~np.isfinite(Z),return_indices=True);Z=Z[a,c]
    # アンテナ・手すりなど1〜2セルだけ突き出た点は落とす
    Zm=nd.median_filter(Z,3);Z=np.where(Z-Zm>.6,Zm,Z)
    z0=b['l1'][0]
    # 局所平面
    fx=nd.uniform_filter;w=5;xx=XX-x0;yy=YY-y0
    mx,my,mz=fx(xx,w),fx(yy,w),fx(Z,w);sxx=fx(xx*xx,w)-mx*mx;syy=fx(yy*yy,w)-my*my
    bx=(fx(xx*Z,w)-mx*mz)/sxx;by=(fx(yy*Z,w)-my*mz)/syy
    v=fx(Z*Z,w)-mz*mz-bx*bx*sxx-by*by*syy;rs=np.sqrt(np.maximum(v,0))
    lab=np.zeros((H,W),int);n=0;pl=[]
    use=IN&(Z-z0>1.0)
    for w,rmax,tol,amin in ((5,.12,.15,1.2),(3,.2,.28,1.6)):
        # 1回目：きれいな面。2回目：残りを小さい窓・ゆるい条件で
        if w==3:
            mx,my,mz=fx(xx,w),fx(yy,w),fx(Z,w);sxx=fx(xx*xx,w)-mx*mx;syy=fx(yy*yy,w)-my*my
            bx=(fx(xx*Z,w)-mx*mz)/sxx;by=(fx(yy*Z,w)-my*mz)/syy
            v=fx(Z*Z,w)-mz*mz-bx*bx*sxx-by*by*syy;rs=np.sqrt(np.maximum(v,0))
        order=np.argsort(np.where(use,rs,9).ravel())
        for s in order:
            i,j=divmod(int(s),W)
            if rs[i,j]>rmax:break
            if lab[i,j] or not use[i,j]:continue
            c0=np.array([mz[i,j]-bx[i,j]*xx[i,j]-by[i,j]*yy[i,j]+bx[i,j]*(xx[i,j]-mx[i,j])*0,bx[i,j],by[i,j]]);c0[0]=mz[i,j]-c0[1]*mx[i,j]-c0[2]*my[i,j]
            seed=np.zeros((H,W),bool);seed[i,j]=1
            for it in range(4):
                fit=use&(lab==0)&(abs(Z-(c0[0]+c0[1]*xx+c0[2]*yy))<tol)
                fit=nd.binary_opening(fit,np.ones((3,3)) if w==3 else np.ones((2,2)))|seed
                L,_=nd.label(fit);R=L==L[i,j]
                if R.sum()<8:break
                A=np.c_[np.ones(R.sum()),xx[R],yy[R]];c0=np.linalg.lstsq(A,Z[R],rcond=None)[0]
            if R.sum()*G*G<amin:continue
            n+=1;lab[R]=n;pl.append(c0)
    if not n:return None
    # 段差のふちにできる斜めの細い面（幅1.2m未満）は面として扱わない
    keep=[]
    for k in range(n):
        R=lab==k+1;t=math.degrees(math.atan(math.hypot(pl[k][1],pl[k][2])))
        if t>=5 and nd.binary_erosion(R,np.ones((4,4))).sum()<.12*R.sum():lab[R]=0
        elif t>60:lab[R]=0
        else:keep.append(k)
    if not keep:return None
    l2=np.zeros_like(lab)
    for i_,k in enumerate(keep):l2[lab==k+1]=i_+1
    lab=l2;pl=[pl[k] for k in keep];n=len(keep)
    # 水平に近い面（5度未満）は水平に、面の数が多い細片は隣へ
    area=lambda k:(lab==k).sum()*G*G
    HT=[np.median(Z[lab==k+1]) for k in range(n)]
    fl=[math.degrees(math.atan(math.hypot(c[1],c[2]))) for c in pl]
    pl=[np.array([HT[k],0,0]) if fl[k]<5 else pl[k] for k in range(n)]
    # 残りのセル：いちばん近い高さの面（3セル以内）へ、なければ最寄り。地面なみに低い所は建物なし→そのまま低い部分
    low=IN&~use
    rest=IN&(lab==0)&~low
    if rest.any():
        ds=np.stack([nd.distance_transform_edt(lab!=k+1) for k in range(n)]);zz=np.stack([c[0]+c[1]*xx+c[2]*yy for c in pl])
        cost=ds*.35+abs(zz-Z)*1.0;lab[rest]=cost.argmin(0)[rest]+1
    lab[low]=n+1
    # 小さい島をならす
    for it in range(2):
        for k in range(1,n+2):
            L,nn=nd.label(lab==k)
            for r in range(1,nn+1):
                R=L==r
                if R.sum()*G*G<(1.0 if k<=n else 1.5):
                    ring=nd.binary_dilation(R)&~R&IN&(lab>0)
                    if ring.any():lab[R]=np.bincount(lab[ring]).argmax()
    out=[];polys=[];ids=[]
    lab2=np.where(IN|nd.binary_dilation(IN,iterations=4),lab,0)
    dd,(a,c)=nd.distance_transform_edt(lab==0,return_indices=True);lab2=lab[a,c]
    for k in range(1,n+2):
        M=(lab2==k)
        if not (M&IN).any():continue
        bs=[]
        for r in range(H):
            row=np.flatnonzero(np.diff(np.r_[0,M[r].astype(int),0]))
            for s,e in zip(row[::2],row[1::2]):bs.append(box(x0-1+s*G,y0-1+r*G,x0-1+e*G,y0-1+(r+1)*G))
        u=shapely.union_all(bs)
        for g in getattr(u,'geoms',[u]):polys.append(g);ids.append(k)
    polys=shapely.coverage_simplify(polys,.45)
    for g,k in zip(polys,ids):
        g=g.buffer(0).intersection(F)
        for h in getattr(g,'geoms',[g]):
            if h.geom_type!='Polygon' or h.area<.6:continue
            hs=[h]
            if h.interiors: # 穴は縦に割ってなくす
                hs=[]
                cs=sorted({i.centroid.x for i in h.interiors});e=[x0-9]+cs+[x1+9]
                for s,t in zip(e,e[1:]):
                    z=h.intersection(box(s,y0-9,t,y1+9));hs+=[y for y in getattr(z,'geoms',[z]) if y.geom_type=='Polygon' and y.area>.05]
            for h in hs:
                R=lab==k
                c=pl[k-1] if k<=n else None
                if c is None:
                    if h.area<1.5:continue
                    zt=float(np.median(Z[low]));out.append(dict(xy=list(h.exterior.coords)[:-1],a=zt,bx=0,by=0,top=zt,low=1,area=h.area));continue
                a=c[0]-c[1]*x0-c[2]*y0;zs=[a+c[1]*u+c[2]*v for u,v in h.exterior.coords]
                out.append(dict(xy=list(h.exterior.coords)[:-1],a=float(a),bx=float(c[1]),by=float(c[2]),top=float(min(max(zs),np.nanpercentile(Z[R],99.5)+.1)) if R.any() else max(zs),area=h.area))
    e=np.concatenate([[0]]);zz=np.zeros_like(Z)
    for k in range(n):zz[lab==k+1]=(pl[k][0]+pl[k][1]*xx+pl[k][2]*yy)[lab==k+1]
    res=abs(zz-Z)[(lab>0)&(lab<=n)&IN]
    return dict(bid=b['bid'],z0=z0,box=b['l1'][1],F=F,parts=out,cov=cov,med=float(np.median(res)),in30=float((res<.3).mean()),Z=Z,IN=IN,lab=lab)
if __name__=='__main__':
    d={b['bid'].split('-')[-1]:b for b in json.load(open('lod2.json'))}
    for k in ('42642','42648','42564','42677','42595','42503','42496'):
        r=build(d[k]);print(k,'地盤',round(r['z0'],2),'箱',round(r['box'],2),'h',d[k]['h'],'充足',round(r['cov'],2),'残差',round(r['med'],2),round(r['in30'],2))
        for q in sorted(r['parts'],key=lambda q:-q['area'])[:14]:print('   %.1f㎡ 高さ%.2f 勾配%.0f° 頂点%d'%(q['area'],q['top']-r['z0'],math.degrees(math.atan(math.hypot(q['bx'],q['by']))),len(q['xy'])),'低' if q.get('low') else '')

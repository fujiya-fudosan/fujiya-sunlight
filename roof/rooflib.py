# 点群（とLOD2）→ 建物ごとの屋根の部分。1棟分の計算
import math,numpy as np,shapely
from shapely.geometry import Polygon,box
from scipy import ndimage as nd
G=.25
def plane_fit(xx,yy,Z,w):
    fx=nd.uniform_filter;mx,my,mz=fx(xx,w),fx(yy,w),fx(Z,w);sxx=fx(xx*xx,w)-mx*mx;syy=fx(yy*yy,w)-my*my
    bx=(fx(xx*Z,w)-mx*mz)/sxx;by=(fx(yy*Z,w)-my*mz)/syy;v=fx(Z*Z,w)-mz*mz-bx*bx*sxx-by*by*syy
    return mx,my,mz,bx,by,np.sqrt(np.maximum(v,0))
deg=lambda c:math.degrees(math.atan(math.hypot(c[1],c[2])))
def axis(q):
    e=np.diff(np.r_[q,q[:1]],axis=0);L=np.hypot(e[:,0],e[:,1]);a=np.arctan2(e[:,1],e[:,0])*4
    return math.atan2((L*L*np.sin(a)).sum(),(L*L*np.cos(a)).sum())/4
def raster(q,P):
    """q：外周（m）、P：点（x,y,z）。建物の向きに合わせた格子の高さ"""
    global G
    c0=q.mean(0);t=axis(q);R=np.array([[math.cos(t),-math.sin(t)],[math.sin(t),math.cos(t)]])
    u=(q-c0)@R;F=Polygon(u).buffer(0)
    if F.geom_type!='Polygon':F=max(F.geoms,key=lambda g:g.area)
    p=(P[:,:2]-c0)@R;x0,y0,x1,y1=F.bounds;G=.25 if F.area<1500 else .5 if F.area<8000 else 1.;x0-=1;y0-=1;W=int((x1-x0+1)/G)+1;H=int((y1-y0+1)/G)+1
    m=(p[:,0]>x0)&(p[:,0]<x0+W*G)&(p[:,1]>y0)&(p[:,1]<y0+H*G);p=p[m];z=P[m,2]
    if len(z)<20:return None
    ix=((p[:,0]-x0)/G).astype(int).clip(0,W-1);iy=((p[:,1]-y0)/G).astype(int).clip(0,H-1)
    Z=np.full((H,W),np.nan);k=np.argsort(z);Z[iy[k],ix[k]]=z[k]
    XX,YY=np.meshgrid((np.arange(W)+.5)*G,(np.arange(H)+.5)*G);IN=shapely.contains_xy(F,XX+x0,YY+y0)
    if IN.sum()<60:return None
    cov=np.isfinite(Z[IN]).mean()
    _,(a,c)=nd.distance_transform_edt(~np.isfinite(Z),return_indices=True);Z=Z[a,c]
    Zm=nd.median_filter(Z,3);Z=np.where(Z-Zm>.6,Zm,Z)
    return dict(Z=Z,IN=IN,xx=XX,yy=YY,F=F,x0=x0,y0=y0,R=R,c0=c0,cov=cov,W=W,H=H)
def polys_of(lab,ids,F,x0,y0,H,W,tol):
    ps,ks=[],[]
    for k in ids:
        M=lab==k;bs=[]
        for r in np.flatnonzero(M.any(1)):
            row=np.flatnonzero(np.diff(np.r_[0,M[r].astype(int),0]))
            for s,e in zip(row[::2],row[1::2]):bs.append(box(x0+s*G,y0+r*G,x0+e*G,y0+(r+1)*G))
        u=shapely.union_all(bs)
        for g in getattr(u,'geoms',[u]):ps.append(g);ks.append(k)
    ps=shapely.coverage_simplify(ps,tol);out=[]
    for g,k in zip(ps,ks):
        g=g.buffer(0).intersection(F)
        for h in getattr(g,'geoms',[g]):
            if h.geom_type!='Polygon' or h.area<.6:continue
            hs=[h]
            if h.interiors:
                hs=[];cs=sorted({i.centroid.x for i in h.interiors});e=[x0-9]+cs+[x0+W*G+9];y=[y0-9,y0+H*G+9]
                for s,t in zip(e,e[1:]):
                    z=h.intersection(box(s,y[0],t,y[1]));hs+=[v for v in getattr(z,'geoms',[z]) if v.geom_type=='Polygon' and v.area>.05]
            out+=[(v,k) for v in hs]
    return out
def back(r,poly,c,top):
    """回した座標 → 元の座標。c：平面（格子の座標）"""
    u=np.array(poly.exterior.coords)[:-1];w=u@r['R'].T+r['c0'];o=dict(xy=w,top=float(top),area=poly.area)
    if abs(c[1])+abs(c[2])>1e-6:
        z=c[0]+c[1]*(u[0,0]-r['x0'])+c[2]*(u[0,1]-r['y0']);b=r['R']@np.array([c[1],c[2]]);o['z']=(float(z),float(b[0]),float(b[1]))
    return o
def slack(c,k=.13):
    """ますの中の高さの幅の分（勾配×12.5cmほど）"""
    return k*np.hypot(c[1],c[2])
def spill(r,R,z):
    """この部分が外周の外へ続いている割合（外周から0.75〜1m外の、すぐ隣のセル）。隣の家の屋根や木なら大きい"""
    IN=r['IN'];d2=nd.binary_dilation(IN,np.ones((3,3)),iterations=2);o=nd.binary_dilation(d2,np.ones((3,3)),iterations=2)&~d2&nd.binary_dilation(R,np.ones((3,3)),iterations=4)
    return float((abs(r['Z']-z)[o]<.7).mean()) if o.any() else 0.
def from_points(r,z0):
    Z,IN,xx,yy,H,W=(r[k] for k in ('Z','IN','xx','yy','H','W'));use=IN&(Z-z0>1.);lab=np.zeros((H,W),int);n=0;pl=[]
    if use.sum()<40:return None
    bad=0
    for w,rmax,tol,amin in ((5,.12,.15,1.2),(3,.2,.28,1.6)):
        mx,my,mz,bx,by,rs=plane_fit(xx,yy,Z,w);rs=np.maximum(rs-.08*np.hypot(bx,by),0);order=np.argsort(np.where(use,rs,9).ravel(),kind='stable')
        for s in order:
            i,j=divmod(int(s),W)
            if rs[i,j]>rmax:break
            if lab[i,j] or not use[i,j]:continue
            c=np.array([mz[i,j]-bx[i,j]*mx[i,j]-by[i,j]*my[i,j],bx[i,j],by[i,j]]);good=False;free=use&(lab==0)
            for it in range(4):
                fit=free&(abs(Z-(c[0]+c[1]*xx+c[2]*yy))<tol+slack(c));fit=nd.binary_opening(fit,np.ones((3,3) if w==3 else (2,2)));fit[i,j]=True
                L,_=nd.label(fit);R=L==L[i,j]
                if R.sum()<8:break
                c=np.linalg.lstsq(np.c_[np.ones(R.sum()),xx[R],yy[R]],Z[R],rcond=None)[0];good=True
            if not good or R.sum()*G*G<amin:
                lab[i,j]=-1;bad+=1
                if bad>1500:break # 雑な屋根でいつまでも探さない
                continue
            n+=1;lab[R]=n;pl.append(c)
        lab[lab<0]=0
    keep=[]
    for k in range(n):
        R=lab==k+1
        if R.sum()==0:continue
        t=deg(pl[k])
        if t>65 or (t>=5 and nd.binary_erosion(R,np.ones((4,4))).sum()<.12*R.sum()):lab[R]=0
        else:keep.append(k)
    if not keep:return None
    l2=np.zeros_like(lab)
    for i,k in enumerate(keep):l2[lab==k+1]=i+1
    lab=l2;pl=[pl[k] for k in keep];n=len(keep)
    pl=[np.array([np.median(Z[lab==k+1]),0,0]) if deg(pl[k])<5 else pl[k] for k in range(n)]
    # ほぼ同じ面は1つにする
    ar=[(lab==k+1).sum() for k in range(n)];mp=list(range(n))
    for a in sorted(range(n),key=lambda k:-ar[k]):
        for b in range(n):
            if b==a or mp[b]!=b or mp[a]!=a or ar[b]>ar[a]:continue
            R=lab==b+1
            if R.any() and np.abs(pl[a][0]+pl[a][1]*xx[R]+pl[a][2]*yy[R]-Z[R]).mean()<.22+.5*slack(pl[a]):lab[R]=a+1;mp[b]=a
    low=IN&~use;rest=IN&(lab==0)&~low
    zz=np.stack([c[0]+c[1]*xx+c[2]*yy for c in pl])
    if rest.any():
        ds=np.stack([nd.distance_transform_edt(lab!=k+1) if (lab==k+1).any() else np.full(Z.shape,99.) for k in range(n)]);lab[rest]=(ds*.35+abs(zz-Z)).argmin(0)[rest]+1
    # 取りこぼした段差：どの面からも55cm以上離れた所を、高さのそろった部分ごとに平らな面として足す（1階の張り出し・ルーフバルコニー・塔屋）
    zmain=max(np.median(Z[lab==k+1]) for k in range(n) if (lab==k+1).any())
    edge=IN&~nd.binary_erosion(IN,np.ones((5,5)))
    sla=np.array([0]+[slack(c) for c in pl]);near=np.where(lab>0,np.take_along_axis(zz,np.maximum(lab-1,0)[None],0)[0],Z)
    # 寄棟の端など、小さい斜めの面：30cm以上ずれている所だけで、もう一度面をさがす
    un=use&(lab>0)&(abs(Z-near)>.3+sla[np.maximum(lab,0)]);mx,my,mz,bx,by,rs=plane_fit(xx,yy,Z,3);rs=np.maximum(rs-.08*np.hypot(bx,by),0)
    if un.sum()*G*G>1.5:
        for s in np.argsort(np.where(un,rs,9).ravel(),kind='stable')[:un.sum()]:
            i,j=divmod(int(s),W)
            if rs[i,j]>.18:break
            if not un[i,j]:continue
            c=np.array([mz[i,j]-bx[i,j]*mx[i,j]-by[i,j]*my[i,j],bx[i,j],by[i,j]]);good=False
            for it in range(3):
                fit=nd.binary_opening(un&(abs(Z-(c[0]+c[1]*xx+c[2]*yy))<.2+slack(c)),np.ones((2,2)));fit[i,j]=True;V,_=nd.label(fit);R=V==V[i,j]
                if R.sum()<16:break
                c=np.linalg.lstsq(np.c_[np.ones(R.sum()),xx[R],yy[R]],Z[R],rcond=None)[0];good=True
            if not good or R.sum()*G*G<1.6 or not 8<=deg(c)<=62 or nd.binary_erosion(R,np.ones((4,4))).sum()<.12*R.sum():un[i,j]=False;continue
            z=c[0]+c[1]*xx+c[2]*yy
            # この面の方がよく合う隣のセルも取り込む
            R=nd.binary_dilation(R,iterations=2,mask=IN&(lab>0)&(abs(Z-z)<abs(Z-near)));n+=1;pl.append(c);zz=np.concatenate([zz,z[None]]);lab[R]=n;un&=~R;near=np.where(R,z,near)
    sla=np.array([0]+[slack(c) for c in pl])
    un=use&(lab>0)&(abs(Z-near)>.55+sla[np.maximum(lab,0)])
    for it in range(14):
        U,m=nd.label(nd.binary_opening(un,np.ones((2,2))))
        if not m:break
        sz=np.bincount(U.ravel());sz[0]=0;j=sz.argmax()
        if sz[j]*G*G<1.2:break
        R=U==j;h=np.histogram(Z[R],np.arange(Z[R].min()-.2,Z[R].max()+.6,.4));t=h[1][h[0].argmax()]+.2
        for _ in range(3):
            C=un&(abs(Z-t)<.45);t=np.median(Z[C&R]) if (C&R).any() else t
        V,_=nd.label(nd.binary_opening(C,np.ones((2,2))));q=np.bincount(V[R].ravel(),minlength=V.max()+1);q[0]=0
        if not q.any():un&=~R;continue
        R2=V==q.argmax();un&=~R2
        if R2.sum()*G*G<1.2:un&=~R;continue
        if t>zmain+1.5 and (R2&edge).sum()>.3*R2.sum() and spill(r,R2,t)>.35:continue # 外周にかかる高い所：隣の家の屋根・木の重なり
        n+=1;pl.append(np.array([t,0,0]));zz=np.concatenate([zz,np.full((1,)+Z.shape,t)]);lab[R2]=n
    lab[low]=n+1
    _,(a,c)=nd.distance_transform_edt(lab==0,return_indices=True);lab=lab[a,c]
    # 境目のでこぼこをならす（多数決）
    for it in range(2):
        ks=np.unique(lab);v=np.stack([nd.uniform_filter((lab==k).astype(float),3) for k in ks]);lab=ks[v.argmax(0)]
    for it in range(2):
        for k in np.unique(lab):
            L,nn=nd.label(lab==k)
            for t,sl in enumerate(nd.find_objects(L)):
                R=L==t+1
                if (R&IN).sum()*G*G<(1.2 if k<=n else 1.5):
                    ring=nd.binary_dilation(R)&~R
                    if ring.any():lab[R]=np.bincount(lab[ring]).argmax()
    ids=[k for k in np.unique(lab) if ((lab==k)&IN).any()];out=[];ref=np.zeros_like(Z);sl=np.zeros_like(Z);hit=np.zeros_like(IN)
    for k in ids:
        if k<=n:R=(lab==k)&IN;ref[R]=zz[k-1][R];sl[R]=slack(pl[k-1]);hit|=R
    for p,k in polys_of(lab,ids,r['F'],r['x0'],r['y0'],H,W,.6):
        if k>n:continue
        c=pl[k-1];u=np.array(p.exterior.coords);t=c[0]+c[1]*(u[:,0]-r['x0'])+c[2]*(u[:,1]-r['y0']);R=(lab==k)&IN
        out.append(back(r,p,c,min(t.max(),np.percentile(Z[R],99.5)+.1)))
    if not out:return None
    res=np.maximum(abs(ref-Z)-sl,0)[hit]
    return dict(parts=out,ok=float((res<.3).mean()),med=float(np.median(res)),share=float(hit.sum()/IN.sum()))
def from_lod2(r,roofs):
    """roofs：[[x,y,z]…] 屋根面。点群と合う割合も返す"""
    Z,IN,xx,yy=(r[k] for k in ('Z','IN','xx','yy'));ref=np.full(Z.shape,-99.);out=[]
    for g in roofs:
        g=np.asarray(g);u=(g[:,:2]-r['c0'])@r['R'];p=Polygon(u).buffer(0)
        if p.is_empty or p.area<.3:continue
        A=np.c_[np.ones(len(u)),u[:,0]-r['x0'],u[:,1]-r['y0']];c=np.linalg.lstsq(A,g[:,2],rcond=None)[0]
        if deg(c)>75:continue
        if deg(c)<2:c=np.array([g[:,2].mean(),0,0])
        for h in getattr(p,'geoms',[p]):
            if h.geom_type!='Polygon' or h.area<.3:continue
            h=Polygon(h.simplify(.1).exterior);m=shapely.contains_xy(h,xx+r['x0'],yy+r['y0']);z=c[0]+c[1]*xx+c[2]*yy;ref[m]=np.maximum(ref[m],z[m]);out.append(back(r,h,c,g[:,2].max()))
    if not out:return None
    m=IN&(ref>-90)
    if m.sum()<.8*IN.sum():return None
    return dict(parts=out,ok=float((abs(ref-Z)[m]<.5).mean()))
def decide_pc(r,b,t,h):
    D=from_points(r,b)
    if not D or D['share']<.6:return None,None,'測量時に建物がない'
    use=r['IN']&(r['Z']-b>1.);e=float((abs(r['Z'][use]-t)<.3).mean()) # 今までの箱が点群と合う割合
    if D['ok']<.35 or (D['ok']<.55 and D['ok']<e+.1):return None,None,'面に分けられない'
    # 細い突起（面積3%未満で、ほかより6m以上高い所：アンテナ・工事用の設備など）は、まわりの屋根の高さまで下げる
    o=sorted(D['parts'],key=lambda p:-p['top']);A0=sum(p['area'] for p in o);u=0;hm=o[0]['top']
    for p in o:
        u+=p['area'];hm=p['top']
        if u>=.03*A0:break
    for p in o:
        if p['top']>hm+6:p['top']=hm;p.pop('z',None)
    A=sum(p['area'] for p in D['parts']);mean=sum(p['area']*p['top'] for p in D['parts'])/A-b;top=max(p['top'] for p in D['parts'])-b;bx=t-b
    # 点群は2023年、地図の建物は2021年調査：きれいな屋根が敷地の中に収まっていれば、建て替え後の形として使う
    hs=np.average([p['top'] for p in D['parts']],weights=[p['area'] for p in D['parts']]);new=D['ok']>=.75 and D['share']>=.8 and mean>2.2 and r['F'].area>=20 and spill(r,r['IN'],hs)<.25
    if not new and not(abs(mean-bx)<max(3,.25*bx) or (h and abs(top-h)<max(1.5,.12*h))):return None,None,'高さが大きく違う'
    if h and not new and top>1.35*max(h,bx)+3:return None,None,'高さが大きく違う'
    return 'P',D['parts'],''

def decide(q,P,b,t,h,roofs=None,want=False):
    """1棟：返り値（種類 'P'点群／'L' LOD2／None, 部分, 理由[, 実測との差]）。LOD2は点群と合うときだけ候補にし、実測に近い方を使う"""
    import quality as Q
    r=raster(q,P)
    if r is None or r['cov']<.35:return (None,None,'点が足りない')+((None,) if want else ())
    k,ps,w=decide_pc(r,b,t,h);sc=Q.score(r,ps if k else None,b,t);L=from_lod2(r,roofs) if roofs else None
    if L and L['ok']>=.8:
        s2=Q.score(r,L['parts'],b,t)
        if not k or s2[0]<=sc[0]+.03:k,ps,w,sc='L',L['parts'],'',s2
    return (k,ps,w)+((sc,) if want else ())

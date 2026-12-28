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
def grow(Z,xx,yy,free,w,rmax,tol,amin,lim):
    """条件のよい所から面を広げて、面の候補（平面と範囲）を集める"""
    H,W=Z.shape;mx,my,mz,bx,by,rs=plane_fit(xx,yy,Z,w);rs=np.maximum(rs-.08*np.hypot(bx,by),0);out=[];free=free.copy();bad=0
    for s in np.argsort(np.where(free,rs,9).ravel(),kind='stable'):
        i,j=divmod(int(s),W)
        if rs[i,j]>rmax or bad>lim:break
        if not free[i,j]:continue
        c=np.array([mz[i,j]-bx[i,j]*mx[i,j]-by[i,j]*my[i,j],bx[i,j],by[i,j]]);good=False
        for it in range(4):
            fit=nd.binary_opening(free&(abs(Z-(c[0]+c[1]*xx+c[2]*yy))<tol+slack(c)),np.ones((2,2)));fit[i,j]=True;L,_=nd.label(fit);R=L==L[i,j]
            if R.sum()<8:break
            c=np.linalg.lstsq(np.c_[np.ones(R.sum()),xx[R],yy[R]],Z[R],rcond=None)[0];good=True
        # 幅50cm以下のすじは、壁ぎわの点が混ざったもの。急な面でも幅75cm以上あれば屋根の面として残す
        if not good or R.sum()*G*G<amin or deg(c)>66 or nd.binary_erosion(R,np.ones((3,3))).sum()<max(2,.1*R.sum()):free[i,j]=False;bad+=1;continue
        free&=~R;out.append((c,R))
    return out
def from_points(r,z0):
    Z,IN,xx,yy,H,W=(r[k] for k in ('Z','IN','xx','yy','H','W'));use=IN&(Z-z0>1.)
    if use.sum()<40:return None
    k1=.75 if G<.3 else 2.5
    # 1) 面の候補
    C=grow(Z,xx,yy,use,5,.1,.12,1.2*k1,400);got=np.zeros_like(IN)
    for _,R in C:got|=R
    C+=grow(Z,xx,yy,use&~got,3,.14,.16,1.*k1,500);got=np.zeros_like(IN)
    for _,R in C:got|=R
    C+=grow(Z,xx,yy,use&~got,3,.22,.28,1.5*k1,300)
    if not C:return None
    # 高さのそろった所（段差・塔屋・張り出し）も候補に入れる
    got=np.zeros_like(IN)
    for _,R in C:got|=R
    un=use&~got
    for it in range(10):
        U,m=nd.label(nd.binary_opening(un,np.ones((2,2))))
        if not m:break
        sz=np.bincount(U.ravel());sz[0]=0;j=sz.argmax();R=U==j
        if sz[j]*G*G<1.:break
        h=np.histogram(Z[R],np.arange(Z[R].min()-.2,Z[R].max()+.6,.4));t=h[1][h[0].argmax()]+.2;t=np.median(Z[R&(abs(Z-t)<.45)]) if (R&(abs(Z-t)<.45)).any() else t;V,_=nd.label(R&(abs(Z-t)<.45));q=np.bincount(V.ravel());q[0]=0
        if len(q)<2 or q.max()*G*G<1.:un&=~R;continue
        R2=V==q.argmax();un&=~R2;C.append((np.array([t,0,0]),R2))
    # 2) 各地点を、いちばん合う面に割り当てる（隣とそろう方を優先）。面は自分の範囲から1.25m以内だけ
    C=[(np.array([np.median(Z[R]),0,0]) if deg(c)<2.5 else c,R) for c,R in C]
    def dc(c,R):
        far=nd.distance_transform_edt(~R)*G;e=np.minimum(abs(Z-(c[0]+c[1]*xx+c[2]*yy))/(.12+slack(c)),5.);return e+np.where(far>1.25,9.,.25*far)
    K=np.ones((3,3));K[1,1]=0;BE=.35
    D=np.stack([dc(c,R) for c,R in C]);low=IN&~use
    def solve(D,L):
        for it in range(8):
            nb=np.stack([nd.convolve((L==k).astype(np.float32),K,mode='constant') for k in range(len(D))]);n2=(D-BE*nb).argmin(0)
            if (n2!=L)[use].mean()<.002:L=n2;break
            L=n2
        return L
    lab=solve(D,nd.uniform_filter(D,(0,3,3)).argmin(0));P=[c for c,_ in C]
    for rnd in range(3):
        # 面を引き直す
        for k in range(len(P)):
            R=use&(lab==k)&(abs(Z-(P[k][0]+P[k][1]*xx+P[k][2]*yy))<.3+2*slack(P[k]))
            if R.sum()>=10:
                c=np.linalg.lstsq(np.c_[np.ones(R.sum()),xx[R],yy[R]],Z[R],rcond=None)[0]
                if deg(c)<2.5 or (P[k][1]==0 and P[k][2]==0 and deg(c)<5):c=np.array([np.median(Z[R]),0,0])
                if deg(c)<=66:P[k]=c
        D=np.stack([dc(P[k],(use&(lab==k)) if (use&(lab==k)).sum()>4 else C[k][1]) for k in range(len(P))])
        # 要らない面を消す：消しても合い方がほとんど悪くならない面
        act=[k for k in range(len(P)) if (use&(lab==k)).any()]
        while len(act)>1:
            S=np.sort(D[act],0);best=np.asarray(act)[D[act].argmin(0)];gain=[(np.minimum(S[1],5.)-np.minimum(S[0],5.))[use&(best==k)].sum()*G*G for k in act];g=int(np.argmin(gain))
            if gain[g]>1.6*k1:break
            act.pop(g)
        P=[P[k] for k in act];C=[C[k] for k in act];D=D[act];lab=solve(D,nd.uniform_filter(D,(0,3,3)).argmin(0))
    n=len(P);zz=np.stack([c[0]+c[1]*xx+c[2]*yy for c in P]);lab=lab+1;lab[low]=n+1
    # 外周にかかる高い所：隣の家の屋根・木の重なり
    zmain=max(np.median(Z[use&(lab==k+1)]) for k in range(n) if (use&(lab==k+1)).any());edge=IN&~nd.binary_erosion(IN,np.ones((5,5)))
    for k in range(n):
        R=use&(lab==k+1)
        if R.any() and n>1:
            t=np.median(Z[R])
            if t>zmain-.01 and R.sum()<.25*use.sum():
                z2=max([np.median(Z[use&(lab==m+1)]) for m in range(n) if m!=k and (use&(lab==m+1)).any()] or [t])
                if t>z2+1.5 and (R&edge).sum()>.3*R.sum() and spill(r,R,t)>.35:
                    q=D.copy();q[k]=99;lab[R]=(q.argmin(0)+1)[R]
    lab[~IN]=0;_,(a,c)=nd.distance_transform_edt(lab==0,return_indices=True);lab=lab[a,c]
    for it in range(3):
        for k in np.unique(lab):
            L,nn=nd.label(lab==k)
            for t in range(1,nn+1):
                R=L==t
                if (R&IN).sum()*G*G<(.9*k1 if k<=n else 1.5):
                    ring=nd.binary_dilation(R)&~R
                    if ring.any():lab[R]=np.bincount(lab[ring]).argmax()
    ids=[k for k in np.unique(lab) if ((lab==k)&IN).any()];out=[];ref=np.zeros_like(Z);sl=np.zeros_like(Z);hit=np.zeros_like(IN)
    for k in ids:
        if k<=n:R=(lab==k)&IN;ref[R]=zz[k-1][R];sl[R]=slack(P[k-1]);hit|=R
    for p,k in polys_of(lab,ids,r['F'],r['x0'],r['y0'],H,W,.45):
        if k>n:continue
        c=P[k-1];u=np.array(p.exterior.coords);t=c[0]+c[1]*(u[:,0]-r['x0'])+c[2]*(u[:,1]-r['y0']);R=(lab==k)&IN
        out.append(back(r,p,c,min(t.max(),np.percentile(Z[R],99.5)+.1)))
    if not out:return None
    res=np.maximum(abs(ref-Z)-sl,0)[hit]
    return dict(parts=out,ok=float((res<.3).mean()),med=float(np.median(res)),share=float(hit.sum()/IN.sum()))
def align(q,P,z0):
    """地図の外周と点群のずれ（1m以内）。屋根の範囲がいちばん外周に収まり、外が低くなる位置をさがす。返り値：点群を動かす量"""
    a=q.min(0)-2.2;b=q.max(0)+2.2;g=.25;n=np.ceil((b-a)/g).astype(int)
    if n.max()>400:return np.zeros(2)
    m=((P[:,:2]>a)&(P[:,:2]<b)).all(1);p=P[m];ij=((p[:,:2]-a)/g).astype(int).clip(0,n-1);Z=np.full(n,np.nan);o=np.argsort(p[:,2]);Z[ij[o,0],ij[o,1]]=p[o,2]
    F=Polygon(q).buffer(0);X,Y=np.meshgrid(a[0]+(np.arange(n[0])+.5)*g,a[1]+(np.arange(n[1])+.5)*g,indexing='ij');IN=shapely.contains_xy(F,X,Y)
    if IN.sum()<60 or np.isnan(Z).mean()>.6:return np.zeros(2)
    zr=np.nanmedian(Z[IN]);Zn=np.nan_to_num(Z,nan=z0);U=(Zn>max(z0+1.5,zr-2.5))&(Zn<zr+3.5);O=nd.binary_dilation(IN,np.ones((3,3)),iterations=3)&~IN;OI=IN&~nd.binary_erosion(IN,np.ones((3,3)),iterations=2);best=None;s0=0
    for dx in range(-4,5):
        for dy in range(-4,5):
            if dx*dx+dy*dy>13:continue
            V=np.roll(U,(-dx,-dy),(0,1));s=V[OI].mean()*1.2-V[O].mean()
            if dx==dy==0:s0=s
            s-=.012*math.hypot(dx,dy)
            if best is None or s>best[0]:best=(s,dx,dy)
    return np.array([-best[1],-best[2]])*g if best[0]>s0+.05 else np.zeros(2)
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
    sh=align(q,P,b);P=P+[sh[0],sh[1],0]
    if roofs:roofs=[g+[sh[0],sh[1],0] for g in roofs]
    r=raster(q,P)
    if r is None or r['cov']<.35:return (None,None,'点が足りない')+((None,) if want else ())
    k,ps,w=decide_pc(r,b,t,h);sc=Q.score(r,ps if k else None,b,t);L=from_lod2(r,roofs) if roofs else None
    if L and L['ok']>=.8:
        s2=Q.score(r,L['parts'],b,t)
        if not k or s2[0]<=sc[0]+.03:k,ps,w,sc='L',L['parts'],'',s2
    import sys
    fc=Q.facing(r,ps,b,sys.modules[__name__]) if want and k else None
    return (k,ps,w)+(((*sc,fc),) if want else ())

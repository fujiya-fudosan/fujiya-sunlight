import sys; sys.path.insert(0,'/home/claude/h'); from rp import *; import pickle,cv2,collections; from scipy import ndimage as ni; from scipy.spatial import cKDTree; from shapely.geometry import Polygon,MultiPolygon,MultiPoint; from shapely.ops import unary_union,linemerge; from shapely.validation import make_valid
d=pickle.load(open('/home/claude/h/deck.pkl','rb')); W,H,x0,y0=d['W'],d['H'],d['x0'],d['y0']; G=.5; lab=d['lab']; sz=np.r_[0,d['sz']]
keepL=[int(np.argmax(sz)),63,102,137,184,3161]
# 中心線を間引いて、12m ごとの区切りを作る
Ls=sorted((f['L'] for f in F),key=lambda l:-l.length); pts=[];key=[]
for li,L in enumerate(Ls):
    t=cKDTree(pts) if pts else None
    for s in np.arange(1,L.length,3.):
        p=L.interpolate(s)
        if t is not None and t.query((p.x,p.y))[0]<11: continue
        pts.append((p.x,p.y)); key.append(li*10000+int(s//12))
tr=cKDTree(pts); key=np.array(key)

CJ,CI=d['cell']//(W),d['cell']%W; gfull=d['g']; ALL=[]; WF,HF,X0,Y0=W,H,x0,y0; TS=2400; MG=140
kq=np.isin(lab,keepL)
def poly(mask,ox,oy,eps):
    cs,hi=cv2.findContours(mask.astype(np.uint8),cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE); out=[]
    for a,cc in enumerate(cs):
        if hi[0][a][3]>=0 or len(cc)<4: continue
        P=Polygon(cc[:,0]).buffer(0)
        b=hi[0][a][2]
        while b>=0:
            if len(cs[b])>=12: P=P.difference(Polygon(cs[b][:,0]).buffer(-.5))
            b=hi[0][b][0]
        out.append(P.buffer(.5,join_style=2))
    if not out: return None
    P=unary_union(out).simplify(eps/G); from shapely.affinity import affine_transform; return affine_transform(P,[G,0,0,G,x0+(ox+.5)*G,y0+(oy+.5)*G])

from shapely.prepared import prep
for TJ in range(0,HF,TS):
  for TI_ in range(0,WF,TS):
    a0,a1,b0,b1=max(0,TJ-MG),min(HF,TJ+TS+MG),max(0,TI_-MG),min(WF,TI_+TS+MG); t=(CJ>=a0)&(CJ<a1)&(CI>=b0)&(CI<b1)
    if (t&kq).sum()<200: continue
    H,W=a1-a0,b1-b0; x0,y0=X0+b0*G,Y0+a0*G; cell_=(CJ[t]-a0)*W+CI[t]-b0; Kq=kq[t]; dz,dt=d['z'][t],d['top'][t]
    jj_=(np.arange(a0,a1)//20); ii_=(np.arange(b0,b1)//20); gz=gfull[np.ix_(jj_,ii_)].astype(np.float32)
    cs,zs=cell_[Kq],dz[Kq]; o=np.argsort(zs); Z=np.full(H*W,np.nan,np.float32); Z[cs[o]]=zs[o]; Z=Z.reshape(H,W); M=~np.isnan(Z)
    # 車などで欠けた所を埋める（小さな穴・1.5m以内のすき間）。縁は1升ぶん外へ
    C=ni.binary_closing(M,iterations=3); fil=ni.binary_fill_holes(C); hl,hn=ni.label(fil&~C); hs=ni.sum(np.ones_like(hl),hl,range(1,hn+1)); C|=np.isin(hl,np.flatnonzero(np.r_[0,hs]<160)[1:] if hn else [])
    C=ni.binary_opening(C,iterations=2); C=ni.binary_dilation(C)
    idx=ni.distance_transform_edt(~M,return_distances=False,return_indices=True); Zf=Z[tuple(idx)]; zt_=np.where(M,Z,-1e9); far=(~M)&(ni.distance_transform_edt(~M)>1.5); Zf=np.where(far,ni.maximum_filter(zt_,25),Zf); Zf=np.where(Zf<-1e8,Z[tuple(idx)],Zf); Zf=ni.median_filter(Zf,5); M=C; del idx
    print('面積',M.sum()/4)
    # 高さの段差で分ける：段差のある隣どうしはつなげない（細い線を抜いてラベル付けし、あとで戻す）
    gx=np.zeros_like(M); st=.45
    s=(np.abs(np.diff(Zf,axis=1))>st)&M[:,1:]&M[:,:-1]; gx[:,1:]|=s; s=(np.abs(np.diff(Zf,axis=0))>st)&M[1:]&M[:-1]; gx[1:]|=s
    R,n=ni.label(M&~gx); ix=ni.distance_transform_edt(R==0,return_distances=False,return_indices=True); Rf=R[tuple(ix)]*M; rs=np.bincount(Rf.ravel(),minlength=n+1); small=rs<240; Rf[small[Rf]]=0; print('ひと続きの面',(~small[1:]).sum())
    jj,ii=np.nonzero(Rf); xx=x0+(ii+.5)*G; yy=y0+(jj+.5)*G; dist,k=tr.query(np.c_[xx,yy]); ok=dist<45
    bins=key[k]; pid=Rf[jj,ii].astype(np.int64)*10**9+bins; uq,inv=np.unique(pid[ok],return_inverse=True); PL=np.zeros((H,W),np.int32); PL[jj[ok],ii[ok]]=inv+1; print('区切り',len(uq))
    # 側壁の高さ：縁のまわりの点のいちばん高い所
    top=np.full(H*W,-1e9,np.float32); np.maximum.at(top,cell_,dt); top=top.reshape(H,W)
    Zd=np.where(Rf>0,Zf,-1e9)
    sl=ni.find_objects(PL); rsl=ni.find_objects(Rf); regB={}
    from shapely.prepared import prep
    from shapely.strtree import STRtree
    # 縁の線：ひと続きの面ごとに外周を作る
    pieces=[]; DEPTH=2.0
    cell_pts=collections.defaultdict(list)
    import math
    raw=None
    def raws(b):
        return load(b)
    low={}
    for n_,s in enumerate(sl,1):
        if s is None: continue
        j0,j1,i0,i1=max(0,s[0].start-8),min(H,s[0].stop+8),max(0,s[1].start-8),min(W,s[1].stop+8); m0=PL[j0:j1,i0:i1]==n_
        Mw=M[j0:j1,i0:i1]; lw,ln=ni.label(Mw&~gx[j0:j1,i0:i1]); 
        if ln==0: continue
        iw=ni.distance_transform_edt(lw==0,return_distances=False,return_indices=True); lw=lw[tuple(iw)]*Mw; Zw=Zf[j0:j1,i0:i1]; cnt=np.bincount(lw[m0],minlength=ln+1)
        big=[l for l in range(1,ln+1) if cnt[l]>=40]
        for l in range(1,ln+1): # 小さい切れはしは、近い面にまとめる
            if 0<cnt[l]<40 and big: lw[(lw==l)&m0]=big[int(np.argmin([abs(np.median(Zw[lw==k])-np.median(Zw[lw==l])) for k in big]))]
        for l in big:
            m=m0&(lw==l)
            r=l; reg=lw==l; z=float(np.median(Zf[j0:j1,i0:i1][m])); gg=float(np.median(gz[j0:j1,i0:i1][m]))
            p=poly(ni.binary_dilation(m)&reg,i0,j0,.3); 
            if p is None: continue
            rp=poly(reg,i0,j0,.3); edge=rp.boundary.intersection(poly(m,i0,j0,.3).buffer(.6)); win=Polygon([(x0+i0*G+.6,y0+j0*G+.6),(x0+i1*G-.6,y0+j0*G+.6),(x0+i1*G-.6,y0+j1*G-.6),(x0+i0*G+.6,y0+j1*G-.6)]); edge=edge.intersection(win)
            if edge.geom_type=='MultiLineString': edge=linemerge(edge)
            walls=[]; ups=[]; E=[e for e in (edge.geoms if hasattr(edge,'geoms') else [edge]) if e.geom_type=='LineString' and e.length>1]
            for e in E:
                hs=[]; up=0; q=np.arange(.25,e.length,.5)
                for t in q:
                    a=e.interpolate(t); i=int((a.x-x0)/G)-i0; j=int((a.y-y0)/G)-j0; w=slice(max(0,j-2),j+3),slice(max(0,i-2),i+3)
                    o=(lw[w]>0)&(lw[w]!=l)&(Zw[w]>z+.6)
                    if o.any(): up+=1; continue
                    v=top[j0:j1,i0:i1][w]; v=v[(v>z-.5)&(v<z+9)]; hs.append(v.max()-z if len(v) else 0)
                if up>len(q)*.5: ups.append(e); continue # 隣に、より高い路面がある側
                hh=float(np.percentile(hs,45)) if hs else 0
                walls.append((e,min(8.,max(.9,hh)),e.length))
            B=p.bounds; x=load((B[0]-2,B[1]-2,B[2]+2,B[3]+2)); x=x[(x[:,2]<z-4.5)&(x[:,2]>z-11.5)&(x[:,2]>gg+4.5)&(x[:,3]!=2)]
            ii2=((x[:,0]-x0)/G).astype(int).clip(0,W-1); jj2=((x[:,1]-y0)/G).astype(int).clip(0,H-1); x=x[~(M[jj2,ii2]&(np.abs(Zf[jj2,ii2]-x[:,2])<6))]; lo=[]
            import shapely
            for e,_,_ in walls:
                if e.length<4: continue
                y=x[shapely.distance(shapely.points(x[:,:2]),e)<1.6] if len(x) else x
                if len(y)<10: lo.append((0,0,0)); continue
                cov=len(set(np.round(shapely.line_locate_point(e,shapely.points(y[:,:2]))).astype(int)))/e.length; lo.append((cov,float(np.percentile(y[:,2],8)),float(np.percentile(y[:,2],92))))
            pieces.append(dict(r=r,b=int(uq[n_-1]%10**9),p=p,z=z,g=gg,w=walls,lo=lo,ups=ups))


    for p in pieces:
        q=p['p'].centroid; i,j=(q.x-X0)/G,(q.y-Y0)/G
        if TI_<=i<TI_+TS and TJ<=j<TJ+TS: p['r']=(TJ,TI_,p['r']); ALL.append(p)
    print(TJ,TI_,len(ALL),flush=True)
pieces=ALL
print('立体',len(pieces),'うち下の層の候補',sum(1 for p in pieces if p['lo'] and min(q[0] for q in p['lo'])>.35))
pickle.dump(pieces,open('/home/claude/h/pieces.pkl','wb'))
w=np.array([x[1] for p in pieces for x in p['w']]); print('側壁の高さ',np.percentile(w,[5,25,50,75,95]).round(1)); h=np.array([p['z']-p['g'] for p in pieces]); print('路面の高さ',np.percentile(h,[2,25,50,75,98]).round(1))

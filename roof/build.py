# 1km区画（8桁）1つ分：建物データ＋点群＋LOD2 → roof/<500m区画>.json
import json,math,os,sys,zipfile,urllib.request,time,gzip,re,collections,multiprocessing as mp
import numpy as np,shapely
from pyproj import Transformer
from shapely.geometry import shape,box
import mapbox_vector_tile as mvt,xml.etree.ElementTree as ET
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)));import rooflib as L
T=Transformer.from_crs(4326,6677,always_xy=True).transform;TI=Transformer.from_crs(6677,4326,always_xy=True).transform
S3='https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/'
def get(u,dst=None):
    for k in range(6):
        try:
            if dst:urllib.request.urlretrieve(u,dst);return True
            return urllib.request.urlopen(u,timeout=180).read()
        except urllib.error.HTTPError as e:
            if e.code in(403,404):return None
        except Exception as e:print('再試行',u.split('/')[-1],type(e).__name__,flush=True)
        time.sleep(4*(k+1))
    raise RuntimeError(u)
def sheets(area):
    z=14;n=2**z;x0,y0,x1,y1=area.bounds;c=[TI(a,b) for a in(x0,x1) for b in(y0,y1)];sh={}
    tx=[int((a[0]+180)/360*n) for a in c];ty=[int((1-math.asinh(math.tan(math.radians(a[1])))/math.pi)/2*n) for a in c]
    for x in range(min(tx),max(tx)+1):
        for y in range(min(ty),max(ty)+1):
            b=get(f'{S3}Vectortile/23ku/lp/{z}/{x}/{y}.pbf')
            if not b:continue
            try:b=gzip.decompress(b)
            except Exception:pass
            for ly in mvt.decode(b,default_options={'y_coord_down':True}).values():
                e=ly['extent']
                def ll(a):return np.array(T((x+a[:,0]/e)/n*360-180,np.degrees(np.arctan(np.sinh(math.pi*(1-2*(y+a[:,1]/e)/n)))))).T
                for f in ly['features']:
                    if 'Polygon' in f['geometry']['type'] and f['properties'].get('MESH_NO') and shapely.transform(shape(f['geometry']),ll).buffer(0).intersects(area):sh[f['properties']['MESH_NO']]=f['properties'].get('URL')
    return sorted(sh)
def load(k,bb):
    p=f'/tmp/{k}.zip'
    if not get(f'{S3}lp/{k}.zip',p):print('点群なし',k);return None
    with zipfile.ZipFile(p) as Z:las=Z.extract([a for a in Z.namelist() if a.lower().endswith('.las')][0],'/tmp')
    os.remove(p);h=open(las,'rb').read(400);off=int.from_bytes(h[96:100],'little');rl=int.from_bytes(h[105:107],'little');c=int.from_bytes(h[107:111],'little');s=np.frombuffer(h[131:179],'<f8')
    m=np.memmap(las,np.uint8,'r',off,(c,rl));A=[]
    for a in range(0,c,3000000):
        b=np.asarray(m[a:a+3000000,:16]);b=b[(b[:,15]&31)!=3];v=b[:,:12].copy().view('<i4').reshape(-1,3)*s[:3]+s[3:]
        v=v[(v[:,0]>bb[0])&(v[:,0]<bb[2])&(v[:,1]>bb[1])&(v[:,1]<bb[3])];A.append(thin(v))
    del m;os.remove(las);return thin(np.concatenate(A))
def thin(v): # 12.5cmのますごとに、いちばん高い点だけ残す
    if not len(v):return v
    k=np.floor(v[:,0]*8).astype(np.int64)*(1<<24)+np.floor(v[:,1]*8).astype(np.int64)+(1<<23);s=np.lexsort((-v[:,2],k));k=k[s];return v[s][np.r_[True,k[1:]!=k[:-1]]]
def lod2(code,bl):
    want={b['i'] for b in bl if b.get('l2')};out={}
    for w in sorted({b['w'] for b in bl if b.get('l2')}):
        c=json.loads(get(f'https://api.plateauview.mlit.go.jp/datacatalog/citygml/{w}') or '{"cities":[]}')['cities']
        for f in (c[0]['files'].get('bldg',[]) if c else []):
            if f['code']!=code:continue
            p=f'/tmp/{w}.gml';get(f['url'],p)
            for _,el in ET.iterparse(p):
                if not el.tag.endswith('}Building'):continue
                m=re.search(r'>(\d{5}-bldg-\d+)<',ET.tostring(el,encoding='unicode'))
                if m and m[1] in want:
                    R=[]
                    for r in el.iter():
                        if r.tag.endswith('}RoofSurface'):
                            for g in r.iter():
                                if g.tag.endswith('}exterior'):
                                    t=next((e.text for e in g.iter() if e.tag.endswith('}posList')),None)
                                    if t:
                                        v=np.array(t.split(),float).reshape(-1,3)[:-1];x,y=T(v[:,1],v[:,0]);R.append(np.c_[x,y,v[:,2]])
                    if R:out[m[1]]=R
                el.clear()
            os.remove(p)
    print('LOD2 対象',len(want),'取得',len(out),flush=True);return out
def one(j):
    b,q=j;X,cx,cy,idx=PT
    a=q.min(0)-3.5;c=q.max(0)+3.5;I=[]
    for i in range(int((a[0]-cx)//20),int((c[0]-cx)//20)+1):
        for k in range(int((a[1]-cy)//20),int((c[1]-cy)//20)+1):
            s=idx.get(i*1000+k)
            if s:I.append(X[s[0]:s[1]])
    if not I:return b['i'],None,None,'点群の範囲外',None
    P=np.concatenate(I);o=q.mean(0);P=P[((P[:,:2]>a)&(P[:,:2]<c)).all(1)]-[o[0],o[1],0]
    R=LD.get(b['i']);R=[g-[o[0],o[1],0] for g in R] if R else None
    try:kd,ps,w,sc=L.decide(q-o,P,b['b'],b['t'],b.get('h') or 0,R,True)
    except Exception as e:return b['i'],None,None,'エラー '+type(e).__name__+str(e)[:60],None
    if not kd:return b['i'],None,None,w,sc
    out=[]
    for d in ps:
        x,y=TI(d['xy'][:,0]+o[0],d['xy'][:,1]+o[1]);out.append((x,y,d['top'],d.get('z')))
    return b['i'],kd,out,'',sc
def main(code,site,outd):
    global PT,LD;os.makedirs(outd+'/roof',exist_ok=True);fs=[f for f in sorted(os.listdir(site)) if f.startswith(code)];files={f:json.load(open(f'{site}/{f}')) for f in fs};bl=[b for v in files.values() for b in v]
    seen={};
    for b in bl:seen.setdefault(b['i'],b)
    Q={i:np.array(T(*np.array(b['g'][0][:-1] if b['g'][0][0]==b['g'][0][-1] else b['g'][0]).T)).T for i,b in seen.items()}
    if len(seen)<3:print('建物がほとんどない区画');return
    al=np.concatenate(list(Q.values()));bb=[*(al.min(0)-5),*(al.max(0)+5)];sh=sheets(box(*bb));print(code,'建物',len(seen),'図郭',len(sh),flush=True)
    A=[v for v in (load(k,bb) for k in sh) if v is not None]
    if not A:print('点群なし');return
    X=np.concatenate(A);del A;cx,cy=bb[0]-1,bb[1]-1;k=(((X[:,0]-cx)//20).astype(int)*1000+((X[:,1]-cy)//20).astype(int));s=np.argsort(k,kind='stable');X=X[s];k=k[s];e=np.flatnonzero(np.r_[True,k[1:]!=k[:-1],True]);idx={int(k[a]):(a,b) for a,b in zip(e,e[1:])}
    PT=(X,cx,cy,idx);LD=lod2(code,bl);print('点',len(X),flush=True);why=collections.Counter();res={};qual=[]
    with mp.get_context('fork').Pool(os.cpu_count()) as pool:
        for i,kd,o,w,sc in pool.imap_unordered(one,[(seen[i],Q[i]) for i in seen],chunksize=20):
            why[kd or w]+=1;b=seen[i];st=max([math.degrees(math.atan(math.hypot(p[3][1],p[3][2]))) for p in o if p[3]] or [0]) if kd else 0
            if sc:qual.append([i,b['w'],b.get('k'),kd or w,*[round(v,2) for v in sc[:3]],round(st),None if sc[3] is None else round(sc[3],2)])
            if kd:res[i]=(kd,o)
    for f,v in files.items():
        o0=[round(v[0]['g'][0][0][0],3),round(v[0]['g'][0][0][1],3)] if v else [0,0];B={}
        for b in v:
            if b['i'] not in res:continue
            kd,ps=res[b['i']];P=[]
            for x,y,top,z in ps:
                ix=np.round((x-o0[0])*1e6).astype(int);iy=np.round((y-o0[1])*1e6).astype(int);d=[int(ix[0]),int(iy[0])]
                for a in range(1,len(ix)):d+=[int(ix[a]-ix[a-1]),int(iy[a]-iy[a-1])]
                P.append([round((top-b['b'])*100),[round((z[0]-b['b'])*100),round(z[1]*1000),round(z[2]*1000)] if z else 0,d])
            B[b['i']]=[1 if kd=='L' else 0,P]
        json.dump({'o':o0,'b':B},open(f'{outd}/roof/{f}','w'),separators=(',',':'))
    json.dump({'code':code,'n':len(seen),'why':why,'sheets':sh,'q':qual},open(f'{outd}/stat-{code}.json','w'),ensure_ascii=False);print(code,dict(why))
if __name__=='__main__':main(*sys.argv[1:4])

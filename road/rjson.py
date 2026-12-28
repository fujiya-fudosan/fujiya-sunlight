import sys; sys.path.insert(0,'/home/claude/h'); from rp import *; import pickle,collections,gzip
P=pickle.load(open('pieces2.pkl','rb')); UP=pickle.load(open('up.pkl','rb')); out=collections.OrderedDict(); DEP=2.0; na=nw=0
def ring(g): c=[TI(*q) for q in list(g.exterior.coords)[:-1]]; return [[round(a,6 if 0 else 7),round(b,7)] for a,b in c]
def polys(g): return [a for a in getattr(g,'geoms',[g]) if a.geom_type=='Polygon' and a.area>.3]
import numpy as np; from scipy.spatial import cKDTree
W=[(e.interpolate(.5,normalized=True),h) for p in P for e,h,_ in p['w']]; tw=cKDTree([(a.x,a.y) for a,_ in W]); hh=np.array([h for _,h in W]); zz=np.array([p['z'] for p in P for _ in p['w']])
n=0
for p in P: # 側壁の高さは、前後25m・同じ側の中央値にそろえる
    v=[]
    for e,h,l in p['w']: a=W[n][0]; k=[i for i in tw.query_ball_point((a.x,a.y),25) if abs(zz[i]-p['z'])<1.5 and W[i][0].distance(e)<26 and (W[i][0].distance(a)<14 or l>6)]; v.append((e,float(np.median(hh[[i for i in k if abs(hh[i]-h)<2.5]])),l)); n+=1
    p['w']=v
for p in P:
    q=p['p'].centroid; k=(int(q.x//60),int(q.y//60)); o=out.setdefault(k,{'g':[],'p':[]}); o['g'].append(p['g']); add=lambda g,b,t:[o['p'].append([ring(a.simplify(.25)),round(b,1),round(t,1)]) for a in polys(g)]
    z=p['z']
    for a in polys(p['p']):
        # 穴のある床板は、穴を通る線で分けて単純な多角形にする
        from shapely.geometry import box
        if a.interiors:
            cx=a.interiors[0].centroid.x; b=a.bounds; add(a.intersection(box(b[0],b[1],cx,b[3])).buffer(0),z-DEP,z); add(a.intersection(box(cx,b[1],b[2],b[3])).buffer(0),z-DEP,z)
        else: add(a,z-DEP,z)
    if p['ext'] is not None: add(p['ext'],z-DEP,z)
    from shapely.ops import unary_union
    p['w']=[(a,h,l) for e,h,l in p['w'] for a in [e.difference(unary_union([g.buffer(4) for zz_,g in UP.values() if abs(zz_-z)<2.5]))] for a in getattr(a,'geoms',[a]) if a.length>1]
    for e,h,_ in p['w']: add(e.simplify(.8).buffer(.15,cap_style=2,join_style=2),z-.2,z+h); nw+=1
    if p['low']:
        a,b=p['low']; add(p['p'],a-DEP,a)
        for e,h,_ in p['w']: add(e.simplify(.8).buffer(.15,cap_style=2,join_style=2),a-.2,b)
# 高架の上の建物：足元の床板を足し、まわりの側壁（穴のふち）を外す
for i,(z,g) in UP.items():
    q=g.centroid; o=min(out.values(),key=lambda o:(o['p'][0][0][0][0]-TI(q.x,q.y)[0])**2+(o['p'][0][0][0][1]-TI(q.x,q.y)[1])**2); o['p'].append([ring(g.buffer(1.5,join_style=2).simplify(.25)),round(z-DEP,1),round(z,1)])
J={'v':1,'up':{i:z for i,(z,g) in UP.items()},'src':'東京都デジタルツイン実現プロジェクト 区部点群データ（CC BY 4.0）・国土地理院 道路中心線','r':[{'i':f'road-{n}','b':round(min(o['g']),1),'p':o['p']} for n,o in enumerate(out.values())]}
s=json.dumps(J,ensure_ascii=False,separators=(',',':')); open('/home/claude/fujiya-sunlight/app/media/shutoko.json','w').write(s); print(len(J['r']),'区間',sum(len(o['p']) for o in J['r']),'部品',len(s)//1000,'KB gz',len(gzip.compress(s.encode()))//1000)

import sys; sys.path.insert(0,'/home/claude/h'); from rp import *; import pickle,os; from shapely.geometry import Polygon; from shapely.strtree import STRtree; from shapely.ops import unary_union
P=pickle.load(open('pieces2.pkl','rb')); tr=STRtree([p['p'] for p in P]); up={}
BB=[min(p['p'].bounds[0] for p in P),min(p['p'].bounds[1] for p in P),max(p['p'].bounds[2] for p in P),max(p['p'].bounds[3] for p in P)]
for f in glob.glob('/home/claude/site/bldg/*.json'):
    for b in json.load(open(f)):
        x,y=T(*b['g'][0][0])
        if not(BB[0]-50<x<BB[2]+50 and BB[1]-50<y<BB[3]+50) or b['i'] in up: continue
        g=Polygon([T(*q) for q in b['g'][0]]).buffer(0); k=[i for i in tr.query(g.buffer(2.5)) if P[i]['p'].distance(g)<2.5]
        if not k: continue
        u=unary_union([P[i]['p'] for i in k]).buffer(1.5).buffer(-1.5); 
        from shapely.geometry import MultiPolygon
        fu=unary_union([Polygon(a.exterior) for a in getattr(u,'geoms',[u])]); ov=fu.intersection(g).area/g.area
        if ov<.6: continue
        z=max((P[i]['z'] for i in k if P[i]['z']<b['t']-1.5),default=None)
        if z is None or b['t']-z>14 or z-b['b']<4: continue
        up[b['i']]=[round(z,1),g]; print(b['i'],b.get('s'),'路面',round(z-b['b'],1),'上端',round(b['t']-b['b'],1),'重なり',round(ov,2),'面積',round(g.area),[round(v,5) for v in b['g'][0][0][::-1]])
pickle.dump(up,open('up.pkl','wb'))

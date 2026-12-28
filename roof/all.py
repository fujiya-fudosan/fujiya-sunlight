import json,math,numpy as np
from roof import *
ds=json.load(open('lod2.json'));out={};rep=[]
for b in ds:
    q=np.array([T.transform(a[0],a[1]) for a in b['g']])-o
    if math.hypot(*q.mean(0))>140 or not b['l1']:continue
    r=build(b)
    if not r:rep.append((b['bid'],'面なし'));continue
    big=[p for p in r['parts'] if not p.get('low')]
    if not big:rep.append((b['bid'],'屋根なし'));continue
    A=sum(p['area'] for p in big);cov=A/r['F'].area
    ph=sum(p['area']*p['top'] for p in big)/A-r['z0'];bx=r['box']-r['z0']
    ok=cov>.6 and r['in30']>.6 and max(p['top'] for p in big)-r['z0']<bx*1.6+3
    rep.append((b['bid'],round(bx,1),b['h'],round(max(p['top'] for p in big)-r['z0'],1),round(ph,1),round(r['in30'],2),round(cov,2),len(big),ok,[round(float(v)) for v in q.mean(0)]))
    if not ok:continue
    L=[]
    for p in r['parts']:
        if p['top']-r['z0']<.8:continue
        g=[[round(v,8) for v in TI.transform(x+o[0],y+o[1])] for x,y in p['xy']]
        e=dict(g=g,t=round(p['top'],2))
        if abs(p['bx'])+abs(p['by'])>1e-6:x,y=p['xy'][0];e['z']=[g[0][0],g[0][1],round(p['a']+p['bx']*x+p['by']*y,3),round(p['bx'],4),round(p['by'],4)]
        L.append(e)
    out[b['bid']]=L
json.dump(out,open('roofs.json','w'),separators=(',',':'))
print(len(rep),'採用',len(out),'部分',sum(map(len,out.values())))
for r in rep:
    if len(r)<4 or not r[8]:print('除外',r)
R=[r for r in rep if len(r)>4 and r[8]];d=np.array([r[3]-r[1] for r in R]);print('最高-箱',np.percentile(d,[5,25,50,75,95]).round(2));d=np.array([r[4]-r[1] for r in R]);print('平均-箱',np.percentile(d,[5,25,50,75,95]).round(2))
for r in sorted(R,key=lambda r:-abs(r[4]-r[1]))[:14]:print(r)

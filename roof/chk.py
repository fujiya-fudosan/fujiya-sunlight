from roof import *;import sys
d={b['bid'].split('-')[-1]:b for b in json.load(open('lod2.json'))};t=[]
for k in sys.argv[1:]:
    r=build(d[k]);Z=r['Z'];z0=r['z0'];lab=r['lab'];S=max(1,int(300/max(Z.shape)))
    a=cv2.applyColorMap(((Z-z0)/16*255).clip(0,255).astype(np.uint8),cv2.COLORMAP_TURBO)
    c=np.random.RandomState(1).randint(60,255,(99,3)).astype(np.uint8);c[0]=0;m=c[lab.clip(0,98)]
    f=np.zeros_like(a);H,W=Z.shape;x0,y0,_,_=r['F'].bounds
    for p in r['parts']:cv2.fillPoly(f,[((np.array(p['xy'])-[x0-1,y0-1])/G).astype(np.int32)],tuple(int(v) for v in cv2.applyColorMap(np.uint8([[min(255,max(0,(p['top']-z0)/16*255))]]),cv2.COLORMAP_TURBO)[0,0]))
    q=np.hstack([a,m,f])[::-1];q=cv2.resize(q,None,fx=S,fy=S,interpolation=0);cv2.putText(q,k+f" {r['in30']:.2f} n{len(r['parts'])}",(3,14),0,.45,(255,255,255),1)
    u=np.zeros((310,930,3),np.uint8);u[:q.shape[0],:q.shape[1]]=q[:310,:930];t.append(u)
cv2.imwrite('chk.png',np.vstack(t))

# 1か所のまわりの点群をそのまま取り出す（確認用）
import sys,os;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import build as B,numpy as np,zipfile
from shapely.geometry import box
lat,lng,R=map(float,sys.argv[1:4]);out=sys.argv[4];os.makedirs(out,exist_ok=True);cx,cy=B.T(lng,lat);bb=(cx-R,cy-R,cx+R,cy+R);A=[]
for k in B.sheets(box(*bb)):
    p=f'/tmp/{k}.zip';B.get(f'{B.S3}lp/{k}.zip',p)
    with zipfile.ZipFile(p) as Z:
        print(k,[ (i.filename,i.date_time[:3]) for i in Z.infolist()]);las=Z.extract([a for a in Z.namelist() if a.lower().endswith('.las')][0],'/tmp')
    h=open(las,'rb').read(400);off=int.from_bytes(h[96:100],'little');rl=int.from_bytes(h[105:107],'little');c=int.from_bytes(h[107:111],'little');s=np.frombuffer(h[131:179],'<f8');m=np.memmap(las,np.uint8,'r',off,(c,rl))
    for a in range(0,c,3000000):
        b=np.asarray(m[a:a+3000000]);v=b[:,:12].copy().view('<i4').reshape(-1,3)*s[:3]+s[3:];i=(abs(v[:,0]-cx)<R)&(abs(v[:,1]-cy)<R);A.append(np.c_[v[i]-[cx,cy,0],b[i,15]&31,b[i][:,28:34].copy().view('<u2').reshape(-1,3)>>8])
np.savez_compressed(out+'/spot.npz',a=np.concatenate(A).astype(np.float32));print(sum(map(len,A)))

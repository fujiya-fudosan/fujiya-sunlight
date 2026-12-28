import { chromium } from 'playwright-core'; import fs from 'fs';
const P=JSON.parse(fs.readFileSync('plan15.json')),R=JSON.parse(fs.readFileSync('../rfp/roofs.json')); const res={};
const br=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
for(const v of (process.argv[2]||'A,B,C').split(',')){
 const sc=JSON.parse(JSON.stringify(P.sc)); if(v!=='B'){delete sc.changes['13119-bldg-42642'];delete sc.changes['13119-bldg-42677'];}
 const cx=await br.newContext({viewport:{width:1300,height:850}}),pg=await cx.newPage(); pg.on('pageerror',e=>console.log('PAGEERR',e.message));
 await pg.route(/^https?:\/\/(?!localhost)/,r=>{const u=r.request().url();let f=null;const m=u.match(/unpkg\.com\/(three|maplibre-gl|fflate)@[^/]+\/(.*)$/);if(m)f='node_modules/'+m[1]+'/'+m[2].split('?')[0];if(f&&fs.existsSync(f))return r.fulfill({path:f,contentType:f.endsWith('.css')?'text/css':'text/javascript',headers:{'access-control-allow-origin':'*'}});return r.abort();});
 await pg.addInitScript(([sc,win,R])=>{localStorage.setItem('fujiya-sunlight-scenarios-v1',JSON.stringify([sc]));localStorage.setItem('fujiya-sunlight-windows-v1',JSON.stringify({_v:2,legacy:{},scopes:{[sc.id]:{[sc.added[0].id]:win}}}));if(R)window.__R=R;},[sc,P.win,v==='C'?R:null]);
 await pg.goto('http://localhost:8123/index.html'); await pg.waitForTimeout(2500);
 await pg.selectOption('#scenSelect',sc.id); await pg.waitForFunction(()=>window.__S?.buildings?.length>50,null,{timeout:90000}); await pg.waitForTimeout(5000);
 res[v]=await pg.evaluate(()=>({date:document.querySelector('input[type=date]')?.value,scen:__S.scenario?.name,n:__S.buildings.length,win:Object.values(__S.windows).flat().length,cards:[...document.querySelectorAll('#winList .win-card')].map(c=>c.innerText.replace(/\s+/g,' ').slice(0,230)),b:['13119-bldg-42642','13119-bldg-42564','13119-bldg-42558','13119-bldg-42511'].map(i=>{const b=__S.byId.get(i);return b?[i.slice(-5),b.H,b.parts?.length,b.deleted]:[i,null]}),wmode:__S.windowFmt}));
 
 for(const d of ['2026-12-22','2026-03-20']){ await pg.evaluate((d)=>{const e=document.querySelector('input[type=date]');e.value=d;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},d); await pg.waitForTimeout(2500);
  (res[v].d||={})[d]=await pg.evaluate(()=>[...document.querySelectorAll('#winList .win-card')].map(c=>{const t=c.innerText.replace(/\s+/g,' ');return [t.match(/(北西|南西|南東)[^ ]*/)?.[0],t.match(/窓に日が当たる時間[^）]*）|終日、[^ ]*/)?.[0],t.match(/\d+:\d\d[^a-z]{0,90}/)?.[0]]})); }
 await pg.evaluate(()=>{const e=document.querySelector('input[type=date]');e.value='2026-12-22';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
 for(const [n,z,p,br_,dx,dy] of [['s',19.5,55,20,0,-14],['w',19.7,58,75,-6,-12],['o',18.4,55,30,0,-15]]){await pg.evaluate(([z,p,b,dx,dy])=>{const t=__S.byId.get('plan-mxcnweahw9jn');__M.jumpTo({center:__S.proj.toLL(t.cx+dx,t.cy+dy),zoom:z,pitch:p,bearing:b})},[z,p,br_,dx,dy]);await pg.waitForTimeout(4000);await pg.screenshot({path:`n15_${v}_${n}.png`,clip:{x:380,y:0,width:920,height:850}});}
 await cx.close();}
fs.writeFileSync('n15.json',JSON.stringify(res,null,1)); await br.close();

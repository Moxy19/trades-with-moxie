// S.I.T "floor" lab: a floor = 2+ (or 3+) swing lows at about the same price (within 0.25 ATR); ceiling = mirror.
// floorBounce: buy the next touch of an unbroken floor (SL 0.5 ATR under it).
// floorFlip: after a candle closes 0.1 ATR under the floor ("past floor"), sell the first retest from below within 48 candles
// (SL 0.5 ATR above). Mirror for ceilings. Outcomes raced on 1m data, cost 0.05R.
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3),COST=+(process.env.COST||0.05),X=[0.25,0.5,1,2];
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
function race(m1,j,d,e,sl,up,max){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];const f=d>0?h-e:e-l,a=d>0?e-l:h-e;if(a>=sl)return 0;if(f>=up)return 1;}return -1;}
const T=()=>({n:0,w:X.map(()=>0),half:[[0,0],[0,0]]});
function add(t,m1,j,d,e,sl,max,half){const r=X.map(x=>race(m1,j,d,e,sl,x*sl,max));if(r.some(v=>v<0))return;t.n++;r.forEach((v,k)=>t.w[k]+=v);t.half[half][0]++;t.half[half][1]+=r[0];}
function fmt(t,days){if(t.n<15)return 'n'+t.n+' (too few)';const p=t.w.map(w=>w/t.n);const pf=X.map((x,k)=>((p[k]*(x-COST))/((1-p[k])*(1+COST))).toFixed(2));
 return `n${String(t.n).padEnd(5)}${(t.n/days).toFixed(1).padStart(5)}/d win@${X.join('/')}R ${p.map(v=>(100*v).toFixed(0).padStart(3)).join('/')}  PF ${pf.join('/')}  0.25R halves ${t.half.map(h=>h[0]?(100*h[1]/h[0]).toFixed(0):'-').join('/')}`;}
const tot={};
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));const days=m1.length/1440;
 console.log(`\n=== ${s} (${days.toFixed(0)} days). Coin flip win = ${X.map(x=>(100/(1+x)).toFixed(0)).join('/')}%`);
 for(const [tf,sec] of [['5m',300],['15m',900]]){const B=agg(m1,sec),A=atr(B,14),max=2880,F=2;
  const g={};for(const k of ['bounce2','bounce3','flip2','flip3'])g[k]=T();
  const levels=[];// {d:+1 floor/-1 ceiling, px, touches, last, state}
  for(let i=30;i<B.length-1;i++){const b=B[i],a=A[i-1],half=i<B.length/2?0:1,j0=idx.get(b[0]);if(j0==null)continue;
   for(const L of levels){if(L.state==='dead')continue;if(i-L.last>576){L.state='dead';continue;}
    if(L.state==='live'&&i>L.last+F){const touch=L.d>0?b[3]<=L.px:b[2]>=L.px;
     if(touch){let jj=j0;while(jj<m1.length&&(L.d>0?m1[jj][3]>L.px:m1[jj][2]<L.px))jj++;const sl=0.5*a;
      if(L.touches>=2)add(g.bounce2,m1,jj+1,L.d,L.px,sl,max,half);if(L.touches>=3)add(g.bounce3,m1,jj+1,L.d,L.px,sl,max,half);L.state='used';}}
    if((L.state==='live'||L.state==='used')&&(L.d>0?b[4]<L.px-0.1*a:b[4]>L.px+0.1*a)){L.state='flipped';L.fl=i;continue;}
    if(L.state==='flipped'&&i>L.fl){if(i-L.fl>48){L.state='dead';continue;}const d=-L.d;
     if(d<0?b[2]>=L.px:b[3]<=L.px){let jj=j0;while(jj<m1.length&&(d<0?m1[jj][2]<L.px:m1[jj][3]>L.px))jj++;const sl=0.5*a;
      if(L.touches>=2)add(g.flip2,m1,jj+1,d,L.px,sl,max,half);if(L.touches>=3)add(g.flip3,m1,jj+1,d,L.px,sl,max,half);L.state='dead';}}}
   // swing confirmed at bar k=i-F (F candles each side)
   const k=i-F;let isL=true,isH=true;for(let q=k-F;q<=k+F;q++){if(q===k)continue;if(B[q][3]<=B[k][3])isL=false;if(B[q][2]>=B[k][2])isH=false;}
   for(const [ok,d,px] of [[isL,1,B[k][3]],[isH,-1,B[k][2]]]){if(!ok)continue;
    const L=levels.find(L=>L.d===d&&(L.state==='live')&&Math.abs(L.px-px)<=0.25*a&&i-L.last<=576);
    if(L){L.px=(L.px*L.touches+px)/(L.touches+1);L.touches++;L.last=i;}else levels.push({d,px,touches:1,last:i,state:'live'});}
   if(levels.length>300)levels.splice(0,levels.length-300);}
  for(const k in g){console.log(tf.padEnd(4),k.padEnd(8),fmt(g[k],days));const tk=tf+' '+k;tot[tk]=tot[tk]||{...T(),days};const t=tot[tk];t.n+=g[k].n;g[k].w.forEach((v,q)=>t.w[q]+=v);for(const h of [0,1]){t.half[h][0]+=g[k].half[h][0];t.half[h][1]+=g[k].half[h][1];}}}}
if(syms.length>1){console.log(`\n=== ALL ${syms.length} markets`);for(const k in tot)console.log(k.padEnd(12),fmt(tot[k],tot[k].days));}

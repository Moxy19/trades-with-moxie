// "Pressure Flow Pro" (TradingView, [Thomas] / [Viprasol]) rules on Deriv synthetics.
// Trend: EMA21>EMA50 and close>EMA21 (mirror for sells). Trigger: close beyond prior 20-bar high/low (break) OR sweep
// (wick beyond, close back inside; Viprasol: close in top/bottom 40%). Candle pressure: body >= 0.45 of range, same colour.
// Volume filter passes (no volume on synthetics, as the authors say). Cooldown 8 bars. Entry at close, SL 1.2 ATR(14), TP 1R/2R.
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3),COST=+(process.env.COST||0.05),X=[0.25,0.5,1,2];
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
function ema(B,n){const e=[];let v=B[0][4];for(const b of B){v+=(b[4]-v)*2/(n+1);e.push(v);}return e;}
function race(m1,j,d,e,sl,up,max){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];const f=d>0?h-e:e-l,a=d>0?e-l:h-e;if(a>=sl)return 0;if(f>=up)return 1;}return -1;}
const T=()=>({n:0,w:X.map(()=>0),half:[[0,0],[0,0]]});
function add(t,m1,j,d,e,sl,max,half){const r=X.map(x=>race(m1,j,d,e,sl,x*sl,max));if(r.some(v=>v<0))return;t.n++;r.forEach((v,k)=>t.w[k]+=v);t.half[half][0]++;t.half[half][1]+=r[2];}
function fmt(t,days){if(t.n<15)return 'n'+t.n+' (too few)';const p=t.w.map(w=>w/t.n);const pf=X.map((x,k)=>((p[k]*(x-COST))/((1-p[k])*(1+COST))).toFixed(2));
 return `n${String(t.n).padEnd(5)}${(t.n/days).toFixed(1).padStart(6)}/d win@${X.join('/')}R ${p.map(v=>(100*v).toFixed(0).padStart(3)).join('/')}  PF ${pf.join('/')}  1R halves ${t.half.map(h=>h[0]?(100*h[1]/h[0]).toFixed(0):'-').join('/')}`;}
const tot={};
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));const days=m1.length/1440;
 console.log(`\n=== ${s} (${days.toFixed(0)} days). Coin flip win = ${X.map(x=>(100/(1+x)).toFixed(0)).join('/')}%`);
 for(const [tf,sec] of [['1m',60],['5m',300],['15m',900],['1H',3600]]){const B=agg(m1,sec),A=atr(B,14),f=ema(B,21),sl=ema(B,50),max=Math.max(1440,sec/60*200),LB=20,CD=8;
  const g={breakT:T(),sweepT:T(),sweepV:T(),all:T()};let last=-1e9;
  for(let i=LB+50;i<B.length-1;i++){const b=B[i],rg=b[2]-b[3];if(!(rg>0))continue;const body=Math.abs(b[4]-b[1])/rg;
   let hi=-1e18,lo=1e18;for(let k=i-LB;k<i;k++){hi=Math.max(hi,B[k][2]);lo=Math.min(lo,B[k][3]);}
   const up=f[i]>sl[i]&&b[4]>f[i],dn=f[i]<sl[i]&&b[4]<f[i];let d=0,kind=null;
   if(up&&b[4]>b[1]&&body>=0.45){if(b[4]>hi){d=1;kind='breakT';}else if(b[3]<lo&&b[4]>lo){d=1;kind='sweepT';}}
   if(dn&&b[4]<b[1]&&body>=0.45){if(b[4]<lo){d=-1;kind='breakT';}else if(b[2]>hi&&b[4]<hi){d=-1;kind='sweepT';}}
   // Viprasol sweep: close location in top/bottom 40%, body not required
   let dv=0;if(up&&b[3]<lo&&b[4]>lo&&(b[4]-b[3])/rg>=0.6)dv=1;if(dn&&b[2]>hi&&b[4]<hi&&(b[2]-b[4])/rg>=0.6)dv=-1;
   const j=idx.get(b[0]+sec);if(j==null)continue;const half=i<B.length/2?0:1,S=1.2*A[i];
   if(dv)add(g.sweepV,m1,j,dv,b[4],S,max,half);
   if(d&&i-last>=CD){last=i;add(g[kind],m1,j,d,b[4],S,max,half);add(g.all,m1,j,d,b[4],S,max,half);}}
  for(const k in g){console.log(tf.padEnd(4),k.padEnd(7),fmt(g[k],days));const tk=tf+' '+k;tot[tk]=tot[tk]||{...T(),days};const t=tot[tk];t.n+=g[k].n;g[k].w.forEach((v,q)=>t.w[q]+=v);for(const h of [0,1]){t.half[h][0]+=g[k].half[h][0];t.half[h][1]+=g[k].half[h][1];}}}}
if(syms.length>1){console.log(`\n=== ALL ${syms.length} markets`);for(const k in tot)console.log(k.padEnd(11),fmt(tot[k],tot[k].days));}

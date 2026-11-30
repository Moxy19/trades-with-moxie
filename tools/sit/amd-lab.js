// AMD / Power of 3: Consolidation (N candles whose range <= K x ATR) -> Manipulation (a candle wicks beyond one side
// of the box and closes back inside, within 6 candles) -> Distribution (trade the other way; target = other side of box and beyond).
// Also the classic "session" AMD: Asian-style box = first 3h of the day (00:00-03:00 UTC = 02:00-05:00 SAST), sweep later, trade reversal.
// Control: same events but trading WITH the fake-out (continuation). Entry next 1m open, SL beyond the sweep wick + 0.1 ATR.
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3),COST=0.05,X=[0.25,0.5,1,2];
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
function race(m1,j,d,e,sl,up,max){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];const f=d>0?h-e:e-l,a=d>0?e-l:h-e;if(a>=sl)return 0;if(f>=up)return 1;}return -1;}
const T=()=>({n:0,w:X.map(()=>0),box:0,boxn:0,half:[[0,0],[0,0]]});
function add(t,m1,j,d,sl,max,half,other){if(!(sl>0))return;const e=m1[j][1];const r=X.map(x=>race(m1,j,d,e,sl,x*sl,max));if(r.some(v=>v<0))return;t.n++;r.forEach((v,k)=>t.w[k]+=v);t.half[half][0]++;t.half[half][1]+=r[2];
 if(other!=null){const dist=d>0?other-e:e-other;if(dist>0){const v=race(m1,j,d,e,sl,dist,max);if(v>=0){t.boxn++;t.box+=v;}}}}
function fmt(t,days){if(t.n<15)return 'n'+t.n+' (too few)';const p=t.w.map(w=>w/t.n);const pf=X.map((x,k)=>((p[k]*(x-COST))/((1-p[k])*(1+COST))).toFixed(2));
 return `n${String(t.n).padEnd(5)}${(t.n/days).toFixed(1).padStart(5)}/d win@${X.join('/')}R ${p.map(v=>(100*v).toFixed(0).padStart(3)).join('/')}  PF ${pf.join('/')}  1R halves ${t.half.map(h=>h[0]?(100*h[1]/h[0]).toFixed(0):'-').join('/')}${t.boxn?`  | reaches other side of box ${(100*t.box/t.boxn).toFixed(0)}%`:''}`;}
const tot={};
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));const days=m1.length/1440;
 console.log(`\n=== ${s} (${days.toFixed(0)}d) coin flip ${X.map(x=>(100/(1+x)).toFixed(0)).join('/')}%`);
 for(const [tf,sec] of [['5m',300],['15m',900]]){const B=agg(m1,sec),A=atr(B,14),N=12,max=2880;const g={amd:T(),amdControl:T()};let box=null;
  for(let i=N+20;i<B.length-1;i++){const half=i<B.length/2?0:1,a=A[i-1];
   if(!box){let hi=-1e18,lo=1e18;for(let k=i-N;k<i;k++){hi=Math.max(hi,B[k][2]);lo=Math.min(lo,B[k][3]);}if(hi-lo<=2.5*a)box={hi,lo,i,a};}
   if(box){if(i-box.i>6){box=null;continue;}const b=B[i],j=idx.get(b[0]+sec);if(j==null)continue;
    if(b[2]>box.hi&&b[4]<box.hi&&b[4]>box.lo){add(g.amd,m1,j,-1,b[2]-m1[j][1]+0.1*box.a,max,half,box.lo);add(g.amdControl,m1,j,1,m1[j][1]-box.lo+0.1*box.a,max,half,null);box=null;continue;}
    if(b[3]<box.lo&&b[4]>box.lo&&b[4]<box.hi){add(g.amd,m1,j,1,m1[j][1]-b[3]+0.1*box.a,max,half,box.hi);add(g.amdControl,m1,j,-1,box.hi-m1[j][1]+0.1*box.a,max,half,null);box=null;continue;}
    if(b[4]>box.hi||b[4]<box.lo)box=null;}}
  // session AMD on m1: box 00:00-03:00 UTC, then first sweep 03:00-12:00 UTC that closes (15m) back inside
  if(tf==='15m'){const S=g.session=T();for(let d0=Math.floor(m1[0][0]/86400)*86400;d0<m1.at(-1)[0];d0+=86400){let hi=-1e18,lo=1e18;
    for(const b of B)if(b[0]>=d0&&b[0]<d0+10800){hi=Math.max(hi,b[2]);lo=Math.min(lo,b[3]);}if(hi<0)continue;
    for(let i=0;i<B.length-1;i++){const b=B[i];if(b[0]<d0+10800||b[0]>=d0+43200)continue;const j=idx.get(b[0]+sec);if(j==null)break;const a=A[i];
     if(b[2]>hi&&b[4]<hi){add(S,m1,j,-1,b[2]-m1[j][1]+0.1*a,max,b[0]<(m1[0][0]+m1.at(-1)[0])/2?0:1,lo);break;}
     if(b[3]<lo&&b[4]>lo){add(S,m1,j,1,m1[j][1]-b[3]+0.1*a,max,b[0]<(m1[0][0]+m1.at(-1)[0])/2?0:1,hi);break;}
     if(b[4]>hi||b[4]<lo)break;}}}
  for(const k in g){console.log(tf.padEnd(4),k.padEnd(11),fmt(g[k],days));const tk=tf+' '+k;tot[tk]=tot[tk]||{...T(),days};const t=tot[tk];t.n+=g[k].n;g[k].w.forEach((v,q)=>t.w[q]+=v);t.box+=g[k].box;t.boxn+=g[k].boxn;for(const q of [0,1]){t.half[q][0]+=g[k].half[q][0];t.half[q][1]+=g[k].half[q][1];}}}}
if(syms.length>1){console.log(`\n=== ALL ${syms.length}`);for(const k in tot)console.log(k.padEnd(15),fmt(tot[k],tot[k].days));}

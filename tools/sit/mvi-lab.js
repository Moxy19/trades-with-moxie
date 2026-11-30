// Moxie Synthetic Intelligence - Volatility Engine v1 (spec PDF, 30 Nov 2026) on Deriv volatility indices.
// Features per spec: log returns, realised vol (50) / rolling median (200) = vol ratio regime, M=(EMA9-EMA21)/ATR14,
// D=(Close-EMA21)/ATR14, Z=(Close-SMA50)/SD50. Closed candles only, HTF aligned to last CLOSED 1H candle.
// Models (run independently):
//  mom  : spec candidate_signal: trend BULLISH (EMA9>EMA21 & M>0) and M>0.15 and -0.5<=D<=1.0 (mirror), regime not EXTREME.
//         'mom+HTF' also needs 1H trend the same way (golden rule).
//  mr   : mean reversion: previous Z beyond ±2 and now back inside ±2 (extension weakening), trade back toward SMA50; only when 1H trend not strongly against.
//  brk  : volatility expansion breakout: vol ratio < 0.75 on previous candle, close outside 20-candle range with M in the same direction.
// Signal on close, entry next candle open (1m), SL 1.5 ATR14, targets 0.25/0.5/1/2R, cost 0.05R. Cooldown 6 candles per model.
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3),COST=+(process.env.COST||0.05),X=[0.25,0.5,1,2];
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
const emaA=(x,n)=>{const e=[];let v=x[0];for(const y of x){v+=(y-v)*2/(n+1);e.push(v);}return e;};
function feats(B){const c=B.map(b=>b[4]),n=B.length,e9=emaA(c,9),e21=emaA(c,21),atr=[],sma=[],sd=[],rv=[],vr=[];let a=null;
 for(let i=0;i<n;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-c[i-1]),Math.abs(B[i][3]-c[i-1])):B[i][2]-B[i][3];a=a==null?tr:a+(tr-a)/14;atr.push(a);
  if(i>=49){let s=0,s2=0;for(let k=i-49;k<=i;k++){s+=c[k];s2+=c[k]*c[k];}const m=s/50;sma.push(m);sd.push(Math.sqrt(Math.max(1e-12,s2/50-m*m)));
   let r=0,r2=0;for(let k=i-49;k<=i;k++){const lr=Math.log(c[k]/c[k-1]||1);r+=lr;r2+=lr*lr;}rv.push(Math.sqrt(Math.max(0,r2/50-(r/50)**2)));}else{sma.push(NaN);sd.push(NaN);rv.push(NaN);}}
 for(let i=0;i<n;i++){if(i<250){vr.push(NaN);continue;}const w=rv.slice(i-199,i+1).sort((p,q)=>p-q);vr.push(rv[i]/w[100]);}
 return {c,e9,e21,atr,sma,sd,vr,M:e9.map((v,i)=>(v-e21[i])/atr[i]),D:c.map((v,i)=>(v-e21[i])/atr[i]),Z:c.map((v,i)=>(v-sma[i])/sd[i])};}
function race(m1,j,d,e,sl,up,max){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];const f=d>0?h-e:e-l,a=d>0?e-l:h-e;if(a>=sl)return 0;if(f>=up)return 1;}return -1;}
const T=()=>({n:0,w:X.map(()=>0),half:[[0,0],[0,0]]});
function add(t,m1,j,d,sl,max,half){const e=m1[j][1];const r=X.map(x=>race(m1,j,d,e,sl,x*sl,max));if(r.some(v=>v<0))return;t.n++;r.forEach((v,k)=>t.w[k]+=v);t.half[half][0]++;t.half[half][1]+=r[2];}
function fmt(t,days){if(t.n<15)return 'n'+t.n+' (too few)';const p=t.w.map(w=>w/t.n);const pf=X.map((x,k)=>((p[k]*(x-COST))/((1-p[k])*(1+COST))).toFixed(2));
 return `n${String(t.n).padEnd(5)}${(t.n/days).toFixed(1).padStart(6)}/d win@${X.join('/')}R ${p.map(v=>(100*v).toFixed(0).padStart(3)).join('/')}  PF ${pf.join('/')}  1R train/test ${t.half.map(h=>h[0]?(100*h[1]/h[0]).toFixed(0):'-').join('/')}${t.n>=200?'':'  (<200: fails evidence gate)'}`;}
const tot={};
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));const days=m1.length/1440;
 const H=agg(m1,3600),FH=feats(H),hi=new Map(H.map((b,i)=>[b[0],i]));
 const htf=(t,sec)=>{const i=hi.get(Math.floor((t+sec)/3600)*3600-3600);if(!(i>=0))return 0;return FH.e9[i]>FH.e21[i]&&FH.M[i]>0?1:FH.e9[i]<FH.e21[i]&&FH.M[i]<0?-1:0;};
 console.log(`\n=== ${s} (${days.toFixed(0)} days). Coin flip = ${X.map(x=>(100/(1+x)).toFixed(0)).join('/')}%`);
 for(const [tf,sec] of [['5m',300],['15m',900]]){const B=agg(m1,sec),F=feats(B),max=2880;
  const g={mom:T(),momHTF:T(),mr:T(),brk:T(),brkHTF:T()},last={};
  for(let i=260;i<B.length-1;i++){const half=i<B.length/2?0:1,j=idx.get(B[i][0]+sec);if(j==null)continue;
   const vr=F.vr[i];if(!isFinite(vr)||vr>2)continue; // EXTREME / insufficient -> NO TRADE
   const M=F.M[i],D=F.D[i],Zp=F.Z[i-1],Zn=F.Z[i],sl=1.5*F.atr[i],h=htf(B[i][0],sec);
   const fire=(k,d)=>{if(i-(last[k]??-99)<6)return;last[k]=i;add(g[k],m1,j,d,sl,max,half);};
   let d=0;if(F.e9[i]>F.e21[i]&&M>0.15&&D>=-0.5&&D<=1)d=1;if(F.e9[i]<F.e21[i]&&M<-0.15&&D>=-1&&D<=0.5)d=-1;
   if(d){fire('mom',d);if(h===d)fire('momHTF',d);}
   if(Zp>2&&Zn<2&&h!==1)fire('mr',-1);if(Zp<-2&&Zn>-2&&h!==-1)fire('mr',1);
   if(F.vr[i-1]<0.75){let H2=-1e18,L2=1e18;for(let k=i-20;k<i;k++){H2=Math.max(H2,B[k][2]);L2=Math.min(L2,B[k][3]);}
    let bd=0;if(B[i][4]>H2&&M>0)bd=1;if(B[i][4]<L2&&M<0)bd=-1;if(bd){fire('brk',bd);if(h===bd)fire('brkHTF',bd);}}}
  for(const k in g){console.log(tf.padEnd(4),k.padEnd(7),fmt(g[k],days));const tk=tf+' '+k;tot[tk]=tot[tk]||{...T(),days};const t=tot[tk];t.n+=g[k].n;g[k].w.forEach((v,q)=>t.w[q]+=v);for(const q of [0,1]){t.half[q][0]+=g[k].half[q][0];t.half[q][1]+=g[k].half[q][1];}}}}
if(syms.length>1){console.log(`\n=== ALL ${syms.length} markets`);for(const k in tot)console.log(k.padEnd(11),fmt(tot[k],tot[k].days));}

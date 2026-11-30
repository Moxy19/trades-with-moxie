// "Demand Pocket + Channel Breakout" (S.I.T reel 27 Aug 2026, breakdown PDF from moxy, 30 Nov 2026). Long only (plus mirror short as extra).
// Checklist coded:
//  1 Context: H1 and H4 close above a rising EMA50 (uptrend), M30 rising channel (48-candle regression, R2>0.5, slope>0) and close above its lower line.
//  2 Demand pocket: base = 1-3 candles with total range <= 1.2 ATR, followed by an impulsive bullish candle (body >= 1.2 ATR) closing above the base top
//    (= breakout above the pocket). Fresh only (first retest).
//  3 Retest: within 24 candles price trades back into the pocket (low <= top) without closing below the pocket low (close below = broken, no entry).
//  4 Entry: bullish confirmation candle (close > open, close >= pocket top... engulfing not required) after/at the retest; entry at its close.
//  5 SL: below min(pocket low, retest low) - 0.1 ATR.
//  6 TP1: channel top at entry time; skip if TP1 < 2R. TP2 = TP1 + (TP1-entry) (next resistance proxy).
//     Plan: half off at TP1 and SL to breakeven, runner to TP2; exit all if a candle closes below the channel lower line.
// Results raced on 1m candles from the next minute. Cost 0.05R per trade.
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3),COST=0.05,TF=+(process.env.TF||1800);
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
const ema=(B,n)=>{const e=[];let v=B[0][4];for(const b of B){v+=(b[4]-v)*2/(n+1);e.push(v);}return e;};
function chan(B,i,N=48){const x0=i-N+1;let sx=0,sy=0,sxx=0,sxy=0;for(let k=0;k<N;k++){const y=B[x0+k][4];sx+=k;sy+=y;sxx+=k*k;sxy+=k*y;}const b=(N*sxy-sx*sy)/(N*sxx-sx*sx),a=(sy-b*sx)/N;let up=0,dn=0,ss=0,st=0;const my=sy/N;
 for(let k=0;k<N;k++){const m=a+b*k;up=Math.max(up,B[x0+k][2]-m);dn=Math.max(dn,m-B[x0+k][3]);ss+=(B[x0+k][4]-m)**2;st+=(B[x0+k][4]-my)**2;}return {a,b,x0,up,dn,r2:1-ss/st,mid:k=>a+b*(k-x0)};}
// simulate plan on 1m: returns R
function plan(m1,j,d,e,sl,tp1,tp2,chanLow,secTF){let half=false,stop=e-d*sl,r=0;const R=x=>d*(x-e)/sl;
 for(let k=j;k<Math.min(m1.length,j+20000);k++){const [t,o,h,l,c]=m1[k];
  if(d>0?l<=stop:h>=stop)return r+(half?0.5:1)*R(stop);
  if(!half&&(d>0?h>=tp1:l<=tp1)){half=true;r+=0.5*R(tp1);stop=e;}
  if(half&&(d>0?h>=tp2:l<=tp2))return r+0.5*R(tp2);
  if((t+60)%secTF===0){const lw=chanLow(t);if(d>0?c<lw:c>lw)return r+(half?0.5:1)*R(c);}}
 return null;}
const res={};
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));const days=m1.length/1440;
 const H1=agg(m1,3600),H4=agg(m1,14400),e1=ema(H1,50),e4=ema(H4,50),m1i=new Map(H1.map((b,i)=>[b[0],i])),m4i=new Map(H4.map((b,i)=>[b[0],i]));
 const trend=t=>{const i1=m1i.get(Math.floor(t/3600)*3600)-1,i4=m4i.get(Math.floor(t/14400)*14400)-1;if(!(i1>1&&i4>1))return 0;
  const u=H1[i1][4]>e1[i1]&&e1[i1]>e1[i1-1]&&H4[i4][4]>e4[i4]&&e4[i4]>e4[i4-1],dd=H1[i1][4]<e1[i1]&&e1[i1]<e1[i1-1]&&H4[i4][4]<e4[i4]&&e4[i4]<e4[i4-1];return u?1:dd?-1:0;};
 const B=agg(m1,TF),A=atr(B,14),bi=new Map(B.map((b,i)=>[b[0],i]));const pockets=[];
 for(let i=60;i<B.length-1;i++){const b=B[i],a=A[i-1];
  // manage pockets: retest + confirmation
  for(const p of pockets){if(p.done||i<=p.born)continue;if(i-p.born>24){p.done=true;continue;}const d=p.d;
   if(d>0?b[4]<p.lo:b[4]>p.hi){p.done=true;continue;} // broken
   if(!p.tested&&(d>0?b[3]<=p.hi:b[2]>=p.lo)){p.tested=true;p.ext=d>0?b[3]:b[2];}
   if(p.tested){p.ext=d>0?Math.min(p.ext,b[3]):Math.max(p.ext,b[2]);
    const conf=d>0?(b[4]>b[1]&&b[4]>=p.lo&&b[4]>p.hi-0.0):(b[4]<b[1]&&b[4]<=p.hi&&b[4]<p.lo);
    if(conf){p.done=true;const tr=trend(b[0]);const C=chan(B,i);const inCh=d>0?(C.b>0&&b[4]>C.mid(i)-C.dn):(C.b<0&&b[4]<C.mid(i)+C.up);
     const e=b[4],sl=(d>0?e-Math.min(p.lo,p.ext):Math.max(p.hi,p.ext)-e)+0.1*a;const tp1=d>0?C.mid(i)+C.up:C.mid(i)-C.dn;const rr=d*(tp1-e)/sl;
     const key=(d>0?'long':'short');const k2=key+(tr===d&&C.r2>0.5&&inCh?'_fullChecklist':'_noContext');
     const j=idx.get(b[0]+TF);if(j==null)continue;
     for(const k of [key+'_all',k2]){res[k]=res[k]||{n:0,skipRR:0,tp1:0,R:0,w:0,R2:0,fix2:0,fixn:0,days};const t=res[k];
      // fixed 2R test (no channel): does +2R come before -1R?
      let f=null;for(let q=j;q<Math.min(m1.length,j+20000);q++){const h=m1[q][2],l=m1[q][3];if(d>0?l<=e-sl:h>=e+sl){f=0;break;}if(d>0?h>=e+2*sl:l<=e-2*sl){f=1;break;}}
      if(f!=null){t.fixn++;t.fix2+=f;}
      if(!(rr>=2)){t.skipRR++;continue;}
      const tp2=e+2*(tp1-e);const cl=tt=>{const ii=bi.get(Math.floor(tt/TF)*TF);return ii==null?(d>0?-1e18:1e18):(d>0?C.mid(ii)-C.dn:C.mid(ii)+C.up);};
      const r=plan(m1,j,d,e,sl,tp1,tp2,cl,TF);if(r==null)continue;t.n++;t.R+=r-COST;if(r>0)t.w++;
      let hit=false;for(let q=j;q<Math.min(m1.length,j+20000);q++){const h=m1[q][2],l=m1[q][3];if(d>0?l<=e-sl:h>=e+sl)break;if(d>0?h>=tp1:l<=tp1){hit=true;break;}}if(hit)t.tp1++;}}}}
  // new pocket: base of 1-3 candles + impulsive candle
  const body=b[4]-b[1];
  if(Math.abs(body)>=1.2*a){const d=Math.sign(body);for(const nb of [1,2,3]){let hi=-1e18,lo=1e18;for(let k=i-nb;k<i;k++){hi=Math.max(hi,B[k][2]);lo=Math.min(lo,B[k][3]);}
    if(hi-lo<=1.2*a&&(d>0?b[4]>hi:b[4]<lo)){pockets.push({d,hi,lo,born:i});break;}}}
  if(pockets.length>200)pockets.splice(0,pockets.length-200);}
}
const days=Object.values(res)[0]?.days||45;
console.log(`TF ${TF/60}m, markets ${syms.join(',')}, ${days.toFixed(0)} days`);
for(const k of Object.keys(res).sort()){const t=res[k];console.log(k.padEnd(20),`setups ${t.n+t.skipRR}, skipped (channel top <2R) ${t.skipRR}, traded ${t.n} (${(t.n/days).toFixed(2)}/day): TP1 hit ${t.n?(100*t.tp1/t.n).toFixed(0):'-'}%, closed in profit ${t.n?(100*t.w/t.n).toFixed(0):'-'}%, avg ${t.n?(t.R/t.n).toFixed(2):'-'}R/trade, total ${t.R.toFixed(1)}R | fixed 2R before -1R on all setups: ${t.fixn?(100*t.fix2/t.fixn).toFixed(0):'-'}% of ${t.fixn} (coin flip 33%)`);}

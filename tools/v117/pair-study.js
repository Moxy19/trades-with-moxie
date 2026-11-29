// Every-TF study for chosen pairs: range breakouts (strong vs weak close), zone (order block / demand-supply) breaks vs bounces.
// Outcome = first touch on 1m path of +x*SL before -SL, SL = structure (behind level + 0.2 ATR). Baseline coin flip = 1/(1+x).
// node tools/v117/pair-study.js SYM..
const z=require('zlib'),fs=require('fs'),path=require('path');
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
function race(m1,j,d,e,up,dn,max){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];const f=d>0?h-e:e-l,a=d>0?e-l:h-e;if(a>=dn)return 0;if(f>=up)return 1;}return -1;}
const X=[0.25,0.5,1.2,2.5];const base=X.map(x=>(100/(1+x)).toFixed(0)).join('/');
const TFS=[['1m',60],['2m',120],['5m',300],['15m',900],['30m',1800],['45m',2700],['1H',3600],['2H',7200],['4H',14400]];
function tally(){return {n:0,w:X.map(()=>0),h:[{n:0,w:0},{n:0,w:0}]};}
function add(T,m1,j,d,e,sl,max,half){const r=X.map(x=>race(m1,j,d,e,x*sl,sl,max));if(r.some(v=>v<0))return;T.n++;r.forEach((v,k)=>T.w[k]+=v);T.h[half].n++;T.h[half].w+=r[1];}
function fmt(T){if(!T.n)return 'n0';return `n${String(T.n).padEnd(5)} ${T.w.map(w=>(100*w/T.n).toFixed(0).padStart(3)).join('/')}  (0.5R halves ${T.h.map(h=>h.n?(100*h.w/h.n).toFixed(0):'-').join('/')})`;}
for(const s of process.argv.slice(2)){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'data',s+'.json.gz')))).m1;const idx=new Map(m1.map((b,i)=>[b[0],i]));
console.log(`\n=== ${s}  hit-rates for TP ${X.join('/')}R before 1R stop. Coin flip = ${base}`);
for(const [tf,sec] of TFS){const B=agg(m1,sec),A=atr(B,14),max=Math.max(600,sec/60*60);const look=12;
const bo={strong:tally(),weak:tally(),retest:tally()},zn={obBreak:tally(),obBounce:tally()};
const zones=[];// fresh order blocks: last opposite candle before an impulse >=2 ATR over 3 bars
for(let i=look+20;i<B.length-1;i++){const a=A[i-1],j=idx.get(B[i+1][0]);if(j==null)continue;const half=i<B.length/2?0:1;
 // record new OB at i-3 if impulse i-2..i
 const imp=B[i][4]-B[i-3][4];if(Math.abs(imp)>=2*a){const d=Math.sign(imp),ob=B[i-3];if(Math.sign(ob[4]-ob[1])===-d)zones.push({d,hi:ob[2],lo:ob[3],born:i,used:false});}
 let hi=-1e18,lo=1e18;for(let k=i-look;k<i;k++){hi=Math.max(hi,B[k][2]);lo=Math.min(lo,B[k][3]);}
 const c=B[i][4];const d=c>hi?1:c<lo?-1:0;
 if(d){const lvl=d>0?hi:lo,beyond=Math.abs(c-lvl)/a,sl=Math.abs(c-lvl)+0.2*a;add(beyond>0.5?bo.strong:bo.weak,m1,j,d,c,sl,max,half);}
 // retest entry: previous bar broke out, this bar wicks back to level and closes beyond it
 // zones: touch of a fresh OB this bar
 for(const zo of zones){if(zo.used||i-zo.born<2||i-zo.born>200)continue;const b=B[i];
  if(zo.d>0&&b[3]<=zo.hi){zo.used=true;if(b[4]<zo.lo){add(zn.obBreak,m1,j,-1,b[4],(zo.hi-b[4])+0.2*a,max,half);}else if(b[4]>zo.lo){const sl=b[4]-zo.lo+0.2*a;add(zn.obBounce,m1,j,1,b[4],sl,max,half);}}
  if(zo.d<0&&b[2]>=zo.lo){zo.used=true;if(b[4]>zo.hi){add(zn.obBreak,m1,j,1,b[4],(b[4]-zo.lo)+0.2*a,max,half);}else if(b[4]<zo.hi){const sl=zo.hi-b[4]+0.2*a;add(zn.obBounce,m1,j,-1,b[4],sl,max,half);}}}
}
console.log(tf.padEnd(4),'breakout strong close  ',fmt(bo.strong));console.log(tf.padEnd(4),'breakout weak close    ',fmt(bo.weak));
console.log(tf.padEnd(4),'order block broken     ',fmt(zn.obBreak));console.log(tf.padEnd(4),'order block bounce     ',fmt(zn.obBounce));}}

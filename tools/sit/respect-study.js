// What do Deriv synthetics "respect"? Statistical tests on 45d of 1m data.
// 1) lag-1 autocorrelation of returns per TF (trend if >0, mean reversion if <0)
// 2) variance ratio VR(q) = var(q-bar return)/(q*var(1-bar)) : 1 = random walk, >1 trending, <1 mean reverting
// 3) volatility clustering: autocorrelation of |returns| (are big moves followed by big moves?)
// 4) level respect: when price revisits a prior 1H swing high/low, how often does it turn back 1 ATR before breaking 1 ATR?
//    Compare with random levels (same distance), coin flip = 50%.
// 5) round-number respect (Step 100: whole numbers / x.0 and x.5)
// 6) Boom/Crash: drift between spikes vs spike cost
const z=require('zlib'),fs=require('fs'),path=require('path');
const dir=process.argv[2],syms=process.argv.slice(3);
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
const ac=(x,lag=1)=>{const n=x.length,m=x.reduce((a,b)=>a+b,0)/n;let num=0,den=0;for(let i=0;i<n;i++){den+=(x[i]-m)**2;if(i>=lag)num+=(x[i]-m)*(x[i-lag]-m);}return num/den;};
const vr=(c,q)=>{const r1=[],rq=[];for(let i=1;i<c.length;i++)r1.push(Math.log(c[i]/c[i-1]));for(let i=q;i<c.length;i+=q)rq.push(Math.log(c[i]/c[i-q]));const v=a=>{const m=a.reduce((x,y)=>x+y,0)/a.length;return a.reduce((x,y)=>x+(y-m)**2,0)/(a.length-1)};return v(rq)/(q*v(r1));};
function atr(B,n){const a=[];let v=null;for(let i=0;i<B.length;i++){const tr=i?Math.max(B[i][2]-B[i][3],Math.abs(B[i][2]-B[i-1][4]),Math.abs(B[i][3]-B[i-1][4])):B[i][2]-B[i][3];v=v==null?tr:v+(tr-v)/n;a.push(v);}return a;}
// first-passage from price p at 1m index j: +up before -dn (relative to direction d). returns 1/0/-1
function fp(m1,j,d,p,up,dn,max=2880){for(let k=j;k<Math.min(m1.length,j+max);k++){const h=m1[k][2],l=m1[k][3];if(d>0){if(l<=p-dn)return 0;if(h>=p+up)return 1;}else{if(h>=p+dn)return 0;if(l<=p-up)return 1;}}return -1;}
const out=[];
for(const s of syms){const m1=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;
 const row={s};
 for(const [tf,sec] of [['1m',60],['5m',300],['15m',900],['1H',3600]]){const B=agg(m1,sec);const r=[];for(let i=1;i<B.length;i++)r.push(B[i][4]-B[i-1][4]);
  row['ac'+tf]=ac(r).toFixed(3);row['absac'+tf]=ac(r.map(Math.abs)).toFixed(3);}
 const c1=m1.map(b=>b[4]);for(const q of [5,15,60,240])row['VR'+q]=vr(c1,q).toFixed(2);
 // level respect on 1H swings, tested on 1m path
 const H=agg(m1,3600),A=atr(H,14);const idx=new Map(m1.map((b,i)=>[b[0],i]));let lv=[0,0],rnd=[0,0];
 for(let i=3;i<H.length-2;i++){const isH=H[i][2]>H[i-1][2]&&H[i][2]>H[i-2][2]&&H[i][2]>H[i+1][2]&&H[i][2]>H[i+2][2];const isL=H[i][3]<H[i-1][3]&&H[i][3]<H[i-2][3]&&H[i][3]<H[i+1][3]&&H[i][3]<H[i+2][3];
  for(const [ok,d,px] of [[isH,-1,H[i][2]],[isL,1,H[i][3]]]){if(!ok)continue;const a=A[i];const j0=idx.get(H[i+2][0]+3600);if(j0==null)continue;
   // find first revisit of the level within 2 days
   for(const [acc,lvl] of [[lv,px],[rnd,px+(d>0?-1:1)*0.7*a]]){let j=j0;for(;j<Math.min(m1.length,j0+2880);j++){if(d<0?m1[j][2]>=lvl:m1[j][3]<=lvl)break;}
    if(j>=Math.min(m1.length,j0+2880))continue;const v=fp(m1,j+1,d,lvl,a,a);if(v<0)continue;acc[0]++;acc[1]+=v;}}}
 row.levelTurn=(100*lv[1]/lv[0]).toFixed(1)+'% of '+lv[0];row.randomTurn=(100*rnd[1]/rnd[0]).toFixed(1)+'% of '+rnd[0];
 out.push(row);console.log(JSON.stringify(row));}

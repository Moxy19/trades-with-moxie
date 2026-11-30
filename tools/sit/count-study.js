// Can ticks/candles be "counted"? (1) Boom/Crash: gaps between spikes (minutes). If spikes came after a set count, gaps would
// cluster around one value (low spread) and the chance of a spike would rise the longer it has been. If random (memoryless),
// gaps are spread out (spread ≈ average) and the chance per minute stays flat.
// (2) Volatility/Step: after N same-colour 1m (and 5m) candles in a row, chance the next is the same colour (counting streaks).
const z=require('zlib'),fs=require('fs'),path=require('path');const dir=process.argv[2];
const load=s=>JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,s+'.json.gz')))).m1;
function agg(m1,sec){const o=[];let c=null;for(const [t,op,h,l,cl] of m1){const b=Math.floor(t/sec)*sec;if(!c||c[0]!==b){if(c)o.push(c);c=[b,op,h,l,cl];}else{c[2]=Math.max(c[2],h);c[3]=Math.min(c[3],l);c[4]=cl;}}o.push(c);return o;}
console.log('BOOM/CRASH spike gaps (1m candles with a spike-sized move):');
for(const s of ['BOOM1000','BOOM500','BOOM300N','CRASH1000','CRASH500','CRASH300N']){const m=load(s);const boom=s.startsWith('BOOM');
 const mv=m.map(b=>boom?b[2]-b[1]:b[1]-b[3]);const med=[...mv].sort((a,b)=>a-b)[mv.length>>1];const sp=mv.map(v=>v>12*med);
 const idx=[];sp.forEach((v,i)=>v&&idx.push(i));const g=[];for(let i=1;i<idx.length;i++)g.push(idx[i]-idx[i-1]);
 const mean=g.reduce((a,b)=>a+b,0)/g.length,sd=Math.sqrt(g.reduce((a,b)=>a+(b-mean)**2,0)/g.length);
 // hazard: P(spike in this minute | no spike for k minutes)
 const hz=[];for(const [lo,hi] of [[1,5],[6,15],[16,30],[31,60],[61,120]]){let n=0,y=0;for(let i=1;i<idx.length;i++){const gap=idx[i]-idx[i-1];for(let k=1;k<=gap;k++){if(k>=lo&&k<=hi){n++;if(k===gap)y++;}}}hz.push(`${lo}-${hi}m: ${(100*y/n).toFixed(1)}%`);}
 const sg=[...g].sort((a,b)=>a-b);console.log(`${s.padEnd(10)} spikes ${idx.length}, gap avg ${mean.toFixed(1)}m, spread ${sd.toFixed(1)}m (counted would be ~0, random ≈ avg), shortest/median/longest ${sg[0]}/${sg[sg.length>>1]}/${sg.at(-1)}m | chance per minute after quiet: ${hz.join(', ')}`);}
console.log('\nStreak counting: after N same-colour candles in a row, chance the next one is the same colour (random = 50%):');
for(const s of ['1HZ25V','stpRNG','R_75','BOOM1000']){const m=load(s);for(const [tf,sec] of [['1m',60],['5m',300]]){const B=agg(m,sec);const st={};let run=0,prev=0;
 for(let i=1;i<B.length;i++){const c=Math.sign(B[i][4]-B[i][1]);if(!c){run=0;prev=0;continue;}if(prev){const k=Math.min(run,8);st[k]=st[k]||[0,0];st[k][0]++;if(c===prev)st[k][1]++;}if(c===prev)run++;else run=1;prev=c;}
 console.log(`${s.padEnd(9)}${tf.padEnd(3)} `+Object.keys(st).map(k=>`${k}${k==8?'+':''} in a row: ${(100*st[k][1]/st[k][0]).toFixed(1)}% (n${st[k][0]})`).join(' | '));}}

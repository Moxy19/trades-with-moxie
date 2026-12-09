const fs=require('fs');const {S}=require('/home/user/trades-with-moxie/tools/product/stats.js');
const V=['v1.4.3','Pro','v1.11.1','v1.14.1','v1.15.1','v1.16','Sci','Sci2','v1.17.1','IRL','Zones','v1.4.3-defaults'];
const ld=f=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f)).sigs:null;
const main=s=>s.sym==='1HZ25V'||s.sym==='stpRNG', syn=s=>s.mk==='synthetic';
const rows=[];
for(const v of V){const r={v};
 const a=ld(`/tmp/cmp/out/${v}-100d.json`), b=ld(`/tmp/cmp/out/${v}-45d.json`);
 r.d100=S(a); r.main100=S(a.filter(main)); r.d45=S(b); r.syn45=S(b.filter(syn));
 const tw=[1,2,3,4,5].map(i=>ld(`/tmp/cmp/out/${v}-tw${i}.json`)).filter(Boolean).map(x=>S(x));
 r.tw=tw.map(x=>[x.n,x.win,x.PF,x.avgR]);
 const c=a.filter(s=>s.filled&&s.R!=null&&!['EXPIRED','CANCELLED'].includes(s.st)); const mid=c.length?c.map(s=>s.t).sort((x,y)=>x-y)[c.length>>1]:0;
 r.h1=S(c.filter(s=>s.t<mid)).PF; r.h2=S(c.filter(s=>s.t>=mid)).PF;
 rows.push(r);}
fs.writeFileSync('/tmp/cmp/table.json',JSON.stringify(rows,null,1));
for(const r of rows){const f=x=>x&&x.n?`${x.n}tr ${x.perDay}/d win${x.win}% PF${x.PF} ${x.R}R ${x.avgR}/tr DD${x.DD}`:'-';
 console.log(r.v.padEnd(16),'|100d',f(r.d100),'halves',r.h1,r.h2,'\n'.padEnd(18),'|main2',f(r.main100),'\n'.padEnd(18),'|45d',f(r.d45),'\n'.padEnd(18),'|45syn',f(r.syn45),'\n'.padEnd(18),'|twins',JSON.stringify(r.tw));}

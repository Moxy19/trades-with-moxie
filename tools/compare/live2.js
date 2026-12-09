const fs=require('fs');const out={};
const st=(A)=>{ if(!A.length) return {n:0};
  const r=A.map(s=>s.R); const w=A.filter(s=>s.tp1).length;
  const gp=r.filter(x=>x>0).reduce((a,b)=>a+b,0), gl=-r.filter(x=>x<0).reduce((a,b)=>a+b,0);
  let eq=0,pk=0,dd=0; A.slice().sort((a,b)=>a.ct-b.ct).forEach(s=>{eq+=s.R;pk=Math.max(pk,eq);dd=Math.max(dd,pk-eq)});
  return {n:A.length, win:+(100*w/A.length).toFixed(0), net:+r.reduce((a,b)=>a+b,0).toFixed(1), avg:+(r.reduce((a,b)=>a+b,0)/A.length).toFixed(3), pf:+(gl?gp/gl:99).toFixed(2), dd:+dd.toFixed(1)};};
for (const f of fs.readdirSync('/tmp/ll')) {
  const d=JSON.parse(fs.readFileSync('/tmp/ll/'+f)); const v=f.replace('.json','');
  let T;
  if(v==='IRL') T=d.signals.filter(s=>s.status==='CLOSED').map(s=>({sym:s.symbol,R:s.Rnet,tp1:!!s.tp1Hit,ct:s.closedAt,t:s.createdAt}));
  else T=d.signals.filter(s=>s.closedAt&&s.status!=='CANCELLED'&&s.status!=='EXPIRED'&&s.filledAt).map(s=>({sym:s.symbol,R:+s.result||0,tp1:!!s.tp1At,ct:s.closedAt,t:s.createdAt}));
  const t0=Math.min(...d.signals.map(s=>s.createdAt||s.t)); const days=(Date.parse('2026-12-09T05:30Z')/1000-t0)/86400;
  const bc=s=>/BOOM|CRASH/.test(s.sym), mn=s=>s.sym==='1HZ25V'||s.sym==='stpRNG';
  out[v]={from:new Date(t0*1000).toISOString().slice(0,16),days:+days.toFixed(1),perDay:+(T.length/days).toFixed(1),all:st(T),volstep:st(T.filter(s=>!bc(s))),boomcrash:st(T.filter(bc)),main2:st(T.filter(mn))};
}
fs.writeFileSync('/tmp/cmp/live.json',JSON.stringify(out,null,1));
for(const [k,o] of Object.entries(out)) console.log(k.padEnd(8),o.from,o.days+'d',o.perDay+'/d','ALL',JSON.stringify(o.all),'\n         VolStep',JSON.stringify(o.volstep),'B/C',JSON.stringify(o.boomcrash),'main2',JSON.stringify(o.main2));

// Early-warning conversion: node pre-stats.js run.json
'use strict';
const { S } = require('./stats.js');
const d = JSON.parse(require('fs').readFileSync(process.argv[2]));
const sigs = d.sigs, pres = d.pres;
for (const stage of ['READY', 'NEXT']) {
  const P = pres.filter((p) => p.stage === stage);
  const hit = []; let conv = 0;
  for (const p of P) {
    const win = stage === 'NEXT' ? [p.t + 60, p.t + 60] : [p.t, p.t + 3 * 120];
    const s = sigs.find((x) => x.sym === p.sym && x.dir === p.dir && x.t >= win[0] && x.t <= win[1]);
    if (s) { conv++; hit.push(s); }
  }
  const warned = new Set(hit.map((s) => s.sym + s.t));
  console.log(stage, 'warnings', P.length, 'became a signal', conv, `(${Math.round(100 * conv / P.length)}%)`, '| signals that got this warning', warned.size, 'of', sigs.length, `(${Math.round(100 * warned.size / sigs.length)}%)`);
  console.log('  warned signals:', JSON.stringify(S(hit)));
}
console.log('all signals:', JSON.stringify(S(sigs)));

// stats helper: node stats.js file.json  (prints overall + breakdowns)
'use strict';
const fs = require('fs');
const S = (xs, cost = true) => {
  const c = xs.filter((s) => s.filled && s.R != null && !['EXPIRED', 'CANCELLED'].includes(s.st));
  const n = c.length; if (!n) return { n: 0 };
  const net = c.map((s) => s.R - (cost ? s.cost : 0));
  const win = c.filter((s) => s.tp1 || s.R > 0).length, tp1 = c.filter((s) => s.tp1).length, sl = c.filter((s) => s.st === 'SL_HIT').length;
  const g = net.filter((x) => x > 0).reduce((a, b) => a + b, 0), l = -net.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  let eq = 0, pk = 0, dd = 0; for (const s of c.slice().sort((a, b) => a.ct - b.ct)) { eq += s.R - (cost ? s.cost : 0); pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  const days = (Math.max(...c.map((s) => s.t)) - Math.min(...c.map((s) => s.t))) / 86400 || 1;
  return { n, perDay: +(n / days).toFixed(1), win: +(100 * win / n).toFixed(0), tp1: +(100 * tp1 / n).toFixed(0), slPct: +(100 * sl / n).toFixed(0), R: +net.reduce((a, b) => a + b, 0).toFixed(1), avgR: +(net.reduce((a, b) => a + b, 0) / n).toFixed(3), PF: +(g / (l || 1e-9)).toFixed(2), DD: +dd.toFixed(1), avgCost: +(c.reduce((a, s) => a + s.cost, 0) / n).toFixed(3) };
};
module.exports = { S };
if (require.main === module) {
  const d = JSON.parse(fs.readFileSync(process.argv[2])).sigs;
  const by = (f) => { const m = {}; for (const s of d) (m[f(s)] = m[f(s)] || []).push(s); return Object.entries(m).map(([k, v]) => [k, S(v)]).sort((a, b) => (b[1].n || 0) - (a[1].n || 0)); };
  console.log('ALL', S(d)); console.log('ALL no spread', S(d, false));
  for (const [nm, f] of [['market', (s) => s.mk], ['sym', (s) => s.sym], ['grade', (s) => s.g], ['kind', (s) => s.k], ['entry', (s) => s.et], ['royalty', (s) => s.un], ['status', (s) => s.st],
    ['hourUTC4', (s) => Math.floor(new Date(s.t * 1e3).getUTCHours() / 4) * 4], ['H4with', (s) => s.bias.H4 === (s.dir === 'BUY' ? 'UP' : 'DOWN') ? 'with' : s.bias.H4 === 'FLAT' ? 'flat' : 'against'],
    ['H1with', (s) => s.bias.H1 === (s.dir === 'BUY' ? 'UP' : 'DOWN') ? 'with' : s.bias.H1 === 'FLAT' ? 'flat' : 'against']]) {
    console.log('\n--', nm); for (const [k, v] of by(f)) console.log(k.padEnd(12), JSON.stringify(v));
  }
}

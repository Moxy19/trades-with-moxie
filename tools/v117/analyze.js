// Helpers for the v1.17 lab: filter collected signals with a rule, enforce one open trade per pair, and summarise.
'use strict';
function run(sigs, rule, opts = {}) {
  const bySym = {}; for (const s of sigs) if (rule(s)) (bySym[s.sym] = bySym[s.sym] || []).push(s);
  const taken = [];
  for (const k in bySym) { let busy = 0; for (const s of bySym[k].sort((a, b) => a.t - b.t)) { if (s.t < busy) continue; busy = s.ct || s.t; taken.push(s); } }
  return summ(taken, opts.days);
}
function summ(list, days) {
  const tr = list.filter((s) => s.filled && !['EXPIRED', 'CANCELLED'].includes(s.st));
  const w = tr.filter((s) => s.tp1).length, R = tr.reduce((a, s) => a + s.R, 0);
  const g = tr.filter((s) => s.R > 0).reduce((a, s) => a + s.R, 0), l = -tr.filter((s) => s.R < 0).reduce((a, s) => a + s.R, 0);
  let eq = 0, pk = 0, dd = 0; for (const s of [...tr].sort((a, b) => a.ct - b.ct)) { eq += s.R; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n: tr.length, perDay: days ? +(tr.length / days).toFixed(1) : null, win: tr.length ? +(100 * w / tr.length).toFixed(1) : 0, R: +R.toFixed(1), pf: l ? +(g / l).toFixed(2) : null, dd: +dd.toFixed(1), avg: tr.length ? +(R / tr.length).toFixed(3) : 0, list: tr };
}
module.exports = { run, summ };

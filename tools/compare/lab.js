#!/usr/bin/env node
// Common backtest: node lab.js <label> <dataDir> <out.json> [SYM,SYM]
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = '/home/user/trades-with-moxie';
const V = {
  'v1.4.3': { file: 'engine/moxie-engine.js', extra: { trendMode: 'strict', r1Min: 0.3, r1Max: 0.3 } },
  'v1.4.3-defaults': { file: 'engine/moxie-engine.js' },
  'Pro': { file: 'pro/moxie-engine.js' },
  'v1.11.1': { file: 'server/engines/v1.11.1.js', mgmt: 'quality' },
  'v1.14.1': { file: 'server/engines/v1.14.1.js', mgmt: 'volume' },
  'v1.15.1': { file: 'v115/moxie-engine.js', mgmt: 'volume', extra: { softStop: null } },
  'v1.16': { file: 'v116/moxie-engine.js', mgmt: 'volume', extra: { softStop: null } },
  'Sci': { file: 'sci/moxie-engine.js' },
  'Sci2': { file: 'sci2/moxie-engine.js' },
  'v1.17.1': { file: 'server/engines/v1.17.1.js' },
};
function cfgFor(M, v) {
  const c = Object.assign({}, M.DEFAULTS); delete c.signalsEnabledFrom;
  const m = v.mgmt && M.MANAGEMENT && (M.MANAGEMENT[v.mgmt] || M.MANAGEMENT.quality);
  if (m) Object.assign(c, { minOrAtr: m.minOrAtr, maxOrAtr: m.maxOrAtr, hours: m.hours ? Object.assign({}, m.hours) : null, beAtR: m.beAtR, beLockR: m.beLockR, tp1Lock: m.tp1Lock,
    softStop: m.softStop ? Object.assign({}, m.softStop) : null, dyn: m.dyn ? Object.assign({}, m.dyn) : null, trail: Object.assign({}, m.trail) });
  return Object.assign(c, v.extra || {});
}
const atr15 = (m1) => { const b = []; for (const r of m1) { const t = Math.floor(r[0] / 900) * 900, x = b[b.length - 1];
    if (!x || x.t !== t) b.push({ t, h: r[2], l: r[3], c: r[4] }); else { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; } }
  const tr = []; for (let i = 1; i < b.length; i++) tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)));
  const a = []; for (let i = 14; i < tr.length; i++) a.push(tr.slice(i - 14, i).reduce((s, v) => s + v, 0) / 14); a.sort((x, y) => x - y); return a[a.length >> 1]; };
const [label, dir, out, only] = process.argv.slice(2);
const v = V[label]; const M = require(v.file.startsWith('/') ? v.file : path.join(ROOT, v.file));
const cfg = cfgFor(M, v); const all = [];
const onlyS = only ? only.split(',') : null;
for (const meta of M.DEFAULT_SYMBOLS) {
  if (onlyS && !onlyS.includes(meta.symbol)) continue;
  const f = path.join(dir, meta.symbol + '.json.gz'); if (!fs.existsSync(f)) continue;
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
  const bars = d.m1.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  const start = Math.ceil(bars[0].t / 14400) * 14400;
  const eng = new M.Engine(Object.assign({}, cfg, { signalsEnabledFrom: start + 2 * 86400 }), {}); eng.mode = 'backtest';
  eng.addSymbol(meta.symbol, Object.assign({}, meta, { decimals: d.pip }));
  const st = eng.sym[meta.symbol];
  for (const g of Object.keys(st.series).map(Number)) { if (!d['g' + g]) continue;
    const c = d['g' + g].filter((r) => r[0] + g <= start).map((r) => ({ epoch: r[0], open: r[1], high: r[2], low: r[3], close: r[4] }));
    st.series[g].seed(c, false); }
  st.ready = true;
  for (const b of bars) if (b.t >= start) eng.onBar(meta.symbol, b);
  const lb = bars[bars.length - 1];
  for (const s of eng.openSignals(meta.symbol)) eng._close(s, st, s.status === 'PENDING' ? 'EXPIRED' : 'TIME_EXIT', lb.c, lb.t + 60);
  const spread = 0.02 * atr15(d.m1);
  for (const s of eng.signals) all.push({ sym: meta.symbol, mk: meta.market || 'synthetic', t: s.createdAt, st: s.status, R: s.result, tp1: !!s.tp1At, filled: !!s.filledAt, ct: s.closedAt, cost: +(spread / s.risk).toFixed(3), size: s.size || 1 });
  process.stderr.write(meta.symbol + ' ' + eng.signals.length + ' | ');
}
fs.writeFileSync(out, JSON.stringify({ label, n: all.length, sigs: all }));
console.error('\n' + label + ' ' + all.length + ' signals ->', out);

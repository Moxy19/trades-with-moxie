#!/usr/bin/env node
// v1.17 lab: replays the downloaded Deriv history (tools/v117/data) through v117/moxie-engine.js.
// node tools/v117/lab.js [out.json] [cfgJSON]   -> writes every signal with its features and result.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require('../../v117/moxie-engine.js');
const dir = process.env.DATA || path.join(__dirname, 'data');
const out = process.argv[2] || path.join(__dirname, 'signals.json');
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const only = process.env.SYMBOLS ? process.env.SYMBOLS.split(',') : null;
const metas = M.DEFAULT_SYMBOLS.filter((m) => fs.existsSync(path.join(dir, m.symbol + '.json.gz')) && (!only || only.includes(m.symbol)));
const all = [];
for (const meta of metas) {
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, meta.symbol + '.json.gz'))));
  const bars = d.m1.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  if (bars.length < 5000) continue;
  const start = Math.ceil(bars[0].t / 14400) * 14400;
  const cfg = Object.assign({}, over, { v17: Object.assign({}, M.DEFAULTS.v17, over.v17 || {}), signalsEnabledFrom: start + 2 * 86400 });
  const eng = new M.Engine(cfg); eng.mode = 'backtest';
  eng.addSymbol(meta.symbol, Object.assign({}, meta, { decimals: d.pip }));
  const st = eng.sym[meta.symbol];
  for (const g of [900, 3600, 7200, 14400, 86400]) {
    const c = (d['g' + g] || []).filter((r) => r[0] + g <= start).map((r) => ({ epoch: r[0], open: r[1], high: r[2], low: r[3], close: r[4] }));
    st.series[g].seed(c, false);
  }
  st.ready = true;
  for (const b of bars) if (b.t >= start) eng.onBar(meta.symbol, b);
  const lb = bars[bars.length - 1];
  for (const s of eng.openSignals(meta.symbol)) eng._close(s, st, s.status === 'PENDING' ? 'EXPIRED' : 'TIME_EXIT', lb.c, lb.t + 60);
  for (const s of eng.signals) all.push({ sym: meta.symbol, mk: meta.market, t: s.createdAt, dir: s.dir, st: s.status, R: s.result, tp1: !!s.tp1At, mfe: Math.round(s.mfeR * 100) / 100, r1: +s.r1.toFixed(2), r2: +s.r2.toFixed(2), r3: +s.r3.toFixed(2), et: s.entryType, k: s.kind, f: s.feat, filled: !!s.filledAt, ct: s.closedAt,risk: s.risk, entry: s.entry, p: s.pos ? s.pos.map((q) => q.how === 'tgt' ? 1 : 0) : null });
  process.stderr.write(meta.symbol + ' ' + eng.signals.length + ' | ');
}
fs.writeFileSync(out, JSON.stringify({ from: null, n: all.length, sigs: all }));
console.error('\n' + all.length + ' signals ->', out);

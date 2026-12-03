#!/usr/bin/env node
// v1.4.3 (main page) replay on downloaded Deriv 1m history. node tools/product/lab143.js <dataDir> <out.json> [cfgJSON]
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require(process.env.ENGINE || '../../engine/moxie-engine.js');
const dir = process.argv[2], out = process.argv[3];
const over = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const atr15 = (m1) => { // median 15m ATR14 for spread cost
  const b = []; for (const r of m1) { const t = Math.floor(r[0] / 900) * 900, x = b[b.length - 1];
    if (!x || x.t !== t) b.push({ t, h: r[2], l: r[3], c: r[4] }); else { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; } }
  const tr = []; for (let i = 1; i < b.length; i++) tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)));
  const a = []; for (let i = 14; i < tr.length; i++) a.push(tr.slice(i - 14, i).reduce((s, v) => s + v, 0) / 14);
  a.sort((x, y) => x - y); return a[a.length >> 1];
};
const all = [];
for (const meta of M.DEFAULT_SYMBOLS) {
  const f = path.join(dir, meta.symbol + '.json.gz'); if (!fs.existsSync(f)) continue;
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
  const bars = d.m1.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  const start = Math.ceil(bars[0].t / 14400) * 14400;
  const eng = new M.Engine(Object.assign({}, over, { signalsEnabledFrom: start + 2 * 86400 })); eng.mode = 'backtest';
  eng.addSymbol(meta.symbol, Object.assign({}, meta, { decimals: d.pip }));
  const st = eng.sym[meta.symbol];
  for (const g of [300, 900, 3600, 7200, 14400]) {
    const c = (d['g' + g] || []).filter((r) => r[0] + g <= start).map((r) => ({ epoch: r[0], open: r[1], high: r[2], low: r[3], close: r[4] }));
    st.series[g].seed(c, false);
  }
  st.ready = true;
  for (const b of bars) if (b.t >= start) eng.onBar(meta.symbol, b);
  const lb = bars[bars.length - 1];
  for (const s of eng.openSignals(meta.symbol)) eng._close(s, st, s.status === 'PENDING' ? 'EXPIRED' : 'TIME_EXIT', lb.c, lb.t + 60);
  const spread = 0.02 * atr15(d.m1);
  for (const s of eng.signals) all.push({ sym: meta.symbol, mk: meta.market, t: s.createdAt, dir: s.dir, st: s.status, R: s.result, tp1: !!s.tp1At,
    mfe: +s.mfeR.toFixed(2), mae: +s.maeR.toFixed(2), r1: +s.r1.toFixed(2), r2: +s.r2.toFixed(2), et: s.entryType, k: s.kind, sc: s.score, g: s.grade, setup: s.setup,
    un: s.unproven, bias: s.bias, filled: !!s.filledAt, ct: s.closedAt, cost: +(spread / s.risk).toFixed(3), pos: s.pos ? s.pos.map((q) => q.how) : null, entry: s.entry, sl: s.sl, tp1: s.tp1, fa: s.filledAt });
  for (const q of eng.pres || []) (global.PRES = global.PRES || []).push({ sym: q.symbol, stage: q.stage, dir: q.dir, t: q.t, level: q.level, sl: q.sl, entry: q.entry, tp1: q.tp1 });
  process.stderr.write(meta.symbol + ' ' + eng.signals.length + ' | ');
}
fs.writeFileSync(out, JSON.stringify({ n: all.length, sigs: all, pres: global.PRES || [] }));
console.error('\n' + all.length + ' signals ->', out);

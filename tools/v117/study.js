#!/usr/bin/env node
// v1.17 market study on the downloaded Deriv history: is there anything predictable per pair?
// 1 Momentum: chance the next candle closes the same way as the last 1 / 2 / 3 (1m, 5m, 15m, 1H). 50% = coin flip.
// 2 Boom/Crash spikes: chance of a spike in the next 1-5 candles given how many candles since the last spike.
// 3 Order blocks: when price comes back to a fresh 1H order block, how often it bounces 1 ATR before breaking it, how far, how long.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require('../../v117/moxie-engine.js');
const dir = process.env.DATA || path.join(__dirname, 'data');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json.gz'));
const agg = (m1, g) => { const o = []; for (const r of m1) { const t = Math.floor(r[0] / g) * g, x = o[o.length - 1]; if (!x || x.t !== t) o.push({ t, o: r[1], h: r[2], l: r[3], c: r[4] }); else { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; } } return o; };
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const out = {};
for (const f of files) {
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))), sym = d.symbol, R = { days: Math.round(d.m1.length / 1440) };
  // 1 momentum
  R.mom = {};
  for (const [name, g] of [['1m', 60], ['5m', 300], ['15m', 900], ['1H', 3600]]) {
    const b = g === 60 ? d.m1.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4] })) : agg(d.m1, g);
    const sgn = b.map((x) => Math.sign(x.c - x.o));
    const res = {};
    for (const k of [1, 2, 3]) { let n = 0, same = 0; for (let i = k; i < sgn.length; i++) { const run = sgn.slice(i - k, i); if (!run[0] || run.some((v) => v !== run[0])) continue; n++; if (sgn[i] === run[0]) same++; } res['after' + k] = pct(same, n); }
    // EMA 9/21 lines: next candle with the lines?
    let e9 = b[0].c, e21 = b[0].c, n = 0, w = 0; for (let i = 1; i < b.length; i++) { const ln = Math.sign(e9 - e21); if (i > 50 && ln && sgn[i]) { n++; if (sgn[i] === ln) w++; } e9 += (2 / 10) * (b[i].c - e9); e21 += (2 / 22) * (b[i].c - e21); }
    res.withLines = pct(w, n);
    R.mom[name] = res;
  }
  // 2 spikes (Boom up, Crash down) on 1m
  if (/BOOM|CRASH/.test(sym)) {
    const up = /BOOM/.test(sym), m = d.m1.map((r) => (up ? r[2] - r[1] : r[1] - r[3]));
    const sorted = m.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)], thr = med * 6; // Boom never ticks up except in a spike (Crash never down), so any move that way is a spike
    const spike = m.map((x) => x > thr);
    const total = spike.filter(Boolean).length; R.spikes = { perDay: Math.round(total / R.days), avgEveryMin: Math.round(spike.length / total) };
    const bins = [[0, 4], [5, 9], [10, 19], [20, 39], [40, 79], [80, 159], [160, 1e9]]; const hz = {};
    let since = null;
    for (let i = 0; i < spike.length - 5; i++) {
      if (since != null) { const bn = bins.find(([a, z]) => since >= a && since <= z); const k = bn.join('-'); const h = hz[k] || (hz[k] = { n: 0, n1: 0, n3: 0, n5: 0 }); h.n++; if (spike[i]) h.n1++; if (spike.slice(i, i + 3).some(Boolean)) h.n3++; if (spike.slice(i, i + 5).some(Boolean)) h.n5++; }
      if (spike[i]) since = 0; else if (since != null) since++;
    }
    R.spikes.bySince = {}; for (const k in hz) R.spikes.bySince[k] = { n: hz[k].n, next1: pct(hz[k].n1, hz[k].n), next3: pct(hz[k].n3, hz[k].n), next5: pct(hz[k].n5, hz[k].n) };
  }
  // 4 time of day (SAST): average 1H move in ATR and share of 'hard' hours (|move| >= 1.5 x 1H ATR) per hour, by direction
  { const h = agg(d.m1, 3600); let atr = null; const by = {};
    for (let i = 1; i < h.length; i++) { const tr = Math.max(h[i].h - h[i].l, Math.abs(h[i].h - h[i - 1].c), Math.abs(h[i].l - h[i - 1].c)); atr = atr == null ? tr : (atr * 13 + tr) / 14; if (i < 30) continue;
      const hr = (new Date(h[i].t * 1000).getUTCHours() + 2) % 24, mv = (h[i].c - h[i].o) / atr, x = by[hr] || (by[hr] = { n: 0, sum: 0, up: 0, hardUp: 0, hardDn: 0 });
      x.n++; x.sum += mv; if (mv > 0) x.up++; if (mv >= 1.5) x.hardUp++; if (mv <= -1.5) x.hardDn++; }
    R.hours = {}; for (const k in by) { const x = by[k]; R.hours[k] = { n: x.n, avgAtr: Math.round(100 * x.sum / x.n) / 100, upPct: pct(x.up, x.n), hardUp: pct(x.hardUp, x.n), hardDn: pct(x.hardDn, x.n) }; } }
  // 3 order blocks on 1H, tested with 1H bars (bounce 1 ATR before closing 0.3 ATR through)
  const h1 = agg(d.m1, 3600);
  const eng = new M.Engine({}), st = eng.addSymbol(sym, {}); const s = st.series[3600];
  const C = Object.assign({}, M.DEFAULTS.sci); const seen = new Set(); const tests = [];
  for (let i = 0; i < h1.length; i++) {
    s.pushClosed(h1[i]);
    if (i < 60 || i % 6) continue;
    for (const dirn of ['BUY', 'SELL']) for (const z of eng._orderBlocks(st, 3600, dirn, C)) {
      const key = dirn + z.t; if (seen.has(key) || !z.fresh) continue; seen.add(key);
      tests.push({ dirn, z, from: i + 1, atr: s.atrv });
    }
  }
  let n = 0, bounce = 0, broke = 0, bars = [], dist = [], brk = [], coin = [];
  for (const T of tests) {
    const sg = T.dirn === 'BUY' ? 1 : -1, edge = sg > 0 ? T.z.top : T.z.bot, far = sg > 0 ? T.z.bot : T.z.top;
    let k = T.from; while (k < h1.length && !(sg > 0 ? h1[k].l <= edge : h1[k].h >= edge)) k++;
    if (k >= h1.length - 1) continue; n++; { const zh = (T.z.top - T.z.bot) / T.atr + 0.3; coin.push(zh / (1 + zh)); } // a coin-flip walk's chance of +1 ATR before -zone-0.3 ATR
    let best = 0, res = null;
    for (let j = k; j < Math.min(h1.length, k + 72); j++) {
      best = Math.max(best, sg * ((sg > 0 ? h1[j].h : h1[j].l) - edge));
      if (sg * ((sg > 0 ? h1[j].l : h1[j].h) - far) < -0.3 * T.atr) { res = 'broke'; brk.push(j - k); break; } // wick through (same yardstick as the bounce)
      if (best >= T.atr) { res = 'bounce'; bars.push(j - k); break; }
    }
    if (res === 'bounce') bounce++; else if (res === 'broke') broke++;
    let mx = 0; for (let j = k; j < Math.min(h1.length, k + 24); j++) mx = Math.max(mx, sg * ((sg > 0 ? h1[j].h : h1[j].l) - edge)); dist.push(mx / T.atr);
  }
  const avg = (a) => (a.length ? Math.round((10 * a.reduce((x, y) => x + y, 0)) / a.length) / 10 : null);
  R.ob = { tested: n, bounce1Atr: pct(bounce, n), coinFlipWouldBe: coin.length ? Math.round(1000 * coin.reduce((a, b) => a + b, 0) / coin.length) / 10 : null, brokeFirst: pct(broke, n), hoursToBounce: avg(bars), hoursToBreak: avg(brk), avgBestIn24hAtr: avg(dist) };
  out[sym] = R; process.stderr.write(sym + ' ');
}
fs.writeFileSync(process.argv[2] || path.join(__dirname, 'study.json'), JSON.stringify(out, null, 1));
console.error('done');

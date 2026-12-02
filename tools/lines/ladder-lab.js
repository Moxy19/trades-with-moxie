#!/usr/bin/env node
// Fractal brown x black (EMA 9 x 21) ladder test, 2 Dec 2026. Educational, not financial advice.
// Signal: higher-TF (HTF) EMA9 crosses EMA21; within W HTF candles the entry-TF EMA9 crosses EMA21 the same way -> enter at next 1m open.
// Stop = STOP x ATR(14) of the entry TF. Reports how often T1..T4 (1R..4R) are touched before the stop,
// plus PF for: fixed 1R, fixed 2R, and the "box" plan (1/4 off at each of T1..T4, stop to entry after T1).
// Boom/Crash: a stop on the spike side is filled at the candle extreme (worst case), not at the stop price.
// Spread = 2% of ATR15m in price, as R. node ladder-lab.js <dataDir> ; env MKTS, ETF (900), HTF (3600), W (6), STOP (1.5), PERIOD, SIDE=all|drift
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2]; const MKTS = (process.env.MKTS || '1HZ25V,stpRNG,R_25,R_50,R_75,R_100,1HZ75V').split(',');
const ETF = +(process.env.ETF || 900), HTF = +(process.env.HTF || 3600), W = +(process.env.W || 6), STOP = +(process.env.STOP || 1.5), SIDE = process.env.SIDE || 'all';
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(c, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const x of c) { v = v == null ? x : v + k * (x - v); a.push(v); } return a; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const all = []; let T0 = Infinity, T1 = -Infinity;
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue; const D = JSON.parse(z.gunzipSync(fs.readFileSync(f))); const m1 = D.m1;
  T0 = Math.min(T0, m1[0][0]); T1 = Math.max(T1, m1[m1.length - 1][0]);
  const idx = new Map(m1.map((b, i) => [b[0], i])); const iAt = (t) => { for (let k = 0; k < 5; k++) { const v = idx.get(t + 60 * k); if (v != null) return v; } return null; };
  const spread = 0.02 * median(atr(agg(m1, 900), 14).slice(20));
  const mk = (g) => { const hist = (D['g' + g] || []).filter((r) => r[0] + g <= m1[0][0]); const B = g === 60 ? m1 : hist.concat(agg(m1, g)); const c = B.map((b) => b[4]); return { B, c, A: atr(B, 14), F: ema(c, 9), S: ema(c, 21) }; };
  const E = mk(ETF), H = mk(HTF);
  const lastClosed = (t) => { const B = H.B; let lo = 0, hi = B.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m][0] + HTF <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const boom = /BOOM/.test(s), crash = /CRASH/.test(s);
  for (let i = 60; i < E.B.length - 1; i++) {
    const t = E.B[i][0] + ETF; if (t <= m1[0][0]) continue;
    const cr = E.F[i] > E.S[i] && E.F[i - 1] <= E.S[i - 1] ? 1 : E.F[i] < E.S[i] && E.F[i - 1] >= E.S[i - 1] ? -1 : 0; if (!cr) continue;
    const r2 = lastClosed(t); if (r2 < 60) continue;
    let k0 = -1; for (let k = r2; k > r2 - W && k > 1; k--) if (Math.sign(H.F[k] - H.S[k]) !== Math.sign(H.F[k - 1] - H.S[k - 1])) { k0 = k; break; }
    if (!(k0 > 0 && Math.sign(H.F[k0] - H.S[k0]) === cr && Math.sign(H.F[r2] - H.S[r2]) === cr)) continue;
    let sd = 7 + i * 13 + (+process.env.SEED || 0); const d = process.env.FLIP ? (((sd * 2654435761) >>> 0) % 2 ? 1 : -1) : cr; const spikeSide = (boom && d < 0) || (crash && d > 0); if (SIDE === 'drift' && !spikeSide && (boom || crash)) continue; // drift = sell Boom / buy Crash
    const j = iAt(t); if (j == null || j >= m1.length - 2) continue; const e = m1[j][1], risk = STOP * E.A[i];
    // race
    let best = 0, stopR = null, hit = [false, false, false, false], f1 = null, f2 = null; const parts = [null, null, null, null]; let be = false;
    for (let k = j; k < Math.min(m1.length, j + 1440); k++) { const b = m1[k]; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk, opR = d > 0 ? (b[1] - e) / risk : (e - b[1]) / risk;
      const sl = be ? 0 : -1;
      if (adv <= sl) { const fill = spikeSide ? Math.min(adv, sl) : Math.min(sl, opR); if (f1 == null) f1 = Math.min(-1, spikeSide ? adv : opR) <= -1 && !be ? fill : f1; for (let p = 0; p < 4; p++) if (parts[p] == null) parts[p] = fill; if (f1 == null) f1 = -1; if (f2 == null) f2 = be ? null : fill; stopR = fill; break; }
      best = Math.max(best, fav); for (let p = 0; p < 4; p++) if (!hit[p] && best >= p + 1) { hit[p] = true; parts[p] = p + 1; }
      if (hit[0]) be = true; if (f1 == null && hit[0]) f1 = 1; if (f2 == null && hit[1]) f2 = 2; if (hit[3]) break; }
    // fixed 2R: if T1 hit then stop at entry? no: plain fixed 2R with -1R stop computed separately below
    const lastK = Math.min(m1.length - 1, j + 1439), lastR = d > 0 ? (m1[lastK][4] - e) / risk : (e - m1[lastK][4]) / risk;
    for (let p = 0; p < 4; p++) if (parts[p] == null) parts[p] = be ? Math.max(0, lastR) : lastR;
    // plain fixed targets with -1R stop (no break-even)
    const fixed = (tg) => { for (let k = j; k < Math.min(m1.length, j + 1440); k++) { const b = m1[k]; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk, opR = d > 0 ? (b[1] - e) / risk : (e - b[1]) / risk; if (adv <= -1) return spikeSide ? Math.min(-1, adv) : Math.min(-1, opR); if (fav >= tg) return tg; } return lastR; };
    all.push({ s, t, d, hit, box: parts.reduce((a, b) => a + b, 0) / 4, x1: fixed(1), x2: fixed(2), x04: fixed(0.4), cost: spread / risk });
  }
}
const P = process.env.PERIOD || 'all', cut = T0 + (T1 - T0) / 2; const L = all.filter((x) => P === 'all' || (P === 'train' ? x.t < cut : x.t >= cut)); const days = (T1 - T0) / 86400 * (P === 'all' ? 1 : 0.5);
const pf = (k) => { let g = 0, l = 0; for (const x of L) { const r = x[k] - x.cost; if (r > 0) g += r; else l -= r; } return [l ? g / l : 99, g - l]; };
const pct = (fn) => (100 * L.filter(fn).length / L.length).toFixed(0) + '%';
const by = {}; for (const x of L) (by[x.s] = by[x.s] || []).push(x);
const row = (name, LL) => { const pfk = (k) => { let g = 0, l = 0; for (const x of LL) { const r = x[k] - x.cost; if (r > 0) g += r; else l -= r; } return (l ? g / l : 99).toFixed(2); };
  const p = (fn) => (100 * LL.filter(fn).length / LL.length).toFixed(0).padStart(3) + '%';
  return `${name.padEnd(12)} n${String(LL.length).padEnd(5)} /day ${(LL.length / days).toFixed(1).padEnd(5)} T1 ${p((x) => x.hit[0])} T2 ${p((x) => x.hit[1])} T3 ${p((x) => x.hit[2])} T4 ${p((x) => x.hit[3])} | PF 0.4R ${pfk('x04')}  1R ${pfk('x1')}  2R ${pfk('x2')}  box ${pfk('box')}  cost ${(LL.reduce((a, x) => a + x.cost, 0) / LL.length).toFixed(3)}R`; };
console.log(`Fractal EMA9x21: entry ${ETF / 60}m after ${HTF / 60}m cross within ${W}, stop ${STOP} ATR, PERIOD ${P}, SIDE ${SIDE}, ${days.toFixed(0)} days`);
console.log(row('ALL', L)); for (const s of Object.keys(by).sort()) console.log(row(s, by[s]));

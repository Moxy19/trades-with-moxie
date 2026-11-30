// CRT "4H candle with no bottom wick" lab (user PDF 30 Nov 2026, reel by @massimotsr).
// Part A (the claim): after a bullish HTF candle with no lower wick, does price return to its low within 5/10 candles
//   more often than after a bullish candle WITH a lower wick, at the same distance (close-low in ATR)? Mirror for bearish.
// Part B (the trade): no-wick bull candle -> price sweeps the prior 7-day high within 10 HTF candles -> on M5 a bullish FVG
//   forms after the sweep and an M5 candle closes below it (IFVG) -> short at that close, SL above sweep high, TP = candle low.
//   Mirror for bearish no-top-wick candles. Raced on 1m, 0.05R cost.
// Usage: HTF=14400 node tools/sit/crt-lab.js tools/v117/data 1HZ25V stpRNG ...
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], syms = process.argv.slice(3);
const COST = +(process.env.COST || 0.05), HTF = +(process.env.HTF || 14400), WICK = +(process.env.WICK || 0.05), X = [0.5, 1, 2];
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function race(m1, j, d, e, sl, up, max) { for (let k = j; k < Math.min(m1.length, j + max); k++) { const f = d > 0 ? m1[k][2] - e : e - m1[k][3], a = d > 0 ? e - m1[k][3] : m1[k][2] - e; if (a >= sl) return 0; if (f >= up) return 1; } return -1; }
const pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-';
const A = {}, Bt = {}; const gA = k => A[k] = A[k] || { n: 0, r5: 0, r10: 0 };
const gB = k => Bt[k] = Bt[k] || { n: 0, w: X.map(() => 0), tn: 0, tw: 0, tR: 0, tRR: 0 };
let totDays = 0;
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1; const idx = new Map(m1.map((b, i) => [b[0], i])); totDays += m1.length / 1440;
  const H = agg(m1, HTF), HA = atr(H, 14), M = agg(m1, 300), Mi = new Map(M.map((b, i) => [b[0], i]));
  const per7 = Math.round(7 * 86400 / HTF);
  for (let i = per7; i < H.length - 11; i++) {
    const [t, o, h, l, c] = H[i], rng = h - l, a = HA[i - 1]; if (!(rng > 0)) continue;
    const d = c > o ? 1 : c < o ? -1 : 0; if (!d) continue;
    const body = Math.abs(c - o) / rng, wick = d > 0 ? (o - l) / rng : (h - o) / rng;      // wick on the "open" side
    const noWick = wick <= WICK, withWick = wick >= 0.2; if (!(body >= 0.5) || !(noWick || withWick)) continue;
    const lvl = d > 0 ? l : h, dist = Math.abs(c - lvl) / a, bucket = dist < 1 ? '<1ATR' : dist < 2 ? '1-2ATR' : '>2ATR';
    let r5 = 0, r10 = 0; for (let k = 1; k <= 10; k++) { const hit = d > 0 ? H[i + k][3] <= lvl : H[i + k][2] >= lvl; if (hit) { if (k <= 5) r5 = 1; r10 = 1; break; } }
    for (const key of [(noWick ? 'noWick' : 'withWick') + ' ' + bucket, (noWick ? 'noWick' : 'withWick') + ' all']) { const q = gA(key); q.n++; q.r5 += r5; q.r10 += r10; }
    if (!noWick) continue;
    // Part B: sweep of prior 7-day extreme (opposite side), then IFVG on M5
    let pool = d > 0 ? -Infinity : Infinity; for (let k = i - per7 + 1; k <= i; k++) pool = d > 0 ? Math.max(pool, H[k][2]) : Math.min(pool, H[k][3]);
    if (d > 0 ? c >= pool : c <= pool) { /* candle itself took the pool: use it as already swept */ }
    let mi = Mi.get(t + HTF); if (mi == null) continue; const mEnd = Mi.get(H[i + 10][0] + HTF) || M.length - 1;
    let swept = d > 0 ? h > pool && false : false, ext = d > 0 ? h : l, fvgs = [], trade = null;
    for (; mi < mEnd && !trade; mi++) {
      const b = M[mi];
      if (d > 0 ? b[3] <= lvl : b[2] >= lvl) break;                    // target reached before any entry: setup gone
      ext = d > 0 ? Math.max(ext, b[2]) : Math.min(ext, b[3]);
      if (!swept && (d > 0 ? b[2] > pool : b[3] < pool)) swept = true;
      if (!swept) continue;
      if (mi >= 2) { const c1 = M[mi - 2], c3 = b; if (d > 0 ? c3[3] > c1[2] : c3[2] < c1[3]) fvgs.push(d > 0 ? c1[2] : c1[3]); } // bullish FVG bottom (or bearish FVG top)
      const inv = fvgs.find(e => d > 0 ? b[4] < e : b[4] > e);
      if (inv != null) trade = { e: b[4], sl: Math.abs(ext - b[4]) + 0.05 * a, j: idx.get(b[0] + 240) };
    }
    if (!trade || trade.j == null) continue;
    const dir = -d, tgt = Math.abs(trade.e - lvl); const r = X.map(x => race(m1, trade.j + 1, dir, trade.e, trade.sl, x * trade.sl, 1440 * 5)); if (r.some(v => v < 0)) continue;
    for (const key of [s, 'ALL']) {
      const q = gB(key); q.n++; r.forEach((v, k) => q.w[k] += v);
      const v = race(m1, trade.j + 1, dir, trade.e, trade.sl, tgt, 1440 * 5); if (v >= 0) { const rr = tgt / trade.sl; q.tn++; q.tw += v; q.tRR += rr; q.tR += v ? rr - COST : -1 - COST; }
    }
  }
}
console.log(`HTF ${HTF / 3600}h, no-wick = wick <= ${WICK * 100}% of range, body >= 50%. Markets: ${syms.join(' ')}`);
console.log('\nPart A: return to the candle low (bull) / high (bear) within 5 / 10 candles');
for (const k of Object.keys(A).sort()) console.log(k.padEnd(18), 'n' + String(A[k].n).padEnd(6), '5 candles', pct(A[k].r5, A[k].n).padStart(4), '  10 candles', pct(A[k].r10, A[k].n).padStart(4));
console.log('\nPart B: full model (sweep 7-day pool, M5 IFVG, TP candle low/high). Coin flip at 0.5/1/2R = 67/50/33%');
for (const k of Object.keys(Bt)) { const q = Bt[k]; const p = q.w.map(w => w / q.n);
  console.log(k.padEnd(10), 'n' + String(q.n).padEnd(5), (k === 'ALL' ? (q.n / (totDays / syms.length)).toFixed(2) + '/d' : '').padEnd(8), 'win@' + X.join('/') + 'R', p.map(v => (100 * v).toFixed(0)).join('/'),
    'PF', X.map((x, m) => p[m] < 1 ? ((p[m] * (x - COST)) / ((1 - p[m]) * (1 + COST))).toFixed(2) : 'inf').join('/'),
    q.tn ? `| TP at candle low: ${pct(q.tw, q.tn)} win, avg target ${(q.tRR / q.tn).toFixed(1)}R, ${(q.tR / q.tn).toFixed(2)}R/trade` : '', q.n < 30 ? '(few)' : ''); }

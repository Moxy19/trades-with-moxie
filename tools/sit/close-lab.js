// "Never enter before the close" lab (user PDF 30 Nov 2026, reel by @shellsignals).
// Resistance/support = highest high / lowest low of the previous N candles. Two ways to trade the same breakout:
//  early: buy-stop at the level the moment price trades through it (mid-candle). SL = level - 0.2 ATR... (same SL point for both)
//  close: wait for the candle to CLOSE beyond the level, enter at next candle open, SL below the level (level - 0.2 ATR).
// Also: fake-breakout rate (candle pokes through but closes back inside) and an HTF-trend (1H EMA50) filtered variant.
// Usage: node tools/sit/close-lab.js tools/v117/data 1HZ25V stpRNG ...
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], syms = process.argv.slice(3);
const COST = +(process.env.COST || 0.05), N = +(process.env.N || 20), BUF = 0.2, X = [0.5, 1, 2];
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(B, n) { const e = []; let v = B[0][4]; for (const b of B) { v += (b[4] - v) * 2 / (n + 1); e.push(v); } return e; }
function race(m1, j, d, e, sl, up, max) { for (let k = j; k < Math.min(m1.length, j + max); k++) { const f = d > 0 ? m1[k][2] - e : e - m1[k][3], a = d > 0 ? e - m1[k][3] : m1[k][2] - e; if (a >= sl) return 0; if (f >= up) return 1; } return -1; }
const R = {}; const g = k => R[k] = R[k] || { n: 0, w: X.map(() => 0), slR: 0 }; let days = 0; const fk = {};
function add(k, m1, j, d, e, sl, a) { if (!(sl > 0) || j == null) return; const r = X.map(x => race(m1, j, d, e, sl, x * sl, 1440 * 3)); if (r.some(v => v < 0)) return; const q = g(k); q.n++; r.forEach((v, m) => q.w[m] += v); q.slR += sl / a; }
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1; const idx = new Map(m1.map((b, i) => [b[0], i])); days += m1.length / 1440;
  const H = agg(m1, 3600), He = ema(H, 50), Hm = new Map(H.map((b, i) => [b[0], i]));
  const trend = t => { const i = Hm.get(Math.floor(t / 3600) * 3600) - 1; return i >= 1 ? (H[i][4] > He[i] && He[i] > He[i - 1] ? 1 : H[i][4] < He[i] && He[i] < He[i - 1] ? -1 : 0) : 0; };
  for (const [tf, sec] of [['5m', 300], ['15m', 900], ['1h', 3600]]) {
    const B = agg(m1, sec), A = atr(B, 14); const f = fk[tf] = fk[tf] || { poke: 0, fake: 0 };
    for (let i = N + 15; i < B.length - 1; i++) {
      const a = A[i - 1]; let hi = -Infinity, lo = Infinity; for (let k = i - N; k < i; k++) { hi = Math.max(hi, B[k][2]); lo = Math.min(lo, B[k][3]); }
      if (B[i - 1][4] > hi || B[i - 1][4] < lo) continue;
      for (const d of [1, -1]) {
        const lvl = d > 0 ? hi : lo, b = B[i]; if (!(d > 0 ? b[2] > lvl : b[3] < lvl)) continue;
        const closed = d > 0 ? b[4] > lvl : b[4] < lvl; f.poke++; if (!closed) f.fake++;
        const slPt = lvl - d * BUF * a, tr = trend(b[0]);
        // early: fill at the level on the first 1m bar that trades through it, race from the next minute
        let j = idx.get(b[0]); while (j != null && j < m1.length && !(d > 0 ? m1[j][2] > lvl : m1[j][3] < lvl)) j++;
        add(tf + ' early', m1, j + 1, d, lvl, Math.abs(lvl - slPt), a); if (tr === d) add(tf + ' early+trend', m1, j + 1, d, lvl, Math.abs(lvl - slPt), a);
        if (closed) { const jn = idx.get(B[i + 1][0]), e = B[i + 1][1], sl = d * (e - slPt);
          add(tf + ' close', m1, jn, d, e, sl, a); if (tr === d) add(tf + ' close+trend', m1, jn, d, e, sl, a); }
      }
    }
  }
}
const nd = days / syms.length;
console.log(`Breakout of ${N}-candle high/low, SL ${BUF} ATR beyond the level, 0.05R cost. Markets: ${syms.join(' ')} (${nd.toFixed(0)} d). Coin flip 67/50/33%`);
for (const tf in fk) console.log(`${tf}: candles poking through the level ${fk[tf].poke}, closed back inside (fake) ${(100 * fk[tf].fake / fk[tf].poke).toFixed(0)}%`);
for (const k in R) { const q = R[k], p = q.w.map(w => w / q.n);
  console.log(k.padEnd(16), 'n' + String(q.n).padEnd(6), (q.n / nd).toFixed(1).padStart(5) + '/d', 'win@0.5/1/2R', p.map(v => (100 * v).toFixed(0)).join('/'), 'PF', X.map((x, m) => ((p[m] * (x - COST)) / ((1 - p[m]) * (1 + COST))).toFixed(2)).join('/'), 'avg SL', (q.slR / q.n).toFixed(2) + ' ATR'); }

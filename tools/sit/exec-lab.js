// Execution lab: on a random walk the entry doesn't matter, so test only what we control.
// One trade at a time per market. A trade opens at every 15m close when flat. Direction = golden rule (1H EMA50 trend,
// skip when no trend) or a coin flip. SL = k x ATR(15m). TP = x R. Spread charged as c x ATR(15m) per trade.
// Reports win %, R/trade net of spread, PF, trades/day, longest losing streak.
// Usage: node tools/sit/exec-lab.js tools/v117/data 1HZ25V stpRNG
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], syms = process.argv.slice(3);
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(B, n) { const e = []; let v = B[0][4]; for (const b of B) { v += (b[4] - v) * 2 / (n + 1); e.push(v); } return e; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rows = [];
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1; const idx = new Map(m1.map((b, i) => [b[0], i])); const days = m1.length / 1440;
  const B = agg(m1, 900), A = atr(B, 14), H = agg(m1, 3600), He = ema(H, 50), Hm = new Map(H.map((b, i) => [b[0], i]));
  const trend = t => { const i = Hm.get(Math.floor(t / 3600) * 3600) - 1; return i >= 1 ? (H[i][4] > He[i] && He[i] > He[i - 1] ? 1 : H[i][4] < He[i] && He[i] < He[i - 1] ? -1 : 0) : 0; };
  for (const mode of ['golden', 'coin']) for (const k of [0.5, 1, 2]) for (const x of [0.25, 0.5, 1]) for (const c of [0, 0.02, 0.05]) {
    let n = 0, w = 0, sumR = 0, gw = 0, gl = 0, streak = 0, maxStreak = 0, busyUntil = 0;
    for (let i = 60; i < B.length - 1; i++) {
      const t = B[i][0] + 900; if (t < busyUntil) continue;
      const d = mode === 'golden' ? trend(B[i][0]) : (rnd() < 0.5 ? 1 : -1); if (!d) continue;
      const a = A[i], sl = k * a, e = B[i][4]; let j = idx.get(t); if (j == null) continue; let res = null;
      for (; j < m1.length; j++) { const fav = d > 0 ? m1[j][2] - e : e - m1[j][3], adv = d > 0 ? e - m1[j][3] : m1[j][2] - e; if (adv >= sl) { res = 0; break; } if (fav >= x * sl) { res = 1; break; } }
      if (res == null) break; busyUntil = m1[j][0] + 60;
      const cost = c * a / sl, r = res ? x - cost : -1 - cost; n++; w += res; sumR += r; if (r > 0) gw += r; else gl -= r;
      streak = res ? 0 : streak + 1; maxStreak = Math.max(maxStreak, streak);
    }
    rows.push({ s, mode, k, x, c, n, perDay: n / days, win: w / n, R: sumR / n, pf: gw / gl, maxStreak });
  }
}
console.log('market   dir     SL(ATR15) TP(R) spread(ATR15)   trades/d  win%  coin%  R/trade   PF   max losing streak');
for (const r of rows) console.log(r.s.padEnd(8), r.mode.padEnd(7), String(r.k).padEnd(9), String(r.x).padEnd(5), String(r.c).padEnd(13), r.perDay.toFixed(1).padStart(8), (100 * r.win).toFixed(1).padStart(6), (100 / (1 + r.x)).toFixed(0).padStart(5), r.R.toFixed(3).padStart(9), r.pf.toFixed(2).padStart(6), String(r.maxStreak).padStart(8));

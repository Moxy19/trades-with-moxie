// S.I.T (Instagram @synthetic.indices.trader) style lab: supply/demand zones, break + flip retest, channel break.
// Rules read from his posts/stories (30 Nov 2026): blue supply/demand boxes, rising channel break, "Past floor" ->
// "Past Demand" flips to resistance, sell the retest, target the next demand box below. Several equal lots per idea.
// Fill = limit at zone edge, outcome raced on 1m candles from the minute after the fill.
// Usage: node tools/sit/sit-lab.js tools/v117/data 1HZ25V stpRNG ...
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], syms = process.argv.slice(3);
const COST = +(process.env.COST || 0.05);           // spread/slippage in R per trade
const X = [0.25, 0.5, 1, 2];                         // fixed R targets
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(B, n) { const e = []; let v = B[0][4]; for (const b of B) { v += (b[4] - v) * 2 / (n + 1); e.push(v); } return e; }
// race from 1m index j: returns R reached first: +x (win) or -1 (loss); null if unresolved
function race(m1, j, d, e, sl, up, max) { for (let k = j; k < Math.min(m1.length, j + max); k++) { const h = m1[k][2], l = m1[k][3]; const f = d > 0 ? h - e : e - l, a = d > 0 ? e - l : h - e; if (a >= sl) return 0; if (f >= up) return 1; } return -1; }
const T = () => ({ n: 0, w: X.map(() => 0), zn: 0, znR: 0, zw: 0, half: [[0, 0], [0, 0]] });
function add(t, m1, j, d, e, sl, tgt, max, half) {
  if (!(sl > 0)) return; const r = X.map(x => race(m1, j, d, e, sl, x * sl, max)); if (r.some(v => v < 0)) return;
  t.n++; r.forEach((v, k) => t.w[k] += v); t.half[half][0]++; t.half[half][1] += r[0];
  if (tgt != null) { const tr = Math.abs(tgt - e) / sl; if (tr >= 0.5) { const v = race(m1, j, d, e, sl, tr * sl, max); if (v >= 0) { t.zn++; t.zw += v; t.znR += v ? tr - COST : -1 - COST; } } }
}
function fmt(t, days) {
  if (t.n < 15) return 'n' + t.n + ' (too few)'; const p = t.w.map(w => w / t.n);
  const pf = X.map((x, k) => ((p[k] * (x - COST)) / ((1 - p[k]) * (1 + COST))).toFixed(2));
  const zs = t.zn ? ` | to next zone: ${(100 * t.zw / t.zn).toFixed(0)}% win, ${(t.znR / t.zn).toFixed(2)}R/trade` : '';
  return `n${String(t.n).padEnd(5)}${(t.n / days).toFixed(1).padStart(5)}/d win@${X.join('/')}R ${p.map(v => (100 * v).toFixed(0).padStart(3)).join('/')}  PF ${pf.join('/')}  0.25R halves ${t.half.map(h => h[0] ? (100 * h[1] / h[0]).toFixed(0) : '-').join('/')}${zs}`;
}
const tot = {};
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1; const idx = new Map(m1.map((b, i) => [b[0], i])); const days = m1.length / 1440;
  console.log(`\n=== ${s} (${days.toFixed(0)} days). Coin flip win = ${X.map(x => (100 / (1 + x)).toFixed(0)).join('/')}%`);
  const H = agg(m1, 3600), He = ema(H, 50), Hmap = new Map(H.map((b, i) => [b[0], i]));
  const htf = t => { const i = Hmap.get(Math.floor(t / 3600) * 3600) - 1; if (!(i >= 1)) return 0; return H[i][4] > He[i] && He[i] > He[i - 1] ? 1 : H[i][4] < He[i] && He[i] < He[i - 1] ? -1 : 0; };
  for (const [tf, sec] of [['5m', 300], ['15m', 900]]) {
    const B = agg(m1, sec), A = atr(B, 14), max = 1440 * 2;
    const g = { freshZone: T(), freshZoneHTF: T(), flipRetest: T(), flipRetestHTF: T(), channelBreak: T(), channelBreakHTF: T(), chanPlusFlip: T() };
    let lastChan = null;
    const zones = []; // {d:+1 demand/-1 supply, lo, hi, born, state:'fresh'|'used'|'flipped', flipAt}
    const nextZone = (d, e) => { let best = null; for (const q of zones) { if (q.state === 'dead') continue; if (d < 0) { if (q.hi < e && q.d > 0 && (best == null || q.hi > best)) best = q.hi; } else { if (q.lo > e && q.d < 0 && (best == null || q.lo < best)) best = q.lo; } } return best; };
    let chanArmed = null;
    for (let i = 60; i < B.length - 1; i++) {
      const b = B[i], a = A[i - 1], half = i < B.length / 2 ? 0 : 1;
      const j0 = idx.get(b[0]); if (j0 == null) continue;
      // 1) existing zones: check touches / breaks inside this bar, on 1m path (causal)
      for (const q of zones) {
        if (q.state === 'dead' || i <= q.born) continue;
        if (i - q.born > 288) { q.state = 'dead'; continue; }
        if (q.state === 'fresh') {
          const edge = q.d > 0 ? q.hi : q.lo;
          if (q.d > 0 ? b[3] <= edge : b[2] >= edge) {
            // first return to fresh zone -> trade with zone direction, SL beyond far side
            const e = edge, sl = (q.hi - q.lo) + 0.1 * a; let jj = j0; while (jj < m1.length && (q.d > 0 ? m1[jj][3] > e : m1[jj][2] < e)) jj++;
            const tg = nextZone(q.d, e); add(g.freshZone, m1, jj + 1, q.d, e, sl, tg, max, half);
            if (htf(b[0]) === q.d) add(g.freshZoneHTF, m1, jj + 1, q.d, e, sl, tg, max, half);
            q.state = 'used';
          }
        }
        if ((q.state === 'fresh' || q.state === 'used') && (q.d > 0 ? b[4] < q.lo - 0.05 * a : b[4] > q.hi + 0.05 * a)) { q.state = 'flipped'; q.flipAt = i; continue; }
        if (q.state === 'flipped' && i > q.flipAt) {
          if (i - q.flipAt > 48) { q.state = 'dead'; continue; }
          const d = -q.d, e = d < 0 ? q.lo : q.hi; // broken demand -> sell at its low (retest from below)
          if (d < 0 ? b[2] >= e : b[3] <= e) {
            const sl = (q.hi - q.lo) + 0.1 * a; let jj = j0; while (jj < m1.length && (d < 0 ? m1[jj][2] < e : m1[jj][3] > e)) jj++;
            const tg = nextZone(d, e); add(g.flipRetest, m1, jj + 1, d, e, sl, tg, max, half);
            if (htf(b[0]) === d) add(g.flipRetestHTF, m1, jj + 1, d, e, sl, tg, max, half);
            if (lastChan && lastChan.d === d && i - lastChan.i <= 24) add(g.chanPlusFlip, m1, jj + 1, d, e, sl, tg, max, half);
            q.state = 'dead';
          }
        }
      }
      // 2) channel break (rising/falling regression channel over 48 bars, then close outside -> sell/buy retest of the line)
      if (chanArmed && i > chanArmed.i) {
        const c = chanArmed, line = c.a + c.b * (i - c.x0);
        if (i - c.i > 12) chanArmed = null;
        else if (c.d < 0 ? b[2] >= line : b[3] <= line) {
          const e = line, sl = 1.0 * a; let jj = j0; while (jj < m1.length && (c.d < 0 ? m1[jj][2] < e : m1[jj][3] > e)) jj++;
          const tg = nextZone(c.d, e); add(g.channelBreak, m1, jj + 1, c.d, e, sl, tg, max, half);
          if (htf(b[0]) === c.d) add(g.channelBreakHTF, m1, jj + 1, c.d, e, sl, tg, max, half);
          chanArmed = null;
        }
      }
      if (!chanArmed) {
        const N = 48, x0 = i - N; let sx = 0, sy = 0, sxx = 0, sxy = 0; for (let k = 0; k < N; k++) { const y = B[x0 + k][4]; sx += k; sy += y; sxx += k * k; sxy += k * y; }
        const bb = (N * sxy - sx * sy) / (N * sxx - sx * sx), aa = (sy - bb * sx) / N; let dev = 0, ss = 0, st = 0; const my = sy / N;
        for (let k = 0; k < N; k++) { const r = B[x0 + k][4] - (aa + bb * k); dev = Math.max(dev, Math.abs(r)); ss += r * r; st += (B[x0 + k][4] - my) ** 2; }
        const r2 = 1 - ss / st, slopeAtr = bb * N / a;
        if (r2 > 0.6 && Math.abs(slopeAtr) > 4) {
          const lower = aa + bb * N - dev, upper = aa + bb * N + dev;
          if (bb > 0 && b[4] < lower) { chanArmed = { d: -1, a: aa - dev, b: bb, x0: x0, i }; lastChan = { d: -1, i }; }
          if (bb < 0 && b[4] > upper) { chanArmed = { d: 1, a: aa + dev, b: bb, x0: x0, i }; lastChan = { d: 1, i }; }
        }
      }
      // 3) new zone born at close of bar i: impulse (body >= 1.5 ATR, or 2-bar move >= 2 ATR) leaving a base candle
      const body = b[4] - b[1], two = b[4] - B[i - 1][1];
      const imp = Math.abs(body) >= 1.5 * a ? Math.sign(body) : Math.abs(two) >= 2 * a && Math.sign(two) === Math.sign(body) ? Math.sign(two) : 0;
      if (imp) {
        let k = i - 1; if (Math.abs(two) >= 2 * a && Math.abs(body) < 1.5 * a) k = i - 2;
        const base = B[k]; const lo = Math.min(base[1], base[4], base[3]), hi = Math.max(base[1], base[4], base[2]);
        if (hi - lo > 0 && hi - lo < 1.5 * a) zones.push({ d: imp, lo, hi, born: i, state: 'fresh' });
      }
      if (zones.length > 400) zones.splice(0, zones.length - 400);
    }
    for (const k in g) { console.log(tf.padEnd(4), k.padEnd(16), fmt(g[k], days)); const tk = tf + ' ' + k; tot[tk] = tot[tk] || { ...T(), days: 0 }; const t = tot[tk]; t.n += g[k].n; g[k].w.forEach((v, q) => t.w[q] += v); t.zn += g[k].zn; t.zw += g[k].zw; t.znR += g[k].znR; for (const h of [0, 1]) { t.half[h][0] += g[k].half[h][0]; t.half[h][1] += g[k].half[h][1]; } t.days = days; }
  }
}
if (syms.length > 1) { console.log(`\n=== ALL ${syms.length} markets (per-day = total)`); for (const k in tot) console.log(k.padEnd(21), fmt(tot[k], tot[k].days)); }

// V75 "Higher Low + Past Floors" lab (user PDF 30 Nov 2026). Long only.
// HTF (H4 default): sharp drop -> swing low L1 -> higher swing low L2 sitting on a "floor" (>=2 earlier HTF swing lows
// clustered within 0.4 ATR). LTF (M15/M5): strong bull candle closes above floor top, retest touches floor without closing
// below it, bullish confirmation candle closes back above -> buy at that close. SL below min(L2, floor low) - 0.1 HTF ATR.
// TP = nearest earlier HTF swing high above entry. Outcome raced on 1m from the next minute, 0.05R cost.
// Usage: HTF=14400 node tools/sit/hl-floor-lab.js tools/v117/data R_75 R_50 ...
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], syms = process.argv.slice(3);
const COST = +(process.env.COST || 0.05), HTF = +(process.env.HTF || 14400), X = [0.25, 0.5, 1, 2];
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function race(m1, j, e, sl, up, max) { for (let k = j; k < Math.min(m1.length, j + max); k++) { if (e - m1[k][3] >= sl) return 0; if (m1[k][2] - e >= up) return 1; } return -1; }
const T = () => ({ n: 0, w: X.map(() => 0), tn: 0, tw: 0, tR: 0, tRR: 0, two: 0, twoN: 0 });
function fmt(t, days) {
  if (!t.n) return 'n0'; const p = t.w.map(w => w / t.n);
  const pf = X.map((x, k) => p[k] < 1 ? ((p[k] * (x - COST)) / ((1 - p[k]) * (1 + COST))).toFixed(2) : 'inf');
  return `n${String(t.n).padEnd(4)}${(t.n / days).toFixed(2).padStart(5)}/d win@${X.join('/')}R ${p.map(v => (100 * v).toFixed(0).padStart(3)).join('/')} PF ${pf.join('/')}` +
    (t.tn ? ` | TP swing high: ${(100 * t.tw / t.tn).toFixed(0)}% win, avg target ${(t.tRR / t.tn).toFixed(1)}R, ${(t.tR / t.tn).toFixed(2)}R/trade` : '') +
    (t.twoN ? ` | +2R before -1R ${(100 * t.two / t.twoN).toFixed(0)}% (coin 33%)` : '') + (t.n < 15 ? '  (too few)' : '');
}
const tot = {};
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1; const idx = new Map(m1.map((b, i) => [b[0], i])); const days = m1.length / 1440;
  const H = agg(m1, HTF), HA = atr(H, 14), F = 2;
  // confirmed swings: swing at i is known at close of bar i+F
  const lows = [], highs = [];
  for (let i = F; i < H.length - F; i++) {
    let lo = true, hi = true; for (let k = 1; k <= F; k++) { if (!(H[i][3] < H[i - k][3] && H[i][3] <= H[i + k][3])) lo = false; if (!(H[i][2] > H[i - k][2] && H[i][2] >= H[i + k][2])) hi = false; }
    if (lo) lows.push({ i, p: H[i][3], known: H[i + F][0] + HTF }); if (hi) highs.push({ i, p: H[i][2], known: H[i + F][0] + HTF });
  }
  // setups: variant 'full' = drop + HL + floor; 'hlOnly' = drop + HL (no floor); 'floorOnly' = low on floor (no HL rule)
  const setups = [];
  for (let n = 1; n < lows.length; n++) {
    const L2 = lows[n], L1 = lows[n - 1], a = HA[L2.i];
    const prevHigh = highs.filter(h => h.i < L1.i).pop();
    const drop = prevHigh && prevHigh.p - L1.p >= 2.5 * HA[L1.i];
    const hl = L2.p > L1.p && L2.p - L1.p < 1.5 * a;
    const prior = lows.slice(Math.max(0, n - 12), n).filter(q => L2.i - q.i <= 60 && Math.abs(q.p - L2.p) <= 0.4 * a);
    const floor = prior.length >= 2;
    const zone = floor ? { lo: Math.min(L2.p, ...prior.map(q => q.p)), hi: Math.max(L2.p, ...prior.map(q => q.p)) } : { lo: Math.min(L1.p, L2.p), hi: Math.max(L1.p, L2.p) };
    zone.hi = Math.max(zone.hi, zone.lo + 0.15 * a);
    const tags = []; if (drop && hl && floor) tags.push('full'); if (drop && hl) tags.push('hlOnly'); if (floor) tags.push('floorOnly');
    if (tags.length) setups.push({ tags, zone, L2, a, highs: highs.filter(h => h.known <= L2.known) });
  }
  console.log(`\n=== ${s} (${days.toFixed(0)} d) HTF ${HTF / 3600}h: ${setups.length} HTF setups (full ${setups.filter(q => q.tags.includes('full')).length}). Coin flip ${X.map(x => (100 / (1 + x)).toFixed(0)).join('/')}%`);
  for (const [tf, sec] of [['M15', 900], ['M5', 300]]) {
    const B = agg(m1, sec), A = atr(B, 14), bi = new Map(B.map((b, i) => [b[0], i])); const g = { full: T(), hlOnly: T(), floorOnly: T() };
    for (const su of setups) {
      let i = bi.get(Math.floor(su.L2.known / sec) * sec); if (i == null) continue; const end = i + Math.round(6 * HTF / sec); const z0 = su.zone;
      let broke = -1, done = false;
      for (; i < Math.min(B.length - 1, end) && !done; i++) {
        const b = B[i], a = A[i - 1] || A[i];
        if (b[4] < z0.lo - 0.3 * su.a) break; // floor failed
        if (broke < 0) { if (b[4] > z0.hi && b[4] - b[1] >= +(process.env.BODY || 1.0) * a && b[1] <= z0.hi + 0.5 * a) broke = i; continue; }
        if (i - broke > 48) break;
        if (b[3] <= z0.hi && b[4] >= z0.lo && b[4] > z0.hi && b[4] > b[1]) { // retest + bullish close back above
          const e = b[4], sl = e - (Math.min(su.L2.p, z0.lo) - 0.1 * su.a); const j = idx.get(b[0] + sec - 60); if (j == null || !(sl > 0)) break;
          const tp = su.highs.filter(h => h.p > e + 0.5 * sl).map(h => h.p).sort((p, q) => p - q)[0];
          const r = X.map(x => race(m1, j + 1, e, sl, x * sl, 1440 * 5)); if (r.some(v => v < 0)) break;
          for (const tg of su.tags) {
            const t = g[tg]; t.n++; r.forEach((v, k) => t.w[k] += v); t.twoN++; t.two += r[3];
            if (tp) { const rr = (tp - e) / sl, v = race(m1, j + 1, e, sl, tp - e, 1440 * 5); if (v >= 0) { t.tn++; t.tw += v; t.tRR += rr; t.tR += v ? rr - COST : -1 - COST; } }
          }
          done = true;
        }
      }
    }
    for (const k in g) { console.log(tf.padEnd(4), k.padEnd(10), fmt(g[k], days)); const tk = tf + ' ' + k; const t = tot[tk] = tot[tk] || { ...T(), days }; const q = g[k]; t.n += q.n; q.w.forEach((v, m) => t.w[m] += v); for (const f of ['tn', 'tw', 'tR', 'tRR', 'two', 'twoN']) t[f] += q[f]; }
  }
}
if (syms.length > 1) { console.log(`\n=== ALL ${syms.length} markets (per-day = total)`); for (const k in tot) console.log(k.padEnd(15), fmt(tot[k], tot[k].days)); }

#!/usr/bin/env node
// TradesbySci Trend Targets "85%" lab, 3 Dec 2026. Educational, not financial advice.
// Question: can MTF bias (1H/2H/4H), re-entry ("buy again") signals, line-fractal crosses and a small TP1
// reach 85%+ wins with a real edge (better than random direction at the same moments, after spread)?
// node trend-targets-85-lab.js <dataDir> [stats]
//   env TF=300 chart TF (s); MKTS list; SPREAD (share of median 15m ATR, default 0.02)
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], STATS = process.argv[3] === 'stats';
const TF = +(process.env.TF || 300), SPREAD = +(process.env.SPREAD || 0.02);
const MKTS = (process.env.MKTS || 'R_25,1HZ25V,stpRNG,R_50,R_75,R_100,1HZ75V').split(',');
const TPS = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 1];

function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function ema(B, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const b of B) { v = v == null ? b[4] : v + k * (b[4] - v); a.push(v); } return a; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
let seed = 777 + (+process.env.SEED || 0); const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// for each TP: did it touch TP before -1R (stop first inside a candle)? also best R reached before stop (for runner)
function race(m1, j, d, e, risk) {
  let best = 0, stopped = false, k = j; const end = Math.min(m1.length, j + 1440);
  for (; k < end; k++) { const b = m1[k]; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk; if (adv <= -1) { stopped = true; break; } if (fav > best) best = fav; if (best >= 1) break; }
  const lastR = stopped ? -1 : (d > 0 ? m1[Math.min(k, end - 1)][4] - e : e - m1[Math.min(k, end - 1)][4]) / risk;
  return { best, stopped, lastR };
}
// outcome in R for a fixed TP: +tp if reached before stop, else -1 (or the 24h close if neither)
const outR = (r, tp) => (r.best >= tp ? tp : r.stopped ? -1 : Math.min(r.lastR, tp));

const rows = []; let days = 0;
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue;
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(f))).m1; days = Math.max(days, m1.length / 1440);
  if (STATS) { stats(s, m1); continue; }
  const idx = new Map(m1.map((b, i) => [b[0], i]));
  const B = agg(m1, TF), E9 = ema(B, 9), E21 = ema(B, 21), E50 = ema(B, 50), A = atr(B, 14);
  const medA = atr(agg(m1, 900), 14).slice().sort((x, y) => x - y)[0] ; // placeholder, replaced below
  const A15 = atr(agg(m1, 900), 14); const med15 = A15.slice(20).sort((x, y) => x - y)[(A15.length - 20) >> 1];
  // higher-TF bias: side of last CLOSED candle vs its EMA50, for 1H, 2H, 4H
  const H = {}; for (const g of [3600, 7200, 14400]) { const HB = agg(m1, g); H[g] = { B: HB, E: ema(HB, 50), E9: ema(HB, 9), E21: ema(HB, 21), idx: new Map(HB.map((b, i) => [b[0], i])) }; }
  const side = (g, t) => { const h = H[g]; const i = h.idx.get(Math.floor(t / g) * g) - 1; if (!(i >= 50)) return 0; return h.B[i][4] > h.E[i] ? 1 : h.B[i][4] < h.E[i] ? -1 : 0; };
  const side4h921 = (t) => { const h = H[14400]; const i = h.idx.get(Math.floor(t / 14400) * 14400) - 1; if (!(i >= 21)) return 0; return h.E9[i] > h.E21[i] ? 1 : -1; };
  let lastBrk = -1e9, trendDir = 0, trendStart = -1e9;
  for (let i = 60; i < B.length - 1; i++) {
    const t = B[i][0], c = B[i][4];
    let hh = -Infinity, ll = Infinity; for (let k = i - 20; k < i; k++) { hh = Math.max(hh, B[k][2]); ll = Math.min(ll, B[k][3]); }
    const bull = E9[i] > E21[i] && E21[i] > E50[i], bear = E9[i] < E21[i] && E21[i] < E50[i];
    const sigs = [];
    // 1) breakout (the video's BUY)
    if (bull && c > hh && B[i - 1][4] <= hh) sigs.push(['BRK', 1]);
    if (bear && c < ll && B[i - 1][4] >= ll) sigs.push(['BRK', -1]);
    for (const [, d] of sigs) { trendDir = d; trendStart = i; }
    // 2) re-entry "buy again": within 60 candles of a breakout, ribbon still stacked, a pullback candle touched EMA21,
    //    then this candle closes back above EMA9 and above the previous candle's high
    if (trendDir && i - trendStart > 1 && i - trendStart <= 60) {
      const d = trendDir; const stacked = d > 0 ? bull : bear;
      const touched = d > 0 ? B[i - 1][3] <= E21[i - 1] : B[i - 1][2] >= E21[i - 1];
      const resume = d > 0 ? c > E9[i] && c > B[i - 1][2] : c < E9[i] && c < B[i - 1][3];
      if (stacked && touched && resume) sigs.push(['RE', d]);
    }
    // 3) line fractal: chart EMA9 crosses EMA21 in the direction of the 4H EMA9/21
    const x = E9[i] > E21[i] && E9[i - 1] <= E21[i - 1] ? 1 : E9[i] < E21[i] && E9[i - 1] >= E21[i - 1] ? -1 : 0;
    if (x && x === side4h921(t)) sigs.push(['FRAC', x]);
    for (const [type, d] of sigs) {
      const mtf = [3600, 7200, 14400].map((g) => side(g, t));
      const agree = mtf.filter((v) => v === d).length; // 0..3
      let sw = d > 0 ? Infinity : -Infinity; for (let k = i - 9; k <= i; k++) sw = d > 0 ? Math.min(sw, B[k][3]) : Math.max(sw, B[k][2]);
      const risk = Math.min(Math.max(d > 0 ? c - sw : sw - c, 0.5 * A[i]), 3 * A[i]);
      const j = idx.get(t + TF); if (j == null) continue;
      const r = race(m1, j, d, c, risk), rr = race(m1, j, -d, c, risk); // rr = same moment, opposite direction
      rows.push({ s, t, type, d, agree, r, rr, costR: (SPREAD * med15) / risk, rndFlip: rnd() < 0.5 });
    }
  }
}
if (STATS) process.exit(0);

function line(name, T, tp, ctrl) {
  const n = T.length; if (n < 10) return `${name.padEnd(34)} n=${n}`;
  let w = 0, sum = 0, gw = 0, gl = 0, cw = 0, csum = 0;
  for (const x of T) {
    const v = outR(x.r, tp) - x.costR; if (x.r.best >= tp) w++; sum += v; if (v > 0) gw += v; else gl -= v;
    const rc = x.rndFlip ? x.rr : x.r; const vc = outR(rc, tp) - x.costR; if (rc.best >= tp) cw++; csum += vc; // random direction, same moment
  }
  return `${name.padEnd(34)} n=${String(n).padStart(5)} ${(n / days).toFixed(1).padStart(5)}/d  win ${(100 * w / n).toFixed(1).padStart(5)}%  ${(sum / n >= 0 ? '+' : '') + (sum / n).toFixed(3)}R/tr  PF ${(gw / gl).toFixed(2)}  | random dir: win ${(100 * cw / n).toFixed(1)}% ${(csum / n >= 0 ? '+' : '') + (csum / n).toFixed(3)}R | theory ${(100 / (1 + tp)).toFixed(1)}%`;
}
const half = (Math.min(...rows.map((x) => x.t)) + Math.max(...rows.map((x) => x.t))) / 2;
console.log(`TF=${TF}s days=${days.toFixed(0)} markets=${MKTS.join(',')} spread=${SPREAD}xATR15`);
for (const tp of TPS) {
  console.log(`\n=== TP ${tp}R (stop -1R)`);
  for (const type of ['BRK', 'RE', 'FRAC', 'ALL']) for (const a of [0, 2, 3]) {
    const T = rows.filter((x) => (type === 'ALL' || x.type === type) && x.agree >= a);
    console.log(line(`${type} agree>=${a}/3`, T, tp));
  }
  const best = rows.filter((x) => x.agree === 3);
  console.log(line('ALL 3/3 first half', best.filter((x) => x.t < half), tp));
  console.log(line('ALL 3/3 second half', best.filter((x) => x.t >= half), tp));
}

// does price "keep going"? P(next candle same direction) after N same-direction candles, and lag-1 autocorrelation
function stats(s, m1) {
  const out = [];
  for (const g of [60, 300, 3600]) {
    const B = agg(m1, g); const r = B.map((b, i) => (i ? Math.log(b[4] / B[i - 1][4]) : 0)).slice(1);
    const mu = r.reduce((a, x) => a + x, 0) / r.length; let num = 0, den = 0; for (let i = 1; i < r.length; i++) { num += (r[i] - mu) * (r[i - 1] - mu); } for (const x of r) den += (x - mu) ** 2;
    const cont = []; for (const N of [1, 3, 5]) { let a = 0, b = 0; for (let i = N; i < r.length; i++) { let same = true; const sg = Math.sign(r[i - 1]); if (!sg) continue; for (let k = 1; k <= N; k++) if (Math.sign(r[i - k]) !== sg) { same = false; break; } if (!same) continue; b++; if (Math.sign(r[i]) === sg) a++; } cont.push(`after ${N} same: ${(100 * a / b).toFixed(1)}% (n=${b})`); }
    const sd = Math.sqrt(den / r.length); const annVol = sd * Math.sqrt((365 * 86400) / g);
    out.push(`  ${String(g / 60).padStart(3)}m: lag-1 autocorr ${(num / den).toFixed(3)}, annualised vol ${(100 * annVol).toFixed(1)}%, ${cont.join(', ')}`);
  }
  console.log(s + '\n' + out.join('\n'));
}

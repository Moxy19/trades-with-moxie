#!/usr/bin/env node
// TradesbySci Trend Targets lab, 3 Dec 2026. Educational, not financial advice.
// Rebuild of the indicator in moxy's screen recording: EMA ribbon + range-breakout BUY/SELL arrow,
// then LONG/SHORT entry, SL -1R and T1..T4 at 1R..4R with ticks when hit.
// node trend-targets-lab.js <dataDir>      env: TF=60|300|900 (chart TF in seconds), HTF=1 (golden rule on), RAND=1 (random control)
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2];
const TF = +(process.env.TF || 60), USE_HTF = process.env.HTF !== '0', RAND = !!+process.env.RAND;
const P = { fast: 9, mid: 21, slow: 50, look: +(process.env.LOOK || 20), swing: 10, atrN: 14, minAtr: 0.5, maxAtr: 3, htfMult: 15, htfLen: 50 };
const SPREAD = +(process.env.SPREAD || 0.02); // spread as a share of median ATR, turned into R
const MKTS = (process.env.MKTS || 'R_25,1HZ25V,stpRNG,R_50,R_75,R_100,1HZ75V').split(',');

function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function ema(B, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const b of B) { v = v == null ? b[4] : v + k * (b[4] - v); a.push(v); } return a; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
let seed = 12345 + (+process.env.SEED || 0); const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// race on 1m bars: which R levels are touched before the stop (stop first inside one candle)
function race(m1, j, d, e, risk) {
  const hit = [false, false, false, false]; let sl = false;
  for (let k = j; k < Math.min(m1.length, j + 1440); k++) {
    const b = m1[k]; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk;
    if (adv <= -1) { sl = true; break; }
    for (let r = 0; r < 4; r++) if (fav >= r + 1) hit[r] = true;
    if (hit[3]) break;
  }
  return { hit, sl };
}

const all = [];
let days = 0;
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue;
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(f))).m1; days = Math.max(days, m1.length / 1440);
  const idx = new Map(m1.map((b, i) => [b[0], i]));
  const B = agg(m1, TF), F = ema(B, P.fast), M = ema(B, P.mid), S = ema(B, P.slow), A = atr(B, P.atrN);
  const H = agg(m1, TF * P.htfMult), HE = ema(H, P.htfLen); const hIdx = new Map(H.map((b, i) => [b[0], i]));
  const medA = A.slice().sort((x, y) => x - y)[A.length >> 1];
  const trades = []; let busyUntil = -1;
  for (let i = Math.max(P.slow, P.look) + 1; i < B.length - 1; i++) {
    let hh = -Infinity, ll = Infinity; for (let k = i - P.look; k < i; k++) { hh = Math.max(hh, B[k][2]); ll = Math.min(ll, B[k][3]); }
    const c = B[i][4], pc = B[i - 1][4];
    let d = 0;
    if (F[i] > M[i] && M[i] > S[i] && c > hh && pc <= hh) d = 1;
    else if (F[i] < M[i] && M[i] < S[i] && c < ll && pc >= ll) d = -1;
    // golden rule: higher timeframe (15x chart TF) EMA50 side, using the last CLOSED higher-TF bar
    if (d && USE_HTF) { const hb = Math.floor(B[i][0] / (TF * P.htfMult)) * TF * P.htfMult; const hi = hIdx.get(hb) - 1; if (!(hi >= P.htfLen)) d = 0; else if (d > 0 ? H[hi][4] < HE[hi] : H[hi][4] > HE[hi]) d = 0; }
    if (RAND) { d = 0; if (rnd() < (+process.env.RATE || 0.004)) d = rnd() < 0.5 ? 1 : -1; }
    if (!d || i <= busyUntil) continue;
    let sw = d > 0 ? Infinity : -Infinity; for (let k = i - P.swing + 1; k <= i; k++) sw = d > 0 ? Math.min(sw, B[k][3]) : Math.max(sw, B[k][2]);
    let risk = d > 0 ? c - sw : sw - c; risk = Math.min(Math.max(risk, P.minAtr * A[i]), P.maxAtr * A[i]);
    const j = idx.get(B[i][0] + TF); if (j == null) continue; // first 1m bar after the signal bar closes
    const r = race(m1, j, d, c, risk);
    const costR = (SPREAD * medA) / risk;
    trades.push({ s, t: B[i][0], d, ...r, costR });
    // one trade at a time per market: busy until it ends (approx: skip 'look' bars)
    busyUntil = i + 5;
  }
  all.push(...trades);
}
function rep(name, T) {
  const n = T.length; if (!n) return console.log(name, 'no trades');
  const pct = (k) => ((100 * T.filter((x) => x.hit[k]).length) / n).toFixed(0) + '%';
  // fixed-target expectancy at TP = kR: win kR, loss -1R (trades that hit neither by 24h counted as 0)
  const exp = (k) => { let sum = 0, gw = 0, gl = 0; for (const x of T) { const v = x.hit[k - 1] ? k : x.sl ? -1 : 0; const net = v - x.costR; sum += net; if (net > 0) gw += net; else gl -= net; } return `${(sum / n >= 0 ? '+' : '') + (sum / n).toFixed(3)}R PF ${(gw / gl).toFixed(2)}`; };
  console.log(`${name.padEnd(12)} n=${String(n).padStart(5)} ${(n / days).toFixed(1).padStart(5)}/d  T1 ${pct(0)} T2 ${pct(1)} T3 ${pct(2)} T4 ${pct(3)} | TP=1R ${exp(1)} | TP=2R ${exp(2)} | TP=4R ${exp(4)}`);
}
console.log(`TF=${TF}s HTF=${USE_HTF} RAND=${RAND} look=${P.look} days=${days.toFixed(0)}`);
for (const s of MKTS) rep(s, all.filter((x) => x.s === s));
rep('ALL', all);
const half = (all.reduce((a, x) => Math.min(a, x.t), Infinity) + all.reduce((a, x) => Math.max(a, x.t), 0)) / 2;
rep('1st half', all.filter((x) => x.t < half)); rep('2nd half', all.filter((x) => x.t >= half));

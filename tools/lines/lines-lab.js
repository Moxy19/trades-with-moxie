#!/usr/bin/env node
// Line theory lab, 2 Dec 2026. Educational, not financial advice.
// Compares the user's EMA set (9/21/50/100/150/200) with the new TradingView set
// (WMA 50 brown, WMA 100 blue, SMA 200 green, SMA 300 dark grey, WMA 300 red), all on close.
//  Part A: line crosses (and pullbacks to the lines) as standalone signals, plus coin-flip controls.
//  Part B: the lines as trend filters on ORB core, v1.17.1 and IRL->ERL trades, plus a random filter of the same pass rate.
// Harness as in the IRL->ERL lab: trades raced on 1m candles, stop first when both sit in one candle,
// spread = SPREAD x median ATR(15m,14) per market, turned into R per trade.
// Exits: "fixed 1R" (win = +1R before -1R) and "runner" (TP1 0.4R is the win, then 3 positions:
// SL 1-2 -> +0.4R, 3 -> +0.2R, all trail 0.3R behind the best once +0.6R, max hold 24h).
// node lines-lab.js <dataDir> [v117signals.json] ; env MKTS=comma list, PERIOD=train|test|all, PART=A|B|AB
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], benchFile = process.argv[3];
const SPREAD = +(process.env.SPREAD || 0.02), HOLD = 1440, TP1 = +(process.env.TP1 || 0.4), STOPATR = +(process.env.STOPATR || 1.5);
const MKTS = (process.env.MKTS || '1HZ25V,stpRNG,R_25,R_50,R_75,R_100,1HZ75V').split(',');
const MAIN = ['1HZ25V', 'stpRNG'];
const PART = process.env.PART || 'AB';

function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(c, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const x of c) { v = v == null ? x : v + k * (x - v); a.push(v); } return a; }
function sma(c, n) { const a = []; let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; a.push(i >= n - 1 ? s / n : NaN); } return a; }
function wma(c, n) { const a = []; const den = n * (n + 1) / 2; let num = 0, sum = 0; for (let i = 0; i < c.length; i++) { if (i < n) { num += (i + 1) * c[i]; sum += c[i]; a.push(i === n - 1 ? num / den : NaN); continue; } num = num + n * c[i] - sum; sum = sum + c[i] - c[i - n]; a.push(num / den); } return a; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

function race(m1, j, d, e, risk) {
  let fixed = null, best = 0, tp1 = false; const st = [-1, -1, -1], out = [null, null, null];
  const end = Math.min(m1.length, j + HOLD);
  for (let k = j; k < end; k++) {
    const b = m1[k]; const opR = d > 0 ? (b[1] - e) / risk : (e - b[1]) / risk, clR = d > 0 ? (b[4] - e) / risk : (e - b[4]) / risk; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk;
    if (fixed == null) { if (adv <= -1) fixed = Math.min(-1, opR); else if (fav >= 1) fixed = 1; }
    for (let p = 0; p < 3; p++) if (out[p] == null && adv <= st[p]) out[p] = Math.min(st[p], opR);
    if (fav > best) best = fav;
    if (!tp1 && best >= TP1) { tp1 = true; st[0] = Math.max(st[0], TP1); st[1] = Math.max(st[1], TP1); st[2] = Math.max(st[2], TP1 / 2); }
    if (best >= 0.6) for (let p = 0; p < 3; p++) st[p] = Math.max(st[p], best - 0.3);
    for (let p = 0; p < 3; p++) if (out[p] == null && clR <= st[p]) out[p] = clR;
    if (fixed != null && out.every((x) => x != null)) break;
  }
  const last = m1[end - 1][4], lastR = d > 0 ? (last - e) / risk : (e - last) / risk;
  if (fixed == null) fixed = lastR; for (let p = 0; p < 3; p++) if (out[p] == null) out[p] = lastR;
  return { fixedR: fixed, runR: (out[0] + out[1] + out[2]) / 3, tp1, fixWin: fixed > 0 };
}

const R = {}; const add = (k, x) => (R[k] = R[k] || []).push(x);
let T0 = Infinity, T1 = -Infinity;
const NM = { 300: '5m', 900: '15m', 3600: '1H', 14400: '4H' };

// line sets on closes of one timeframe
function lines(c) {
  return {
    E9: ema(c, 9), E21: ema(c, 21), E50: ema(c, 50), E100: ema(c, 100), E150: ema(c, 150), E200: ema(c, 200),
    W50: wma(c, 50), W100: wma(c, 100), S200: sma(c, 200), S300: sma(c, 300), W300: wma(c, 300),
    S50: sma(c, 50), S100: sma(c, 100), W200: wma(c, 200), E300: ema(c, 300),
  };
}
// trend state of a set at bar r (+1 bull, -1 bear, 0 mixed)
const ord = (v) => { let up = true, dn = true; for (let i = 1; i < v.length; i++) { if (!(v[i - 1] > v[i])) up = false; if (!(v[i - 1] < v[i])) dn = false; } return up ? 1 : dn ? -1 : 0; };
function state(L, c, r, kind) {
  const g = (k) => L[k][r];
  switch (kind) {
    case 'EMA fast pair 9/21': return Math.sign(g('E9') - g('E21'));
    case 'NEW fast pair W50/W100': return Math.sign(g('W50') - g('W100'));
    case 'EMA stack (price>9>21>50>100>150>200)': return ord([c[r], g('E9'), g('E21'), g('E50'), g('E100'), g('E150'), g('E200')]);
    case 'NEW stack (price>W50>W100>S200>S300)': return ord([c[r], g('W50'), g('W100'), g('S200'), g('S300')]);
    case 'EMA black line (price vs EMA21)': return Math.sign(c[r] - g('E21'));
    case 'NEW black line (price vs SMA300)': return Math.sign(c[r] - g('S300'));
    case 'EMA 50/200': return Math.sign(g('E50') - g('E200'));
    case 'NEW W50/S200': return Math.sign(g('W50') - g('S200'));
  }
}
const FILTERS = ['EMA fast pair 9/21', 'NEW fast pair W50/W100', 'EMA stack (price>9>21>50>100>150>200)', 'NEW stack (price>W50>W100>S200>S300)', 'EMA black line (price vs EMA21)', 'NEW black line (price vs SMA300)', 'EMA 50/200', 'NEW W50/S200'];

const CROSSES = [ // [label, fast, slow]
  ['EMA 9 x 21 (TradesbySci cross)', 'E9', 'E21'],
  ['EMA 21 x 50', 'E21', 'E50'],
  ['EMA 50 x 200', 'E50', 'E200'],
  ['NEW WMA50 x WMA100 (brown x blue)', 'W50', 'W100'],
  ['NEW WMA50 x SMA200 (brown x green)', 'W50', 'S200'],
  ['NEW WMA100 x WMA300 (blue x red)', 'W100', 'W300'],
  ['NEW SMA200 x SMA300 (green x grey)', 'S200', 'S300'],
  ['NEW WMA300 x SMA300 (red x grey)', 'W300', 'S300'],
  ['TYPE CHECK EMA 50 x 100', 'E50', 'E100'],
  ['TYPE CHECK SMA 50 x 100', 'S50', 'S100'],
  ['TYPE CHECK EMA 200 x 300', 'E200', 'E300'],
];

const markets = [];
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue;
  const D = JSON.parse(z.gunzipSync(fs.readFileSync(f))); const m1 = D.m1; markets.push(s);
  T0 = Math.min(T0, m1[0][0]); T1 = Math.max(T1, m1[m1.length - 1][0]);
  const idx = new Map(m1.map((b, i) => [b[0], i])); const iAt = (t) => { for (let k = 0; k < 5; k++) { const v = idx.get(t + 60 * k); if (v != null) return v; } return null; };
  const spread = SPREAD * median(atr(agg(m1, 900), 14).slice(20));
  const TF = {};
  for (const g of [300, 900, 3600, 14400]) {
    const hist = (D['g' + g] || []).filter((r) => r[0] + g <= m1[0][0]).map((r) => [r[0], r[1], r[2], r[3], r[4]]);
    const B = hist.concat(agg(m1, g)); const c = B.map((b) => b[4]);
    TF[g] = { B, c, A: atr(B, 14), L: lines(c), first: hist.length };
  }
  const lastClosed = (g, t) => { const B = TF[g].B; let lo = 0, hi = B.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m][0] + g <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const mk = (key, t, d, e, risk, j, extra) => { if (!(risk > 0) || j == null || j >= m1.length - 2) return null; const x = Object.assign({ t, sym: s, d, costR: spread / risk }, race(m1, j, d, e, risk), extra || {}); add(key, x); if (MAIN.includes(s)) add(key + ' [V25(1s)+Step]', x); return x; };

  // ---------------- Part A: crosses and pullbacks as signals ----------------
  if (PART.includes('A')) for (const g of [300, 900, 3600]) {
    const { B, c, A, L, first } = TF[g];
    for (const [label, fk, sk] of CROSSES) {
      const F = L[fk], S = L[sk];
      for (let i = Math.max(first, 310); i < B.length - 1; i++) {
        if (isNaN(F[i - 1]) || isNaN(S[i - 1])) continue;
        const d = F[i] > S[i] && F[i - 1] <= S[i - 1] ? 1 : F[i] < S[i] && F[i - 1] >= S[i - 1] ? -1 : 0; if (!d) continue;
        const t = B[i][0] + g, j = iAt(t); if (j == null) continue; const e = m1[j][1], risk = STOPATR * A[i];
        const base = `A ${NM[g]} ${label}`;
        mk(`${base} | trade the cross`, t, d, e, risk, j);
        mk(`${base} | COIN FLIP side`, t, rnd() < 0.5 ? 1 : -1, e, risk, j);
        // cross with the golden rule: next timeframe up agrees by the same set's fast pair
        const H = g === 300 ? 3600 : 14400, r = lastClosed(H, t);
        if (r > 310) { const isNew = label.startsWith('NEW'); const hs = state(TF[H].L, TF[H].c, r, isNew ? 'NEW fast pair W50/W100' : 'EMA fast pair 9/21'); if (hs === d) mk(`${base} | cross + ${NM[H]} same-set trend agrees`, t, d, e, risk, j); }
      }
    }
    // pullback to the fastest line inside a full stack trend ("bounce off the lines")
    for (const [label, kind, fk] of [['EMA stack, touch EMA21 (black)', 'EMA stack (price>9>21>50>100>150>200)', 'E21'], ['EMA stack, touch EMA9', 'EMA stack (price>9>21>50>100>150>200)', 'E9'], ['NEW stack, touch WMA50 (brown)', 'NEW stack (price>W50>W100>S200>S300)', 'W50'], ['NEW stack, touch WMA100 (blue)', 'NEW stack (price>W50>W100>S200>S300)', 'W100']]) {
      let lastI = -99;
      for (let i = Math.max(first, 310); i < B.length - 1; i++) {
        const prev = state(L, c, i - 1, kind); if (!prev) continue; const line = L[fk][i];
        // the stack held on the previous bar; this bar dips to the line and closes back on the trend side
        const ok = prev > 0 ? B[i][3] <= line && c[i] > line : B[i][2] >= line && c[i] < line; if (!ok || i - lastI < 3) { if (ok) lastI = i; continue; } lastI = i;
        const d = prev, t = B[i][0] + g, j = iAt(t); if (j == null) continue; const e = m1[j][1], risk = STOPATR * A[i];
        mk(`A ${NM[g]} PULLBACK ${label} | trade the bounce`, t, d, e, risk, j);
        mk(`A ${NM[g]} PULLBACK ${label} | COIN FLIP side`, t, rnd() < 0.5 ? 1 : -1, e, risk, j);
      }
    }
  }

  // ---------------- Part B: base strategies + line filters ----------------
  if (PART.includes('B')) {
    const tagAll = (key, t, d, e, risk, j) => {
      if (!(risk > 0) || j == null) return;
      const x = mk(`B ${key} | no line filter`, t, d, e, risk, j); if (!x) return;
      for (const g of [900, 3600, 14400]) { const r = lastClosed(g, t); if (r < 310) continue; for (const fk of FILTERS) { const st = state(TF[g].L, TF[g].c, r, fk); if (st === d) { add(`B ${key} | + ${NM[g]} ${fk}`, x); if (MAIN.includes(s)) add(`B ${key} | + ${NM[g]} ${fk} [V25(1s)+Step]`, x); } } }
      x.u = rnd();
    };
    // ORB core (simplified ORB+): each hour, range = the o'clock 5m candle; first 1m close beyond the range in minutes 5-45 = entry;
    // stop = other side of the range (min 0.5 ATR15m). One trade per hour.
    { const M5 = TF[300], A15 = TF[900];
      for (let i = 0; i < M5.B.length; i++) { const b = M5.B[i]; if (b[0] % 3600 !== 0 || b[0] < m1[0][0]) continue; const hi = b[2], lo = b[3]; const j0 = iAt(b[0] + 300); if (j0 == null) continue;
        for (let k = j0; k < m1.length && m1[k][0] < b[0] + 2700; k++) { const cl = m1[k][4]; const d = cl > hi ? 1 : cl < lo ? -1 : 0; if (!d) continue;
          const t = m1[k][0] + 60; const j = k + 1; if (j >= m1.length) break; const e = m1[j][1]; const ra = A15.A[Math.max(0, lastClosed(900, t))]; const sl = d > 0 ? Math.min(lo, e - 0.5 * ra) : Math.max(hi, e + 0.5 * ra); tagAll('ORB core', t, d, e, Math.abs(e - sl), j); break; } } }
    // IRL->ERL frozen rules: 15m FVG in the bottom/top 38.2% of the 4H range, limit at the near edge, stop past the 4H swing, golden rule (4H close vs EMA50 + slope)
    { const g = 900, G = 14400, S = TF[g], RB = TF[G].B, E50 = ema(TF[G].c, 50);
      const trend4 = (t) => { const r = lastClosed(G, t); if (r < 51) return 0; const cc = RB[r][4], e = E50[r], e0 = E50[r - 3]; return cc > e && e > e0 ? 1 : cc < e && e < e0 ? -1 : 0; };
      const PH = [], PL = [];
      for (let c = 2; c < RB.length - 2; c++) { const conf = RB[c + 2][0] + G; if (RB[c][2] > RB[c - 1][2] && RB[c][2] > RB[c - 2][2] && RB[c][2] >= RB[c + 1][2] && RB[c][2] >= RB[c + 2][2]) PH.push({ p: RB[c][2], t: conf }); if (RB[c][3] < RB[c - 1][3] && RB[c][3] < RB[c - 2][3] && RB[c][3] <= RB[c + 1][3] && RB[c][3] <= RB[c + 2][3]) PL.push({ p: RB[c][3], t: conf }); }
      let ih = -1, il = -1, hiSince = -Infinity, loSince = Infinity; const B = S.B, A = S.A;
      for (let i = 3; i < B.length - 1; i++) {
        const t = B[i][0] + g; let ch = false; while (ih + 1 < PH.length && PH[ih + 1].t <= t) { ih++; ch = true; } if (ch) hiSince = -Infinity; ch = false; while (il + 1 < PL.length && PL[il + 1].t <= t) { il++; ch = true; } if (ch) loSince = Infinity;
        if (ih < 0 || il < 0 || t < m1[0][0]) { hiSince = Math.max(hiSince, B[i][2]); loSince = Math.min(loSince, B[i][3]); continue; }
        const SH = PH[ih].p, SL = PL[il].p, prevHi = hiSince, prevLo = loSince; hiSince = Math.max(hiSince, B[i][2]); loSince = Math.min(loSince, B[i][3]); if (!(SH > SL)) continue;
        const c1 = B[i - 2], c2 = B[i - 1], c3 = B[i]; let d = 0, zTop, zBot;
        if (c3[3] > c1[2] && c2[4] > c2[1]) { d = 1; zTop = c3[3]; zBot = c1[2]; } else if (c3[2] < c1[3] && c2[4] < c2[1]) { d = -1; zTop = c1[3]; zBot = c3[2]; }
        if (!d || !(zTop - zBot > 0.05 * A[i])) continue; const tgt = d > 0 ? SH : SL;
        const sideTaken = d > 0 ? Math.min(prevLo, c1[3], c2[3], c3[3]) < SL : Math.max(prevHi, c1[2], c2[2], c3[2]) > SH;
        if (d > 0 ? Math.max(prevHi, c3[2]) >= SH : Math.min(prevLo, c3[3]) <= SL) continue;
        if (!(d > 0 ? zBot > SL || sideTaken : zTop < SH || sideTaken)) continue;
        if (trend4(t) !== d) continue; if (!(d > 0 ? zTop <= SL + 0.382 * (SH - SL) : zBot >= SH - 0.382 * (SH - SL))) continue;
        const j0 = iAt(t); if (j0 == null) continue; const jEnd = Math.min(m1.length, j0 + 24 * g / 60), buf = 0.1 * A[i]; const e = d > 0 ? zTop : zBot;
        const sweep = d > 0 ? Math.min(prevLo, c1[3], c2[3]) : Math.max(prevHi, c1[2], c2[2]);
        let k = -1; for (let q = j0; q < jEnd; q++) { const b = m1[q]; if (d > 0 ? b[3] <= e : b[2] >= e) { k = q; break; } if (d > 0 ? b[2] >= tgt : b[3] <= tgt) break; } if (k < 0 || k >= m1.length - 2) continue;
        const sl = d > 0 ? (sideTaken ? sweep : SL) - buf : (sideTaken ? sweep : SH) + buf, risk = Math.abs(e - sl); if (!(risk > 0) || (d > 0 ? sl >= e : sl <= e)) continue; if (!(Math.abs(tgt - e) / risk > 0.3)) continue;
        const b = m1[k], adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk; if (adv <= -1) continue; // same-bar stop: skipped here (the frozen lab counts it as a loss; rare)
        tagAll('IRL->ERL (frozen)', m1[k][0], d, e, risk, k + 1);
      }
    }
  }
}

// v1.17.1 signals (engine replay), re-raced with the same exits, then tagged
if (PART.includes('B') && benchFile && fs.existsSync(benchFile)) {
  const sigs = require(path.resolve(benchFile)).sigs.filter((x) => x.filled && MKTS.includes(x.sym));
  const by = {}; for (const x of sigs) (by[x.sym] = by[x.sym] || []).push(x);
  for (const s of Object.keys(by)) {
    const D = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))); const m1 = D.m1; const spread = SPREAD * median(atr(agg(m1, 900), 14).slice(20));
    const TF = {}; for (const g of [900, 3600, 14400]) { const hist = (D['g' + g] || []).filter((r) => r[0] + g <= m1[0][0]); const B = hist.concat(agg(m1, g)); const c = B.map((b) => b[4]); TF[g] = { B, c, L: lines(c) }; }
    const lastClosed = (g, t) => { const B = TF[g].B; let lo = 0, hi = B.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m][0] + g <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
    for (const q of by[s]) {
      const d = q.dir === 'BUY' || q.dir === 1 || q.dir === 'buy' ? 1 : -1, e = q.entry, risk = q.risk;
      let lo = 0, hi = m1.length - 1, j = m1.length; while (lo <= hi) { const m = (lo + hi) >> 1; if (m1[m][0] >= q.t) { j = m; hi = m - 1; } else lo = m + 1; }
      let k = -1; for (let p = j; p < Math.min(m1.length, j + 240); p++) if (d > 0 ? m1[p][3] <= e : m1[p][2] >= e) { k = p; break; } if (k < 0 || k >= m1.length - 2) continue;
      const b = m1[k], adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk; let x;
      if (adv <= -1) x = { t: m1[k][0], sym: s, d, costR: spread / risk, fixedR: -1, runR: -1, tp1: false, fixWin: false };
      else x = Object.assign({ t: m1[k][0], sym: s, d, costR: spread / risk }, race(m1, k + 1, d, e, risk));
      x.u = rnd(); const key = 'v1.17.1 entries'; add(`B ${key} | no line filter`, x); if (MAIN.includes(s)) add(`B ${key} | no line filter [V25(1s)+Step]`, x);
      for (const g of [900, 3600, 14400]) { const r = lastClosed(g, x.t); if (r < 310) continue; for (const fk of FILTERS) if (state(TF[g].L, TF[g].c, r, fk) === d) { add(`B ${key} | + ${NM[g]} ${fk}`, x); if (MAIN.includes(s)) add(`B ${key} | + ${NM[g]} ${fk} [V25(1s)+Step]`, x); } }
    }
  }
}

// random filter control: for each base, drop trades at random to the median pass rate of the line filters
for (const k of Object.keys(R).filter((k) => k.includes('| no line filter'))) {
  const base = k.split(' | ')[0], main = k.endsWith('[V25(1s)+Step]'); const fk = Object.keys(R).filter((q) => q.startsWith(base + ' | + ') && q.endsWith('[V25(1s)+Step]') === main);
  const rates = fk.map((q) => R[q].length / R[k].length).sort((a, b) => a - b); const rate = rates[Math.floor(rates.length / 2)] || 0.5;
  R[`${base} | RANDOM filter (keeps ${Math.round(rate * 100)}%)${main ? ' [V25(1s)+Step]' : ''}`] = R[k].filter((x) => x.u < rate);
}

function stats(L, mode) {
  L = L.slice().sort((a, b) => a.t - b.t); let g = 0, l = 0, eq = 0, pk = 0, dd = 0, w = 0;
  for (const x of L) { const r = (mode === 'fixed' ? x.fixedR : x.runR) - x.costR; if (r > 0) g += r; else l -= r; eq += r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); if (mode === 'fixed' ? x.fixWin : x.tp1) w++; }
  return { n: L.length, win: 100 * w / L.length, pf: l ? g / l : 99, net: g - l, dd };
}
const P = process.env.PERIOD || 'all', cut = T0 + (T1 - T0) * 0.5; const days = (T1 - T0) / 86400 * (P === 'all' ? 1 : 0.5);
const pad = (s, n) => String(s).padEnd(n);
console.log(`Line theory lab. Markets: ${markets.join(', ')}. ${((T1 - T0) / 86400).toFixed(0)} days, PERIOD=${P} (train = first half, test = second half). Spread ${SPREAD} x ATR15m. Stop ${STOPATR} ATR for Part A. Runner TP1 ${TP1}R.`);
console.log(pad('Strategy / variant', 100) + pad('trades', 8) + pad('/day', 7) + pad('TP1%', 6) + pad('runPF', 7) + pad('runNet', 8) + pad('1R win%', 8) + pad('1R PF', 7) + pad('1R net', 8) + 'runDD');
for (const k of Object.keys(R).sort()) {
  const L = R[k].filter((x) => P === 'all' || (P === 'train' ? x.t < cut : x.t >= cut)); if (L.length < 15) continue;
  const a = stats(L, 'runner'), f = stats(L, 'fixed');
  console.log(pad(k, 100) + pad(a.n, 8) + pad((a.n / days).toFixed(1), 7) + pad(a.win.toFixed(0), 6) + pad(a.pf.toFixed(2), 7) + pad(a.net.toFixed(0), 8) + pad(f.win.toFixed(0), 8) + pad(f.pf.toFixed(2), 7) + pad(f.net.toFixed(0), 8) + a.dd.toFixed(1));
}

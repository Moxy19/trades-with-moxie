#!/usr/bin/env node
// Line-setup search, 2 Dec 2026. Educational, not financial advice.
// Builds many line-based "early entry" setups from both line sets, scores each on the FIRST half of the data,
// then the caller re-runs the chosen ones on the second half and on coin-flip prices.
// Same harness as lines-lab.js: 1m race, stop first, spread 2% of ATR15m, stop 1.5 ATR of the setup TF,
// "1R" = +1R before -1R; runner = TP1 0.4R then 3-position trail.
// node search-lab.js <dataDir>   env PERIOD=train|test|all, ONLY=regex of setup names, MKTS
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2];
const MKTS = (process.env.MKTS || '1HZ25V,stpRNG,R_25,R_50,R_75,R_100,1HZ75V').split(',');
const MAIN = ['1HZ25V', 'stpRNG'];
const SPREAD = 0.02, HOLD = 1440, TP1 = 0.4, STOPATR = +(process.env.STOPATR || 1.5);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(c, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const x of c) { v = v == null ? x : v + k * (x - v); a.push(v); } return a; }
function sma(c, n) { const a = []; let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; a.push(i >= n - 1 ? s / n : NaN); } return a; }
function wma(c, n) { const a = []; const den = n * (n + 1) / 2; let num = 0, sum = 0; for (let i = 0; i < c.length; i++) { if (i < n) { num += (i + 1) * c[i]; sum += c[i]; a.push(i === n - 1 ? num / den : NaN); continue; } num = num + n * c[i] - sum; sum = sum + c[i] - c[i - n]; a.push(num / den); } return a; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
function race(m1, j, d, e, risk) {
  let fixed = null, best = 0, tp1 = false; const st = [-1, -1, -1], out = [null, null, null]; const end = Math.min(m1.length, j + HOLD);
  for (let k = j; k < end; k++) { const b = m1[k]; const opR = d > 0 ? (b[1] - e) / risk : (e - b[1]) / risk, clR = d > 0 ? (b[4] - e) / risk : (e - b[4]) / risk; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk;
    if (fixed == null) { if (adv <= -1) fixed = Math.min(-1, opR); else if (fav >= 1) fixed = 1; }
    for (let p = 0; p < 3; p++) if (out[p] == null && adv <= st[p]) out[p] = Math.min(st[p], opR);
    if (fav > best) best = fav; if (!tp1 && best >= TP1) { tp1 = true; st[0] = Math.max(st[0], TP1); st[1] = Math.max(st[1], TP1); st[2] = Math.max(st[2], TP1 / 2); }
    if (best >= 0.6) for (let p = 0; p < 3; p++) st[p] = Math.max(st[p], best - 0.3);
    for (let p = 0; p < 3; p++) if (out[p] == null && clR <= st[p]) out[p] = clR; if (fixed != null && out.every((x) => x != null)) break; }
  const last = m1[end - 1][4], lastR = d > 0 ? (last - e) / risk : (e - last) / risk; if (fixed == null) fixed = lastR; for (let p = 0; p < 3; p++) if (out[p] == null) out[p] = lastR;
  return { fixedR: fixed, runR: (out[0] + out[1] + out[2]) / 3, tp1 };
}
const SETS = {
  OLD: { pairs: [['brown x black (EMA9 x 21)', 'E9', 'E21'], ['brown x blue (EMA9 x 200)', 'E9', 'E200'], ['black x green (EMA21 x 50)', 'E21', 'E50']], stack: ['E9', 'E21', 'E50', 'E100', 'E150', 'E200'] },
  NEW: { pairs: [['brown x blue (WMA50 x 100)', 'W50', 'W100'], ['brown x green (WMA50 x SMA200)', 'W50', 'S200'], ['blue x red (WMA100 x 300)', 'W100', 'W300']], stack: ['W50', 'W100', 'S200', 'S300'] },
};
const NM = { 300: '5m', 900: '15m', 3600: '1H', 14400: '4H' }, UP = { 300: 3600, 900: 3600, 3600: 14400 };
const R = {}; let T0 = Infinity, T1 = -Infinity;
const add = (k, x) => { if (ONLY && !ONLY.test(k)) return; (R[k] = R[k] || []).push(x); };
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue; const D = JSON.parse(z.gunzipSync(fs.readFileSync(f))); const m1 = D.m1;
  T0 = Math.min(T0, m1[0][0]); T1 = Math.max(T1, m1[m1.length - 1][0]);
  const idx = new Map(m1.map((b, i) => [b[0], i])); const iAt = (t) => { for (let k = 0; k < 5; k++) { const v = idx.get(t + 60 * k); if (v != null) return v; } return null; };
  const spread = SPREAD * median(atr(agg(m1, 900), 14).slice(20));
  const TF = {};
  for (const g of [300, 900, 3600, 14400]) { const hist = (D['g' + g] || []).filter((r) => r[0] + g <= m1[0][0]); const B = hist.concat(agg(m1, g)); const c = B.map((b) => b[4]);
    TF[g] = { B, c, A: atr(B, 14), first: hist.length, L: { E9: ema(c, 9), E21: ema(c, 21), E50: ema(c, 50), E100: ema(c, 100), E150: ema(c, 150), E200: ema(c, 200), W50: wma(c, 50), W100: wma(c, 100), S200: sma(c, 200), S300: sma(c, 300), W300: wma(c, 300) } }; }
  const lastClosed = (g, t) => { const B = TF[g].B; let lo = 0, hi = B.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m][0] + g <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  const stackDir = (T, set, r) => { const v = [T.c[r], ...set.stack.map((k) => T.L[k][r])]; let up = true, dn = true; for (let i = 1; i < v.length; i++) { if (!(v[i - 1] > v[i])) up = false; if (!(v[i - 1] < v[i])) dn = false; } return up ? 1 : dn ? -1 : 0; };
  for (const g of [300, 900, 3600]) {
    const T = TF[g], { B, c, A, L } = T; const H = UP[g];
    for (const [sn, set] of Object.entries(SETS)) for (const [pl, fk, sk] of set.pairs) {
      const F = L[fk], S = L[sk]; let lastCross = null; // {i, d}
      for (let i = Math.max(T.first, 320); i < B.length - 1; i++) {
        const t = B[i][0] + g; if (t < m1[0][0]) continue;
        const cr = F[i] > S[i] && F[i - 1] <= S[i - 1] ? 1 : F[i] < S[i] && F[i - 1] >= S[i - 1] ? -1 : 0;
        const fire = (variant, d) => { const j = iAt(t); if (j == null || j >= m1.length - 2) return; const e = m1[j][1], risk = STOPATR * A[i]; const x = Object.assign({ t, sym: s, costR: spread / risk }, race(m1, j, d, e, risk)); const key = `${NM[g]} ${sn} ${pl} | ${variant}`; add(key, x); if (MAIN.includes(s)) add(key + ' [V25(1s)+Step]', x); };
        const rH = lastClosed(H, t); const hDir = rH > 320 ? stackDir(TF[H], set, rH) : 0; const hPair = rH > 320 ? Math.sign(TF[H].L[fk][rH] - TF[H].L[sk][rH]) : 0;
        if (cr) {
          const d = cr; const gap0 = Math.abs(F[i - 6] - S[i - 6]) / A[i]; // how far apart the pair was 6 bars before (squeeze)
          const slopeS = d * (S[i] - S[i - 3]) > 0, priceBeyond = d * (c[i] - Math.max(d > 0 ? F[i] : -F[i], 0) * 0) > 0 && d * (c[i] - F[i]) > 0 && d * (c[i] - S[i]) > 0;
          const body = d * (c[i] - B[i][1]) / A[i];
          fire('cross', d);
          if (slopeS) fire('cross + slow line already turning', d);
          if (priceBeyond) fire('cross + price beyond both lines', d);
          if (gap0 < 0.3) fire('cross out of a squeeze (lines within 0.3 ATR)', d);
          if (body >= 1) fire('cross on a strong candle (body >= 1 ATR)', d);
          if (hDir === d) fire(`cross + ${NM[H]} same-set stack agrees`, d);
          if (hPair === d) fire(`cross + ${NM[H]} same pair agrees`, d);
          if (hPair === d && gap0 < 0.3) fire(`cross out of squeeze + ${NM[H]} pair agrees`, d);
          if (hPair === d && slopeS && priceBeyond) fire(`cross + slope + price beyond + ${NM[H]} pair agrees`, d);
          lastCross = { i, d };
        }
        // floor retest after a cross: first touch of the slow line within 24 bars, closing back on the cross side
        if (lastCross && i > lastCross.i && i - lastCross.i <= 24) { const d = lastCross.d;
          if (d * (c[i] - S[i]) < 0) lastCross = null; // closed through the floor: setup dead
          else if (d > 0 ? B[i][3] <= F[i] : B[i][2] >= F[i]) { // touched the fast line (first floor)
            fire('floor retest of fast line after cross', d); if (hPair === d) fire(`floor retest of fast line + ${NM[H]} pair agrees`, d); lastCross = null; }
        }
        // "before it starts": lower-TF cross in the direction of a fresh higher-TF cross (fractal)
        for (const [H2, W] of [[g === 300 ? 900 : g === 900 ? 3600 : 14400, 3], [g === 300 ? 900 : g === 900 ? 3600 : 14400, 6], [g === 300 ? 900 : g === 900 ? 3600 : 14400, 12]]) { if (!cr) break; const r2 = lastClosed(H2, t); if (r2 < 320) continue; const HF = TF[H2].L[fk], HS = TF[H2].L[sk]; let k0 = -1; for (let k = r2; k > r2 - W && k > 1; k--) if (Math.sign(HF[k] - HS[k]) !== Math.sign(HF[k - 1] - HS[k - 1])) { k0 = k; break; } if (k0 > 0 && Math.sign(HF[k0] - HS[k0]) === cr && Math.sign(HF[r2] - HS[r2]) === cr) fire(`FRACTAL2: cross within ${W} ${NM[H2]} bars of a ${NM[H2]} cross the same way`, cr); }
        if (cr && rH > 320) { const HF = TF[H].L[fk], HS = TF[H].L[sk]; let k0 = -1; for (let k = rH; k > rH - 6 && k > 1; k--) if (Math.sign(HF[k] - HS[k]) !== Math.sign(HF[k - 1] - HS[k - 1])) { k0 = k; break; } if (k0 > 0 && Math.sign(HF[k0] - HS[k0]) === cr) fire(`fractal: cross right after a fresh ${NM[H]} cross the same way`, cr); }
      }
    }
  }
}
function stats(L, mode) { L = L.slice().sort((a, b) => a.t - b.t); let g = 0, l = 0, w = 0; for (const x of L) { const r = (mode === 'fixed' ? x.fixedR : x.runR) - x.costR; if (r > 0) g += r; else l -= r; if (mode === 'fixed' ? x.fixedR > 0 : x.tp1) w++; } return { n: L.length, win: 100 * w / L.length, pf: l ? g / l : 99, net: g - l }; }
const P = process.env.PERIOD || 'all', cut = T0 + (T1 - T0) * 0.5, days = (T1 - T0) / 86400 * (P === 'all' ? 1 : 0.5); const pad = (s, n) => String(s).padEnd(n);
const rows = [];
for (const k of Object.keys(R)) { const L = R[k].filter((x) => P === 'all' || (P === 'train' ? x.t < cut : x.t >= cut)); if (L.length < +(process.env.MINN || 30)) continue; const a = stats(L, 'runner'), f = stats(L, 'fixed'); rows.push([k, a, f]); }
rows.sort((x, y) => y[2].pf - x[2].pf);
console.log(`PERIOD=${P}, ${days.toFixed(0)} days, ${rows.length} setups. Sorted by 1R PF. Educational, not financial advice.`);
console.log(pad('setup', 100) + pad('n', 7) + pad('/day', 6) + pad('1R win%', 8) + pad('1R PF', 7) + pad('TP1%', 6) + 'runPF');
for (const [k, a, f] of rows) console.log(pad(k, 100) + pad(a.n, 7) + pad((a.n / days).toFixed(1), 6) + pad(f.win.toFixed(0), 8) + pad(f.pf.toFixed(2), 7) + pad(a.win.toFixed(0), 6) + a.pf.toFixed(2));

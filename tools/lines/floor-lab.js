#!/usr/bin/env node
// Floor/ceiling line study, 2 Dec 2026. Educational, not financial advice.
// 1) After a line cross, does price move "very hard"? Follow-through and size of move vs random bars.
// 2) Once price crosses a line, does that line act as a floor (bounce on the retest)?
//    And does the next line above act as a ceiling (rejection on the first touch)?
// Bounce = price goes 1 ATR away from the line (in the floor/ceiling direction) before closing 1 ATR through it.
// node floor-lab.js <dataDir>  (env MKTS, TFS)
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2];
const MKTS = (process.env.MKTS || '1HZ25V,stpRNG,R_25,R_50,R_75,R_100,1HZ75V').split(',');
const TFS = (process.env.TFS || '300,900,3600').split(',').map(Number);
const NM = { 300: '5m', 900: '15m', 3600: '1H' };
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(c, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const x of c) { v = v == null ? x : v + k * (x - v); a.push(v); } return a; }
function sma(c, n) { const a = []; let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; a.push(i >= n - 1 ? s / n : NaN); } return a; }
function wma(c, n) { const a = []; const den = n * (n + 1) / 2; let num = 0, sum = 0; for (let i = 0; i < c.length; i++) { if (i < n) { num += (i + 1) * c[i]; sum += c[i]; a.push(i === n - 1 ? num / den : NaN); continue; } num = num + n * c[i] - sum; sum = sum + c[i] - c[i - n]; a.push(num / den); } return a; }
const LINES = { // old set colours from the user's ORB+: 9 brown/orange, 21 black, 50 green, 100 red, 150 orange, 200 blue
  'EMA9 brown': (c) => ema(c, 9), 'EMA21 black': (c) => ema(c, 21), 'EMA50 green': (c) => ema(c, 50), 'EMA100 red': (c) => ema(c, 100), 'EMA150 orange': (c) => ema(c, 150), 'EMA200 blue': (c) => ema(c, 200),
  'WMA50 brown': (c) => wma(c, 50), 'WMA100 blue': (c) => wma(c, 100), 'SMA200 green': (c) => sma(c, 200), 'SMA300 grey': (c) => sma(c, 300), 'WMA300 red': (c) => wma(c, 300),
};
const OLD = ['EMA9 brown', 'EMA21 black', 'EMA50 green', 'EMA100 red', 'EMA150 orange', 'EMA200 blue'], NEW = ['WMA50 brown', 'WMA100 blue', 'WMA300 red', 'SMA200 green', 'SMA300 grey'];
const PAIRS = [['OLD brown x black (EMA9 x EMA21)', 'EMA9 brown', 'EMA21 black'], ['OLD brown x blue (EMA9 x EMA200)', 'EMA9 brown', 'EMA200 blue'], ['OLD black x blue (EMA21 x EMA200)', 'EMA21 black', 'EMA200 blue'], ['NEW brown x blue (WMA50 x WMA100)', 'WMA50 brown', 'WMA100 blue'], ['NEW brown x green (WMA50 x SMA200)', 'WMA50 brown', 'SMA200 green']];
const S = {}; const acc = (k) => (S[k] = S[k] || { n: 0, fw: 0, bk: 0, mv: [], fol: [], big: 0, bigWith: 0 });

for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue;
  const D = JSON.parse(z.gunzipSync(fs.readFileSync(f)));
  for (const g of TFS) {
    const hist = (D['g' + g] || []).filter((r) => r[0] + g <= D.m1[0][0]); const B = hist.concat(agg(D.m1, g)); const c = B.map((b) => b[4]), A = atr(B, 14);
    const L = {}; for (const k in LINES) L[k] = LINES[k](c); const st = Math.max(hist.length, 310);
    // race from bar i close: +x ATR in dir d before -y ATR (on closes for the adverse side? use highs/lows both), within N bars
    const raceUp = (i, d, up, dn, N) => { const e = c[i], a = A[i]; for (let k = i + 1; k < Math.min(B.length, i + 1 + N); k++) { const fav = d > 0 ? B[k][2] - e : e - B[k][3], adv = d > 0 ? e - B[k][3] : B[k][2] - e; if (adv >= dn * a) return -1; if (fav >= up * a) return 1; } return 0; };
    // ---- 1) after the cross: follow-through and size of the move over the next 12 bars
    const N = 12;
    const after = (key, i, d) => { if (i + N >= B.length) return; const x = acc(key); x.n++; const mv = (c[i + N] - c[i]) / A[i]; x.fol.push(d * mv); let hi = -1e9, lo = 1e9; for (let k = i + 1; k <= i + N; k++) { hi = Math.max(hi, B[k][2]); lo = Math.min(lo, B[k][3]); } const big = Math.max(hi - c[i], c[i] - lo) / A[i]; x.mv.push(big); const r = raceUp(i, d, 2, 2, 48); if (r > 0) x.fw++; if (r < 0) x.bk++; };
    for (const [label, fk, sk] of PAIRS) { const F = L[fk], Sl = L[sk];
      for (let i = st; i < B.length - 1; i++) { const d = F[i] > Sl[i] && F[i - 1] <= Sl[i - 1] ? 1 : F[i] < Sl[i] && F[i - 1] >= Sl[i - 1] ? -1 : 0; if (!d) continue; after(`1 ${NM[g]} ${label}`, i, d); } }
    for (let i = st; i < B.length - 1; i += 7) after(`1 ${NM[g]} CONTROL random bars, random side`, i, (i / 7) % 2 ? 1 : -1);
    // ---- 2) floor: price closes through line L (cross up). First later touch of L within 48 bars while still above -> bounce?
    //      ceiling: after that cross, the next line above (in the same set) -> first touch from below: rejection?
    for (const [setName, set] of [['OLD', OLD], ['NEW', NEW]]) for (const ln of set) { const V = L[ln];
      for (let i = st; i < B.length - 60; i++) {
        const d = c[i] > V[i] && c[i - 1] <= V[i - 1] ? 1 : c[i] < V[i] && c[i - 1] >= V[i - 1] ? -1 : 0; if (!d) continue;
        // floor test: first bar j>i that touches the line again
        for (let j = i + 1; j < Math.min(B.length - 1, i + 48); j++) { if (d > 0 ? c[j] < V[j] : c[j] > V[j]) break; // closed back through before touching = already failed (count below)
          if (d > 0 ? B[j][3] <= V[j] : B[j][2] >= V[j]) { // touch
            const a = A[j], lv = V[j]; let r = 0; for (let k = j + 1; k < Math.min(B.length, j + 49); k++) { if (d > 0 ? B[k][2] >= lv + a : B[k][3] <= lv - a) { r = 1; break; } if (d > 0 ? c[k] <= lv - a : c[k] >= lv + a) { r = -1; break; } }
            const x = acc(`2 ${NM[g]} ${setName} FLOOR: retest of ${ln} after price crossed it`); x.n++; if (r > 0) x.fw++; if (r < 0) x.bk++; break; } }
        // ceiling: lines of the same set beyond price in direction d; nearest one
        let nl = null, best = Infinity; for (const o of set) { if (o === ln) continue; const dist = d * (L[o][i] - c[i]); if (dist > 0 && dist < best) { best = dist; nl = o; } }
        if (nl) { const W = L[nl]; for (let j = i + 1; j < Math.min(B.length - 1, i + 48); j++) { if (d > 0 ? B[j][2] >= W[j] : B[j][3] <= W[j]) { const a = A[j], lv = W[j]; let r = 0; for (let k = j + 1; k < Math.min(B.length, j + 49); k++) { if (d > 0 ? B[k][3] <= lv - a : B[k][2] >= lv + a) { r = 1; break; } if (d > 0 ? c[k] >= lv + a : c[k] <= lv - a) { r = -1; break; } } const x = acc(`2 ${NM[g]} ${setName} CEILING: next line after crossing (any)`); x.n++; if (r > 0) x.fw++; if (r < 0) x.bk++; break; } } }
      }
    }
  }
}
const pad = (s, n) => String(s).padEnd(n), med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }, avg = (a) => a.reduce((p, q) => p + q, 0) / a.length;
console.log('Markets: ' + MKTS.join(',') + '  (educational, not financial advice)');
console.log('Part 1: after a cross. "2 ATR with cross before 2 ATR against" (48 bars), avg follow-through after 12 bars (ATR, + = cross direction), median biggest swing in 12 bars (ATR), % with a swing >= 4 ATR');
console.log('Part 2: line holds = price goes 1 ATR away from the line before closing 1 ATR through it (48 bars)');
for (const k of Object.keys(S).sort()) { const x = S[k]; if (x.n < 20) continue; const dec = x.fw + x.bk; let line = pad(k, 92) + pad('n ' + x.n, 9) + pad('holds/with ' + (100 * x.fw / dec).toFixed(0) + '%', 17);
  if (x.mv.length) line += pad('follow ' + avg(x.fol).toFixed(2), 14) + pad('swing ' + med(x.mv).toFixed(2), 12) + '>=4ATR ' + (100 * x.mv.filter((v) => v >= 4).length / x.mv.length).toFixed(0) + '%';
  console.log(line); }

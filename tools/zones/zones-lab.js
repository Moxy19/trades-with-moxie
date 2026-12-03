#!/usr/bin/env node
// Zones lab, 3 Dec 2026. Educational, not financial advice.
// Do Vol/Step indices respect order blocks, demand/supply zones and liquidity levels?
// For every FRESH zone's first touch we record: does price reverse (move 1 unit away) or keep going
// (break 0.3 unit past the far edge) first, how long the reversal lasts, and a trade: limit at the near edge,
// stop 0.3 unit past the far edge, TP1 0.3R. "unit" = ATR(14) of the zone timeframe at the time the zone formed.
// Fair control built in: for a memoryless market the chance of reaching A before B = distB / (distA + distB),
// computed for every single touch from its own distances, plus the same lab on coin-flip data.
// node zones-lab.js <dataDir>   env MKTS, SPREAD (share of median 15m ATR, default 0.02), TP (default 0.3)
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2];
const SPREAD = +(process.env.SPREAD || 0.02), TP = +(process.env.TP || 0.3);
const MKTS = (process.env.MKTS || 'R_25,1HZ25V,stpRNG,R_50,R_75,R_100,1HZ75V').split(',');
let seed = 99; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ZTF = (process.env.ZTF || '900,3600').split(',').map(Number); const LIFE = 200; // zone lives 200 zone-candles

function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function ema(B, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const b of B) { v = v == null ? b[4] : v + k * (b[4] - v); a.push(v); } return a; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }

// zones: {type, d (+1 demand/support = expect bounce up, -1 supply), lo, hi, unit, tReady}
function findZones(B, A, g) {
  const Z = [];
  for (let i = 20; i < B.length - 4; i++) {
    const u = A[i]; if (!(u > 0)) continue;
    const bear = B[i][4] < B[i][1], bull = B[i][4] > B[i][1];
    // order block: last opposite candle before a displacement of >= 1.5 units within 3 candles
    if (bear && B[i + 3][4] >= B[i][2] + 1.5 * u && B[i + 1][4] > B[i + 1][1]) Z.push({ type: 'OB', d: 1, lo: B[i][3], hi: B[i][2], unit: u, tReady: B[i + 3][0] + g });
    if (bull && B[i + 3][4] <= B[i][3] - 1.5 * u && B[i + 1][4] < B[i + 1][1]) Z.push({ type: 'OB', d: -1, lo: B[i][3], hi: B[i][2], unit: u, tReady: B[i + 3][0] + g });
    // demand/supply: base of 1-3 small candles (range < 0.6 unit) then a big candle (body >= 1.5 units) leaving it
    for (let n = 1; n <= 3; n++) {
      const j = i + n; if (j >= B.length) break; let small = true, lo = Infinity, hi = -Infinity;
      for (let k = i; k < j; k++) { if (B[k][2] - B[k][3] >= 0.6 * u) small = false; lo = Math.min(lo, B[k][3]); hi = Math.max(hi, B[k][2]); }
      if (!small) continue; const body = B[j][4] - B[j][1];
      if (body >= 1.5 * u) Z.push({ type: 'DS', d: 1, lo, hi, unit: u, tReady: B[j][0] + g });
      if (-body >= 1.5 * u) Z.push({ type: 'DS', d: -1, lo, hi, unit: u, tReady: B[j][0] + g });
      break;
    }
    // liquidity: 5-candle swing low / high (2 each side); a thin zone 0.2 unit deep at the level
    if (i >= 2) {
      const L = B[i][3], H = B[i][2];
      if (L < B[i - 1][3] && L < B[i - 2][3] && L < B[i + 1][3] && L < B[i + 2][3]) Z.push({ type: 'LIQ', d: 1, lo: L - 0.2 * u, hi: L, unit: u, tReady: B[i + 2][0] + g });
      if (H > B[i - 1][2] && H > B[i - 2][2] && H > B[i + 1][2] && H > B[i + 2][2]) Z.push({ type: 'LIQ', d: -1, lo: H, hi: H + 0.2 * u, unit: u, tReady: B[i + 2][0] + g });
    }
  }
  return Z;
}

const ev = []; let days = 0;
for (const s of MKTS) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue;
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(f))).m1; days = Math.max(days, m1.length / 1440);
  const idx = new Map(m1.map((b, i) => [b[0], i]));
  const A15 = atr(agg(m1, 900), 14); const med15 = A15.slice(20).sort((x, y) => x - y)[(A15.length - 20) >> 1];
  const H = {}; for (const g of [3600, 7200, 14400]) { const HB = agg(m1, g); H[g] = { B: HB, E: ema(HB, 50), idx: new Map(HB.map((b, i) => [b[0], i])) }; }
  const side = (g, t) => { const h = H[g]; const i = h.idx.get(Math.floor(t / g) * g) - 1; if (!(i >= 50)) return 0; return h.B[i][4] > h.E[i] ? 1 : h.B[i][4] < h.E[i] ? -1 : 0; };
  for (const g of ZTF) {
    const B = agg(m1, g), A = atr(B, 14);
    for (const zn of findZones(B, A, g)) {
      let j = idx.get(zn.tReady); if (j == null) continue;
      const near = zn.d > 0 ? zn.hi : zn.lo, far = zn.d > 0 ? zn.lo : zn.hi;
      // price must be on the correct side (outside the zone) when the zone is ready
      if (zn.d > 0 ? m1[j][1] <= near : m1[j][1] >= near) continue;
      const end = Math.min(m1.length, j + Math.round((LIFE * g) / 60));
      let k = j; for (; k < end; k++) if (zn.d > 0 ? m1[k][3] <= near : m1[k][2] >= near) break;
      if (k >= end) continue; // never touched
      const d = zn.d, u = zn.unit, fill = d > 0 ? Math.min(m1[k][1], near) : Math.max(m1[k][1], near);
      walk(k, fill, far - d * 0.3 * u, d, u, true, g, zn.type);
    }
    // liquidity sweeps: a zone-TF candle wicks past a fresh swing level and closes back -> enter at the next open
    for (const zn of findZones(B, A, g)) {
      if (zn.type !== 'LIQ') continue;
      const L = zn.d > 0 ? zn.hi : zn.lo, d = zn.d, u = zn.unit;
      const bi = B.findIndex((b) => b[0] === zn.tReady); if (bi < 0) continue;
      for (let i = bi; i < Math.min(B.length - 1, bi + LIFE); i++) {
        const b = B[i];
        if (d > 0 ? b[4] < L : b[4] > L) break;                      // closed through the level: no sweep, level gone
        if (d > 0 ? b[3] < L : b[2] > L) {                           // wicked through and closed back = sweep
          const k = idx.get(B[i + 1][0]); if (k == null) break;
          const ext = d > 0 ? b[3] : b[2];
          walk(k, m1[k][1], ext - d * 0.3 * u, d, u, false, g, 'SWEEP');
          break;
        }
      }
    }
  }
  function walk(k, fill, stop, d, u, skipFirst, g, type, isCtrl) {
      // control: same direction and same stop size, at a random moment (only when CTRL=1)
      if (process.env.CTRL === '1' && !isCtrl) { const kr = 1 + Math.floor(rnd() * (m1.length - 1500)); const f2 = m1[kr][1]; walk(kr, f2, f2 - (fill - stop), d, u, false, g, type + '_RND', true); }
      const risk = Math.abs(fill - stop); if (!(risk > 0) || (d > 0 ? stop >= fill : stop <= fill)) return;
      // walk forward (on a limit's touch candle only the stop counts: we can't know the order)
      let rev = null, revMin = null, tpHit = null, maxFav = 0, contMin = null, k2 = k; const lim = Math.min(m1.length, k + 1440);
      for (; k2 < lim; k2++) {
        const b = m1[k2]; const adverse = d > 0 ? b[3] <= stop : b[2] >= stop;
        if (adverse) { if (rev == null) { rev = false; contMin = k2 - k; } if (tpHit == null) tpHit = false; break; }
        if (skipFirst && k2 === k) continue;
        const fav = d > 0 ? b[2] - fill : fill - b[3]; if (fav > maxFav) maxFav = fav;
        if (tpHit == null && fav >= TP * risk) tpHit = true;
        if (rev == null && fav >= u) { rev = true; revMin = k2 - k; }
      }
      if (rev == null || tpHit == null) return; // unresolved within 24h (rare)
      ev.push({ s, g, type, d, t: m1[k][0], rev, revMin, contMin, tpHit, maxFavU: maxFav / u,
        pRev: risk / (risk + u), pTp: 1 / (1 + TP), costR: (SPREAD * med15) / risk,
        bias: [3600, 7200, 14400].map((gg) => side(gg, m1[k][0])).filter((v) => v === d).length });
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '-');
const med = (a) => { if (!a.length) return '-'; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
function rep(name, E) {
  const n = E.length; if (n < 20) return console.log(`${name.padEnd(30)} n=${n}`);
  const rv = E.filter((x) => x.rev).length, expRv = E.reduce((a, x) => a + x.pRev, 0);
  const sdR = Math.sqrt(E.reduce((a, x) => a + x.pRev * (1 - x.pRev), 0)); const zR = (rv - expRv) / sdR;
  const w = E.filter((x) => x.tpHit).length, expW = n / (1 + TP); const zW = (w - expW) / Math.sqrt(n * (1 / (1 + TP)) * (1 - 1 / (1 + TP)));
  let sum = 0, gw = 0, gl = 0; for (const x of E) { const v = (x.tpHit ? TP : -1) - x.costR; sum += v; if (v > 0) gw += v; else gl -= v; }
  console.log(`${name.padEnd(30)} n=${String(n).padStart(5)} ${(n / days).toFixed(1).padStart(5)}/d | reverse 1 unit first ${pct(rv, n).padStart(6)} (fair ${pct(expRv, n)}, z ${zR.toFixed(1)}) | reversal: median ${med(E.filter((x) => x.rev).map((x) => x.revMin))} min to 1 unit, max run ${(+med(E.map((x) => x.maxFavU))).toFixed(2)}u | TP ${TP}R win ${pct(w, n).padStart(6)} (fair ${pct(expW, n)}, z ${zW.toFixed(1)}) ${(sum / n >= 0 ? '+' : '') + (sum / n).toFixed(3)}R/tr PF ${(gw / gl).toFixed(2)}`);
}
console.log(`Zones lab  days=${days.toFixed(0)}  markets=${MKTS.join(',')}  TP=${TP}R  spread=${SPREAD}xATR15`);
console.log('fair = what a memoryless market gives for the same distances; z beyond +-2 would be a real effect\n');
for (const g of ZTF) for (const type of ['OB', 'OB_RND', 'LIQ', 'LIQ_RND', 'SWEEP', 'SWEEP_RND']) {
  const E = ev.filter((x) => x.g === g && x.type === type);
  rep(`${g / 60}m ${type}`, E); rep(`${g / 60}m ${type} bias 3/3`, E.filter((x) => x.bias === 3));
}
rep('ALL zones', ev); rep('ALL bias 3/3', ev.filter((x) => x.bias === 3)); rep('ALL bias 0/3 (against)', ev.filter((x) => x.bias === 0));
const half = (ev.reduce((a, x) => Math.min(a, x.t), Infinity) + ev.reduce((a, x) => Math.max(a, x.t), 0)) / 2;
rep('ALL first half', ev.filter((x) => x.t < half)); rep('ALL second half', ev.filter((x) => x.t >= half));
console.log('');
for (const s of MKTS) for (const dd of [1, -1]) { rep(`${s} ${dd > 0 ? 'buy' : 'sell'} zones`, ev.filter((x) => x.s === s && x.d === dd && !/_RND/.test(x.type))); rep(`${s} ${dd > 0 ? 'buy' : 'sell'} random`, ev.filter((x) => x.s === s && x.d === dd && /_RND/.test(x.type))); }

// Line Fractal 70% search, 2 Dec 2026. Educational, not financial advice.
// Fractal: 1H EMA F x S cross, then 15m cross same way within 6 1H candles. Entry next 1m open.
// Grid: stop (x ATR15m) x target (R) x trend filter. Fixed target vs -1R stop, spread 2% of median ATR15m.
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const dir = process.argv[2], MK = '1HZ25V,stpRNG,R_25,R_50,R_75,R_100,1HZ75V'.split(',');
const PAIRS = (process.env.PAIRS || '9/21').split(',').map((p) => p.split('/').map(Number));
const STOPS = [1, 1.5, 2, 2.5, 3], TGTS = [0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1], FLIP = !!process.env.FLIP;
function agg(m1, sec) { const o = []; let c = null; for (const [t, op, h, l, cl] of m1) { const b = Math.floor(t / sec) * sec; if (!c || c[0] !== b) { if (c) o.push(c); c = [b, op, h, l, cl]; } else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; } } if (c) o.push(c); return o; }
function atr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
function ema(c, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const x of c) { v = v == null ? x : v + k * (x - v); a.push(v); } return a; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const recs = []; let T0 = Infinity, T1 = -Infinity;
for (const s of MK) {
  const f = path.join(dir, s + '.json.gz'); if (!fs.existsSync(f)) continue; const D = JSON.parse(z.gunzipSync(fs.readFileSync(f))); const m1 = D.m1;
  T0 = Math.min(T0, m1[0][0]); T1 = Math.max(T1, m1[m1.length - 1][0]);
  const idx = new Map(m1.map((b, i) => [b[0], i])); const iAt = (t) => { for (let k = 0; k < 5; k++) { const v = idx.get(t + 60 * k); if (v != null) return v; } return null; };
  const mkB = (g) => (D['g' + g] || []).filter((r) => r[0] + g <= m1[0][0]).concat(agg(m1, g));
  const EB = mkB(900), HB = mkB(3600), H4 = mkB(14400), EA = atr(EB, 14), Ec = EB.map((b) => b[4]), Hc = HB.map((b) => b[4]), H4c = H4.map((b) => b[4]);
  const spread = 0.02 * median(EA.slice(20)); const H50 = ema(Hc, 50), H200 = ema(Hc, 200), F4 = ema(H4c, 9), S4 = ema(H4c, 21), E21 = ema(Hc, 21);
  const lc = (B, g, t) => { let lo = 0, hi = B.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B[m][0] + g <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
  for (const [F, S] of PAIRS) {
    const EF = ema(Ec, F), ES = ema(Ec, S), HF = ema(Hc, F), HS = ema(Hc, S);
    for (let i = 60; i < EB.length - 1; i++) {
      const t = EB[i][0] + 900; if (t <= m1[0][0]) continue;
      const cr = EF[i] > ES[i] && EF[i - 1] <= ES[i - 1] ? 1 : EF[i] < ES[i] && EF[i - 1] >= ES[i - 1] ? -1 : 0; if (!cr) continue;
      const r2 = lc(HB, 3600, t); if (r2 < 210) continue;
      let k0 = -1; for (let k = r2; k > r2 - 6 && k > 1; k--) if (Math.sign(HF[k] - HS[k]) !== Math.sign(HF[k - 1] - HS[k - 1])) { k0 = k; break; }
      if (!(k0 > 0 && Math.sign(HF[k0] - HS[k0]) === cr && Math.sign(HF[r2] - HS[r2]) === cr)) continue;
      const j = iAt(t); if (j == null || j >= m1.length - 2) continue;
      const d = FLIP ? (((i * 2654435761 + F) >>> 0) % 2 ? 1 : -1) : cr, e = m1[j][1];
      const r4 = lc(H4, 14400, t);
      const filt = { none: true, h4agree: r4 > 30 && Math.sign(F4[r4] - S4[r4]) === d, h50: d * (e - H50[r2]) > 0, h200: d * (e - H200[r2]) > 0,
        stack: d * (H50[r2] - H200[r2]) > 0 && d * (e - H50[r2]) > 0, e21: d * (e - E21[r2]) > 0, h4h200: r4 > 30 && Math.sign(F4[r4] - S4[r4]) === d && d * (e - H200[r2]) > 0 };
      // path in ATR units for 24h
      const A = EA[i], out = {};
      for (const st of STOPS) { const risk = st * A; const cost = spread / risk;
        for (const tg of TGTS) { let r = null;
          for (let k = j; k < Math.min(m1.length, j + 1440); k++) { const b = m1[k]; const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk;
            if (adv <= -1) { r = -1; break; } if (fav >= tg) { r = tg; break; } }
          if (r == null) { const lk = Math.min(m1.length - 1, j + 1439); r = d > 0 ? (m1[lk][4] - e) / risk : (e - m1[lk][4]) / risk; }
          out[st + '|' + tg] = r - cost; } }
      recs.push({ s, t, pair: F + '/' + S, filt, out });
    }
  }
}
const days = (T1 - T0) / 86400, cut = T0 + (T1 - T0) / 2;
const rows = [];
for (const [F, S] of PAIRS) for (const fk of Object.keys(recs[0].filt)) for (const st of STOPS) for (const tg of TGTS) {
  const key = st + '|' + tg, L = recs.filter((x) => x.pair === F + '/' + S && x.filt[fk]);
  const st2 = (LL) => { let g = 0, l = 0, w = 0; for (const x of LL) { const r = x.out[key]; if (r > 0) { g += r; w++; } else l -= r; } return { n: LL.length, win: LL.length ? w / LL.length : 0, pf: l ? g / l : 99, net: g - l }; };
  const a = st2(L), h1 = st2(L.filter((x) => x.t < cut)), h2 = st2(L.filter((x) => x.t >= cut));
  rows.push({ id: `${F}/${S} ${fk} stop${st} tgt${tg}`, ...a, pd: a.n / days, w1: h1.win, w2: h2.win, p1: h1.pf, p2: h2.pf });
}
const fmt = (o) => `${o.id.padEnd(30)} n${String(o.n).padEnd(5)} ${o.pd.toFixed(1)}/d win ${(100 * o.win).toFixed(0)}% (${(100 * o.w1).toFixed(0)}/${(100 * o.w2).toFixed(0)}) PF ${o.pf.toFixed(2)} (${o.p1.toFixed(2)}/${o.p2.toFixed(2)}) net ${o.net.toFixed(1)}R`;
console.log(`${FLIP ? 'COIN-FLIP ' : ''}${dir} ${days.toFixed(0)}d`);
for (const o of rows) console.log(fmt(o));

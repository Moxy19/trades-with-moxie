/*
 * TradesbySci IRL -> ERL forward-test engine (frozen rules of the 2 Dec 2026 100-day test).
 * Educational, not financial advice.
 *
 * Rules (no tuning allowed during the forward test):
 *   - Range = last confirmed 4H swing high / swing low (5-bar fractals). ERL = those swings.
 *   - Setup = a 15m fair value gap (3-candle gap, middle candle in the gap's direction, gap > 0.05 ATR15)
 *     sitting in the deep discount of the range (bottom 38.2% for buys, top 38.2% for sells),
 *     with the 4H trend agreeing (golden rule: last closed 4H close vs EMA50 and EMA50 rising/falling).
 *   - Entry = LIMIT at the FVG's near edge, valid 6 hours (24 x 15m). Cancelled if price runs to the ERL first.
 *   - Stop = past the 4H swing (or past the sweep low/high if that swing was already taken), plus 0.1 ATR15.
 *   - Target room to the ERL must be > 0.3R.
 *   - Exit plan (3 equal positions): TP1 = +0.4R is the "win". At TP1, stops of positions 1-2 go to +0.4R and
 *     position 3 to +0.2R. Once price reaches +0.6R all stops trail 0.3R behind the best price. Max hold 24h.
 *   - Races are run on closed 1m candles, stop first if stop and target are in the same candle.
 *   - Cost = 2% of the median 15m ATR (spread), shown in R per trade, as in the backtest.
 * Markets: Volatility 25 (1s) and Step Index 100 only.
 */
'use strict';

const TP1 = 0.4, HOLD_MIN = 1440, PEND_MIN = 360, SPREAD = 0.02;
const G15 = 900, G4H = 14400;
const MARKETS = [
  { symbol: '1HZ25V', name: 'Volatility 25 (1s)' },
  { symbol: 'stpRNG', name: 'Step Index 100' },
];

function emaArr(B, n) { const a = []; let v = null; const k = 2 / (n + 1); for (const b of B) { v = v == null ? b[4] : v + k * (b[4] - v); a.push(v); } return a; }
function atrArr(B, n) { const a = []; let v = null; for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i][2] - B[i][3], Math.abs(B[i][2] - B[i - 1][4]), Math.abs(B[i][3] - B[i - 1][4])) : B[i][2] - B[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// Advance one trade by one closed 1m bar b = [t, o, h, l, c]. Returns true when something changed.
function stepTrade(x, b) {
  if (x.status === 'CLOSED' || x.status === 'CANCELLED' || b[0] <= (x.lastT || 0)) return false;
  const d = x.d, e = x.entry, risk = x.risk;
  x.lastT = b[0];
  if (x.status === 'PENDING') {
    if (b[0] >= x.t + PEND_MIN * 60) { x.status = 'CANCELLED'; x.closedAt = b[0]; x.reason = 'not filled in 6h'; return true; }
    const filled = d > 0 ? b[3] <= e : b[2] >= e;
    if (filled) {
      x.status = 'OPEN'; x.filledAt = b[0];
      const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk;
      if (adv <= -1) { x.status = 'CLOSED'; x.closedAt = b[0] + 60; x.R = -1; x.tp1Hit = false; x.reason = 'stopped in the fill candle'; x.Rnet = x.R - x.costR; }
      else { x.best = 0; x.st = [-1, -1, -1]; x.out = [null, null, null]; x.holdEnd = b[0] + 60 + HOLD_MIN * 60; }
      return true;
    }
    if (d > 0 ? b[2] >= x.tgt : b[3] <= x.tgt) { x.status = 'CANCELLED'; x.closedAt = b[0]; x.reason = 'price reached the target before the limit filled'; }
    return true;
  }
  // OPEN: runner race (same order as the lab)
  const opR = d > 0 ? (b[1] - e) / risk : (e - b[1]) / risk, clR = d > 0 ? (b[4] - e) / risk : (e - b[4]) / risk;
  const adv = d > 0 ? (b[3] - e) / risk : (e - b[2]) / risk, fav = d > 0 ? (b[2] - e) / risk : (e - b[3]) / risk;
  const st = x.st, out = x.out;
  for (let p = 0; p < 3; p++) if (out[p] == null && adv <= st[p]) out[p] = Math.min(st[p], opR);
  if (fav > x.best) x.best = fav;
  if (!x.tp1Hit && x.best >= TP1) { x.tp1Hit = true; x.tp1At = b[0]; st[0] = Math.max(st[0], TP1); st[1] = Math.max(st[1], TP1); st[2] = Math.max(st[2], TP1 / 2); }
  if (x.best >= 0.6) for (let p = 0; p < 3; p++) st[p] = Math.max(st[p], x.best - 0.3);
  for (let p = 0; p < 3; p++) if (out[p] == null && clR <= st[p]) out[p] = clR;
  if (b[0] + 60 >= x.holdEnd) for (let p = 0; p < 3; p++) if (out[p] == null) out[p] = clR;
  if (out.every((v) => v != null)) {
    x.status = 'CLOSED'; x.closedAt = b[0] + 60; x.R = (out[0] + out[1] + out[2]) / 3; x.Rnet = x.R - x.costR;
    x.reason = b[0] + 60 >= x.holdEnd && !out.some((v, p) => v !== clR) ? '24h max hold' : x.tp1Hit ? 'TP1 then trailed out' : 'stop';
    if (x.tp1Hit == null) x.tp1Hit = false;
  }
  return true;
}

class Market {
  constructor(meta) { this.meta = meta; this.m15 = []; this.h4 = []; this.dec = 2; }
  // native 15m and 4H history (closed bars only)
  seedHTF(m15, h4) { this.m15 = m15.slice(); this.h4 = h4.slice(); }
  // merge a closed 1m bar into the 15m / 4H series. Returns the closed 15m bar index when bar b completes one.
  add1m(b) {
    const upd = (S, g) => {
      const k = Math.floor(b[0] / g) * g, L = S[S.length - 1];
      if (L && L[0] === k) { L[2] = Math.max(L[2], b[2]); L[3] = Math.min(L[3], b[3]); L[4] = b[4]; }
      else if (!L || L[0] < k) S.push([k, b[1], b[2], b[3], b[4]]);
      if (S.length > 4000) S.splice(0, S.length - 4000);
    };
    upd(this.m15, G15); upd(this.h4, G4H);
    return (b[0] + 60) % G15 === 0 ? this.m15.length - 1 : -1;
  }
  // 4H bars closed by time t
  closedH4(t) { const H = this.h4; let n = H.length; while (n > 0 && H[n - 1][0] + G4H > t) n--; return H.slice(0, n); }

  // Evaluate the 15m bar i that just closed. Returns a setup or null.
  evaluate(i) {
    const B = this.m15; if (i < 30) return null;
    const t = B[i][0] + G15;
    const RB = this.closedH4(t); if (RB.length < 60) return null;
    const A = atrArr(B, 14); this.spread = SPREAD * median(A.slice(20));
    // golden rule: last closed 4H bar close vs EMA50, and EMA50 slope over 3 bars
    const E = emaArr(RB, 50), r = RB.length - 1;
    const ht = RB[r][4] > E[r] && E[r] > E[r - 3] ? 1 : RB[r][4] < E[r] && E[r] < E[r - 3] ? -1 : 0;
    // latest confirmed 4H pivots (5-bar fractals), confirmation time = close of the 2nd bar after
    let PH = null, PL = null;
    for (let c = 2; c < RB.length - 2; c++) {
      const conf = RB[c + 2][0] + G4H; if (conf > t) break;
      if (RB[c][2] > RB[c - 1][2] && RB[c][2] > RB[c - 2][2] && RB[c][2] >= RB[c + 1][2] && RB[c][2] >= RB[c + 2][2]) PH = { p: RB[c][2], t: conf };
      if (RB[c][3] < RB[c - 1][3] && RB[c][3] < RB[c - 2][3] && RB[c][3] <= RB[c + 1][3] && RB[c][3] <= RB[c + 2][3]) PL = { p: RB[c][3], t: conf };
    }
    if (!PH || !PL) return null;
    const SH = PH.p, SL = PL.p; if (!(SH > SL)) return null;
    // extremes of 15m bars that closed since each pivot was confirmed (bar i excluded)
    let prevHi = -Infinity, prevLo = Infinity;
    for (let j = i - 1; j >= 0; j--) {
      const tj = B[j][0] + G15; if (tj < Math.min(PH.t, PL.t)) break;
      if (tj >= PH.t) prevHi = Math.max(prevHi, B[j][2]);
      if (tj >= PL.t) prevLo = Math.min(prevLo, B[j][3]);
    }
    const c1 = B[i - 2], c2 = B[i - 1], c3 = B[i]; let d = 0, zTop, zBot;
    if (c3[3] > c1[2] && c2[4] > c2[1]) { d = 1; zTop = c3[3]; zBot = c1[2]; }
    else if (c3[2] < c1[3] && c2[4] < c2[1]) { d = -1; zTop = c1[3]; zBot = c3[2]; }
    if (!d || !(zTop - zBot > 0.05 * A[i])) return null;
    const tgt = d > 0 ? SH : SL;
    const sideTaken = d > 0 ? Math.min(prevLo, c1[3], c2[3], c3[3]) < SL : Math.max(prevHi, c1[2], c2[2], c3[2]) > SH;
    const tgtTaken = d > 0 ? Math.max(prevHi, c3[2]) >= SH : Math.min(prevLo, c3[3]) <= SL;
    if (tgtTaken) return null;
    const inside = d > 0 ? zBot > SL || sideTaken : zTop < SH || sideTaken;
    if (!inside) return null;
    if (ht !== d) return null; // golden rule
    const deep = d > 0 ? zTop <= SL + 0.382 * (SH - SL) : zBot >= SH - 0.382 * (SH - SL);
    if (!deep) return null;
    const buf = 0.1 * A[i];
    const sweep = d > 0 ? Math.min(prevLo, c1[3], c2[3]) : Math.max(prevHi, c1[2], c2[2]);
    const e = d > 0 ? zTop : zBot;
    const sl = d > 0 ? (sideTaken ? sweep : SL) - buf : (sideTaken ? sweep : SH) + buf;
    const risk = Math.abs(e - sl); if (!(risk > 0) || (d > 0 ? sl >= e : sl <= e)) return null;
    const tgtR = Math.abs(tgt - e) / risk; if (!(tgtR > 0.3)) return null;
    return {
      id: `${this.meta.symbol}-${t}`, symbol: this.meta.symbol, name: this.meta.name, dec: this.dec,
      dir: d > 0 ? 'BUY' : 'SELL', d, t, entryType: 'LIMIT', entry: e, sl, tp1: e + d * TP1 * risk, tgt, risk, tgtR,
      range: { hi: SH, lo: SL }, fvg: { top: zTop, bot: zBot }, sweptFirst: sideTaken,
      costR: this.spread / risk, status: 'PENDING', expiresAt: t + PEND_MIN * 60, lastT: 0,
    };
  }
}


// Read-only view of what the frozen rules see right now (for the /irl/ "Live now" panel). Does not change any rule.
function marketContext(h4, price, t) {
  let n = h4.length; while (n > 0 && h4[n - 1][0] + G4H > t) n--; const RB = h4.slice(0, n);
  if (RB.length < 60) return null;
  const E = emaArr(RB, 50), r = RB.length - 1;
  const ht = RB[r][4] > E[r] && E[r] > E[r - 3] ? 1 : RB[r][4] < E[r] && E[r] < E[r - 3] ? -1 : 0;
  let PH = null, PL = null;
  for (let c = 2; c < RB.length - 2; c++) {
    if (RB[c][2] > RB[c - 1][2] && RB[c][2] > RB[c - 2][2] && RB[c][2] >= RB[c + 1][2] && RB[c][2] >= RB[c + 2][2]) PH = RB[c][2];
    if (RB[c][3] < RB[c - 1][3] && RB[c][3] < RB[c - 2][3] && RB[c][3] <= RB[c + 1][3] && RB[c][3] <= RB[c + 2][3]) PL = RB[c][3];
  }
  if (PH == null || PL == null || !(PH > PL)) return { ht, ema: E[r] };
  const pos = (price - PL) / (PH - PL);
  return { ht, ema: E[r], hi: PH, lo: PL, pos, buyZone: PL + 0.382 * (PH - PL), sellZone: PH - 0.382 * (PH - PL) };
}

class IrlEngine {
  constructor(hooks = {}) { this.hooks = hooks; this.signals = []; this.mk = {}; this.lastEval = {}; this.createFrom = 0; }
  restoreSignals(list) { this.signals = list.slice(); }
  restoreMeta(meta) { if (meta && meta.lastEval) this.lastEval = Object.assign({}, meta.lastEval); }
  meta() { return { lastEval: this.lastEval, rules: 'IRL>ERL 15m FVG in 4H range, proximal limit, stop past 4H swing, golden rule + deep discount (<38.2%), TP1 0.4R + 3-position trail', tp1R: TP1 }; }
  openSignals() { return this.signals.filter((x) => x.status === 'PENDING' || x.status === 'OPEN'); }
  addMarket(meta) { return (this.mk[meta.symbol] = new Market(meta)); }
  // feed one closed 1m bar (in time order)
  onBar(sym, b, live) {
    const M = this.mk[sym]; if (!M) return;
    for (const x of this.signals) if (x.symbol === sym) {
      const before = x.status, tp1 = x.tp1Hit; if (!stepTrade(x, b)) continue;
      if (x.status !== before || x.tp1Hit !== tp1) this.hooks.onUpdate && this.hooks.onUpdate(x, before, live);
    }
    const i = M.add1m(b); if (i < 0) return;
    const t = M.m15[i][0] + G15;
    const from = this.lastEval[sym] != null ? this.lastEval[sym] : this.createFrom;
    if (t <= from) return;
    this.lastEval[sym] = t;
    const s = M.evaluate(i); if (!s || this.signals.some((x) => x.id === s.id)) return;
    s.createdAt = Math.round(Date.now() / 1000); s.late = live === false;
    this.signals.push(s); this.hooks.onSignal && this.hooks.onSignal(s);
  }
}

// Live runner on a DerivFeed-like object with candles(symbol, granularity, count) -> {candles:[{epoch,open,high,low,close}], pip}
async function startLive(engine, feed, opts = {}) {
  const log = opts.log || (() => {});
  const toBar = (c) => [+c.epoch, +c.open, +c.high, +c.low, +c.close];
  const now = () => Math.floor(Date.now() / 1000);
  for (const meta of MARKETS) {
    const M = engine.addMarket(meta); let last = 0;
    for (;;) {
      try {
        const m1r = await feed.candles(meta.symbol, 60, 2000);
        let m1 = m1r.candles.map(toBar).filter((b) => b[0] + 60 <= now());
        M.dec = m1r.pip != null ? (String(m1r.pip).includes('.') ? String(m1r.pip).split('.')[1].length : +m1r.pip) : 2;
        const first = m1.length ? Math.ceil(m1[0][0] / G4H) * G4H : Math.floor(now() / G4H) * G4H;
        m1 = m1.filter((b) => b[0] >= first); // start on a 4H boundary so the 15m/4H bars rebuilt from 1m are complete
        const m15 = (await feed.candles(meta.symbol, G15, 2000)).candles.map(toBar).filter((b) => b[0] + G15 <= first);
        let h4 = (await feed.candles(meta.symbol, G4H, 400)).candles.map(toBar).filter((b) => b[0] + G4H <= first);
        if (h4.some((b) => b[0] % G4H)) { // 4H bars not on UTC 4-hour boundaries: build them from the 15m bars instead
          h4 = []; for (const b of m15) { const k = Math.floor(b[0] / G4H) * G4H, L = h4[h4.length - 1];
            if (L && L[0] === k) { L[2] = Math.max(L[2], b[2]); L[3] = Math.min(L[3], b[3]); L[4] = b[4]; } else h4.push([k, b[1], b[2], b[3], b[4]]); }
          log(`${meta.name}: 4H bars rebuilt from 15m`);
        }
        M.seedHTF(m15, h4);
        // replay the last ~33h of 1m bars: rebuilds the current 15m/4H bars, follows restored trades,
        // and finds setups that formed while no runner was up (marked late)
        for (const b of m1) engine.onBar(meta.symbol, b, false);
        last = m1.length ? m1[m1.length - 1][0] : 0;
        log(`${meta.name}: seeded ${m1.length} 1m, ${m15.length} 15m, ${h4.length} 4H bars`);
        break;
      } catch (e) { log(`${meta.name}: seed failed (${e.message}), retrying in 60s`); await new Promise((r) => setTimeout(r, 60000)); }
    }
    const poll = async () => {
      try {
        const r = await feed.candles(meta.symbol, 60, 30);
        for (const b of r.candles.map(toBar)) if (b[0] > last && b[0] + 60 <= now()) { engine.onBar(meta.symbol, b, true); last = b[0]; }
      } catch (e) { log(`${meta.name}: poll failed (${e.message})`); }
    };
    setInterval(poll, 20000);
  }
}

const IRL_API = { IrlEngine, MARKETS, startLive, stepTrade, TP1, marketContext };
if (typeof module === 'object' && module.exports) module.exports = IRL_API; else if (typeof window !== 'undefined') window.IRL = IRL_API;

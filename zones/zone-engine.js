/*
 * TradesbySci ZONE forward-test engine: Step Index 100 floors/ceilings touched 4+ times, target = the
 * expected candle size. Frozen rules of the 5 Dec 2026 lab (royal-trades/move-size/zones-plus-size).
 * Educational, not financial advice.
 *
 * Rules (no tuning allowed during the forward test), run separately on 5m, 15m, 30m, 1H and 2H candles (UTC clock):
 *   - E = expected candle size = median high-low of the last 60 closed candles of that timeframe.
 *   - Swings: a candle whose high (low) beats the 2 candles on each side, counted only once both later candles closed,
 *     from the last 120 candles. Swing highs within 0.3E of the lowest one in a group form a ceiling, swing lows a floor.
 *     Zone strength = number of swings in it. Only zones with 4+ swings trade.
 *   - At each candle open: the nearest 4+ ceiling above the open (bottom edge > open + 0.05E, middle < open + 1.5E)
 *     gets a SELL LIMIT at its bottom edge, the nearest 4+ floor below gets a BUY LIMIT at its top edge.
 *     Both are valid until that candle closes; the first one to fill cancels the other. If both fill in the same
 *     1m bar, both are dropped. A zone trades once until it gains another swing. One trade at a time per timeframe.
 *   - Stop 0.75E beyond the far edge of the zone. Target 0.35E from the entry (a small, quick target: higher win rate). Exit at the close of the 1m bar two
 *     candles after the fill if neither was hit. 1m bars decide, stop first if stop and target are in the same bar,
 *     the target only counts from the bar after the fill.
 *   - Cost = 2% of the median 15m range (spread), in R per trade, as in the lab. A win = net R > 0.
 *   - Each trade also records trendOk: the timeframe's EMA50 (over closed candles) slopes the trade's way over the last
 *     5 candles. Logged only, not a filter, so the trend-agreeing subset is measured too.
 * Lab, 100 days Step 5m-2H: 818 trades (8.2/day), 75.8% wins (first 60 days 74.1%, last 40 days 78.0%), +0.04R net,
 * PF 1.17. 15 coin-flip twins with the same volatility: 70.4% wins (best 72.6%), all lost money after cost.
 * Pass mark (fixed 5 Dec 2026): after 300 closed trades (about 5-6 weeks), win rate >= 74% and PF >= 1.1 after cost,
 * and fewer than 5% odds of that many wins if the true rate were the coin-flip 70%.
 */
'use strict';

const TFS = [{ tf: '5m', g: 300 }, { tf: '15m', g: 900 }, { tf: '30m', g: 1800 }, { tf: '1H', g: 3600 }, { tf: '2H', g: 7200 }];
const MIN_TOUCH = 4, STOP_E = 0.75, TGT_E = 0.35, HOLD_CANDLES = 2, SPREAD = 0.02;
const MARKETS = [{ symbol: 'stpRNG', name: 'Step Index 100' }];
const median = (a) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * 0.5, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };

function zonesFor(C) { // C = closed candles [t,o,h,l,c] of one timeframe, oldest first; returns {E, tol, ceil, floor}
  const i = C.length; if (i < 62) return null;
  const E = median(C.slice(i - 60, i).map((c) => c[2] - c[3])), tol = 0.15 * E;
  const highs = [], lows = [];
  for (let j = Math.max(2, i - 120); j <= i - 3; j++) {
    const c = C[j];
    if (c[2] >= C[j - 1][2] && c[2] >= C[j - 2][2] && c[2] > C[j + 1][2] && c[2] > C[j + 2][2]) highs.push(c[2]);
    if (c[3] <= C[j - 1][3] && c[3] <= C[j - 2][3] && c[3] < C[j + 1][3] && c[3] < C[j + 2][3]) lows.push(c[3]);
  }
  const clus = (arr) => { arr.sort((x, y) => x - y); const zs = []; let g = []; for (const p of arr) { if (g.length && p - g[0] > 2 * tol) { zs.push(g); g = []; } g.push(p); } if (g.length) zs.push(g);
    return zs.map((g) => ({ lvl: g.reduce((s, x) => s + x, 0) / g.length, cnt: g.length, top: Math.max(...g), bot: Math.min(...g) })); };
  return { E, tol, ceil: clus(highs), floor: clus(lows) };
}

class Stream { // one timeframe of one market
  constructor(meta, tf, g) { this.meta = meta; this.tf = tf; this.g = g; this.C = []; this.cur = null; this.used = new Set(); this.plan = null; }
  seed(closed) { this.C = closed.slice(-400); }
}

class ZoneEngine {
  constructor(hooks = {}) { this.hooks = hooks; this.signals = []; this.st = {}; this.spread = {}; this.createFrom = 0; this.lastT = {}; }
  restoreSignals(list) { this.signals = list.slice(); }
  restoreMeta(meta) { if (meta && meta.used) for (const k in meta.used) { const s = this.st[k]; if (s) meta.used[k].forEach((u) => s.used.add(u)); } this._usedMeta = meta && meta.used; if (meta && meta.lastT) this.lastT = Object.assign({}, meta.lastT); if (meta && meta.cancelled) this.cancelled = meta.cancelled; }
  meta() { const used = Object.assign({}, this._usedMeta || {}); for (const k in this.st) used[k] = [...this.st[k].used].slice(-300); return { used, lastT: this.lastT, cancelled: this.cancelled || 0, rules: 'Step Index 100, 5m/15m/30m/1H/2H floors/ceilings with 4+ swings, limit at zone edge, stop 0.75E past the zone, target 0.35E, exit after 2 candles', minTouch: MIN_TOUCH }; }
  openSignals() { return this.signals.filter((x) => x.status === 'PENDING' || x.status === 'OPEN'); }
  addMarket(meta, spreadPts) {
    this.spread[meta.symbol] = spreadPts;
    for (const { tf, g } of TFS) { const k = meta.symbol + '|' + tf; this.st[k] = new Stream(meta, tf, g); if (this._usedMeta && this._usedMeta[k]) this._usedMeta[k].forEach((u) => this.st[k].used.add(u)); }
  }
  stream(sym, tf) { return this.st[sym + '|' + tf]; }

  _emit(x, before, live) {
    this.hooks.onUpdate && this.hooks.onUpdate(x, before, live);
    if (x.status === 'CANCELLED') { this.cancelled = (this.cancelled || 0) + 1; const i = this.signals.indexOf(x); if (i >= 0) this.signals.splice(i, 1); } // unfilled limits: counted, not kept
  }

  // step one trade by closed 1m bar b; returns true if it changed
  _step(x, b, live) {
    if (x.status !== 'OPEN' || b[0] <= x.lastT) return false;
    x.lastT = b[0];
    const d = x.d, adv = d > 0 ? b[3] : b[2], fav = d > 0 ? b[2] : b[3];
    let r = null, why = '';
    if (d * (adv - x.sl) <= 0) { r = -1; why = 'stop'; }
    else if (d * (fav - x.tp) >= 0) { r = TGT_E * x.E / x.risk; why = 'target'; }
    else if (b[0] >= x.holdEnd) { r = d * (b[4] - x.entry) / x.risk; why = 'time exit after 2 candles'; }
    if (r == null) return false;
    const before = x.status; x.status = 'CLOSED'; x.closedAt = b[0] + 60; x.R = r; x.Rnet = r - x.costR; x.win = x.Rnet > 0; x.reason = why;
    this._emit(x, before, live); return true;
  }

  onBar(sym, b, live) {
    if (this.spread[sym] == null) return;
    // 1) follow open trades (target counts from the bar after the fill)
    for (const x of this.signals.slice()) if (x.symbol === sym) {
      if (x.status === 'PENDING' && b[0] >= x.expiresAt) { x.status = 'CANCELLED'; x.closedAt = x.expiresAt; x.reason = 'candle closed without a fill'; this._emit(x, 'PENDING', live); continue; } // e.g. restored after a restart
      this._step(x, b, live);
    }
    for (const { tf, g } of TFS) {
      const S = this.stream(sym, tf), k = Math.floor(b[0] / g) * g;
      // 2) new candle: close the last one and plan the limits for this one
      if (!S.cur || S.cur[0] !== k) {
        if (S.cur) { S.C.push(S.cur); if (S.C.length > 400) S.C.splice(0, S.C.length - 400); }
        S.cur = [k, b[1], b[2], b[3], b[4]];
        if (S.plan) { for (const x of S.plan.orders) if (x.status === 'PENDING') { const before = x.status; x.status = 'CANCELLED'; x.closedAt = k; x.reason = 'candle closed without a fill'; this._emit(x, before, live); } }
        S.plan = null;
        if (k >= this.createFrom && (this.lastT[sym + '|' + tf] || 0) < k) S.plan = this._plan(S, k, b[1], b[0], live);
        this.lastT[sym + '|' + tf] = Math.max(this.lastT[sym + '|' + tf] || 0, k);
      } else { S.cur[2] = Math.max(S.cur[2], b[2]); S.cur[3] = Math.min(S.cur[3], b[3]); S.cur[4] = b[4]; }
      // 3) fills
      const P = S.plan; if (!P || P.done) continue;
      const pend = P.orders.filter((x) => x.status === 'PENDING'); if (!pend.length) continue;
      const hit = pend.filter((x) => (x.d < 0 ? b[2] >= x.entry : b[3] <= x.entry));
      if (!hit.length) continue;
      P.done = true;
      if (hit.length > 1) { for (const x of pend) { const before = x.status; x.status = 'CANCELLED'; x.closedAt = b[0]; x.reason = 'both limits touched in the same minute'; this._emit(x, before, live); } continue; }
      const x = hit[0];
      for (const o of pend) if (o !== x) { const before = o.status; o.status = 'CANCELLED'; o.closedAt = b[0]; o.reason = 'the other side filled first'; this._emit(o, before, live); }
      S.used.add(x.key);
      const before = x.status; x.status = 'OPEN'; x.filledAt = b[0]; x.holdEnd = b[0] + HOLD_CANDLES * g; x.lastT = b[0];
      this._emit(x, before, live);
      // stop check inside the fill bar (pessimistic, as in the lab)
      const adv = x.d > 0 ? b[3] : b[2];
      if (x.d * (adv - x.sl) <= 0) { const bf = x.status; x.status = 'CLOSED'; x.closedAt = b[0] + 60; x.R = -1; x.Rnet = -1 - x.costR; x.win = false; x.reason = 'stopped in the fill minute'; this._emit(x, bf, live); }
    }
  }

  _plan(S, k, open, barT, live) {
    // one trade at a time per timeframe: skip if a trade of this timeframe is still open (or closed in this bar)
    if (this.signals.some((x) => x.symbol === S.meta.symbol && x.tf === S.tf && x.status === 'OPEN')) return null;
    if (this.signals.some((x) => x.symbol === S.meta.symbol && x.tf === S.tf && x.status === 'CLOSED' && x.closedAt > barT)) return null;
    const Z = zonesFor(S.C); if (!Z) return null;
    const { E, tol } = Z, O = open;
    let em = S.C[0][4]; const ema = []; for (const c of S.C) { em += (2 / 51) * (c[4] - em); ema.push(em); }
    const n = ema.length, slope = ema[n - 1] - ema[n - 6];
    const cz = Z.ceil.filter((z) => z.cnt >= MIN_TOUCH && z.bot > O + 0.05 * E && z.lvl - O < 1.5 * E).sort((a, b) => a.bot - b.bot)[0];
    const fz = Z.floor.filter((z) => z.cnt >= MIN_TOUCH && z.top < O - 0.05 * E && O - z.lvl < 1.5 * E).sort((a, b) => b.top - a.top)[0];
    const orders = [];
    const mk = (z, d) => {
      const key = (d < 0 ? 'c' : 'f') + Math.round(z.lvl / tol) + '_' + z.cnt; if (S.used.has(key)) return;
      const entry = d < 0 ? z.bot : z.top, sl = d < 0 ? z.top + STOP_E * E : z.bot - STOP_E * E, risk = Math.abs(sl - entry);
      const x = { id: `${S.meta.symbol}-${S.tf}-${k}-${d > 0 ? 'B' : 'S'}`, symbol: S.meta.symbol, name: S.meta.name, tf: S.tf, dir: d > 0 ? 'BUY' : 'SELL', d,
        t: k, entryType: 'LIMIT', entry, sl, tp: entry + d * TGT_E * E, tp1: entry + d * TGT_E * E, E, risk, rr: TGT_E * E / risk, touches: z.cnt, trendOk: d * slope > 0,
        zone: { top: z.top, bot: z.bot }, key, costR: this.spread[S.meta.symbol] / risk, status: 'PENDING', expiresAt: k + S.g, lastT: 0,
        createdAt: live ? Math.round(Date.now() / 1000) : k, late: live === false };
      if (this.signals.some((y) => y.id === x.id)) return;
      orders.push(x); this.signals.push(x); this.hooks.onSignal && this.hooks.onSignal(x, live);
    };
    if (cz) mk(cz, -1); if (fz) mk(fz, 1);
    return orders.length ? { orders, done: false } : null;
  }
}

// Live runner on a DerivFeed-like object: candles(symbol, granularity, count) -> {candles:[{epoch,open,high,low,close}], pip}
async function startLive(engine, feed, opts = {}) {
  const log = opts.log || (() => {});
  const toBar = (c) => [+c.epoch, +c.open, +c.high, +c.low, +c.close];
  const now = () => Math.floor(Date.now() / 1000);
  for (const meta of MARKETS) {
    let last = 0;
    for (;;) {
      try {
        const m15 = (await feed.candles(meta.symbol, 900, 2000)).candles.map(toBar).filter((b) => b[0] + 900 <= now());
        const spreadPts = SPREAD * median(m15.map((b) => b[2] - b[3]));
        engine.addMarket(meta, spreadPts);
        const m1r = await feed.candles(meta.symbol, 60, 2000);
        let m1 = m1r.candles.map(toBar).filter((b) => b[0] + 60 <= now());
        const first = m1.length ? Math.ceil(m1[0][0] / 7200) * 7200 : Math.floor(now() / 7200) * 7200;
        m1 = m1.filter((b) => b[0] >= first); // start on a 2H boundary so every rebuilt candle is complete
        for (const { tf, g } of TFS) {
          let C = (await feed.candles(meta.symbol, g, 400)).candles.map(toBar).filter((b) => b[0] + g <= first);
          if (C.some((b) => b[0] % g)) { // not on the UTC clock: rebuild from 15m
            C = []; for (const b of m15) { if (b[0] + 900 > first) break; const kk = Math.floor(b[0] / g) * g, L = C[C.length - 1];
              if (L && L[0] === kk) { L[2] = Math.max(L[2], b[2]); L[3] = Math.min(L[3], b[3]); L[4] = b[4]; } else C.push([kk, b[1], b[2], b[3], b[4]]); }
            log(`${meta.name} ${tf}: candles rebuilt from 15m`);
          }
          engine.stream(meta.symbol, tf).seed(C);
        }
        // replay recent 1m bars: follows restored trades and rebuilds the current candles quietly
        for (const b of m1) engine.onBar(meta.symbol, b, false);
        last = m1.length ? m1[m1.length - 1][0] : 0;
        log(`${meta.name}: seeded ${m1.length} 1m bars, spread ${spreadPts.toFixed(3)} pts`);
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

module.exports = { ZoneEngine, MARKETS, TFS, startLive, zonesFor, MIN_TOUCH, STOP_E, TGT_E };

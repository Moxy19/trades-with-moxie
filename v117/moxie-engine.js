/*!
 * TradesbySci v2 — KPOI + exhaustion + 15m trigger engine (Master Rulebook from all 52 strategy lessons; built on TradesbySci sci-1.0 / Royal Trades v1.4.3)
 * Strategy decoded from the "Synthetic Indices Trader" YouTube channel: higher-timeframe structure sets the bias,
 * the opposing move is mapped, and past floors/ceilings inside it become entries (break + retest) and targets.
 * ORB+ is still in here (cfg.orb) so both strategies can run side by side, but it is OFF by default in this version.
 *
 * Royal Trades — ORB+ Engine
 * Multi-timeframe Opening Range Breakout engine with live trade capture.
 * Runs identically in the browser (window.MoxieEngine) and in Node (require).
 *
 * Pipeline per symbol:
 *   1m ticks  ->  aggregate into 2m / 15m / 1H / 2H / 4H  ->  closed-bar indicators (no repaint)
 *   every closed 2m bar -> ORB+ setups (Break, Retest) -> multi-TF filters & score -> signal
 *   every tick -> track open signals (pending fill, SL, TP1 -> BE, TP2, expiry, time exit)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MoxieEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const G = { M1: 60, M2: 120, M5: 300, M15: 900, H1: 3600, H2: 7200, H4: 14400, D1: 86400 };
  const TF_LIST = [G.M1, G.M2, G.M5, G.M15, G.H1, G.H2, G.H4, G.D1];
  const TF_NAME = { 60: '1m', 120: '2m', 300: '5m', 900: '15m', 3600: '1H', 7200: '2H', 14400: '4H', 86400: '1D' };
  const EMA_LENS = [9, 21, 50, 100, 150, 200];

  const DEFAULTS = {
    orb: false,             // TradesbySci: ORB+ off, so its results measure the Sci strategy alone. true = run ORB+ as well
    // ---------- TradesbySci: Past Floor Retest (PFR) ----------
    // Bias from swing structure on biasTf (low then higher low = BUY, high then lower high = SELL), confirmed by confTf not against.
    // Opposing move = the last leg against the bias on biasTf (e.g. the fall into the higher low). Inside it, on floorTfs,
    // a past floor is a swing low that held once and was later broken (ceiling: the mirror for sells).
    // Signal: on a closed 5m bar, price has broken back through a floor and comes back to retest it, and the 5m candle closes
    // away from it in the bias direction. SL beyond the previous floor (or the retest low), TP1 the next floor, TP2 the one after.
    // Royal Trades v1.17 (28 Nov 2026): A+ Fibonacci pullbacks on the 5m, lines (EMA 9 orange / 21 black) + 1H/2H/4H bias. See _v17.
    v17: {
      on: true,
      startLook: 36,        // 5m bars searched back for the start of the move
      minImpAtr: 2.0, maxImpAtr: 12, maxRetrace: 0.5, entryFib: 0.236, slBufAtr: 0.1, // 23.6%: enter as soon as the pullback reaches it
      tp1R: 0.25,           // v1.17.1 (28 Nov lab): TP1 0.25R = the win (80% of trades), then the 3 positions run; Fib 100/161.8% are guides
      runFib: false,
      ext: [0.618, 1.0, 1.618], minRR: 2.5,  // TP1/TP2/TP3 extensions; reward to TP3 must be at least 1:2.5
      maxPerLeg: 3, minHtf: 1.5, smcOverride: false, // SMC reversals against the bias lost in the lab (PF 0.90): off by default, a Settings choice smcMaxAgainst: 3, needLn15: false, noWall: 2,
      aplus: { minImpAtr: 2.0, needBos: false, needLn1: false, maxAdds: null, symbols: null },
      pendingExpiryMin: 60, maxHoldMin: 480, collect: false,
      zoneOn: false, zTfs: [3600, 14400], zArm: 0.5, zMaxH: 3, zSl: 0.3, zTp: [1, 1.5, 2.5], zExpiryMin: 480, zHoldMin: 1440, zNeedHtf: null, zMaxApp: null,
    },
    sci: {
      on: false,
      zoneTfs: [14400, 3600], // KPOI order blocks searched on 4H and 1H
      maxZones: 4,            // most recent fresh zones kept
      impulseAtr: 1.5,        // impulse after the order block must travel at least this x ATR
      impulseBodyAtr: 0.8,    // and contain at least one candle with a body this x ATR
      needBoth: false,        // strict: require both candle momentum and structure (not just one with the other flat)
      waitBars: 2,            // 15m candles inside the zone before any trigger (never on arrival)
      waitFastBars: 6,        // after a fast arrival
      fastArrivalAtr: 4,      // last 6 x 15m candles travelled this x 15m ATR into the zone = fast arrival
      zoneLifeBars: 96,       // a zone stays active for 24h of 15m candles after arrival
      invalidAtr: 0.3,        // a 15m close this far through the far side kills the zone
      breakAtr: 0.1,          // a 'convincing' close: this x 15m ATR beyond the level
      slBufAtr: 0.2,          // stop buffer beyond the order block / channel line
      maxRiskAtr: 3.0,
      minRiskAtr: 0.5,
      minR1: 1.0,             // next obstacle must be at least this far
      r1Max: 3.0,
      r2Max: 6.0,
      consolAtr: 1.5,         // last 5 H4 candles inside this x H4 ATR = consolidating, no trade
      dailyFilter: true,      // skip when today's daily candle is strongly against the trade or has a long wick against it
      minScore: 55,
      maxHoldMin: 1440,
      pendingExpiryMin: 240,  // limit at the 15m order block expires after 4h
    },
    orBlock: 3600,          // session block in seconds (3600 = new opening range every hour)
    orMinutes: 15,          // opening range length
    bufferFrac: 0.15,       // breakout must clear the edge by this fraction of range height (tuned on 7d real data)
    trendMode: 'adaptive',  // 'strict' = only with 1H trend; 'adaptive' = also counter-1H scalps when 1H is weak
    minScore: 62,           // publish threshold (B grade)
    minScalpScore: 72,      // counter-1H scalps need more confluence
    chopMin: 0,             // optional 15m efficiency floor (0..1). Off by default: in walk-forward tests it removed more winners than losers
    maxRiskAtr: 1.8,        // stop distance cap in 15m ATRs
    minRiskAtr: 0.35,       // stop distance floor in 15m ATRs (avoid noise stops)
    minRoomR: 1.0,          // need at least 1R to nearest 1H obstacle
    pendingExpiryMin: 30,   // unfilled limit orders expire
    maxHoldMin: 360,        // time exit after 6h
    partialAtTp1: 0.5,      // fraction closed at TP1 (rest runs to TP2)
    three: true,            // ORB+ 3-position plan (Moxy, 24 Nov): 3 equal positions, all aim for TP2. At TP1: positions 1-2 SL -> TP1, position 3 SL -> halfway entry/TP1
    // Runner lab, 25 Nov 2026 (23 markets, 3 windows of ~21 days, ~20 trades/day): after TP1 the user's stops still move as planned
    // (1-2 to TP1, 3 halfway), but there is no fixed TP2: once the best price is +0.6R, every open position's stop trails 0.3R behind it.
    // v1.15 entries: +301R vs +224R, profit factor 2.13 vs 1.86, better in all 3 windows; TP1 rate 78.2% vs 79.2% (runners hold the pair longer). null = old fixed TP2.
    // v1.17.1: the user's 3-position plan. Nothing moves before TP1; at TP1 the stops of positions 1-2 go to TP1 and position 3 halfway;
    // then all three run (cap 5R) and trail 0.3R behind the best price once +0.6R. Lab: beat fixed Fib TP2/TP3 exits (PF 1.41 vs 1.19).
    after: { lock: [1, 1, 0.5], tgt: [5, 5, 5], trail: { from: 0.6, dist: 0.3 } },
    lockAtTp1: 0.5,         // Royal Ladder: after TP1 the stop moves this far from entry towards TP1 (0 = entry, 0.5 = halfway)
    lossGuard: true,        // block same-direction re-entry after SL until structure resets
    retest: false,          // ORB retest continuation setups (off: they lost money in real-data tests)
    triggerTf: 120,         // candle that must close beyond the range: 120 = 2m, 300 = 5m
    m5Filter: 'momentum',   // 5m gate (default momentum: best in real-data tests, both halves): 'off' | 'aligned' (5m trend with trade) | 'notAgainst' | 'side' (5m close on right side of EMA21) | 'momentum' (last 5m candle with trade)
    m5Score: true,          // add +5 score when the 5m trend agrees
    // Per-market profiles from real-data backtests (22 Nov 2026). Keys: a symbol, or a source ('mt5' = Weltrade via MT5 bridge).
    overrides: { mt5: { m5Filter: 'off', m5Score: false } },     // 5m gate hurt Weltrade SyntX (34% vs 43% win)
    // "Royalty" markets: ORB+ lost money in the 23 Nov 2026 strategy lab (20,000 1m bars each: ~14 days synthetics,
    // ~20 days forex/crypto) or, for Weltrade SyntX, in the 7-day test. Signals carry a Royalty tag: watch or minimum size.
    unproven: ['mt5', 'stpRNG', 'R_75', '1HZ25V', 'frxEURUSD', 'frxUSDJPY', 'frxUSDCHF', 'frxNZDUSD', 'frxGBPJPY', 'frxEURGBP', 'cryETHUSD'],
    entryMode: 'auto',      // 'auto' = limit back at the edge when the trigger candle over-extends; 'market' = always market; 'skip' = skip over-extended breaks
    r1Min: 1.0, r1Max: 1.5, // TP1 bounds in R (measured move = range height; tuned: losers often reached 0.5-0.9R first)
    r2Min: 1.8, r2Max: 3,   // TP2 bounds in R (2x range height)
    // Royal Ladder: OFF since v1.4.3 (25 Nov 2026 lab: 1464 trades, -40R; removing it lifted PF 1.34 -> 1.70).
    // The decoded + refined gold-signal strategy (limit at fresh 15m swing points, 5-TP ladder).
    // Distances are 15m-ATR multiples calibrated on gold (median ATR $7.37: $3 front-run, $12 SL, $4/$8/$13/$18/$28 TPs).
    ladder: { on: false, markets: ['forex', 'crypto'], symbols: [], units: { frxXAUUSD: 7.37 }, w: 5, front: 0.41, sl: 1.63, tps: [0.54, 1.09, 1.76, 2.44, 3.80], beAt: 2, expH: 4, holdH: 24, away: 0.41 },
    // Ladder lab, 23 Nov 2026 (20,000 1m bars each; gold uses fixed $ distances: 41 days, 48 trades, 85% TP1, +12.5R):
    // losing or flat markets carry the Royalty tag.
    ladderRoyalty: ['frxEURUSD', 'frxUSDCHF', 'frxEURGBP', 'cryBTCUSD', 'cryETHUSD'],
    signalsEnabledFrom: 0,  // epoch; used by backtests to warm up
  };

  // ---------- helpers ----------
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const last = (a, k = 1) => a[a.length - k];
  const num = (x) => (typeof x === 'string' ? parseFloat(x) : x);
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  function decimalsOf(pip) {
    if (pip == null) return 2;
    if (pip >= 1 && Number.isInteger(pip)) return pip; // ticks_history gives decimals count
    const s = String(pip);
    if (s.includes('e-')) return parseInt(s.split('e-')[1], 10);
    const i = s.indexOf('.');
    return i < 0 ? 0 : s.length - i - 1;
  }
  function fmt(p, d) { return p == null || isNaN(p) ? '—' : Number(p).toFixed(d == null ? 2 : d); }
  function toBar(c) {
    return { t: num(c.open_time != null ? c.open_time : c.epoch), o: num(c.open), h: num(c.high), l: num(c.low), c: num(c.close) };
  }

  // ---------- Series: closed bars + incremental indicators ----------
  class Series {
    constructor(g, max = 3000) {
      this.g = g; this.max = max; this.bars = []; this.forming = null;
      this.ema = {}; EMA_LENS.forEach((n) => (this.ema[n] = []));
      this.atr = [];
    }
    pushClosed(b) {
      const prev = last(this.bars);
      this.bars.push(b);
      for (const n of EMA_LENS) {
        const arr = this.ema[n]; const p = last(arr);
        arr.push(p == null ? b.c : p + (2 / (n + 1)) * (b.c - p));
      }
      const tr = prev ? Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c)) : b.h - b.l;
      const pa = last(this.atr);
      this.atr.push(pa == null ? tr : (pa * 13 + tr) / 14);
      if (this.bars.length > this.max) {
        const cut = this.bars.length - Math.floor(this.max * 0.8);
        this.bars.splice(0, cut); this.atr.splice(0, cut);
        for (const n of EMA_LENS) this.ema[n].splice(0, cut);
      }
    }
    // Feed a (possibly partial) 1m bar. Returns the bar that just closed, if any.
    update(b) {
      const bucket = Math.floor(b.t / this.g) * this.g;
      const f = this.forming;
      if (!f) { this.forming = { t: bucket, o: b.o, h: b.h, l: b.l, c: b.c }; return null; }
      if (bucket > f.t) {
        this.pushClosed(f);
        this.forming = { t: bucket, o: b.o, h: b.h, l: b.l, c: b.c };
        return f;
      }
      if (bucket === f.t) {
        if (this.g === 60) { f.h = Math.max(f.h, b.h); f.l = Math.min(f.l, b.l); f.c = b.c; }
        else { f.h = Math.max(f.h, b.h); f.l = Math.min(f.l, b.l); f.c = b.c; }
      }
      return null;
    }
    seed(candles, treatLastAsForming = true) {
      const bars = candles.map(toBar).sort((a, b) => a.t - b.t);
      const closed = treatLastAsForming ? bars.slice(0, -1) : bars;
      for (const b of closed) this.pushClosed(b);
      this.forming = treatLastAsForming && bars.length ? { ...last(bars) } : null;
    }
    get n() { return this.bars.length; }
    e(n, k = 1) { return last(this.ema[n], k); }
    get atrv() { return last(this.atr); }
    get close() { return this.forming ? this.forming.c : (last(this.bars) || {}).c; }
  }

  // fractal pivots on closed bars (left=right=2)
  function pivots(s, lookback = 150, w = 2) {
    const b = s.bars, n = b.length, highs = [], lows = [];
    for (let i = Math.max(w, n - lookback); i < n - w; i++) {
      let hi = true, lo = true;
      for (let k = 1; k <= w; k++) {
        if (b[i].h <= b[i - k].h || b[i].h < b[i + k].h) hi = false;
        if (b[i].l >= b[i - k].l || b[i].l > b[i + k].l) lo = false;
      }
      if (hi) highs.push({ i, t: b[i].t, p: b[i].h });
      if (lo) lows.push({ i, t: b[i].t, p: b[i].l });
    }
    return { highs, lows };
  }

  // Trend read for one timeframe (closed bars only)
  function trendOf(s) {
    const out = { dir: 'FLAT', score: 0, strength: 0, parts: {} };
    if (!s || s.n < 30) return out;
    const c = last(s.bars).c, e21 = s.e(21), e50 = s.e(50), e200 = s.e(200);
    const slope = e50 - (s.ema[50][s.n - 6] != null ? s.ema[50][s.n - 6] : e50);
    let sc = 0;
    if (s.n >= 200) { sc += e50 > e200 ? 1 : -1; out.parts.stack = e50 > e200 ? 'EMA50>200' : 'EMA50<200'; }
    sc += c > e50 ? 1 : -1;
    sc += slope > 0 ? 1 : -1;
    const pv = pivots(s, 120);
    if (pv.highs.length >= 2 && pv.lows.length >= 2) {
      const hh = last(pv.highs).p > last(pv.highs, 2).p, hl = last(pv.lows).p > last(pv.lows, 2).p;
      if (hh && hl) { sc += 1; out.parts.structure = 'HH/HL'; }
      else if (!hh && !hl) { sc -= 1; out.parts.structure = 'LH/LL'; }
      else out.parts.structure = 'mixed';
    }
    out.score = sc;
    out.dir = sc >= 2 ? 'UP' : sc <= -2 ? 'DOWN' : 'FLAT';
    out.strength = Math.min(1, Math.abs(sc) / 4);
    out.above21 = c > e21; out.e21over50 = e21 > e50; out.close = c; out.e21 = e21; out.e50 = e50;
    return out;
  }

  // Kaufman efficiency ratio over n closed bars: 1 = clean trend, 0 = pure chop
  function efficiency(s, n = 16) {
    if (!s || s.n < n + 1) return 0.5;
    const b = s.bars, end = b.length - 1;
    const change = Math.abs(b[end].c - b[end - n].c);
    let path = 0; for (let i = end - n + 1; i <= end; i++) path += Math.abs(b[i].c - b[i - 1].c);
    return path === 0 ? 0 : change / path;
  }

  const dirSign = (d) => (d === 'BUY' ? 1 : -1);
  const want = (d) => (d === 'BUY' ? 'UP' : 'DOWN');
  const against = (d) => (d === 'BUY' ? 'DOWN' : 'UP');

  // ---------- Engine ----------
  class Engine {
    constructor(cfg = {}, hooks = {}) {
      this.cfg = Object.assign({}, DEFAULTS, cfg);
      this.hooks = hooks; // onSignal(sig), onUpdate(sig, prevStatus), onReject(info)
      this.sym = {};      // symbol state
      this.signals = [];  // all signals (open + closed)
      this.mode = 'live'; // 'live' (exact tick order) | 'backtest' (bar extremes, pessimistic)
    }
    setConfig(c) { Object.assign(this.cfg, c); }

    addSymbol(symbol, meta = {}) {
      if (this.sym[symbol]) return this.sym[symbol];
      const st = {
        symbol, name: meta.name || symbol, market: meta.market || 'synthetic', source: meta.source || 'deriv', dec: decimalsOf(meta.pip != null ? meta.pip : meta.decimals),
        series: {}, block: null, price: null, lastT: 0, guard: { BUY: null, SELL: null }, ready: false,
      };
      for (const g of TF_LIST) st.series[g] = new Series(g, g === 60 ? 3000 : 2500);
      this.sym[symbol] = st; return st;
    }

    // seed history for one timeframe. For g=60 also rebuilds the current opening range.
    seed(symbol, g, candles, opts = {}) {
      const st = this.sym[symbol]; if (!st || !candles || !candles.length) return;
      if (opts.decimals != null) st.dec = decimalsOf(opts.decimals);
      const s = st.series[g];
      s.seed(candles, opts.forming !== false);
      if (g === 60) {
        for (const b of s.bars) this._orUpdate(st, b, true);
        if (s.forming) { st.price = s.forming.c; st.lastT = s.forming.t; }
      }
    }
    // after all timeframes seeded: mark breakouts that already happened in the current block
    finishSeed(symbol) {
      const st = this.sym[symbol]; if (!st) return;
      const tg = this.cfg.triggerTf === G.M5 ? G.M5 : G.M2;
      const b = st.block, s2 = st.series[tg];
      if (b && b.done) {
        const buf = (b.hi - b.lo) * this.cfg.bufferFrac;
        for (const x of s2.bars) {
          if (x.t + tg <= b.orEnd || x.t < b.start) continue;
          if (x.c > b.hi + buf) b.brokeUp = b.retestUp = true;
          if (x.c < b.lo - buf) b.brokeDn = b.retestDn = true;
        }
      }
      st.ready = true;
      // replay closed 1m history through open signals restored from storage
      for (const sig of this.openSignals(symbol)) {
        for (const x of st.series[60].bars) if (x.t >= (sig.lastT || sig.createdAt)) { if (sig.strategy === 'LADDER') this._trackLadder(sig, st, x.h, x.l, x.t + 60, x.c); else this._track(sig, st, x.h, x.l, x.t + 60, x.c, true); }
      }
    }

    restoreSignals(list) {
      for (const s of list || []) if (!this.signals.find((x) => x.id === s.id)) this.signals.push(s);
      this.signals.sort((a, b) => a.createdAt - b.createdAt);
    }
    openSignals(symbol) {
      return this.signals.filter((s) => (!symbol || s.symbol === symbol) && ['PENDING', 'ACTIVE', 'TP1_HIT'].includes(s.status));
    }

    // Live: feed every 1m ohlc update (Deriv 'ohlc' message or candle). Backtest: feed each closed 1m bar.
    onBar(symbol, raw) {
      const st = this.sym[symbol]; if (!st) return;
      const bar = raw.t != null ? raw : toBar(raw);
      if (!isFinite(bar.c)) return;
      const s1 = st.series[60];
      const prevForming = s1.forming;
      // 1) aggregate into every timeframe, collecting closures
      const closed = {};
      for (const g of TF_LIST) { const c = st.series[g].update(bar); if (c) closed[g] = c; }
      if (closed[60]) this._orUpdate(st, closed[60], false);
      st.price = bar.c; st.lastT = bar.t;
      // 2) strategy on closed 2m bar
      const trig = this.cfg.triggerTf === G.M5 ? G.M5 : G.M2;
      if (closed[trig] && st.ready && this.cfg.orb !== false) this._evaluate(st, closed[trig], trig);
      if (closed[G.M15] && st.ready && (this.cfg.sci || {}).on !== false) this._sci(st, closed[G.M15]);
      if (closed[G.M5] && st.ready && (this.cfg.v17 || {}).on) this._v17(st, closed[G.M5]);
      if (closed[G.M15] && st.ready && this._ladderOn(st)) this._ladder(st, closed[G.M15]);
      // 3) track open signals with the newest data
      const isNewMinute = !prevForming || bar.t > prevForming.t;
      let hi = bar.c, lo = bar.c;
      if (this.mode === 'backtest') { hi = bar.h; lo = bar.l; }
      const now = this.mode === 'backtest' ? bar.t + 60 : Math.max(bar.t, Math.floor(Date.now() / 1000));
      for (const sig of this.openSignals(symbol)) {
        if (sig.createdAt > now) continue;
        if (sig.strategy === 'LADDER') this._trackLadder(sig, st, hi, lo, now, bar.c);
        else this._track(sig, st, hi, lo, now, bar.c, isNewMinute);
      }
    }

    // ---------- opening range ----------
    _orUpdate(st, b1, seeding) {
      const cfg = this.cfg;
      const start = Math.floor(b1.t / cfg.orBlock) * cfg.orBlock;
      if (!st.block || st.block.start !== start) {
        st.block = { start, end: start + cfg.orBlock, orEnd: start + cfg.orMinutes * 60, hi: null, lo: null, done: false,
          brokeUp: false, brokeDn: false, retestUp: false, retestDn: false };
        // new block resets the loss guard only if structure changed (handled in guard check)
      }
      const b = st.block;
      if (b1.t < b.orEnd) {
        b.hi = b.hi == null ? b1.h : Math.max(b.hi, b1.h);
        b.lo = b.lo == null ? b1.l : Math.min(b.lo, b1.l);
      }
      if (b1.t + 60 >= b.orEnd && b.hi != null) b.done = true;
    }

    // ---------- setups ----------
    _evaluate(st, bar2, tg = G.M2) {
      const cfg = this.cfg, b = st.block;
      const T = bar2.t + tg;
      if (!b || !b.done || T <= b.orEnd || T > b.end) return;
      if (T < cfg.signalsEnabledFrom) return;
      const h = b.hi - b.lo; if (!(h > 0)) return;
      const buf = h * cfg.bufferFrac, mid = (b.hi + b.lo) / 2;
      const cands = [];
      if (!b.brokeUp && bar2.c > b.hi + buf) { b.brokeUp = true; cands.push({ dir: 'BUY', setup: 'ORB Break' }); }
      if (!b.brokeDn && bar2.c < b.lo - buf) { b.brokeDn = true; cands.push({ dir: 'SELL', setup: 'ORB Break' }); }
      if (cfg.retest) {
        if (b.brokeUp && !b.retestUp && !cands.length && bar2.l <= b.hi + 0.25 * h && bar2.l > mid && bar2.c > b.hi && bar2.c > bar2.o) {
          b.retestUp = true; cands.push({ dir: 'BUY', setup: 'ORB Retest' });
        }
        if (b.brokeDn && !b.retestDn && !cands.length && bar2.h >= b.lo - 0.25 * h && bar2.h < mid && bar2.c < b.lo && bar2.c < bar2.o) {
          b.retestDn = true; cands.push({ dir: 'SELL', setup: 'ORB Retest' });
        }
      }
      for (const c of cands) this._consider(st, c, bar2, T, h, mid);
    }

    _cfgFor(st) {
      const o = this.cfg.overrides || {};
      return Object.assign({}, this.cfg, o[st.source] || {}, o[st.symbol] || {});
    }
    _consider(st, cand, bar2, T, h, mid) {
      const cfg = this._cfgFor(st), b = st.block, dir = cand.dir, sgn = dirSign(dir);
      const S = st.series;
      const reject = (why) => { this.hooks.onReject && this.hooks.onReject({ symbol: st.symbol, dir, setup: cand.setup, t: T, why }); return null; };
      if (this.openSignals(st.symbol).some((x) => x.strategy !== 'LADDER')) return reject('Trade already open on this pair');

      const tH4 = trendOf(S[G.H4]), tH2 = trendOf(S[G.H2]), tH1 = trendOf(S[G.H1]), t15 = trendOf(S[G.M15]);
      const atr15 = S[G.M15].atrv || h;
      const er15 = efficiency(S[G.M15], 16);
      const m1 = S[G.M1];
      const mom1 = m1.n > 21 && (sgn > 0 ? last(m1.bars).c > m1.e(9) && m1.e(9) > m1.e(21) : last(m1.bars).c < m1.e(9) && m1.e(9) < m1.e(21));
      // 5m read: trend, side of EMA21, last-candle momentum
      const s5 = S[G.M5], t5 = trendOf(s5), l5 = last(s5.bars);
      const side5 = !!l5 && s5.n > 21 && (sgn > 0 ? l5.c > s5.e(21) : l5.c < s5.e(21));
      const mom5 = !!l5 && s5.n > 9 && (sgn > 0 ? l5.c > l5.o && l5.c > s5.e(9) : l5.c < l5.o && l5.c < s5.e(9));
      if (cfg.m5Filter === 'aligned' && t5.dir !== want(dir)) return reject('5m trend not aligned');
      if (cfg.m5Filter === 'notAgainst' && t5.dir === against(dir)) return reject('5m trend against');
      if (cfg.m5Filter === 'side' && !side5) return reject('5m closed on the wrong side of EMA21');
      if (cfg.m5Filter === 'momentum' && !mom5) return reject('Last 5m candle not with the trade');

      // --- the 1H rule (strict or adaptive) ---
      let kind = 'TREND';
      if (tH1.dir === want(dir)) kind = 'TREND';
      else if (cfg.trendMode === 'strict') return reject('Against / without 1H trend (strict mode)');
      else {
        // adaptive: counter-1H scalp only if 1H is weak, 15m strongly with us, 1m momentum, 4H not against
        const h1Strong = tH1.dir === against(dir) && Math.abs(tH1.score) >= 3;
        if (h1Strong) return reject('Strong 1H trend against — blocked');
        if (t15.dir !== want(dir)) return reject('Counter-1H scalp needs 15m aligned');
        if (!mom1) return reject('Counter-1H scalp needs 1m momentum');
        if (tH4.dir === against(dir)) return reject('Counter-1H scalp with 4H against — blocked');
        kind = 'SCALP';
      }
      // --- 15m must not be against (check 15m and 1H always) ---
      const m15ok = t15.dir === want(dir) || (t15.dir === 'FLAT' && (sgn > 0 ? t15.above21 : !t15.above21));
      if (!m15ok) return reject('15m not aligned');
      // --- higher-TF veto: 2H and 4H both against ---
      if (tH4.dir === against(dir) && tH2.dir === against(dir)) return reject('2H and 4H both against');
      // --- chop filter ---
      if (er15 < cfg.chopMin) return reject('15m is ranging (efficiency ' + er15.toFixed(2) + ')');
      // --- loss guard: no same-direction re-entry after SL until a fresh opening range AND 15m swing confirms ---
      const g = st.guard[dir];
      if (cfg.lossGuard && g) {
        const pv = pivots(S[G.M15], 60);
        const fresh = sgn > 0 ? pv.lows.some((p) => p.t > g.t && p.p > g.level) : pv.highs.some((p) => p.t > g.t && p.p < g.level);
        if (b.start <= g.block || !fresh) return reject('Loss guard: waiting for structure reset after SL');
        st.guard[dir] = null;
      }

      // --- entry ---
      const edge = sgn > 0 ? b.hi : b.lo;
      const dist = Math.abs(bar2.c - edge);
      let entryType = 'MARKET', entry = bar2.c;
      if (cand.setup === 'ORB Break' && dist > 0.4 * h) {
        if (cfg.entryMode === 'skip') return reject('Breakout candle over-extended from the range');
        if (cfg.entryMode === 'auto') { entryType = 'LIMIT'; entry = edge + sgn * 0.15 * h; }
      }
      // --- stop: beyond range midpoint or the recent 2m swing, whichever protects better ---
      const s2 = S[G.M2].bars.slice(-3);
      const swing = sgn > 0 ? Math.min(...s2.map((x) => x.l)) : Math.max(...s2.map((x) => x.h));
      let sl = sgn > 0 ? Math.min(mid, swing) : Math.max(mid, swing);
      sl -= sgn * 0.05 * atr15;
      let risk = Math.abs(entry - sl);
      if (risk > cfg.maxRiskAtr * atr15) {
        // try the tighter of the two references before giving up
        const alt = (sgn > 0 ? Math.max(mid, swing) : Math.min(mid, swing)) - sgn * 0.05 * atr15;
        if (Math.abs(entry - alt) <= cfg.maxRiskAtr * atr15 && sgn * (entry - alt) > 0) { sl = alt; risk = Math.abs(entry - sl); }
        else return reject('Stop would be too wide (' + (risk / atr15).toFixed(1) + '× ATR)');
      }
      if (risk < cfg.minRiskAtr * atr15) { risk = cfg.minRiskAtr * atr15; sl = entry - sgn * risk; }

      // --- room to the nearest 1H obstacle ---
      const pvH1 = pivots(S[G.H1], 200);
      const obs = sgn > 0 ? pvH1.highs.map((p) => p.p).filter((p) => p > entry) : pvH1.lows.map((p) => p.p).filter((p) => p < entry);
      const nearest = obs.length ? (sgn > 0 ? Math.min(...obs) : Math.max(...obs)) : null;
      const roomR = nearest == null ? 99 : Math.abs(nearest - entry) / risk;
      if (roomR < cfg.minRoomR) return reject('No room: 1H level ' + roomR.toFixed(2) + 'R away');

      // --- targets ---
      let r1 = clamp(h / risk, cfg.r1Min, kind === 'SCALP' ? Math.min(cfg.r1Max, cfg.r1Min + 0.2) : cfg.r1Max);
      let r2 = kind === 'SCALP' ? clamp(1.6 * h / risk, r1 + 0.3, Math.max(r1 + 0.3, cfg.r2Min)) : clamp((2 * h) / risk, Math.max(cfg.r2Min, r1 + 0.8), cfg.r2Max);
      if (nearest != null && roomR < r1) r1 = Math.max(1.0, roomR * 0.95);
      if (nearest != null && roomR < r2 && roomR > r1 + 0.3) r2 = roomR * 0.97;
      const tp1 = entry + sgn * r1 * risk, tp2 = entry + sgn * r2 * risk;

      // --- score (0..100) ---
      const reasons = [];
      let score = 0;
      const add = (pts, ok, label, detail) => { score += pts; reasons.push({ ok, pts, label, detail }); };
      if (kind === 'TREND') add(15 + Math.round(10 * tH1.strength), true, '1H trend ' + tH1.dir, tH1.parts.structure ? tH1.parts.structure + ', ' + (tH1.parts.stack || '') : tH1.parts.stack || '');
      else add(6, true, '1H weak/flat — scalp only', '1H score ' + tH1.score);
      add(tH4.dir === want(dir) ? 15 : tH4.dir === 'FLAT' ? 7 : 0, tH4.dir !== against(dir), '4H ' + tH4.dir, '');
      add(tH2.dir === want(dir) ? 10 : tH2.dir === 'FLAT' ? 5 : 0, tH2.dir !== against(dir), '2H ' + tH2.dir, '');
      add(t15.dir === want(dir) ? 15 : 8, true, '15m ' + (t15.dir === want(dir) ? 'aligned' : 'neutral, right side of EMA21'), '');
      add(mom1 ? 10 : 0, mom1, '1m momentum', mom1 ? 'EMA9 > EMA21 in trade direction' : 'not confirmed');
      add(cfg.m5Score && t5.dir === want(dir) ? 5 : 0, t5.dir !== against(dir), '5m ' + t5.dir + (side5 ? ', right side of EMA21' : ''), mom5 ? 'last 5m candle with the trade' : '');
      const body = Math.abs(bar2.c - bar2.o), rng = bar2.h - bar2.l || 1e-9;
      const closePos = sgn > 0 ? (bar2.c - bar2.l) / rng : (bar2.h - bar2.c) / rng;
      add((body / rng >= 0.5 ? 5 : 0) + (closePos >= 0.7 ? 5 : 0), body / rng >= 0.5, '2m trigger candle', Math.round((body / rng) * 100) + '% body, closed ' + Math.round(closePos * 100) + '% toward ' + (sgn > 0 ? 'high' : 'low'));
      const hq = h / atr15;
      add(hq >= 0.6 && hq <= 2.5 ? 10 : hq >= 0.4 && hq <= 3.5 ? 5 : 0, hq >= 0.4 && hq <= 3.5, 'Range quality', (hq).toFixed(2) + '× 15m ATR');
      add(roomR >= 2 ? 5 : 0, roomR >= 2, 'Room to 1H structure', roomR >= 99 ? 'open sky' : roomR.toFixed(1) + 'R');
      reasons.push({ ok: true, pts: 0, label: '15m trend quality', detail: 'efficiency ' + er15.toFixed(2) });
      score = Math.min(100, score);
      const minS = kind === 'SCALP' ? cfg.minScalpScore : cfg.minScore;
      if (score < minS) return reject('Score ' + score + ' below ' + minS);
      const grade = score >= 85 ? 'A+' : score >= 74 ? 'A' : 'B';

      const sig = {
        id: uid(), symbol: st.symbol, name: st.name, market: st.market, source: st.source, dec: st.dec,
        setup: cand.setup, kind, dir, tf: TF_NAME[cfg.triggerTf === G.M5 ? G.M5 : G.M2], entryType, entry, sl, slLive: sl, tp1, tp2, risk, r1, r2,
        score, grade, reasons, unproven: (cfg.unproven || []).includes(st.symbol) || (cfg.unproven || []).includes(st.source),
        bias: { H4: tH4.dir, H2: tH2.dir, H1: tH1.dir, M15: t15.dir, M5: t5.dir, M1: mom1 ? want(dir) : 'FLAT' },
        or: { hi: b.hi, lo: b.lo, start: b.start, end: b.end, orEnd: b.orEnd },
        status: entryType === 'LIMIT' ? 'PENDING' : 'ACTIVE',
        createdAt: T, filledAt: entryType === 'LIMIT' ? null : T, tp1At: null, closedAt: null, lastT: T,
        result: null, mfeR: 0, maeR: 0, price: bar2.c, exit: null,
      };
      sig.text = this.narrative(sig, { atr15, er15, h, roomR, nearest });
      this.signals.push(sig);
      if (this.cfg.three && this.cfg.after) sig.runTgtR = Math.max.apply(null, (this.cfg.after.tgt || []).map((x) => (x == null ? sig.r2 : x)).concat([sig.r2])); // furthest target: the robot's broker take profit
      this.hooks.onSignal && this.hooks.onSignal(sig);
      return sig;
    }

    // ---------- live trade capture ----------
    // ---------- runner after TP1 (3-position plan, cfg.after) ----------
    // Each position keeps its own stop (in R) and target. Stops are checked first (pessimistic), then targets; new stops apply from the next bar/tick.
    _afterInit(sig, A, sgn) {
      const lock = A.lock || [1, 1, 0.5], tg = sig.tgtR || A.tgt || [null, null, null];
      sig.pos = [0, 1, 2].map((i) => ({ stopR: lock[i] * sig.r1, tgtR: tg[i] == null ? sig.r2 : tg[i], open: true, R: null, how: null }));
      sig.peakR = sig.r1; sig.trailFrom = A.trail ? (A.trail.from == null ? sig.r1 : A.trail.from) : null; sig.trailDist = A.trail ? A.trail.dist : null;
      sig.slLive = sig.entry + sgn * Math.min.apply(null, sig.pos.map((p) => p.stopR)) * sig.risk;
      sig.sl12 = sig.entry + sgn * sig.pos[0].stopR * sig.risk; sig.sl3 = sig.entry + sgn * sig.pos[2].stopR * sig.risk; sig.open12 = true; // older readers (cards, robot) still understand these
    }
    _after(sig, st, A, sgn, fav, adv, t, price, first) {
      const R = (px) => (sgn * (px - sig.entry)) / sig.risk;
      const favR = R(fav), advR = R(adv);
      const before = sig.pos.filter((p) => p.open).length;
      if (!first) for (const p of sig.pos) if (p.open && advR <= p.stopR + 1e-12) { p.open = false; p.R = p.stopR; p.how = 'stop'; }
      for (const p of sig.pos) if (p.open && favR >= p.tgtR - 1e-12) { p.open = false; p.R = p.tgtR; p.how = 'tgt'; }
      const timeUp = sig.filledAt && t - sig.filledAt > (sig.maxHoldMin || this.cfg.maxHoldMin) * 60;
      if (timeUp) for (const p of sig.pos) if (p.open) { p.open = false; p.R = Math.max(p.stopR, R(price)); p.how = 'time'; }
      if (!sig.pos.some((p) => p.open)) {
        sig.threeR = sig.pos.reduce((a, p) => a + p.R, 0) / 3;
        const how = sig.pos.every((p) => p.how === 'tgt') ? 'TP2_HIT' : timeUp ? 'TIME_EXIT' : 'TRAIL_EXIT';
        return this._close(sig, st, how, price, t);
      }
      sig.peakR = Math.max(sig.peakR, favR);
      if (A.step && sig.peakR >= sig.r2 - 1e-12) for (const p of sig.pos) if (p.open && p.stopR < sig.r1) p.stopR = sig.r1; // v1.17: at TP2 the last position locks TP1
      let lvl = -Infinity;
      if (A.trail) { const from = A.trail.from == null ? sig.r1 : A.trail.from; if (sig.peakR >= from - 1e-12) lvl = sig.peakR - A.trail.dist; }
      let moved = false;
      for (const p of sig.pos) if (p.open && lvl > p.stopR + 1e-9) { p.stopR = lvl; moved = true; }
      const open = sig.pos.filter((p) => p.open);
      sig.slLive = sig.entry + sgn * Math.min.apply(null, open.map((p) => p.stopR)) * sig.risk;
      sig.open12 = sig.pos[0].open || sig.pos[1].open;
      if (open.length !== before || moved) this.hooks.onUpdate && this.hooks.onUpdate(sig, 'TP1_HIT');
    }

    _close(sig, st, status, exitPrice, t) {
      const prev = sig.status, sgn = dirSign(sig.dir);
      const rNow = (sgn * (exitPrice - sig.entry)) / sig.risk;
      const p = this.cfg.partialAtTp1;
      let R = 0;
      if (sig.threeR != null) R = sig.threeR; // 3-position plan sets its own result (average of the 3 positions)
      else if (status === 'SL_HIT') R = -1;
      else if (status === 'TP2_HIT') R = p * sig.r1 + (1 - p) * sig.r2;
      else if (status === 'BE_HIT') R = p * sig.r1 + (1 - p) * rNow; // rest closed at the locked stop (entry or part of TP1)
      else if (status === 'TIME_EXIT') R = sig.tp1At ? p * sig.r1 + (1 - p) * rNow : rNow;
      else R = 0; // EXPIRED / CANCELLED never filled
      sig.status = status; sig.closedAt = t; sig.exit = exitPrice; sig.result = Math.round(R * 100) / 100; sig.lastT = t;
      if (status === 'SL_HIT') {
        // arm the loss guard for this direction
        st.guard[sig.dir] = { t, block: st.block ? st.block.start : 0, level: sig.dir === 'BUY' ? Math.min(sig.sl, sig.entry) : Math.max(sig.sl, sig.entry) };
      }
      this.hooks.onUpdate && this.hooks.onUpdate(sig, prev);
    }

    _track(sig, st, hi, lo, t, price, _newMin) {
      const sgn = dirSign(sig.dir), cfg = this.cfg;
      let fav = sgn > 0 ? hi : lo; const adv = sgn > 0 ? lo : hi;
      const prev = sig.status;
      sig.price = price; sig.lastT = t;
      if (sig.status === 'PENDING') {
        if (t - sig.createdAt > (sig.pendingExpiryMin || cfg.pendingExpiryMin) * 60) return this._close(sig, st, 'EXPIRED', price, t);
        const filled = sgn > 0 ? adv <= sig.entry : adv >= sig.entry;
        if (!filled) {
          if (sgn > 0 ? fav >= sig.tp1 : fav <= sig.tp1) return this._close(sig, st, 'CANCELLED', price, t); // ran away without us
          return;
        }
        sig.status = 'ACTIVE'; sig.filledAt = t;
        // v1.17 honesty fix: inside the candle that fills a limit we can't know if its high/low came before the fill, so TPs only count from its close
        if (this.mode === 'backtest') fav = price;
        this.hooks.onUpdate && this.hooks.onUpdate(sig, prev);
      }
      // excursions
      sig.mfeR = Math.max(sig.mfeR, (sgn * (fav - sig.entry)) / sig.risk);
      sig.maeR = Math.min(sig.maeR, (sgn * (adv - sig.entry)) / sig.risk);
      if (sig.status === 'ACTIVE') {
        const slHit = sgn > 0 ? adv <= sig.sl : adv >= sig.sl;
        const tp1Hit = sgn > 0 ? fav >= sig.tp1 : fav <= sig.tp1;
        if (slHit) return this._close(sig, st, 'SL_HIT', sig.sl, t); // pessimistic if both in one bar
        if (tp1Hit) {
          sig.status = 'TP1_HIT'; sig.tp1At = t; sig.slLive = sig.entry;
          if (cfg.three && cfg.after) { this._afterInit(sig, cfg.after, sgn); this.hooks.onUpdate && this.hooks.onUpdate(sig, 'ACTIVE'); return this._after(sig, st, cfg.after, sgn, fav, adv, t, price, true); }
          if (cfg.three) {
            sig.sl12 = sig.tp1; sig.sl3 = sig.entry + 0.5 * (sig.tp1 - sig.entry); sig.open12 = true; sig.slLive = sig.sl12;
            this.hooks.onUpdate && this.hooks.onUpdate(sig, 'ACTIVE');
            if (sgn > 0 ? fav >= sig.tp2 : fav <= sig.tp2) { sig.threeR = sig.r2; return this._close(sig, st, 'TP2_HIT', sig.tp2, t); }
            return; // the new stops apply from the next tick/bar
          }
          this.hooks.onUpdate && this.hooks.onUpdate(sig, 'ACTIVE');
          if (sgn > 0 ? fav >= sig.tp2 : fav <= sig.tp2) return this._close(sig, st, 'TP2_HIT', sig.tp2, t);
          if (this.mode === 'backtest') return; // BE can't be ordered inside the same bar; check next bar
        }
      }
      if (sig.status === 'TP1_HIT' && sig.pos) return this._after(sig, st, cfg.after || {}, sgn, fav, adv, t, price, false);
      if (sig.status === 'TP1_HIT') {
        if (sig.sl12 == null && (sgn > 0 ? fav >= sig.tp2 : fav <= sig.tp2)) return this._close(sig, st, 'TP2_HIT', sig.tp2, t);
        if (sig.sl12 != null) {
          // 3-position plan, stops first (pessimistic): positions 1-2 at TP1, position 3 halfway between entry and TP1
          if (sig.open12 && (sgn > 0 ? adv <= sig.sl12 : adv >= sig.sl12)) { sig.open12 = false; sig.slLive = sig.sl3; this.hooks.onUpdate && this.hooks.onUpdate(sig, 'TP1_HIT'); }
          const bank = 2 * sig.r1; // positions 1-2 closed at TP1
          if (!sig.open12 && (sgn > 0 ? adv <= sig.sl3 : adv >= sig.sl3)) { sig.threeR = (bank + 0.5 * sig.r1) / 3; return this._close(sig, st, 'BE_HIT', sig.sl3, t); }
          if (sgn > 0 ? fav >= sig.tp2 : fav <= sig.tp2) { sig.threeR = sig.open12 ? sig.r2 : (bank + sig.r2) / 3; return this._close(sig, st, 'TP2_HIT', sig.tp2, t); }
          if (sig.filledAt && t - sig.filledAt > (sig.maxHoldMin || cfg.maxHoldMin) * 60) { const rNow = (sgn * (price - sig.entry)) / sig.risk; sig.threeR = sig.open12 ? rNow : (bank + rNow) / 3; return this._close(sig, st, 'TIME_EXIT', price, t); }
          return;
        }
        // trades that reached TP1 before the 3-position plan keep their old rule: half closed, stop at entry
        if (sgn > 0 ? adv <= sig.entry : adv >= sig.entry) return this._close(sig, st, 'BE_HIT', sig.entry, t);
      }
      if ((sig.status === 'ACTIVE' || sig.status === 'TP1_HIT') && sig.filledAt && t - sig.filledAt > (sig.maxHoldMin || cfg.maxHoldMin) * 60) {
        return this._close(sig, st, 'TIME_EXIT', price, t);
      }
    }

    // ---------- Royal Ladder ----------
    _ladderOn(st) {
      const L = this.cfg.ladder;
      if (!L || !L.on) return false;
      return (L.symbols || []).includes(st.symbol) || (L.markets || []).includes(st.market);
    }
    _ladder(st, bar15) {
      const L = Object.assign({}, DEFAULTS.ladder, this.cfg.ladder), T = bar15.t + G.M15;
      if (T < this.cfg.signalsEnabledFrom) return;
      if (this.openSignals(st.symbol).some((x) => x.strategy === 'LADDER')) return;
      const b = st.series[G.M15].bars, h1 = st.series[G.H1].bars, w = L.w, n = b.length;
      if (n < 120 || h1.length < 60) return;
      const emaArr = (a, k) => { const m = 2 / (k + 1); let e = null; return a.map((v) => (e = e == null ? v : e + m * (v - e))); };
      const tail15 = b.slice(-400), e15 = emaArr(tail15.map((x) => x.c), 50), last15 = tail15.length - 1;
      let atr = null;
      for (let i = 0; i < tail15.length; i++) { const x = tail15[i]; const tr = i ? Math.max(x.h - x.l, Math.abs(x.h - tail15[i - 1].c), Math.abs(x.l - tail15[i - 1].c)) : x.h - x.l; atr = atr == null ? tr : (atr * 13 + tr) / 14; }
      const tail1h = h1.slice(-400), e1 = emaArr(tail1h.map((x) => x.c), 50), j = tail1h.length - 1;
      const tr1h = tail1h[j].c > e1[j] && e1[j] > e1[j - 3] ? 1 : tail1h[j].c < e1[j] && e1[j] < e1[j - 3] ? -1 : 0;
      if (L.units && L.units[st.symbol]) atr = L.units[st.symbol]; // fixed price distances (gold: the original $ ladder)
      const i = n - 1 - w, px = b[n - 1].c;
      for (const d of [1, -1]) {
        let ok = true;
        for (let k = 1; k <= w; k++) {
          if (d > 0) { if (!(b[i].l < b[i - k].l && b[i].l <= b[i + k].l)) ok = false; }
          else if (!(b[i].h > b[i - k].h && b[i].h >= b[i + k].h)) ok = false;
        }
        if (!ok) continue;
        const lvl = d > 0 ? b[i].l : b[i].h;
        if ((px - lvl) * d < L.away * atr) continue;          // price has moved away, so a limit back at the level makes sense
        if (tr1h === -d) continue;                             // never against the 1H
        if ((px - e15[last15]) * d < 0) continue;              // 15m closed on the trade's side of its EMA50
        const dir = d > 0 ? 'BUY' : 'SELL', S = st.series;
        const entry = lvl + d * L.front * atr, risk = L.sl * atr, sl = entry - d * risk;
        const tps = L.tps.map((x) => entry + d * x * atr), rs = L.tps.map((x) => x / L.sl);
        const bias = { H4: trendOf(S[G.H4]).dir, H2: trendOf(S[G.H2]).dir, H1: tr1h > 0 ? 'UP' : tr1h < 0 ? 'DOWN' : 'FLAT', M15: trendOf(S[G.M15]).dir, M5: trendOf(S[G.M5]).dir };
        const want = d > 0 ? 'UP' : 'DOWN';
        const reasons = [];
        let score = 60;
        const add = (pts, ok2, label, detail) => { if (ok2) score += pts; reasons.push({ ok: ok2, pts: ok2 ? pts : 0, label, detail }); };
        reasons.push({ ok: true, pts: 0, label: 'Fresh 15m swing ' + (d > 0 ? 'low' : 'high'), detail: fmt(lvl, st.dec) + ', confirmed by ' + w + ' candles each side' });
        add(15, bias.H1 === want, '1H trend with the trade', bias.H1);
        add(10, bias.H4 === want, '4H trend with the trade', bias.H4);
        add(5, bias.H2 === want, '2H trend with the trade', bias.H2);
        add(10, bias.M15 === want, '15m trend with the trade', bias.M15 + ', close on the right side of EMA50');
        score = Math.min(100, score);
        const grade = score >= 85 ? 'A+' : score >= 74 ? 'A' : 'B';
        const sig = {
          id: uid(), symbol: st.symbol, name: st.name, market: st.market, source: st.source, dec: st.dec,
          strategy: 'LADDER', setup: 'Royal Ladder', kind: bias.H1 === want ? 'TREND' : 'SCALP', dir, tf: '15m', entryType: 'LIMIT',
          entry, sl, slLive: sl, tp1: tps[0], tp2: tps[1], tps, rs, risk, r1: rs[0], r2: rs[1], stage: 0, beAt: L.beAt,
          expiresAt: T + L.expH * 3600, maxHold: L.holdH * 3600, level: lvl, atr,
          score, grade, reasons, unproven: (this.cfg.ladderRoyalty || []).includes(st.symbol),
          bias, or: null, status: 'PENDING', createdAt: T, filledAt: null, tp1At: null, closedAt: null, lastT: T,
          result: null, mfeR: 0, maeR: 0, price: px, exit: null,
        };
        const dd = st.dec;
        sig.text = [
          `${dir} ${st.name}: Royal Ladder, grade ${grade} (${score}/100).`,
          `A fresh 15m swing ${d > 0 ? 'low' : 'high'} formed at ${fmt(lvl, dd)} and price has moved away from it. The 1H trend is ${bias.H1.toLowerCase()} (never against the trade) and the 15m is on the right side of its EMA50.`,
          `Limit ${dir.toLowerCase()} at ${fmt(entry, dd)}, set just before the level so it fills even if price doesn't quite tag it. Stop ${fmt(sl, dd)}. The order is cancelled if it isn't filled within ${L.expH} hours.`,
          `Five targets: ${tps.map((x, k) => 'TP' + (k + 1) + ' ' + fmt(x, dd)).join(', ')}. Close a fifth at each. After TP1 the stop moves halfway to TP1, so the rest of the trade is locked in profit.`,
          sig.unproven ? 'Royalty: the ladder has no proven edge on this market yet. Watch it, or trade the smallest size only.' : '',
        ].filter(Boolean).join(' ');
        this.signals.push(sig);
        this.hooks.onSignal && this.hooks.onSignal(sig);
        return sig;
      }
    }
    _trackLadder(sig, st, hi, lo, t, price) {
      const d = dirSign(sig.dir), fav = d > 0 ? hi : lo, adv = d > 0 ? lo : hi, prev = sig.status;
      sig.price = price; sig.lastT = t;
      if (sig.status === 'PENDING') {
        if (t >= sig.expiresAt) return this._closeLadder(sig, st, 'EXPIRED', price, t);
        if (!(d > 0 ? adv <= sig.entry : adv >= sig.entry)) return;
        sig.status = 'ACTIVE'; sig.filledAt = t;
        if (d > 0 ? adv <= sig.sl : adv >= sig.sl) return this._closeLadder(sig, st, 'SL_HIT', sig.sl, t);
        this.hooks.onUpdate && this.hooks.onUpdate(sig, prev);
        return; // targets are checked from the next bar
      }
      sig.mfeR = Math.max(sig.mfeR, (d * (fav - sig.entry)) / sig.risk);
      sig.maeR = Math.min(sig.maeR, (d * (adv - sig.entry)) / sig.risk);
      if (t - sig.filledAt > sig.maxHold) return this._closeLadder(sig, st, 'TIME_EXIT', price, t);
      // after TP1 the stop moves to the lock level (halfway to TP1 by default); open trades from before the rule ratchet up
      const lock = sig.entry + (this.cfg.lockAtTp1 || 0) * (sig.tps[0] - sig.entry);
      if (sig.stage >= 1 && this.cfg.lockAtTp1 > 0 && d * (lock - sig.slLive) > 0 && d * (price - lock) > 0) sig.slLive = lock;
      if (d > 0 ? adv <= sig.slLive : adv >= sig.slLive) return this._closeLadder(sig, st, sig.stage >= 1 && d * (sig.slLive - sig.entry) >= 0 ? 'BE_HIT' : 'SL_HIT', sig.slLive, t);
      const before = sig.stage;
      while (sig.stage < sig.tps.length && (d > 0 ? fav >= sig.tps[sig.stage] : fav <= sig.tps[sig.stage])) {
        sig.stage++;
        if (sig.stage === 1) { sig.tp1At = t; const lk = sig.entry + (this.cfg.lockAtTp1 || 0) * (sig.tps[0] - sig.entry); if (d * (lk - sig.slLive) > 0) sig.slLive = lk; }
        if (sig.stage === sig.beAt && d * (sig.entry - sig.slLive) > 0) sig.slLive = sig.entry; // never lowers a locked stop
      }
      if (sig.stage === sig.tps.length) return this._closeLadder(sig, st, 'TP5_HIT', sig.tps[sig.tps.length - 1], t);
      if (sig.stage > before) { sig.status = 'TP1_HIT'; this.hooks.onUpdate && this.hooks.onUpdate(sig, prev === 'TP1_HIT' ? 'TP' + before : prev); }
    }
    _closeLadder(sig, st, status, exitPrice, t) {
      const prev = sig.status, d = dirSign(sig.dir), n = sig.tps.length;
      let R = 0;
      if (status !== 'EXPIRED' && status !== 'CANCELLED') {
        for (let k = 0; k < sig.stage; k++) R += sig.rs[k] / n;
        const rem = (n - sig.stage) / n;
        R += ((d * (exitPrice - sig.entry)) / sig.risk) * rem;
      }
      sig.status = status; sig.closedAt = t; sig.exit = exitPrice; sig.result = Math.round(R * 100) / 100; sig.lastT = t;
      this.hooks.onUpdate && this.hooks.onUpdate(sig, prev);
    }

    // ---------- TradesbySci v2: KPOI + exhaustion + 15m trigger (Master Rulebook, all 52 lessons) ----------
    // 1 Bias: 1D structure on closes + candle momentum (current month and last 3 weeks, built from 1D bars). Disagreement = no trade.
    // 2 Location: the most recent fresh higher-timeframe order block in the bias direction (last opposite candle before an
    //   impulsive move that broke structure), in discount for buys / premium for sells.
    // 3 Wait: never on arrival. Price must stay in the zone (spikes that close back inside count as sweeps) and the push into it
    //   must slow down; fast arrivals wait longer.
    // 4 Trigger on a closed 15m candle: break of the counter-move's last swing (order flow) -> limit at the 15m order block that
    //   caused the break, or a close through the counter-trend line (channel) -> market, vertical-line stop.
    // 5 Stop beyond the order block / channel; TP1 the next obstacle (opposing swing or order block), TP2 the one after.
    // 6 Filters: H4 consolidation, today's daily candle against the trade, too little room.
    _sciCfg(st) {
      const c = this._cfgFor(st);
      return Object.assign({}, DEFAULTS.sci, this.cfg.sci || {}, c.sci || {});
    }
    // close-based swings (line chart): pivots on closes, width w
    _cpiv(s, n = 200, w = 2) {
      const b = s.bars, N = b.length, hi = [], lo = [];
      for (let i = Math.max(w, N - n); i < N - w; i++) {
        let h = true, l = true;
        for (let k = 1; k <= w; k++) { if (!(b[i].c > b[i - k].c && b[i].c >= b[i + k].c)) h = false; if (!(b[i].c < b[i - k].c && b[i].c <= b[i + k].c)) l = false; }
        if (h) hi.push({ i, t: b[i].t, p: b[i].c, x: b[i].h }); if (l) lo.push({ i, t: b[i].t, p: b[i].c, x: b[i].l });
      }
      return { hi, lo };
    }
    _momentum(st) {
      const d = st.series[G.D1]; if (!d || d.n < 25) return { dir: 'FLAT', why: 'not enough daily bars' };
      const bars = d.bars.concat(d.forming ? [d.forming] : []);
      const wk = (t) => Math.floor((t / 86400 + 3) / 7), mo = (t) => { const x = new Date(t * 1000); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
      const group = (key) => { const out = []; for (const b of bars) { const k = key(b.t), g = last(out); if (!g || g.k !== k) out.push({ k, o: b.o, c: b.c }); else g.c = b.c; } return out; };
      const W = group(wk), Mo = group(mo);
      const m = last(Mo), sgn = (x) => (x.c > x.o ? 1 : x.c < x.o ? -1 : 0);
      const wkClosed = W.slice(-4, -1), wsum = wkClosed.reduce((a, x) => a + sgn(x), 0);
      const ms = sgn(m);
      let dir = 'FLAT';
      if (ms > 0 && wsum >= 1) dir = 'UP'; else if (ms < 0 && wsum <= -1) dir = 'DOWN';
      else if (Math.abs(wsum) === 3) dir = wsum > 0 ? 'UP' : 'DOWN'; // 3 weekly closes one way: don't fight it
      return { dir, month: ms > 0 ? 'UP' : ms < 0 ? 'DOWN' : 'FLAT', weeks: wsum };
    }
    _structure(s) {
      if (!s || s.n < 30) return 'FLAT';
      const p = this._cpiv(s, 250, 2); if (p.hi.length < 2 || p.lo.length < 2) return 'FLAT';
      const hh = last(p.hi).p > last(p.hi, 2).p, hl = last(p.lo).p > last(p.lo, 2).p, c = last(s.bars).c;
      if (hh && hl && c > last(p.lo).p) return 'UP';
      if (!hh && !hl && c < last(p.hi).p) return 'DOWN';
      if (hl && c > last(p.hi).p) return 'UP';   // higher low then a close above the last high
      if (!hh && c < last(p.lo).p) return 'DOWN';
      return 'FLAT';
    }
    // order blocks on timeframe g in direction dir: last opposite candle before an impulsive move that broke a close-based swing
    _orderBlocks(st, g, dir, C) {
      const s = st.series[g]; if (!s || s.n < 40) return [];
      const b = s.bars, N = b.length, sgn = dirSign(dir), out = [];
      const piv = this._cpiv(s, 300, 2), sw = sgn > 0 ? piv.hi : piv.lo;
      for (let i = Math.max(5, N - 300); i < N - 3; i++) {
        const ob = b[i]; if (sgn * (ob.c - ob.o) >= 0) continue; // must be an opposite-colour candle
        // impulse: next candles in our direction
        let j = i + 1, run = 0, big = 0; const atr = s.atr[i] || s.atrv;
        while (j < N && sgn * (b[j].c - b[j].o) > 0) { run++; if (Math.abs(b[j].c - b[j].o) >= C.impulseBodyAtr * atr) big++; j++; }
        const travel = sgn * (b[j - 1].c - ob.c);
        if (run < 2 || big < 1 || travel < C.impulseAtr * atr) continue;
        // it must break structure: close beyond the last swing before the order block
        const prior = sw.filter((p) => p.i < i); if (!prior.length) continue;
        const lvl = last(prior).p;
        if (!(sgn * (b[j - 1].c - lvl) > 0)) continue;
        const z = { g, t: ob.t, i, top: ob.h, bot: ob.l, run, travel: travel / atr, from: lvl };
        // freshness: price never came back into the zone after the impulse (up to the current bar)
        let touched = false; for (let k = j; k < N; k++) { if (sgn > 0 ? b[k].l <= z.top : b[k].h >= z.bot) { touched = true; break; } }
        z.fresh = !touched;
        out.push(z);
      }
      return out;
    }
    _sciPlan(st, C) {
      const S = st.series;
      const mom = this._momentum(st);
      const hasD = S[G.D1].n >= 30;
      const str = this._structure(hasD ? S[G.D1] : S[G.H4]);
      const strTf = hasD ? '1D' : '4H';
      let dir = null;
      if (mom.dir !== 'FLAT' && str !== 'FLAT' && mom.dir !== str) return { why: 'Momentum (' + mom.dir.toLowerCase() + ') and ' + strTf + ' structure (' + str.toLowerCase() + ') disagree — no trade' };
      let d = mom.dir !== 'FLAT' ? mom.dir : str;
      if (d === 'FLAT' && hasD) { const s4 = this._structure(S[G.H4]); if (s4 !== 'FLAT') d = s4; } // daily undecided: 4H structure decides
      if (d === 'FLAT') return { why: 'No clear direction (momentum, ' + strTf + ' and 4H structure flat)' };
      if (C.needBoth && (mom.dir === 'FLAT' || str === 'FLAT')) return { why: 'Need both momentum and structure (strict mode)' };
      dir = d === 'UP' ? 'BUY' : 'SELL';
      const sgn = dirSign(dir), price = st.price;
      // premium / discount from the H4 swing range
      const h4 = S[G.H4], p4 = this._cpiv(h4, 200, 2);
      const rHi = p4.hi.length ? Math.max(...p4.hi.slice(-3).map((p) => p.x)) : null, rLo = p4.lo.length ? Math.min(...p4.lo.slice(-3).map((p) => p.x)) : null;
      const eq = rHi != null && rLo != null ? (rHi + rLo) / 2 : null;
      // KPOI candidates on 4H and 1H
      let zones = [];
      for (const g of C.zoneTfs) zones = zones.concat(this._orderBlocks(st, g, dir, C));
      zones = zones.filter((z) => (sgn > 0 ? z.top < price + 0.2 * (S[G.H1].atrv || 0) : z.bot > price - 0.2 * (S[G.H1].atrv || 0))); // zone ahead of the pullback (below for buys)
      if (eq != null) zones = zones.filter((z) => (sgn > 0 ? (z.top + z.bot) / 2 <= eq : (z.top + z.bot) / 2 >= eq)); // discount / premium
      const zs = (st.sci && st.sci.zs) || {};
      zones = zones.filter((z) => z.fresh || (zs[z.g + ':' + z.t] && zs[z.g + ':' + z.t].state === 'active'));
      zones.sort((a, b) => Math.abs(price - (sgn > 0 ? a.top : a.bot)) - Math.abs(price - (sgn > 0 ? b.top : b.bot))); // nearest qualifying zones first
      zones = zones.slice(0, C.maxZones);
      if (!zones.length) return { dir, mom, str, strTf, why: 'No fresh ' + (sgn > 0 ? 'demand' : 'supply') + ' order block in ' + (sgn > 0 ? 'discount' : 'premium') + ' yet' };
      // line of sensitivity: H4 wicks reacting near the zone edge
      for (const z of zones) {
        const edge = sgn > 0 ? z.top : z.bot, tol = 0.3 * (h4.atrv || 1);
        z.los = h4.bars.filter((x) => x.t < z.t && (sgn > 0 ? Math.abs(x.l - edge) < tol : Math.abs(x.h - edge) < tol)).length;
        const imp = rHi != null && rLo != null ? (sgn > 0 ? (rHi - (z.top + z.bot) / 2) / (rHi - rLo) : ((z.top + z.bot) / 2 - rLo) / (rHi - rLo)) : 0;
        z.fib = imp >= 0.5 && imp <= 0.79;
      }
      return { dir, mom, str, strTf, zones, rHi, rLo, why: null };
    }
    // obstacles ahead of an entry: opposing close-based swings and opposing order blocks on 1H/4H
    _obstacles(st, dir, entry) {
      const sgn = dirSign(dir), out = [];
      for (const g of [G.H4]) { // 1H swings are too dense to count as obstacles (real-data check, 27 Nov 2026)
        const p = this._cpiv(st.series[g], 250, 2);
        for (const x of sgn > 0 ? p.hi : p.lo) if (sgn * (x.p - entry) > 0) out.push(x.p);
      }
      const opp = dir === 'BUY' ? 'SELL' : 'BUY', C = this._sciCfg(st);
      for (const g of [G.H1, G.H4]) for (const z of this._orderBlocks(st, g, opp, C)) if (z.fresh) { const e = sgn > 0 ? z.bot : z.top; if (sgn * (e - entry) > 0) out.push(e); }
      return out.sort((a, b) => sgn * (a - b));
    }

    _sci(st, bar) {
      const C = this._sciCfg(st), S = st.series, T = bar.t + G.M15;
      const sc = st.sci || (st.sci = { key: null, plan: null, zs: {} });
      const k = S[G.H1].n ? last(S[G.H1].bars).t : 0;
      if (sc.key !== k || !sc.plan) { sc.key = k; const pd = sc.plan && sc.plan.dir; sc.plan = this._sciPlan(st, C); if (sc.plan.dir !== pd) sc.zs = {}; }
      const P = sc.plan;
      if (T < this.cfg.signalsEnabledFrom || !P || !P.zones) return;
      const dir = P.dir, sgn = dirSign(dir), s15 = S[G.M15], atr = s15.atrv; if (!(atr > 0)) return;
      const reject = (why) => { this.hooks.onReject && this.hooks.onReject({ symbol: st.symbol, dir, setup: 'KPOI v2', t: T, why }); return null; };
      // 1) zone states: arrival, sweeps, invalidation
      let zone = null;
      for (const z of P.zones) {
        const key = z.g + ':' + z.t, s = sc.zs[key] || (sc.zs[key] = { state: 'waiting', sweeps: 0 });
        if (s.state === 'dead' || s.state === 'used') continue;
        const inside = sgn > 0 ? bar.l <= z.top : bar.h >= z.bot;
        const far = sgn > 0 ? z.bot : z.top;
        if (s.state === 'waiting' && inside) {
          s.state = 'active'; s.at = T; s.n = 0;
          const s5 = s15.bars.slice(-6); const run = Math.abs(last(s5).c - s5[0].o) / atr;
          s.fast = run >= C.fastArrivalAtr; s.ext = sgn > 0 ? bar.l : bar.h;
        }
        if (s.state !== 'active') continue;
        s.n++;
        s.ext = sgn > 0 ? Math.min(s.ext, bar.l) : Math.max(s.ext, bar.h);
        if (sgn * (bar.c - far) < -C.invalidAtr * atr) { s.state = 'dead'; continue; }   // closed through the far side: zone broken
        if (sgn * (far - (sgn > 0 ? bar.l : bar.h)) > 0 && sgn * (bar.c - far) > 0) s.sweeps++; // spike through, close back inside
        if (s.n > C.zoneLifeBars) { s.state = 'dead'; continue; }
        if (!zone) zone = { z, s };
      }
      if (!zone) return;
      const { z, s } = zone;
      if (s.n < (s.fast ? C.waitFastBars : C.waitBars)) return; // never on arrival; fast arrivals wait longer
      if (this.openSignals(st.symbol).some((x) => x.strategy !== 'LADDER')) return;
      // 2) trigger on the closed 15m candle
      const b = s15.bars, N = b.length;
      const since = b.filter((x) => x.t >= s.at - 8 * G.M15);
      if (since.length < 6) return;
      const piv = this._cpiv({ bars: since }, since.length, 2);
      const cs = sgn > 0 ? piv.hi : piv.lo; // the counter-move's swings (lower highs for a buy)
      let trig = null;
      // order flow: close through the last counter-swing
      if (cs.length) {
        const lvl = last(cs).p;
        if (sgn * (bar.c - lvl) > C.breakAtr * atr && sgn * (b[N - 2].c - lvl) <= C.breakAtr * atr) {
          // the 15m order block that caused the break: last opposite candle before this leg
          let j = N - 1; while (j > 0 && sgn * (b[j].c - b[j].o) >= 0) j--;
          const ob = b[j];
          trig = { kind: 'Order flow', level: lvl, entryType: 'LIMIT', entry: sgn > 0 ? Math.max(ob.o, ob.c) : Math.min(ob.o, ob.c), slRef: sgn > 0 ? ob.l : ob.h };
          if (sgn * (bar.c - trig.entry) < 0.35 * atr) { trig.entryType = 'MARKET'; trig.entry = bar.c; }
        }
      }
      // channel: close through the counter-trend line drawn through the last two counter-swings (descending highs for a buy)
      if (!trig && cs.length >= 2) {
        const a = last(cs, 2), c = last(cs);
        if (sgn * (c.p - a.p) < 0) {
          const slope = (c.p - a.p) / (c.i - a.i), lineAt = (i) => a.p + slope * (i - a.i), iNow = since.length - 1;
          const L = lineAt(iNow), Lp = lineAt(iNow - 1);
          if (sgn * (bar.c - L) > C.breakAtr * atr && sgn * (since[iNow - 1].c - Lp) <= 0) {
            // vertical-line stop: the opposite channel line at this bar (parallel through the extreme between the swings)
            const seg = since.slice(a.i, iNow + 1); let off = 0;
            for (let q = 0; q < seg.length; q++) { const v = (sgn > 0 ? seg[q].l : seg[q].h) - lineAt(a.i + q); off = sgn > 0 ? Math.min(off, v) : Math.max(off, v); }
            trig = { kind: 'Channel break', level: L, entryType: 'MARKET', entry: bar.c, slRef: L + off };
          }
        }
      }
      if (!trig) return;
      s.state = 'used';
      // 3) filters
      const h4 = S[G.H4], last5 = h4.bars.slice(-5);
      if (last5.length === 5 && Math.max(...last5.map((x) => x.h)) - Math.min(...last5.map((x) => x.l)) < C.consolAtr * (h4.atrv || 1)) return reject('H4 is consolidating');
      const dF = S[G.D1].forming;
      if (C.dailyFilter && dF && dF.h > dF.l) {
        const rng = dF.h - dF.l, body = dF.c - dF.o, wickAgainst = sgn > 0 ? dF.h - Math.max(dF.o, dF.c) : Math.min(dF.o, dF.c) - dF.l;
        if (sgn * body < -0.6 * rng || wickAgainst > 0.55 * rng) return reject("Today's daily candle is against the trade");
      }
      const gd = st.guard[dir];
      if (this.cfg.lossGuard && gd) {
        const pv15 = pivots(s15, 60), fresh = sgn > 0 ? pv15.lows.some((p) => p.t > gd.t && p.p > gd.level) : pv15.highs.some((p) => p.t > gd.t && p.p < gd.level);
        if (!fresh) return reject('Loss guard: waiting for a fresh 15m swing after SL');
        st.guard[dir] = null;
      }
      // 4) levels
      const entry = trig.entry;
      let sl = (sgn > 0 ? Math.min(trig.slRef, s.ext) : Math.max(trig.slRef, s.ext)) - sgn * C.slBufAtr * atr;
      if (trig.kind === 'Order flow') sl = trig.slRef - sgn * C.slBufAtr * atr; // just beyond the 15m order block
      let risk = sgn * (entry - sl);
      if (!(risk > 0)) return reject('Stop on the wrong side of entry');
      if (risk > C.maxRiskAtr * atr) {
        const alt = (sgn > 0 ? z.bot : z.top) - sgn * C.slBufAtr * atr; // fall back to just beyond the zone
        if (sgn * (entry - alt) > 0 && sgn * (entry - alt) <= C.maxRiskAtr * atr) { sl = alt; risk = sgn * (entry - sl); }
        else return reject('Stop would be too wide (' + (risk / atr).toFixed(1) + '× 15m ATR)');
      }
      if (risk < C.minRiskAtr * atr) { risk = C.minRiskAtr * atr; sl = entry - sgn * risk; }
      const obs = this._obstacles(st, dir, entry).filter((p) => sgn * (p - entry) > 0.3 * atr);
      if (!obs.length) obs.push(entry + sgn * C.r2Max * risk);
      let r1 = sgn * (obs[0] - entry) / risk;
      if (r1 < C.minR1) return reject('Next obstacle only ' + r1.toFixed(2) + 'R away');
      r1 = Math.min(r1 * 0.97, C.r1Max);
      let r2 = obs[1] != null ? Math.min(sgn * (obs[1] - entry) / risk * 0.97, C.r2Max) : Math.min(r1 * 1.8, C.r2Max);
      r2 = Math.max(r2, r1 + 0.5);
      const tp1 = entry + sgn * r1 * risk, tp2 = entry + sgn * r2 * risk;
      // 5) score (rulebook confluence)
      const reasons = []; let score = 30;
      const add = (pts, ok, label, detail) => { score += pts; reasons.push({ ok, pts, label, detail }); };
      reasons.push({ ok: true, pts: 30, label: 'Direction: ' + (sgn > 0 ? 'buys only' : 'sells only'), detail: 'momentum ' + P.mom.dir + ', ' + P.strTf + ' structure ' + P.str });
      add(P.mom.dir === want(dir) && P.str === want(dir) ? 10 : 4, true, 'Momentum and structure agree', 'month ' + P.mom.month + ', weekly closes ' + P.mom.weeks);
      add(z.fresh ? 10 : 0, z.fresh, 'Fresh order block', TF_NAME[z.g] + ' zone, untested');
      add(z.run >= 3 || z.travel >= 3 ? 10 : 5, true, 'Impulsive departure', z.run + ' candles, ' + z.travel.toFixed(1) + '× ATR');
      add(s.sweeps > 0 ? 5 : 0, s.sweeps > 0, 'Liquidity sweep inside the zone', s.sweeps + ' spike' + (s.sweeps === 1 ? '' : 's') + ' closed back inside');
      add(z.los >= 2 ? 5 : 0, z.los >= 2, 'Line of sensitivity', z.los + ' past reactions at the zone edge');
      add(z.fib ? 5 : 0, z.fib, (sgn > 0 ? 'Discount' : 'Premium') + ' 50–79% of the swing', '');
      add(!s.fast ? 5 : 0, !s.fast, 'Slow arrival (push exhausted)', s.fast ? 'fast arrival, waited longer' : '');
      add(r1 >= 2 ? 10 : r1 >= 1.5 ? 5 : 0, r1 >= 1.5, 'Room to the next obstacle', r1.toFixed(2) + 'R');
      score = Math.min(100, score);
      if (score < C.minScore) return reject('Score ' + score + ' below ' + C.minScore);
      const grade = score >= 85 ? 'A+' : score >= 74 ? 'A' : 'B';
      const cfg = this._cfgFor(st);
      const sig = {
        id: uid(), symbol: st.symbol, name: st.name, market: st.market, source: st.source, dec: st.dec,
        strategy: 'SCI', setup: trig.kind + ' at ' + (sgn > 0 ? 'demand' : 'supply'), kind: 'TREND', dir, tf: '15m', entryType: trig.entryType, entry, sl, slLive: sl, tp1, tp2, risk, r1, r2,
        score, grade, reasons, unproven: (cfg.unproven || []).includes(st.symbol) || (cfg.unproven || []).includes(st.source),
        bias: { MOM: P.mom.dir, [P.strTf]: P.str, H4: trendOf(h4).dir, M15: trendOf(s15).dir },
        or: { hi: z.top, lo: z.bot, start: z.t, end: T, orEnd: T }, // the KPOI zone (drawn like the opening range)
        zone: { tf: TF_NAME[z.g], top: z.top, bot: z.bot, trigger: trig.kind, level: trig.level, sweeps: s.sweeps, fast: s.fast },
        maxHoldMin: C.maxHoldMin, pendingExpiryMin: C.pendingExpiryMin,
        status: trig.entryType === 'LIMIT' ? 'PENDING' : 'ACTIVE', createdAt: T, filledAt: trig.entryType === 'LIMIT' ? null : T, tp1At: null, closedAt: null, lastT: T,
        result: null, mfeR: 0, maeR: 0, price: bar.c, exit: null,
      };
      sig.text = this._sciNarrative(sig, P);
      this.signals.push(sig);
      if (this.cfg.three && this.cfg.after) sig.runTgtR = Math.max.apply(null, (this.cfg.after.tgt || []).map((x) => (x == null ? sig.r2 : x)).concat([sig.r2]));
      this.hooks.onSignal && this.hooks.onSignal(sig);
      return sig;
    }

    // ---------- Royal Trades v1.17: A+ Fibonacci pullbacks on the 5m (ORB+ v4 logic) ----------
    // 1 Lines: the orange (EMA 9) and black (EMA 21) lines. A 5m cross starts a leg; the leg lives while the lines stay crossed.
    //   "Start of the move" (A) = the lowest low (buys) / highest high (sells) of the 5m bars before the cross. B = the leg's extreme.
    // 2 Bias (golden rule): 1H, 2H and 4H each read their lines (live EMA 9/21) and their o'clock candle (first 5m candle of the
    //   period: colour, then a close beyond its high/low). Higher timeframes weigh more. Never against it, unless an SMC reversal:
    //   the move started inside a 15m/1H/4H order block of the trade's side AND broke structure (CHoCH/BOS).
    // 3 Entry: when the 5m starts pulling back from B, a limit at the 23.6% or 38.2% retrace of A->B.
    // 4 SL just beyond A. TP1 = 61.8% extension, TP2 = 100%, TP3 = 161.8% (B + k x (B - A)). Reward to the last TP >= 1:2.5.
    // 5 Zones: skip when a fresh opposing order block (demand under a sell, supply over a buy) sits between entry and TP1.
    // 6 A+: only signals whose measured confluence passed the A+ rule in the backtest (see cfg.v17.aplus).
    _v17Cfg(st) { const c = this._cfgFor(st); return Object.assign({}, DEFAULTS.v17, this.cfg.v17 || {}, c.v17 || {}); }
    _liveEma(s, n) { const p = s.e(n); if (p == null) return null; return s.forming ? p + (2 / (n + 1)) * (s.forming.c - p) : p; }
    _lines(s) { if (!s || s.n < 30) return 0; const a = this._liveEma(s, 9), b = this._liveEma(s, 21); return a > b ? 1 : a < b ? -1 : 0; }
    // o'clock candle bias for period g at time T, from closed 5m bars
    _oclock(st, g, T) {
      const b5 = st.series[G.M5].bars, P = Math.floor((T - 1) / g) * g;
      let i = b5.length - 1; while (i >= 0 && b5[i].t > P) i--;
      if (i < 0 || b5[i].t !== P) return 0;
      const f = b5[i]; let bias = f.c > f.o ? 1 : f.c < f.o ? -1 : 0;
      for (let k = i + 1; k < b5.length; k++) { if (b5[k].c > f.h) bias = 2; else if (b5[k].c < f.l) bias = -2; }
      return bias > 1 ? 1 : bias < -1 ? -1 : bias * 0.5; // a break counts fully, the candle colour half
    }
    _v17(st, bar) {
      const C = this._v17Cfg(st), S = st.series, s5 = S[G.M5], T = bar.t + G.M5;
      if (C.zoneOn) this._v17zones(st, bar, C);
      if (C.fibOn === false) return;
      const n = s5.n; if (n < 60) return;
      const e9 = s5.ema[9], e21 = s5.ema[21], atr = s5.atrv; if (!(atr > 0)) return;
      const v = st.v17 || (st.v17 = { leg: null });
      const lineNow = e9[n - 1] > e21[n - 1] ? 1 : e9[n - 1] < e21[n - 1] ? -1 : 0, linePrev = e9[n - 2] > e21[n - 2] ? 1 : e9[n - 2] < e21[n - 2] ? -1 : 0;
      const b = s5.bars;
      if (lineNow !== 0 && lineNow !== linePrev) {
        // new leg: start of the move = extreme of the bars since the previous opposite cross (bounded)
        const stop = Math.max(0, n - 1 - C.startLook); let ai = n - 1;
        for (let k = n - 1; k >= stop; k--) {
          if (k < n - 1 && (e9[k] > e21[k] ? 1 : -1) === lineNow) break; // reached the previous leg in our direction
          if (lineNow > 0 ? b[k].l < b[ai].l : b[k].h > b[ai].h) ai = k;
        }
        const A = lineNow > 0 ? b[ai].l : b[ai].h;
        let B = A, bi = ai; for (let k = ai; k < n; k++) if (lineNow > 0 ? b[k].h > B : b[k].l < B) { B = lineNow > 0 ? b[k].h : b[k].l; bi = k; }
        v.leg = { dir: lineNow, A, aT: b[ai].t, aI: ai, B, bT: b[bi].t, issued: null, adds: 0, crossT: T };
      }
      const L = v.leg; if (!L) return;
      if (lineNow !== L.dir) { v.leg = null; return; }
      const sg = L.dir;
      if (sg * (bar.c - L.A) < 0) { v.leg = null; return; } // closed beyond the start of the move: leg failed
      if (sg > 0 ? bar.h > L.B : bar.l < L.B) { L.B = sg > 0 ? bar.h : bar.l; L.bT = bar.t; return; } // still pushing
      // pullback started: the bar after the extreme closes back against the leg
      if (L.issued === L.bT || L.adds >= C.maxPerLeg) return;
      if (!(sg * (bar.c - b[n - 2].c) < 0)) return;
      if (T < this.cfg.signalsEnabledFrom) return;
      L.issued = L.bT;
      const dir = sg > 0 ? 'BUY' : 'SELL';
      const reject = (why) => { this.hooks.onReject && this.hooks.onReject({ symbol: st.symbol, dir, setup: 'Fib pullback', t: T, why }); return null; };
      const imp = sg * (L.B - L.A);
      if (imp < C.minImpAtr * atr) return reject('Impulse too small');
      if (imp > C.maxImpAtr * atr) return reject('Impulse too stretched');
      const retr = sg * (L.B - bar.c) / imp;
      if (retr > C.maxRetrace) return reject('Pullback already past ' + Math.round(C.maxRetrace * 100) + '%');
      const fibE = C.entryFib;
      let entry = L.B - sg * fibE * imp, entryType = 'LIMIT';
      if (retr >= fibE) { entry = bar.c; entryType = 'MARKET'; }
      const sl = L.A - sg * C.slBufAtr * atr;
      const risk = sg * (entry - sl);
      if (!(risk > 0)) return reject('Stop on the wrong side');
      const tps = C.ext.map((k) => L.B + sg * k * imp), rs = tps.map((p) => sg * (p - entry) / risk);
      // ----- features -----
      const f = {};
      const w = { 3600: 1, 7200: 1.5, 14400: 2 };
      let htf = 0;
      for (const g of [G.H1, G.H2, G.H4]) { const ln = this._lines(S[g]), oc = this._oclock(st, g, T); f['ln' + TF_NAME[g]] = ln * sg; f['oc' + TF_NAME[g]] = oc * sg; htf += w[g] * (ln + oc) / 2 * sg; }
      f.htf = Math.round(htf * 100) / 100;
      f.ln15 = this._lines(S[G.M15]) * sg; f.ln1 = this._lines(S[G.M1]) * sg;
      // momentum: direction of the candles before (5m and 1m), and how fast price is moving our way
      const pc = b[n - 2], pc1 = sg * (pc.c - pc.o) > 0 ? 1 : -1; f.prev5 = pc1; // the 5m candle before the signal candle
      f.mom5 = Math.round(sg * (bar.c - b[n - 7].c) / atr * 100) / 100; // last 6 x 5m, in ATR (negative = pulling back)
      const m1 = S[G.M1].bars, k1 = m1.length; f.mom1 = 0; f.last1 = 0;
      if (k1 > 12) { const a1 = S[G.M1].atrv || atr / 2; f.mom1 = Math.round(sg * (m1[k1 - 1].c - m1[k1 - 6].c) / a1 * 100) / 100; f.last1 = sg * (m1[k1 - 1].c - m1[k1 - 1].o) > 0 ? 1 : -1; }
      let up = 0; for (let k = n - 4; k < n; k++) up += sg * (b[k].c - b[k].o) > 0 ? 1 : 0; f.with3 = up; // of the last 4 x 5m candles, how many closed our way
      f.slope21 = Math.round(sg * (e21[n - 1] - e21[n - 4]) / atr * 100) / 100; // black line slope over 3 bars
      f.impAtr = Math.round(imp / atr * 100) / 100; f.retr = Math.round(retr * 100) / 100;
      f.legBars = Math.round((L.bT - L.aT) / G.M5); f.adds = L.adds;
      f.e50 = sg * (bar.c - s5.e(50)) > 0 ? 1 : -1; f.e200 = s5.n >= 200 ? (sg * (bar.c - s5.e(200)) > 0 ? 1 : -1) : 0;
      // structure: did B break the last swing before A (BOS / CHoCH)?
      const pv = pivots({ bars: b.slice(Math.max(0, L.aI - 40), L.aI + 1) }, 41, 2);
      const sw = sg > 0 ? pv.highs : pv.lows;
      f.bos = sw.length && sg * (L.B - last(sw).p) > 0 ? 1 : 0;
      // FVG inside the impulse
      let fvg = 0; for (let k = Math.max(L.aI + 1, 1); k < n - 1; k++) if (b[k].t <= L.bT && (sg > 0 ? b[k + 1].l > b[k - 1].h : b[k + 1].h < b[k - 1].l)) { fvg = 1; break; }
      f.fvg = fvg;
      // order block of our side at the start of the move; opposing fresh zone in the way
      const SC = Object.assign({}, DEFAULTS.sci || {}, C.zones || {});
      let ob = 0, wall = 0;
      for (const g of [G.M15, G.H1, G.H4]) {
        for (const z of this._orderBlocks(st, g, dir, SC)) if (z.t < L.aT && L.A >= z.bot - 0.3 * atr && L.A <= z.top + 0.3 * atr) ob = Math.max(ob, g === G.M15 ? 1 : 2);
        for (const z of this._orderBlocks(st, g, sg > 0 ? 'SELL' : 'BUY', SC)) if (z.fresh) { const e = sg > 0 ? z.bot : z.top; if (sg * (e - entry) > 0 && sg * (e - tps[0]) < 0) wall = Math.max(wall, g === G.M15 ? 1 : 2); }
      }
      f.ob = ob; f.wall = wall; f.smc = ob && f.bos ? 1 : 0;
      f.rr = Math.round(rs[rs.length - 1] * 100) / 100; f.hr = new Date(T * 1000).getUTCHours();
      // ----- rules -----
      const counter = f.htf < 0 || f.ln4H < 0 || f.ln2H < 0 || f.ln1H < 0; // golden rule: lines on 1H, 2H and 4H all with the trade
      if (!C.collect) {
        if (counter && !(C.smcOverride && f.smc && f.htf > -C.smcMaxAgainst)) return reject('Against the 1H/2H/4H bias (golden rule)');
        if (f.htf < C.minHtf && !(C.smcOverride && f.smc)) return reject('Higher timeframes not aligned enough');
        if (C.needLn15 && f.ln15 < 0) return reject('15m lines against');
        if (C.noWall && wall >= C.noWall) return reject('Opposing zone between entry and TP1');
        if (f.rr < C.minRR) return reject('Reward ' + f.rr.toFixed(2) + 'R below 1:' + C.minRR);
        if (f.impAtr < C.aplus.minImpAtr) return reject('Not A+: impulse ' + f.impAtr + 'x ATR');
        if (C.aplus.needBos && !f.bos) return reject('Not A+: no break of structure');
        if (C.aplus.needLn1 && f.ln1 < 0) return reject('Not A+: 1m lines against');
        if (C.aplus.maxAdds != null && f.adds > C.aplus.maxAdds) return reject('Not A+: late add');
        if (C.minMom1 != null && f.mom1 < C.minMom1) return reject('Not A+: the 1m pullback is too sharp (' + f.mom1 + ' x 1m ATR)'); // 28 Nov lab: gentle 1m pullbacks reached TP1 0.5R 77% vs 67%
        if (C.aplus.symbols && !C.aplus.symbols.includes(st.symbol)) return reject('Not A+: market has no edge in the backtest');
        if (this.openSignals(st.symbol).some((x) => x.strategy !== 'LADDER')) return reject('Trade already open on this pair');
      }
      L.adds++;
      const grade = 'A+', score = Math.min(100, Math.round(60 + 6 * f.htf + 5 * f.bos + 5 * f.fvg + 4 * ob + 3 * Math.max(0, f.ln15) + 3 * Math.max(0, f.ln1)));
      const reasons = [
        { ok: true, pts: 0, label: 'Lines (EMA 9/21) ' + (sg > 0 ? 'crossed up' : 'crossed down') + ' on the 5m', detail: '' },
        { ok: f.htf > 0, pts: 0, label: 'Higher-timeframe bias ' + f.htf.toFixed(1) + ' / 4.5', detail: '1H ' + f.ln1H + '/' + f.oc1H + ', 2H ' + f.ln2H + '/' + f.oc2H + ', 4H ' + f.ln4H + '/' + f.oc4H + ' (lines/o\'clock)' },
        { ok: !!f.bos, pts: 0, label: 'Break of structure', detail: '' },
        { ok: !!f.fvg, pts: 0, label: 'Fair value gap in the impulse', detail: '' },
        { ok: !!ob, pts: 0, label: 'Started from a ' + (sg > 0 ? 'demand' : 'supply') + ' order block', detail: ob === 2 ? '1H/4H' : ob ? '15m' : '' },
        { ok: !wall, pts: 0, label: 'No opposing zone before TP1', detail: '' },
      ];
      const sig = {
        id: uid(), symbol: st.symbol, name: st.name, market: st.market, source: st.source, dec: st.dec,
        strategy: 'V17', setup: 'Fib ' + (entryType === 'LIMIT' ? (fibE * 100).toFixed(1) + '%' : 'market') + ' pullback', kind: counter ? 'SMC' : 'TREND', dir, tf: '5m', entryType,
        entry, sl, slLive: sl, tp1: tps[0], tp2: tps[1], tp3: tps[2], risk, r1: rs[0], r2: rs[1], r3: rs[2], tgtR: rs.slice(0, 3),
        score, grade, reasons, feat: f, unproven: false,
        bias: { H4: trendOf(S[G.H4]).dir, H2: trendOf(S[G.H2]).dir, H1: trendOf(S[G.H1]).dir, M15: trendOf(S[G.M15]).dir },
        fib: { A: L.A, B: L.B, imp }, or: { hi: Math.max(L.A, L.B), lo: Math.min(L.A, L.B), start: L.aT, end: T, orEnd: T },
        maxHoldMin: C.maxHoldMin, pendingExpiryMin: C.pendingExpiryMin,
        status: entryType === 'LIMIT' ? 'PENDING' : 'ACTIVE', createdAt: T, filledAt: entryType === 'LIMIT' ? null : T, tp1At: null, closedAt: null, lastT: T,
        result: null, mfeR: 0, maeR: 0, price: bar.c, exit: null,
      };
      if (C.tpR) { // fixed R targets (v1.17.2): TP1/TP2/TP3 at C.tpR (e.g. 0.5 / 1.2 / 2.5R), one position each
        const t = C.tpR.map((r) => entry + sg * r * risk);
        sig.fibTps = tps; sig.tp1 = t[0]; sig.tp2 = t[1]; sig.tp3 = t[2]; sig.r1 = C.tpR[0]; sig.r2 = C.tpR[1]; sig.r3 = C.tpR[2]; sig.tgtR = C.tpR.slice();
      } else if (C.tp1R) { // runner plan: a close TP1 (the win), then the 3-position runner management in cfg.after; Fib TPs stay as guides
        sig.tp1 = entry + sg * C.tp1R * risk; sig.r1 = C.tp1R; sig.tgtR = C.runFib ? [C.tp1R, rs[1], rs[2]] : null; sig.fibTps = tps;
      }
      sig.runTgtR = sig.r3;
      sig.text = this._v17Narrative(sig);
      this.signals.push(sig);
      this.hooks.onSignal && this.hooks.onSignal(sig);
      return sig;
    }
    // ---------- v1.17 zone mode: fresh 1H/4H order-block bounces (the one edge in the 28 Nov study) ----------
    // A fresh order block (last opposite candle before an impulse that broke structure, never revisited) is armed when price
    // comes within zArm x 1H ATR of it: a LIMIT at the zone edge, SL zSl x 1H ATR beyond the far side, TPs at zTp x 1H ATR from the edge.
    _v17zones(st, bar, C) {
      const S = st.series, T = bar.t + G.M5, a1 = S[G.H1].atrv; if (!(a1 > 0)) return;
      const z = st.v17z || (st.v17z = { key: null, list: [], used: new Set() });
      const k = S[G.H1].n ? last(S[G.H1].bars).t : 0;
      if (z.key !== k) {
        z.key = k; z.list = [];
        const SC = Object.assign({}, DEFAULTS.sci || {}, C.zones || {});
        for (const g of C.zTfs) for (const dir of ['BUY', 'SELL']) for (const o of this._orderBlocks(st, g, dir, SC)) if (o.fresh) z.list.push(Object.assign({ dir }, o));
      }
      if (T < this.cfg.signalsEnabledFrom) return;
      for (const o of z.list) {
        const id = o.dir + o.g + ':' + o.t; if (z.used.has(id)) continue;
        const sg = o.dir === 'BUY' ? 1 : -1, edge = sg > 0 ? o.top : o.bot, far = sg > 0 ? o.bot : o.top;
        const dist = sg * (bar.c - edge); if (dist < 0) { z.used.add(id); continue; } // already inside: missed the first touch
        if (dist > C.zArm * a1) continue;
        z.used.add(id);
        const zh = (o.top - o.bot) / a1; if (zh > C.zMaxH) continue;
        const entry = edge, sl = far - sg * C.zSl * a1, risk = sg * (entry - sl); if (!(risk > 0)) continue;
        const tps = C.zTp.map((x) => edge + sg * x * a1), rs = tps.map((p) => sg * (p - entry) / risk);
        const f = { zone: 1, zTf: TF_NAME[o.g], zh: Math.round(zh * 100) / 100, run: o.run, travel: Math.round(o.travel * 100) / 100, ageH: Math.round((T - o.t) / 3600) };
        const w = { 3600: 1, 7200: 1.5, 14400: 2 }; let htf = 0;
        for (const g of [G.H1, G.H2, G.H4]) { const ln = this._lines(S[g]), oc = this._oclock(st, g, T); f['ln' + TF_NAME[g]] = ln * sg; f['oc' + TF_NAME[g]] = oc * sg; htf += w[g] * (ln + oc) / 2 * sg; }
        f.htf = Math.round(htf * 100) / 100; f.ln5 = this._lines(S[G.M5]) * sg; f.ln15 = this._lines(S[G.M15]) * sg;
        const s5 = S[G.M5]; f.app = Math.round(-sg * (bar.c - s5.bars[s5.n - 7].c) / a1 * 100) / 100; // speed of the approach (1H ATRs in 30 min)
        f.rr = Math.round(rs[rs.length - 1] * 100) / 100; f.hr = new Date(T * 1000).getUTCHours();
        if (!C.collect) {
          if (C.zNeedHtf != null && f.htf < C.zNeedHtf) continue;
          if (C.zMaxApp != null && f.app > C.zMaxApp) continue;
          if (C.aplus.symbols && !C.aplus.symbols.includes(st.symbol)) continue;
          if (this.openSignals(st.symbol).some((x) => x.strategy !== 'LADDER')) continue;
        }
        const dir = o.dir;
        const sig = {
          id: uid(), symbol: st.symbol, name: st.name, market: st.market, source: st.source, dec: st.dec,
          strategy: 'V17', setup: TF_NAME[o.g] + ' order-block bounce', kind: 'ZONE', dir, tf: '5m', entryType: 'LIMIT',
          entry, sl, slLive: sl, tp1: tps[0], tp2: tps[1], tp3: tps[2], risk, r1: rs[0], r2: rs[1], r3: rs[2], tgtR: rs.slice(0, 3),
          score: Math.min(100, Math.round(70 + 5 * f.htf)), grade: 'A+', feat: f, unproven: false,
          reasons: [{ ok: true, pts: 0, label: 'Fresh ' + TF_NAME[o.g] + ' ' + (sg > 0 ? 'demand' : 'supply') + ' order block', detail: fmt(o.bot, st.dec) + '–' + fmt(o.top, st.dec) },
            { ok: f.htf > 0, pts: 0, label: 'Higher-timeframe bias ' + f.htf.toFixed(1) + ' / 4.5', detail: '' }],
          bias: { H4: trendOf(S[G.H4]).dir, H2: trendOf(S[G.H2]).dir, H1: trendOf(S[G.H1]).dir, M15: trendOf(S[G.M15]).dir },
          zone: { tf: TF_NAME[o.g], top: o.top, bot: o.bot }, or: { hi: o.top, lo: o.bot, start: o.t, end: T, orEnd: T },
          maxHoldMin: C.zHoldMin, pendingExpiryMin: C.zExpiryMin,
          status: 'PENDING', createdAt: T, filledAt: null, tp1At: null, closedAt: null, lastT: T, result: null, mfeR: 0, maeR: 0, price: bar.c, exit: null,
        };
        sig.runTgtR = sig.r3;
        sig.text = `${dir} ${st.name}: A+ ${TF_NAME[o.g]} order-block bounce. Price is coming back to a fresh ${sg > 0 ? 'demand' : 'supply'} zone (${fmt(o.bot, st.dec)}–${fmt(o.top, st.dec)}), the last ${sg > 0 ? 'bearish' : 'bullish'} candle before an impulse that broke structure, never revisited since. Limit at the zone edge ${fmt(entry, st.dec)}; SL ${fmt(sl, st.dec)} just beyond the zone (a full break and sweep cancels the idea). TP1 ${fmt(tps[0], st.dec)} (${rs[0].toFixed(2)}R), TP2 ${fmt(tps[1], st.dec)} (${rs[1].toFixed(2)}R), TP3 ${fmt(tps[2], st.dec)} (${rs[2].toFixed(2)}R). 3 equal positions, one per TP; at TP1 the stops of 2–3 move to entry, at TP2 the last one moves to TP1. Educational, not financial advice.`;
        this.signals.push(sig); this.hooks.onSignal && this.hooks.onSignal(sig);
      }
    }
    _v17Narrative(sig) {
      const d = sig.dec, buy = sig.dir === 'BUY', F = sig.fib, f = sig.feat;
      const L = [];
      L.push(`${sig.dir} ${sig.name}: A+ Fibonacci pullback on the 5m.`);
      L.push(`The orange and black lines (EMA 9 and 21) crossed ${buy ? 'up' : 'down'} on the 5m. The move started at ${fmt(F.A, d)} and ran to ${fmt(F.B, d)}.`);
      L.push(`Higher timeframes: bias score ${f.htf.toFixed(1)} of 4.5 from the 1H, 2H and 4H lines and o'clock candles${sig.kind === 'SMC' ? '. This one goes against part of that bias because the move started from an order block and broke structure (SMC reversal)' : ''}.`);
      L.push(sig.entryType === 'LIMIT' ? `Entry: limit at the ${sig.setup.split(' ')[1]} retrace, ${fmt(sig.entry, d)} (cancelled after ${sig.pendingExpiryMin} min or if price reaches TP1 first).` : `Entry: now, at market ${fmt(sig.entry, d)}: the pullback has reached the 23.6% retrace.`);
      L.push(sig.fibTps ? `SL ${fmt(sig.sl, d)}, just ${buy ? 'below' : 'above'} the start of the move. TP1 ${fmt(sig.tp1, d)} (${sig.r1.toFixed(2)}R) is the quick win. TP2 ${fmt(sig.tp2, d)} (100% extension, ${sig.r2.toFixed(2)}R) and TP3 ${fmt(sig.tp3, d)} (161.8%, ${sig.r3.toFixed(2)}R) are the runner guides; reward to TP3 is at least 1:2.5.` : `SL ${fmt(sig.sl, d)}, just ${buy ? 'below' : 'above'} the start of the move. TP1 ${fmt(sig.tp1, d)} (61.8% extension, ${sig.r1.toFixed(2)}R), TP2 ${fmt(sig.tp2, d)} (100%, ${sig.r2.toFixed(2)}R), TP3 ${fmt(sig.tp3, d)} (161.8%, ${sig.r3.toFixed(2)}R).`);
      L.push(sig.fibTps ? 'Management: 3 equal positions, same SL. Nothing moves before TP1. At TP1, move the SL of positions 1 and 2 to TP1 and position 3 halfway to TP1. Then let all three run: once price is 0.6R in profit, trail every stop 0.3R behind the best price (TP2/TP3 are where it often goes).' : 'Management: 3 equal positions, one for each TP. Nothing moves before TP1. At TP1, positions 2 and 3 move their stop to entry; at TP2, position 3 moves its stop to TP1.');
      L.push('Educational, not financial advice.');
      return L.join(' ');
    }

    _sciNarrative(sig, P) {
      const d = sig.dec, z = sig.zone, buy = sig.dir === 'BUY';
      const L = [];
      L.push(`${sig.dir} ${sig.name} — ${sig.setup}, grade ${sig.grade} (${sig.score}/100).`);
      L.push(`Direction: the monthly/weekly candle momentum reads ${P.mom.dir.toLowerCase()} and the ${P.strTf} structure (on closes) reads ${P.str.toLowerCase()}, so this pair is ${buy ? 'buys' : 'sells'} only.`);
      L.push(`Location: price came into a fresh ${z.tf} ${buy ? 'demand' : 'supply'} order block (${fmt(z.bot, d)}–${fmt(z.top, d)}), the last ${buy ? 'bearish' : 'bullish'} candle before an impulsive move that broke structure, in ${buy ? 'discount' : 'premium'}.`);
      L.push(`Wait: no entry on arrival${z.fast ? ' (it arrived fast, so it waited longer for the push to run out)' : ''}${z.sweeps ? `; ${z.sweeps} spike${z.sweeps > 1 ? 's' : ''} through the zone closed back inside (liquidity taken)` : ''}.`);
      L.push(z.trigger === 'Order flow'
        ? `Trigger: a 15m candle closed ${buy ? 'above' : 'below'} the counter-move's last swing (${fmt(z.level, d)}). ${sig.entryType === 'LIMIT' ? `Entry is a limit at the 15m order block that caused the break, ${fmt(sig.entry, d)} (cancelled if not filled within ${Math.round(sig.pendingExpiryMin / 60)}h).` : `Entry at market ${fmt(sig.entry, d)}.`}`
        : `Trigger: a 15m candle closed through the counter-trend line (${fmt(z.level, d)}). Entry at market ${fmt(sig.entry, d)}; the stop uses the opposite channel line at this candle.`);
      L.push(`SL ${fmt(sig.sl, d)}. TP1 ${fmt(sig.tp1, d)} (${sig.r1.toFixed(2)}R) is the next obstacle in the way; TP2 ${fmt(sig.tp2, d)} (${sig.r2.toFixed(2)}R) the one after.`);
      if (sig.unproven) L.push('Royalty: this market has no proven edge in backtests yet. Watch it, or trade the smallest size only.');
      if (this.cfg.three && this.cfg.after) L.push(`Management: same plan as Royal Trades — 3 equal positions; at TP1, positions 1–2 lock TP1 and position 3 locks halfway, then all stops trail ${this.cfg.after.trail ? this.cfg.after.trail.dist : 0.3}R behind once price is ${this.cfg.after.trail ? this.cfg.after.trail.from : 0.6}R up.`);
      return L.join(' ');
    }

    // ---------- reading ----------
    snapshot(symbol) {
      const st = this.sym[symbol]; if (!st) return null;
      const S = st.series, b = st.block;
      const tr = { H4: trendOf(S[G.H4]).dir, H2: trendOf(S[G.H2]).dir, H1: trendOf(S[G.H1]).dir, M15: trendOf(S[G.M15]).dir, M5: trendOf(S[G.M5]).dir };
      const er = efficiency(S[G.M15], 16);
      let orState = 'forming';
      if (b && b.done) orState = st.price > b.hi ? 'above' : st.price < b.lo ? 'below' : 'inside';
      const open = this.openSignals(symbol).find((x) => x.strategy !== 'LADDER') || null;
      const ladderOpen = this.openSignals(symbol).find((x) => x.strategy === 'LADDER') || null;
      let look = 'Waiting';
      if (open) look = 'In trade';
      else if (tr.H1 === 'FLAT' && this.cfg.trendMode === 'strict') look = 'No 1H trend';
      else if (er < this.cfg.chopMin) look = 'Ranging — standing aside';
      else if (tr.H1 === 'UP' && tr.M15 !== 'DOWN') look = b && b.brokeUp ? 'Bull break done — watching retest' : 'Watching for BUY break';
      else if (tr.H1 === 'DOWN' && tr.M15 !== 'UP') look = b && b.brokeDn ? 'Bear break done — watching retest' : 'Watching for SELL break';
      else look = 'Timeframes disagree';
      if (this.cfg.orb === false && (this.cfg.sci || {}).on !== false && !open) {
        const P = st.sci && st.sci.plan;
        look = !P ? 'Building plan' : !P.zones ? P.why : 'Waiting at ' + P.zones.length + ' ' + (P.dir === 'BUY' ? 'demand' : 'supply') + ' zone' + (P.zones.length === 1 ? '' : 's') + ' (' + (P.dir === 'BUY' ? 'buys' : 'sells') + ' only)';
      }
      return { symbol, name: st.name, market: st.market, dec: st.dec, price: st.price, t: st.lastT, trend: tr, er,
        or: b ? { hi: b.hi, lo: b.lo, done: b.done, start: b.start, end: b.end, state: orState } : null,
        open: open ? open.id : null, ladder: ladderOpen ? ladderOpen.id : null, look, ready: st.ready };
    }

    narrative(sig, x) {
      const d = sig.dec, side = sig.dir === 'BUY' ? 'above' : 'below', edge = sig.dir === 'BUY' ? sig.or.hi : sig.or.lo;
      const lines = [];
      lines.push(`${sig.dir} ${sig.name} — ${sig.setup}${sig.kind === 'SCALP' ? ' (counter-1H scalp)' : ''}, grade ${sig.grade} (${sig.score}/100).`);
      if (sig.kind === 'TREND') lines.push(`The 1H trend is ${sig.bias.H1.toLowerCase()}, and the 4H reads ${sig.bias.H4.toLowerCase()} while the 2H reads ${sig.bias.H2.toLowerCase()}. The 15m is ${sig.bias.M15 === 'FLAT' ? 'neutral but on the right side of its EMA21' : 'aligned'}.`);
      else lines.push(`The 1H trend is weak (${sig.bias.H1.toLowerCase()}), so this is taken as a short scalp. The 15m and 1m momentum are carrying it, and targets are kept tight.`);
      lines.push(`Price closed ${side} the opening range ${sig.dir === 'BUY' ? 'high' : 'low'} at ${fmt(edge, d)} (range ${fmt(sig.or.lo, d)}–${fmt(sig.or.hi, d)}).`);
      lines.push(sig.entryType === 'LIMIT'
        ? `The candle ran too far from the edge, so the entry is a limit back at ${fmt(sig.entry, d)}. If it isn't filled within ${this.cfg.pendingExpiryMin} min, the setup is cancelled.`
        : `The entry is at market, ${fmt(sig.entry, d)}.`);
      lines.push(`The SL at ${fmt(sig.sl, d)} sits beyond the range midpoint and the recent 2m swing. Risk is ${(sig.risk / x.atr15).toFixed(2)}× the 15m ATR.`);
      lines.push(`TP1 ${fmt(sig.tp1, d)} (${sig.r1.toFixed(2)}R) and TP2 ${fmt(sig.tp2, d)} (${sig.r2.toFixed(2)}R). ${x.nearest != null ? `The next 1H structure is ${x.roomR.toFixed(1)}R away at ${fmt(x.nearest, d)}.` : 'There is no 1H structure in the way.'}`);
      if (sig.unproven) lines.push('Royalty: this market runs the Royalty strategy, which has no proven edge in backtests yet. Watch it, or trade the smallest size only.');
      if ((this.cfg.after) && (this.cfg.three)) lines.push(`Management: open 3 equal positions with the same SL. Nothing moves before TP1. At TP1, move the SL of positions 1 and 2 to TP1 (${fmt(sig.tp1, sig.dec)}) and the SL of position 3 halfway, to ${fmt(sig.entry + 0.5 * (sig.tp1 - sig.entry), sig.dec)}. There is no fixed TP2: once price is ${this.cfg.after.trail ? this.cfg.after.trail.from : 0.6}R in profit, trail all stops ${this.cfg.after.trail ? this.cfg.after.trail.dist : 0.3}R behind the best price (TP2 ${fmt(sig.tp2, sig.dec)} is a guide).`); else if (this.cfg.three) lines.push(`Management: open 3 equal positions with the same SL, all aiming for TP2. Nothing moves before TP1. At TP1, move the SL of positions 1 and 2 to TP1 (${fmt(sig.tp1, sig.dec)}) and the SL of position 3 halfway, to ${fmt(sig.entry + 0.5 * (sig.tp1 - sig.entry), sig.dec)}, in case price retraces.`);
      else lines.push(`Management: close ${Math.round(this.cfg.partialAtTp1 * 100)}% at TP1 and move the SL to entry, then let the rest run to TP2.`);
      return lines.join(' ');
    }
  }

  // ---------- stats ----------
  function stats(list) {
    const closed = list.filter((s) => s.result != null && !['EXPIRED', 'CANCELLED'].includes(s.status));
    const wins = closed.filter((s) => (s.strategy === 'LADDER' ? s.result > 0 : s.tp1At || s.status === 'TP2_HIT' || s.status === 'BE_HIT' || (s.status === 'TIME_EXIT' && s.result > 0)));
    const sumR = closed.reduce((a, s) => a + s.result, 0);
    const gross = closed.filter((s) => s.result > 0).reduce((a, s) => a + s.result, 0);
    const loss = -closed.filter((s) => s.result < 0).reduce((a, s) => a + s.result, 0);
    let eq = 0, peak = 0, dd = 0; const curve = [];
    for (const s of [...closed].sort((a, b) => a.closedAt - b.closedAt)) { eq += s.result; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); curve.push({ t: s.closedAt, v: Math.round(eq * 100) / 100 }); }
    const count = (st) => closed.filter((s) => s.status === st).length;
    const group = (key) => {
      const o = {};
      for (const s of closed) { const k = key(s); o[k] = o[k] || { n: 0, w: 0, R: 0 }; o[k].n++; o[k].R += s.result; if (s.tp1At || s.result > 0) o[k].w++; }
      for (const k in o) o[k].R = Math.round(o[k].R * 100) / 100;
      return o;
    };
    return {
      total: list.length, closed: closed.length, open: list.filter((s) => ['PENDING', 'ACTIVE', 'TP1_HIT'].includes(s.status)).length,
      expired: list.filter((s) => s.status === 'EXPIRED' || s.status === 'CANCELLED').length,
      wins: wins.length, winRate: closed.length ? wins.length / closed.length : 0,
      sl: count('SL_HIT'), tp2: count('TP2_HIT') + count('TP5_HIT'), be: count('BE_HIT'), timeExit: count('TIME_EXIT'),
      totalR: Math.round(sumR * 100) / 100, avgR: closed.length ? sumR / closed.length : 0,
      profitFactor: loss ? gross / loss : gross ? Infinity : 0, maxDD: Math.round(dd * 100) / 100, curve,
      ddNow: Math.round((peak - eq) * 100) / 100, sizeNow: peak - eq >= 3 ? 0.25 : peak - eq >= 2 ? 0.5 : 1, // drawdown rule (25 Nov lab: max DD 8.9R -> 4.5R): half size from 2R below the peak, quarter from 3R
      byGrade: group((s) => s.grade), bySymbol: group((s) => s.name), byKind: group((s) => s.kind), bySetup: group((s) => s.setup), byStrategy: group((s) => (s.strategy === 'LADDER' ? 'Royal Ladder' : s.strategy === 'V17' ? 'Royal Trades v1.17' : s.strategy === 'SCI' ? 'TradesbySci v2' : 'ORB+')),
    };
  }

  // ---------- Deriv public feed (browser + Node 22) ----------
  class DerivFeed {
    constructor(opts = {}) {
      this.url = opts.url || 'wss://api.derivws.com/trading/v1/options/ws/public';
      this.onStatus = opts.onStatus || (() => {});
      this.WS = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
      this.req = 1; this.pending = {}; this.subs = {}; this.ws = null; this.alive = false; this.queue = [];
    }
    connect() {
      return new Promise((resolve, reject) => {
        if (!this.WS) return reject(new Error('No WebSocket available'));
        this.onStatus('connecting');
        const ws = new this.WS(this.url); this.ws = ws;
        let opened = false;
        ws.onopen = () => {
          opened = true; this.alive = true; this.onStatus('live');
          this.ping = setInterval(() => this._send({ ping: 1 }), 25000);
          const q = this.queue; this.queue = []; q.forEach((m) => this._send(m));
          // re-subscribe after reconnect
          for (const key in this.subs) { const s = this.subs[key]; this._subscribe(s).catch(() => {}); }
          resolve();
        };
        ws.onmessage = (e) => this._onMessage(e.data);
        ws.onerror = () => { if (!opened) reject(new Error('WebSocket error')); };
        ws.onclose = () => {
          this.alive = false; clearInterval(this.ping); this.onStatus('reconnecting');
          for (const id in this.pending) { this.pending[id].reject(new Error('closed')); delete this.pending[id]; }
          setTimeout(() => this.connect().catch(() => {}), 3000);
        };
      });
    }
    _send(m) { if (this.ws && this.alive && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); else this.queue.push(m); }
    _onMessage(raw) {
      let d; try { d = JSON.parse(raw); } catch (e) { return; }
      if (d.msg_type === 'ohlc' && d.ohlc) {
        const key = d.ohlc.symbol + ':' + d.ohlc.granularity; const s = this.subs[key];
        if (s) s.cb(d.ohlc);
        return;
      }
      const id = d.req_id; if (id && this.pending[id]) {
        const p = this.pending[id]; delete this.pending[id];
        if (d.error) p.reject(Object.assign(new Error(d.error.message || d.error.code), { code: d.error.code })); else p.resolve(d);
      }
    }
    call(m, timeout = 20000) {
      return new Promise((resolve, reject) => {
        const id = this.req++; m.req_id = id; this.pending[id] = { resolve, reject };
        setTimeout(() => { if (this.pending[id]) { delete this.pending[id]; reject(new Error('timeout')); } }, timeout);
        this._send(m);
      });
    }
    activeSymbols() { return this.call({ active_symbols: 'brief' }).then((d) => d.active_symbols); }
    candles(symbol, g, count = 2000, end = 'latest') {
      return this.call({ ticks_history: symbol, style: 'candles', granularity: g, count, end, adjust_start_time: 1 }).then((d) => ({ candles: d.candles || [], pip: d.pip_size }));
    }
    async candlesBack(symbol, g, total) {
      let out = [], end = 'latest', pip;
      while (out.length < total) {
        const r = await this.candles(symbol, g, Math.min(2000, total - out.length), end);
        pip = r.pip; if (!r.candles.length) break;
        out = r.candles.concat(out);
        const first = r.candles[0].epoch; end = String(first - 1);
        if (r.candles.length < 2) break;
      }
      // de-dup
      const seen = new Set(); out = out.filter((c) => (seen.has(c.epoch) ? false : seen.add(c.epoch)));
      return { candles: out, pip };
    }
    subscribeCandles(symbol, g, cb, count = 2000) {
      const s = { symbol, g, cb, count, first: null };
      this.subs[symbol + ':' + g] = s;
      return this._subscribe(s);
    }
    _subscribe(s) {
      return this.call({ ticks_history: s.symbol, style: 'candles', granularity: s.g, count: s.count, end: 'latest', subscribe: 1, adjust_start_time: 1 })
        .then((d) => { s.first = d; return d; });
    }
  }

  function aggCandles(c, g) {
    const out = []; let cur = null;
    for (const x of c) {
      const t = Math.floor(x.epoch / g) * g;
      if (!cur || cur.epoch !== t) { if (cur) out.push(cur); cur = { epoch: t, open: x.open, high: x.high, low: x.low, close: x.close }; }
      else { cur.high = Math.max(cur.high, x.high); cur.low = Math.min(cur.low, x.low); cur.close = x.close; }
    }
    if (cur) out.push(cur); return out;
  }

  // ---------- MT5 bridge feed (Weltrade or any MT5 broker) ----------
  // Your own MT5 terminal runs the TradesWithMoxieBridge EA, which POSTs closed + forming bars to the server.
  // This feed serves those bars to the engine exactly like the Deriv feed does.
  class BridgeFeed {
    constructor() { this.data = {}; this.subs = {}; this.waiters = []; }
    // payload: { symbol, digits, m1:[[t,o,h,l,c],...], m15:[...], h1:[...] } (any subset)
    ingest(p) {
      const sym = p.symbol; if (!sym) return 0;
      const d = this.data[sym] || (this.data[sym] = { 60: new Map(), 900: new Map(), 3600: new Map(), digits: p.digits });
      if (p.digits != null) d.digits = p.digits;
      let n = 0;
      for (const [k, g] of [['m1', 60], ['m15', 900], ['h1', 3600]]) {
        for (const r of p[k] || []) { if (!Array.isArray(r) || r.length < 5) continue; d[g].set(+r[0], { epoch: +r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4] }); n++; }
        if (d[g].size > 6000) { const keys = [...d[g].keys()].sort((a, b) => a - b); for (const k2 of keys.slice(0, d[g].size - 5000)) d[g].delete(k2); }
      }
      d.updated = Date.now();
      const s = this.subs[sym];
      if (s && p.m1 && p.m1.length) {
        const last = [...p.m1].sort((a, b) => a[0] - b[0]).slice(-2);
        for (const r of last) s.cb({ symbol: sym, granularity: 60, open_time: +r[0], epoch: +r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4] });
      }
      this.waiters = this.waiters.filter((w) => !w());
      return n;
    }
    _series(sym, g) { const d = this.data[sym]; return d ? [...d[g].values()].sort((a, b) => a.epoch - b.epoch) : []; }
    _ready(sym) { const d = this.data[sym]; return d && d[60].size >= 300 && d[900].size >= 100 && d[3600].size >= 100; }
    _wait(sym, ms = 600000) {
      if (this._ready(sym)) return Promise.resolve();
      return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('no MT5 bridge data yet for ' + sym)), ms); this.waiters.push(() => { if (this._ready(sym)) { clearTimeout(t); res(); return true; } return false; }); });
    }
    async connect() {}
    async candles(sym, g, count = 2000, end = 'latest') {
      await this._wait(sym);
      const base = g === 120 || g === 300 ? 60 : g === 7200 || g === 14400 ? 3600 : g;
      let c = this._series(sym, base);
      if (end !== 'latest') c = c.filter((x) => x.epoch <= +end);
      if (base !== g) c = aggCandles(c, g);
      return { candles: c.slice(-count), pip: (this.data[sym] || {}).digits };
    }
    async candlesBack(sym, g, total) { return this.candles(sym, g, total); }
    async subscribeCandles(sym, g, cb, count = 2000) {
      await this._wait(sym); this.subs[sym] = { cb };
      return { candles: this._series(sym, 60).slice(-count), pip_size: (this.data[sym] || {}).digits, subscription: { id: 'mt5:' + sym } };
    }
    status() { const o = {}; for (const k in this.data) o[k] = { m1: this.data[k][60].size, m15: this.data[k][900].size, h1: this.data[k][3600].size, updated: this.data[k].updated }; return o; }
  }

  // ---------- Live runner: wires feed(s) -> engine for a list of symbols ----------
  // `feed` can be a single feed or a map { deriv: DerivFeed, weltrade: WeltradeFeed } keyed by symbol meta.source
  async function startLive(engine, feedOrMap, symbols, opts = {}) {
    const pick = (meta) => (feedOrMap.candles ? feedOrMap : feedOrMap[meta.source || 'deriv']);
    const log = opts.log || (() => {});
    const htf = [G.M2, G.M5, G.M15, G.H1, G.H2, G.H4, G.D1];
    const counts = { 120: 1500, 300: 1500, 900: 1500, 3600: 2000, 7200: 1200, 14400: 1000, 86400: 400 };
    const runOne = async (meta) => {
      const sym = meta.symbol; engine.addSymbol(sym, meta);
      const feed = pick(meta); if (!feed) { log('no feed for ' + sym); return; }
      try {
        for (const g of htf) {
          const r = await feed.candles(sym, g, counts[g]);
          engine.seed(sym, g, r.candles, { decimals: r.pip });
        }
        let seeded = false;
        const first = await feed.subscribeCandles(sym, G.M1, (o) => {
          if (!seeded) return; engine.onBar(sym, o); opts.onTick && opts.onTick(sym);
        }, 2000);
        engine.seed(sym, G.M1, first.candles || [], { decimals: first.pip_size });
        engine.finishSeed(sym); seeded = true;
        log('ready ' + sym);
        opts.onReady && opts.onReady(sym);
      } catch (e) {
        log('failed ' + sym + ': ' + e.message + ' (retrying in 60s)'); opts.onError && opts.onError(sym, e);
        setTimeout(() => runOne(meta), 60000); // feeds hiccup (rate limits, closed markets): keep trying
      }
    };
    // limited concurrency so we don't hammer the API
    const list = symbols.slice(); const workers = [];
    for (let i = 0; i < (opts.concurrency || 3); i++) workers.push((async () => { while (list.length) await runOne(list.shift()); })());
    await Promise.all(workers);
  }

  // ---------- Backtest: replays real 1m history through the identical engine ----------
  async function backtest(feed, meta, days, cfg = {}, progress = () => {}) {
    const sym = meta.symbol;
    progress(sym, 'downloading 1m history');
    const m1 = await feed.candlesBack(sym, 60, Math.min(days * 1440 + 360, 50000)); // v2: longer windows (selective strategy)
    if (!m1.candles.length) throw new Error('no data for ' + sym);
    const bars = m1.candles.map(toBar);
    const startFeed = Math.ceil(bars[0].t / G.H4) * G.H4;
    const eng = new Engine(Object.assign({}, cfg, { signalsEnabledFrom: startFeed + 3 * 3600 }));
    eng.mode = 'backtest';
    eng.addSymbol(sym, Object.assign({}, meta, { decimals: m1.pip }));
    const st = eng.sym[sym];
    for (const g of [G.M5, G.M15, G.H1, G.H2, G.H4, G.D1]) {
      progress(sym, 'downloading ' + TF_NAME[g]);
      const end = String(startFeed - 1);
      const r = await feed.candles(sym, g, 1500, end);
      const closed = r.candles.filter((c) => c.epoch + g <= startFeed);
      st.series[g].seed(closed, false);
    }
    st.ready = true;
    progress(sym, 'replaying ' + bars.length + ' bars');
    for (const b of bars) { if (b.t < startFeed) continue; eng.onBar(sym, b); }
    // close anything still open at the end at last price (time exit) for honest accounting
    const lastBar = last(bars);
    for (const s of eng.openSignals(sym)) (s.strategy === 'LADDER' ? eng._closeLadder.bind(eng) : eng._close.bind(eng))(s, st, s.status === 'PENDING' ? 'EXPIRED' : 'TIME_EXIT', lastBar.c, lastBar.t + 60);
    return { signals: eng.signals, from: startFeed, to: lastBar.t, bars: bars.length };
  }

  const D = (symbol, name, market = 'synthetic') => ({ symbol, name, market, source: 'deriv' });
  // Weltrade SyntX pairs arrive through your MT5 terminal (source 'mt5'), the same bridge model Aurum uses.
  const W = (symbol) => ({ symbol, name: symbol.replace(/-/g, ' '), market: 'synthetic', source: 'mt5', broker: 'Weltrade' });
  const DEFAULT_SYMBOLS = [
    // Deriv synthetics
    D('stpRNG', 'Step Index 100'), D('R_25', 'Volatility 25'), D('R_50', 'Volatility 50'), D('R_75', 'Volatility 75'), D('R_100', 'Volatility 100'),
    D('1HZ25V', 'Volatility 25 (1s)'), D('1HZ75V', 'Volatility 75 (1s)'), D('BOOM1000', 'Boom 1000'), D('CRASH1000', 'Crash 1000'),
    D('BOOM300N', 'Boom 300'), D('BOOM500', 'Boom 500'), D('BOOM600', 'Boom 600'), D('BOOM900', 'Boom 900'),
    D('CRASH300N', 'Crash 300'), D('CRASH500', 'Crash 500'), D('CRASH600', 'Crash 600'), D('CRASH900', 'Crash 900'),
    // Deriv gold & metals
    D('frxXAUUSD', 'Gold (XAU/USD)', 'forex'), D('frxXAGUSD', 'Silver (XAG/USD)', 'forex'),
    // Deriv forex
    D('frxEURUSD', 'EUR/USD', 'forex'), D('frxGBPUSD', 'GBP/USD', 'forex'), D('frxUSDJPY', 'USD/JPY', 'forex'), D('frxAUDUSD', 'AUD/USD', 'forex'),
    D('frxUSDCAD', 'USD/CAD', 'forex'), D('frxUSDCHF', 'USD/CHF', 'forex'), D('frxNZDUSD', 'NZD/USD', 'forex'),
    D('frxGBPJPY', 'GBP/JPY', 'forex'), D('frxEURJPY', 'EUR/JPY', 'forex'), D('frxEURGBP', 'EUR/GBP', 'forex'),
    // Deriv crypto
    D('cryBTCUSD', 'BTC/USD', 'crypto'), D('cryETHUSD', 'ETH/USD', 'crypto'),
  ];
  // Weltrade SyntX pairs (MT5 bridge). Off by default for now; add them back in Settings.
  const WELTRADE_SYMBOLS = [
    W('FlipX-1'), W('FlipX-2'), W('FlipX-3'), W('FlipX-4'), W('FlipX-5'), W('FiboX'), W('QuadX'), W('PlusX-1'),
    W('FX-Vol-20'), W('FX-Vol-40'), W('FX-Vol-60'), W('FX-Vol-99'), W('SFX-Vol-20'), W('SFX-Vol-40'),
    W('GainX-400'), W('GainX-600'), W('PainX-400'), W('PainX-600'),
  ];

  return { Engine, Series, DerivFeed, BridgeFeed, aggCandles, startLive, backtest, stats, trendOf, efficiency, pivots, fmt, toBar, decimalsOf, G, TF_NAME, DEFAULTS, DEFAULT_SYMBOLS, WELTRADE_SYMBOLS, version: '1.17.1', product: 'Royal Trades v1.17' };
});

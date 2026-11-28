// Royal Trades v1.17 engine tests (offline, synthetic data): levels are ordered, signals are well-formed, live path runs.
const M = require('../v117/moxie-engine.js');
const ORB = require('../engine/moxie-engine.js');
const { agg, MockFeed } = require('./mockfeed.js');
// Swingier synthetic market than mockfeed's gen (which trends one way for weeks): waves of 6-48h with pullbacks.
function gen(seed = 7, minutes = 60 * 24 * 75, start = 1795000000 - (1795000000 % 86400) - minutes * 60) {
  let a = seed >>> 0; const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bars = []; let p = 1000, drift = 0, left = 0;
  for (let i = 0; i < minutes; i++) {
    if (left-- <= 0) { drift = (rnd() - 0.5) * 0.12; left = 360 + Math.floor(rnd() * 2500); }
    const t = start + i * 60, o = p; let h = o, l = o;
    for (let k = 0; k < 6; k++) { p += drift / 6 + (rnd() - 0.5) * 0.5; h = Math.max(h, p); l = Math.min(l, p); }
    bars.push({ epoch: t, open: o, high: h, low: l, close: p });
  }
  return bars;
}
const assert = require('assert');

(async () => {
  let total = 0, filled = 0;
  for (const seed of [1, 2, 4, 9]) {
    const r = await M.backtest(new MockFeed(gen(seed)), { symbol: 'TEST', name: 'Test ' + seed }, 20, {});
    const s = M.stats(r.signals);
    console.log(`seed ${seed} v1.17: signals=${s.total} closed=${s.closed} TP1=${(s.winRate * 100).toFixed(0)}% R=${s.totalR} PF=${s.profitFactor.toFixed(2)}`);
    for (const sig of r.signals) {
      total++;
      assert.strictEqual(sig.strategy, 'V17'); assert.strictEqual(sig.grade, 'A+');
      const sg = sig.dir === 'BUY' ? 1 : -1;
      assert(sg * (sig.entry - sig.sl) > 0 && sg * (sig.tp1 - sig.entry) > 0 && sg * (sig.tp2 - sig.tp1) > 0 && sg * (sig.tp3 - sig.tp2) > 0, 'levels ordered');
      assert(sig.r3 >= 2.49, 'reward to TP3 (161.8% Fib) at least 1:2.5');
      assert(Math.abs(sig.r1 - 0.25) < 1e-9, 'TP1 = 0.25R');
      assert(sig.feat.ln1H > 0 && sig.feat.ln2H > 0 && sig.feat.ln4H > 0, 'golden rule: 1H/2H/4H lines with the trade');
      assert(sg * (sig.fib.B - sig.fib.A) > 0, 'impulse in trade direction');
      assert(!['PENDING', 'ACTIVE', 'TP1_HIT'].includes(sig.status), 'all closed at end');
      if (sig.filledAt) filled++;
      if (sig.tp1At) assert(sig.result > 0, 'after TP1 the 3-position plan cannot lose');
      if (sig.status === 'SL_HIT') assert.strictEqual(sig.result, -1);
    }
  }
  assert(total > 0 && filled > 0, 'v1.17 produced and filled signals');
  // live path with partial 1m bars
  const m1 = gen(5), cut = m1.length - 3000, hist = m1.slice(0, cut), future = m1.slice(cut);
  const events = [];
  const eng = new M.Engine({}, { onSignal: (x) => events.push('NEW ' + x.dir), onUpdate: (x, p) => events.push(p + '->' + x.status) });
  eng.addSymbol('LIVE', { name: 'Live', decimals: 2 });
  for (const g of [300, 900, 3600, 7200, 14400, 86400]) eng.seed('LIVE', g, agg(hist, g));
  eng.seed('LIVE', 60, hist); eng.finishSeed('LIVE');
  eng.mode = 'backtest';
  for (const b of future) for (let k = 1; k <= 3; k++) eng.onBar('LIVE', { open_time: b.epoch, open: b.open, high: b.high, low: b.low, close: k === 3 ? b.close : b.open + (b.close - b.open) * k / 3 });
  console.log('live events', events.length, events.slice(0, 6).join(' | '));
  assert(events.some((e) => e.startsWith('NEW')), 'live path emits signals');
  console.log('V117 TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// Lab data for the IRL->ERL 90-day test: ~DAYS days of Deriv 1m candles (+ higher TFs) per symbol, throttled page by page
// so Deriv's "ticks_history_expensive" rate limit doesn't kill the run. Writes tools/v117/<OUT>/<symbol>.json.gz.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require('../../v116/moxie-engine.js');
const DAYS = +(process.env.DAYS || 100), out = path.join(__dirname, process.env.OUT || 'data90'); fs.mkdirSync(out, { recursive: true });
const list = (process.env.SYMBOLS || '1HZ25V,stpRNG').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let feed;
async function page(sym, g, count, end) {
  for (let a = 0; a < 12; a++) {
    try { await sleep(1500); return await feed.candles(sym, g, count, end); }
    catch (e) {
      console.log(sym, g, 'page failed:', e.message, '- waiting', 30 * (a + 1), 's');
      await sleep(30000 * (a + 1));
      if (/timeout|closed|socket/i.test(e.message)) { try { feed = new M.DerivFeed({}); await feed.connect(); } catch (_) {} }
    }
  }
  throw new Error('gave up');
}
async function back(sym, g, total) {
  let res = [], end = 'latest', pip;
  while (res.length < total) {
    const r = await page(sym, g, Math.min(2000, total - res.length), end); pip = r.pip;
    if (!r.candles.length) break; res = r.candles.concat(res); end = String(r.candles[0].epoch - 1); if (r.candles.length < 2) break;
  }
  const seen = new Set(); res = res.filter((c) => (seen.has(c.epoch) ? false : seen.add(c.epoch)));
  return { candles: res, pip };
}
(async () => {
  feed = new M.DerivFeed({ onStatus: (s) => console.log('feed', s) }); await feed.connect();
  for (const sym of list) {
    if (fs.existsSync(path.join(out, sym + '.json.gz'))) { console.log(sym, 'already there'); continue; }
    try {
      const m1 = await back(sym, 60, DAYS * 1440);
      const o = { symbol: sym, pip: m1.pip, m1: m1.candles.map((c) => [c.epoch, +c.open, +c.high, +c.low, +c.close]) };
      for (const g of [300, 900, 3600, 7200, 14400, 86400]) { const r = await back(sym, g, Math.min(5000, Math.ceil(DAYS * 86400 / g) + 1500)); o['g' + g] = r.candles.map((c) => [c.epoch, +c.open, +c.high, +c.low, +c.close]); }
      fs.writeFileSync(path.join(out, sym + '.json.gz'), zlib.gzipSync(JSON.stringify(o)));
      console.log(sym, o.m1.length, '1m bars, from', new Date(o.m1[0][0] * 1000).toISOString());
    } catch (e) { console.log(sym, 'FAILED', e.message); }
  }
  process.exit(0);
})();

#!/usr/bin/env node
// v1.17 lab: downloads real Deriv candles (1m for DAYS days + higher timeframes) into tools/v117/data/<symbol>.json.gz
// Runs on GitHub Actions (the dev container cannot reach Deriv). Env: DAYS (default 45), SYMBOLS (comma list, default all v1.16 markets).
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require('../../v116/moxie-engine.js');
const DAYS = +(process.env.DAYS || 45);
const out = path.join(__dirname, process.env.OUT || 'data'); fs.mkdirSync(out, { recursive: true });
const list = process.env.SYMBOLS ? process.env.SYMBOLS.split(',') : M.DEFAULT_SYMBOLS.map((s) => s.symbol);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let feed = new M.DerivFeed({ onStatus: (s) => console.log('feed', s) });
  await feed.connect();
  for (const sym of list) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const m1 = await feed.candlesBack(sym, 60, DAYS * 1440);
        const o = { symbol: sym, pip: m1.pip, m1: m1.candles.map((c) => [c.epoch, +c.open, +c.high, +c.low, +c.close]) };
        for (const g of [300, 900, 3600, 7200, 14400, 86400]) {
          const need = Math.min(5000, Math.ceil((DAYS * 86400) / g) + 1500);
          const r = await feed.candlesBack(sym, g, need);
          o['g' + g] = r.candles.map((c) => [c.epoch, +c.open, +c.high, +c.low, +c.close]);
        }
        fs.writeFileSync(path.join(out, sym + '.json.gz'), zlib.gzipSync(JSON.stringify(o)));
        console.log(sym, o.m1.length, '1m bars');
        break;
      } catch (e) { console.log(sym, 'failed', e.message); await sleep(5000 * (attempt + 1)); }
    }
  }
  process.exit(0);
})();

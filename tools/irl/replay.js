#!/usr/bin/env node
// Replays the live IRL->ERL engine (irl/irl-engine.js) over saved Deriv 1m data, to check it matches the 100-day lab.
// node tools/irl/replay.js <dataDir> [SYM,SYM]   Educational, not financial advice.
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const { IrlEngine, MARKETS } = require('../../irl/irl-engine.js');
const dir = process.argv[2], syms = (process.argv[3] || MARKETS.map((m) => m.symbol).join(',')).split(',');
const eng = new IrlEngine({});
for (const s of syms) {
  const m1 = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1;
  eng.addMarket({ symbol: s, name: s });
  for (const b of m1) eng.onBar(s, b, false);
}
const L = eng.signals, done = L.filter((x) => x.status === 'CLOSED');
const st = (A) => { let g = 0, l = 0, w = 0; for (const x of A) { const r = x.Rnet; if (r > 0) g += r; else l -= r; if (x.tp1Hit) w++; } return `trades ${A.length}  TP1 ${(100 * w / A.length).toFixed(1)}%  PF ${(g / l).toFixed(2)}  net ${(g - l).toFixed(1)}R`; };
console.log('setups', L.length, 'cancelled', L.filter((x) => x.status === 'CANCELLED').length, 'open', L.length - done.length - L.filter((x) => x.status === 'CANCELLED').length);
console.log('ALL', st(done));
for (const s of syms) console.log(s, st(done.filter((x) => x.symbol === s)));

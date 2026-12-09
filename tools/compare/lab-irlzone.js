'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const [kind, dir, out] = process.argv.slice(2);
const load = (s) => JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, s + '.json.gz')))).m1;
const sigs = [];
if (kind === 'IRL') {
  const { IrlEngine, MARKETS } = require('/home/user/trades-with-moxie/irl/irl-engine.js');
  const eng = new IrlEngine({});
  for (const m of MARKETS) { if (!fs.existsSync(path.join(dir, m.symbol + '.json.gz'))) continue; eng.addMarket({ symbol: m.symbol, name: m.symbol }); for (const b of load(m.symbol)) eng.onBar(m.symbol, b, false); }
  for (const x of eng.signals) if (x.status === 'CLOSED') sigs.push({ sym: x.symbol, mk: 'synthetic', t: x.t || x.createdAt, st: 'CLOSED', R: x.Rnet, tp1: !!x.tp1Hit, filled: true, ct: x.closedAt, cost: 0 });
} else {
  const Z = require('/home/user/trades-with-moxie/zones/zone-engine.js');
  const m1 = load('stpRNG');
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const r15 = []; let cur = null; for (const b of m1) { const k = Math.floor(b[0] / 900); if (!cur || cur.k !== k) { if (cur) r15.push(cur.h - cur.l); cur = { k, h: b[2], l: b[3] }; } cur.h = Math.max(cur.h, b[2]); cur.l = Math.min(cur.l, b[3]); }
  const e = new Z.ZoneEngine(); e.addMarket(Z.MARKETS[0], 0.02 * med(r15));
  for (const b of m1) e.onBar('stpRNG', b, true);
  for (const x of e.signals) if (x.status === 'CLOSED') sigs.push({ sym: 'stpRNG', mk: 'synthetic', t: x.filledAt, st: 'CLOSED', R: x.Rnet, tp1: !!x.win, filled: true, ct: x.closedAt || x.filledAt, cost: 0 });
}
fs.writeFileSync(out, JSON.stringify({ label: kind, n: sigs.length, sigs }));
console.error(kind, sigs.length, '->', out);

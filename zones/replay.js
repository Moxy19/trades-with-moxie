// Replays the frozen ZONE rules over saved 1m data and prints the record (checks the engine matches the lab).
// node zones/replay.js <file.json.gz with {m1:[[t,o,h,l,c],...]}> [cutoff unix s for train/unseen split]
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path');
const Z = require(path.join(__dirname, 'zone-engine.js'));
const d = JSON.parse(z.gunzipSync(fs.readFileSync(process.argv[2]))); const m1 = d.m1;
const med = (a) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * 0.5, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const r15 = []; let cur = null; for (const b of m1) { const k = Math.floor(b[0] / 900); if (!cur || cur.k !== k) { if (cur) r15.push(cur.h - cur.l); cur = { k, h: b[2], l: b[3] }; } cur.h = Math.max(cur.h, b[2]); cur.l = Math.min(cur.l, b[3]); } r15.push(cur.h - cur.l);
const e = new Z.ZoneEngine(); e.addMarket(Z.MARKETS[0], 0.02 * med(r15));
for (const b of m1) e.onBar('stpRNG', b, true);
const cut = +process.argv[3] || (m1[0][0] + (m1[m1.length - 1][0] - m1[0][0]) * 0.6);
const tr = e.signals.filter((x) => x.status === 'CLOSED');
const rep = (L, nm) => { const n = L.length, w = L.filter((x) => x.win).length, gw = L.filter((x) => x.Rnet > 0).reduce((s, x) => s + x.Rnet, 0), gl = -L.filter((x) => x.Rnet <= 0).reduce((s, x) => s + x.Rnet, 0);
  console.log(nm.padEnd(8), 'trades', n, 'win', (100 * w / n).toFixed(1) + '%', 'net/trade', (L.reduce((s, x) => s + x.Rnet, 0) / n).toFixed(3) + 'R', 'PF', (gw / gl).toFixed(2)); };
rep(tr.filter((x) => x.filledAt < cut), 'train'); rep(tr.filter((x) => x.filledAt >= cut), 'unseen'); rep(tr, 'all');
const days = (m1[m1.length - 1][0] - m1[0][0]) / 86400;
console.log('limit orders posted', e.signals.length + (e.cancelled || 0), `(${((e.signals.length + (e.cancelled || 0)) / days).toFixed(1)}/day), filled`, tr.length, `(${(tr.length / days).toFixed(1)}/day)`);
for (const tf of ['5m', '15m', '30m', '1H', '2H']) rep(tr.filter((x) => x.tf === tf), tf);
rep(tr.filter((x) => x.trendOk), 'trendOk');
const avgCost = tr.reduce((s, x) => s + x.costR, 0) / tr.length, sp = e.spread.stpRNG;
console.log('assumed spread', sp.toFixed(3), 'pts = avg', avgCost.toFixed(3) + 'R per trade; break-even spread about', (sp * (1 + (tr.reduce((s, x) => s + x.Rnet, 0) / tr.length) / avgCost)).toFixed(3), 'pts');

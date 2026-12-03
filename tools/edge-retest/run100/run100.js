#!/usr/bin/env node
// IRL->ERL frozen rules vs 100 chance copies (GBM twins), after spread. Educational, not financial advice.
// node run100.js <data90Dir> [copies=100] [workers=4]   -> writes results-100-copies.json + .txt next to this file
// Real data + each copy run through the SAME frozen engine (irl-engine.js, spread = 2% of median 15m ATR, in R).
// Test period = 24 Aug -> 14 Oct 2026 16:30 UTC (51 days never used for tuning).
'use strict';
const z = require('zlib'), fs = require('fs'), path = require('path'), cp = require('child_process');
const { IrlEngine } = require('./irl-engine.js');
const CUT = 1791995400, MAIN = ['1HZ25V', 'stpRNG'];
function makeTwin(d, step, seed) {
  let a = (seed * 2654435761) >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { let u = 0; while (!u) u = rnd(); const v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const m1 = d.m1; let s2 = 0; for (let i = 1; i < m1.length; i++) s2 += Math.log(m1[i][4] / m1[i - 1][4]) ** 2;
  const sig = Math.sqrt(s2 / (m1.length - 1) / 60); let p = m1[0][1]; const o = [];
  for (const b of m1) { const op = p; let h = p, l = p; for (let k = 0; k < 60; k++) { p = step ? Math.round((p + (rnd() < 0.5 ? -0.1 : 0.1)) * 10) / 10 : p * Math.exp(sig * gauss() - sig * sig / 2); if (p > h) h = p; if (p < l) l = p; } o.push([b[0], op, h, l, p]); }
  return o;
}
function runOne(dir, seed) { // seed 0 = real data
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json.gz')); const eng = new IrlEngine({});
  files.forEach((f, fi) => { const s = f.replace('.json.gz', ''); const d = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir, f))));
    const m1 = seed ? makeTwin(d, /stpRNG/.test(s), seed * 100 + fi) : d.m1; eng.addMarket({ symbol: s, name: s }); for (const b of m1) eng.onBar(s, b, false); });
  const done = eng.signals.filter((x) => x.status === 'CLOSED');
  const st = (A) => { let g = 0, l = 0, w = 0; for (const x of A) { if (x.Rnet > 0) g += x.Rnet; else l -= x.Rnet; if (x.tp1Hit) w++; } return { n: A.length, win: A.length ? 100 * w / A.length : 0, pf: l ? g / l : 99, net: g - l }; };
  const T = done.filter((x) => x.t < CUT), F = done;
  return { seed, test: { all: st(T), main: st(T.filter((x) => MAIN.includes(x.symbol))) }, full: { all: st(F), main: st(F.filter((x) => MAIN.includes(x.symbol))) } };
}
if (process.argv[2] === '--worker') { const [dir, a, b] = process.argv.slice(3); for (let s = +a; s <= +b; s++) process.stdout.write(JSON.stringify(runOne(dir, s)) + '\n'); process.exit(0); }
const dir = path.resolve(process.argv[2]), N = +(process.argv[3] || 100), W = +(process.argv[4] || 4);
const res = []; let left = W; const per = Math.ceil((N + 1) / W); const t0 = Date.now();
for (let w = 0; w < W; w++) { const a = w * per, b = Math.min(N, a + per - 1); if (a > b) { left--; continue; }
  const p = cp.spawn(process.execPath, [__filename, '--worker', dir, a, b]); let buf = '';
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const r = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); res.push(r); console.log(`done ${res.length}/${N + 1} (${((Date.now() - t0) / 60000).toFixed(1)} min)`); } });
  p.stderr.pipe(process.stderr); p.on('close', () => { if (--left === 0) finish(); }); }
function finish() {
  const real = res.find((r) => r.seed === 0), C = res.filter((r) => r.seed > 0); let out = `IRL->ERL frozen rules vs ${C.length} chance copies, after spread (2% of 15m ATR). Educational, not financial advice.\n`;
  for (const per of ['test', 'full']) for (const g of ['all', 'main']) {
    out += `\n${per === 'test' ? 'TEST period (unseen 24 Aug-14 Oct)' : 'Full 100 days'} | ${g === 'all' ? 'all 7 Vol/Step' : 'V25(1s)+Step'}\n`;
    for (const k of ['pf', 'win', 'n']) { const v = C.map((r) => r[per][g][k]).sort((x, y) => x - y), R = real[per][g][k];
      const beat = v.filter((x) => x >= R).length; const q = (p) => v[Math.floor(p * (v.length - 1))];
      out += `  ${k.padEnd(4)} real ${R.toFixed(2).padStart(7)} | copies >= real: ${beat}/${v.length} (rank ${beat + 1} of ${v.length + 1}) | min ${v[0].toFixed(2)} median ${q(0.5).toFixed(2)} 95th ${q(0.95).toFixed(2)} max ${v.at(-1).toFixed(2)}\n`; }
  }
  fs.writeFileSync(path.join(__dirname, 'results-100-copies.json'), JSON.stringify(res.sort((a, b) => a.seed - b.seed)));
  fs.writeFileSync(path.join(__dirname, 'results-100-copies.txt'), out); console.log(out);
}

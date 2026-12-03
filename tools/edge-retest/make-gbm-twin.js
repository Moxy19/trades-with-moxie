// GBM twin data, 3 Dec 2026: for each real market, a fake market with the SAME volatility, start price,
// timestamps and pip, but pure chance (no memory). Vol indices: GBM with the measured per-second sigma.
// Step index: +-0.1 every second, 50/50. node make-gbm-twin.js <realDir> <outDir> <seed>
const z = require('zlib'), fs = require('fs'), path = require('path');
const [src, out, seedArg] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
let a = (+seedArg * 2654435761) >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.json.gz'))) {
  const d = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(src, f)))); const m1 = d.m1; const step = /stpRNG/.test(f);
  let s2 = 0; for (let i = 1; i < m1.length; i++) s2 += Math.log(m1[i][4] / m1[i - 1][4]) ** 2;
  const sig = Math.sqrt(s2 / (m1.length - 1) / 60); // per second
  let p = m1[0][1]; const o = [];
  for (const b of m1) { const op = p; let h = p, l = p; for (let k = 0; k < 60; k++) { p = step ? +(p + (rnd() < 0.5 ? -0.1 : 0.1)).toFixed(1) : p * Math.exp(sig * gauss() - sig * sig / 2); if (p > h) h = p; if (p < l) l = p; } o.push([b[0], op, h, l, p]); }
  fs.writeFileSync(path.join(out, f), z.gzipSync(JSON.stringify({ pip: d.pip, m1: o })));
}

// Breakout vs fakeout study for chosen pairs. node tools/v117/breakout-study.js SYM [SYM..]
const z = require('zlib'), fs = require('fs'), path = require('path');
const syms = process.argv.slice(2);
function agg(m1, sec) { const out = []; let cur = null; for (const [t, o, h, l, c] of m1) { const b = Math.floor(t / sec) * sec; if (!cur || cur[0] !== b) { if (cur) out.push(cur); cur = [b, o, h, l, c]; } else { cur[2] = Math.max(cur[2], h); cur[3] = Math.min(cur[3], l); cur[4] = c; } } if (cur) out.push(cur); return out; }
function atr(bars, n) { const a = []; let v = null; for (let i = 0; i < bars.length; i++) { const tr = i ? Math.max(bars[i][2] - bars[i][3], Math.abs(bars[i][2] - bars[i - 1][4]), Math.abs(bars[i][3] - bars[i - 1][4])) : bars[i][2] - bars[i][3]; v = v == null ? tr : v + (tr - v) / n; a.push(v); } return a; }
// first-touch on 1m path: +up before -dn (in price units) starting after index j (1m)
function race(m1, j, dir, entry, up, dn, maxBars) { for (let k = j; k < Math.min(m1.length, j + maxBars); k++) { const [, , h, l] = m1[k]; const fav = dir > 0 ? h - entry : entry - l, adv = dir > 0 ? entry - l : h - entry; if (adv >= dn) return 0; if (fav >= up) return 1; } return -1; }
for (const s of syms) {
  const d = JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname, 'data', s + '.json.gz'))));
  const m1 = d.m1; const idx = new Map(m1.map((b, i) => [b[0], i]));
  console.log('\n=== ' + s + ' (' + (m1.length / 1440).toFixed(1) + ' days)');
  for (const [tfName, sec, look] of [['15m', 900, 8], ['1H', 3600, 6], ['15m-range20', 900, 20]]) {
    const B = agg(m1, sec), A = atr(B, 14); const ema = (n) => { const e = []; let v = B[0][4]; for (const b of B) { v += (b[4] - v) * 2 / (n + 1); e.push(v); } return e; }; const e9 = ema(9), e21 = ema(21);
    const rows = [];
    for (let i = look + 20; i < B.length - 1; i++) {
      let hi = -1e18, lo = 1e18; for (let k = i - look; k < i; k++) { hi = Math.max(hi, B[k][2]); lo = Math.min(lo, B[k][3]); }
      const c = B[i][4], o = B[i][1]; let dir = 0; if (c > hi) dir = 1; else if (c < lo) dir = -1; if (!dir) continue;
      const lvl = dir > 0 ? hi : lo, a = A[i - 1];
      const j = idx.get(B[i + 1][0]); if (j == null) continue;
      const entry = c; // enter at close of breakout candle
      const res = {}; for (const [u, dn] of [[0.5, 1], [1, 1], [0.25, 1], [1, 0.5]]) res[u + '/' + dn] = race(m1, j, dir, entry, u * a, dn * a, 1440);
      // fakeout: next 2 candles close back inside
      const fake = (dir > 0 ? Math.min(B[i + 1][4], (B[i + 2] || B[i + 1])[4]) < lvl : Math.max(B[i + 1][4], (B[i + 2] || B[i + 1])[4]) > lvl) ? 1 : 0;
      const body = Math.abs(c - o) / a, beyond = Math.abs(c - lvl) / a, rng = (hi - lo) / a, lines = Math.sign(e9[i] - e21[i]) === dir ? 1 : 0;
      rows.push({ dir, res, fake, body, beyond, rng, lines, half: i < B.length / 2 ? 0 : 1 });
    }
    const rate = (L, k) => { const v = L.filter((r) => r.res[k] >= 0); return v.length ? (100 * v.filter((r) => r.res[k] === 1).length / v.length).toFixed(1) : '-'; };
    const line = (name, L) => console.log((tfName + ' ' + name).padEnd(34), 'n=' + String(L.length).padEnd(5), 'fake2=' + (100 * L.filter((r) => r.fake).length / Math.max(1, L.length)).toFixed(0) + '%', ' +0.25/-1:', rate(L, '0.25/1'), ' +0.5/-1:', rate(L, '0.5/1'), ' +1/-1:', rate(L, '1/1'), ' +1/-0.5:', rate(L, '1/0.5'));
    console.log('  coin-flip baseline:  +0.25/-1 80.0  +0.5/-1 66.7  +1/-1 50.0  +1/-0.5 33.3');
    line('all', rows); line('half1', rows.filter((r) => !r.half)); line('half2', rows.filter((r) => r.half));
    line('lines agree', rows.filter((r) => r.lines)); line('lines against', rows.filter((r) => !r.lines));
    line('big body >1 ATR', rows.filter((r) => r.body > 1)); line('small body <0.5', rows.filter((r) => r.body < 0.5));
    line('tight range <2.5 ATR', rows.filter((r) => r.rng < 2.5)); line('wide range >4', rows.filter((r) => r.rng > 4));
    line('close far beyond >0.5', rows.filter((r) => r.beyond > 0.5)); line('just beyond <0.15', rows.filter((r) => r.beyond < 0.15));
  }
}

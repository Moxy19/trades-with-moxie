// Makes v117/web.html from sci2/web.html (same terminal), switched to the v1.17 engine, its own storage (twm117.*) and labels.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
let s = fs.readFileSync(path.join(root, 'sci2', 'web.html'), 'utf8');
const rep = (a, b, all) => { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 70)); s = all ? s.split(a).join(b) : s.replace(a, () => b); };
rep("'twmsci2.", "'twm117.", true);
rep('<meta name="apple-mobile-web-app-title" content="TradesbySci v2">', '<meta name="apple-mobile-web-app-title" content="Royal Trades v1.17">');
rep('<title>TradesbySci v2 (test vs sci-1.0 and Royal Trades v1.4.3)</title>', '<title>Royal Trades v1.17 (A+ Fib pullbacks, test)</title>');
rep('<div>🔬 TradesbySci v2<small>KPOI + exhaustion terminal · sci-2.0.1 test · <a href="../sci/" style="color:inherit">open sci-1.0</a> · ',
  '<div>👑 Royal Trades v1.17<small>A+ Fibonacci pullbacks · 5m entries · 1H/2H/4H bias · test · ');
rep('<a href="../v115/" style="color:inherit">v1.15.1</a></small>', '<a href="../v115/" style="color:inherit">v1.15.1</a> · <a href="../sci2/" style="color:inherit">TradesbySci v2</a></small>');
rep('<option value="three" selected>All three: v2 vs sci-1.0 vs Royal Trades v1.4.3</option><option value="compare">Head to head: v2 vs Royal Trades v1.4.3</option><option value="compare1">Head to head: v2 vs sci-1.0</option><option value="sci">TradesbySci v2 only</option>',
  '<option value="sci" selected>Royal Trades v1.17 only</option><option value="compare">Head to head: v1.17 vs Royal Trades v1.4.3</option><option value="three">All three: v1.17 vs v1.4.3 vs TradesbySci v2</option>');
rep('<label class="f">Days of history<select id="btDays"><option>7</option><option selected>14</option><option>30</option></select></label>', '<label class="f">Days of history<select id="btDays"><option>7</option><option selected>14</option><option>30</option></select></label>');
// strategy panel: v1.17 settings
const a = s.indexOf('<div class="panel"><h3>Strategy</h3>'), b = s.indexOf('<div class="panel"><h3>Connection</h3>');
s = s.slice(0, a) + `<div class="panel"><h3>Strategy (v1.17)</h3>
        <div class="sub">Only A+ signals are published. Entry TF 5m; the orange (EMA 9) and black (EMA 21) lines set the direction; 1H/2H/4H lines must all agree (golden rule). Entry when the pullback reaches the 23.6% retrace, SL beyond the start of the move, TP1 0.25R (the win), then 3 positions run with TP2/TP3 at the 100/161.8% extensions as guides; reward to TP3 at least 1:2.5.</div>
        <div class="two">
          <label class="f">Entry level<select id="sFib"><option value="0.236">23.6% retrace (default: best in the backtest)</option><option value="0.382">38.2% retrace (deeper, fewer trades)</option></select></label>
          <label class="f">SMC reversals against the higher timeframes<select id="sSmc"><option value="0">Off: never against 1H/2H/4H (default; SMC exceptions lost in the backtest)</option><option value="1">Allowed (order block + break of structure)</option></select></label>
        </div>
      </div>
      ` + s.slice(b);
rep("S.cfg.sci = Object.assign({}, M.DEFAULTS.sci, S.cfg.sci || {}); if (S.cfg.orb == null) S.cfg.orb = false; // TradesbySci: strategy settings (minScore follows the grade setting)",
  "S.cfg.sci = M.DEFAULTS.sci; S.cfg.orb = false; S.cfg.after = M.DEFAULTS.after; S.cfg.three = true;\nS.cfg.v17 = Object.assign({}, M.DEFAULTS.v17, (S.cfg.v17 && S.cfg.v17.ver === M.version) ? { entryFib: S.cfg.v17.entryFib, smcOverride: S.cfg.v17.smcOverride } : {}, { ver: M.version }); // v1.17 rules come from the engine; only the two Settings choices are kept");
rep("const PHONE_LABEL = 'Sci2';", "const PHONE_LABEL = 'v1.17';");
rep("o.mode = store.get('phoneMode', 'syn');", "o.mode = store.get('phoneMode', 'off');"); // off by default: the always-on GitHub alerts already send v1.17
rep("phone.send(`[${PHONE_LABEL}] ${sig.dir} ${sig.name} ${sig.grade}`", "phone.send(`[${PHONE_LABEL}] ${sig.dir} ${sig.name} ${sig.tf} ${sig.grade}`");
rep("`Version: TradesbySci v2 (KPOI + exhaustion)\\nEntry ${fmt(sig.entry, sig.dec)}  SL ${fmt(sig.sl, sig.dec)}  TP1 ${fmt(sig.tp1, sig.dec)}${sig.tp2 ? '  TP2 ' + fmt(sig.tp2, sig.dec) : ''}",
  "`Version: Royal Trades v1.17 (A+ Fib pullback)\\nChart: ${sig.tf} (open this timeframe to take it)\\nEntry ${fmt(sig.entry, sig.dec)}${sig.entryType === 'LIMIT' ? ' (limit)' : ''}  SL ${fmt(sig.sl, sig.dec)}\\nTP1 ${fmt(sig.tp1, sig.dec)}  TP2 ${fmt(sig.tp2, sig.dec)}${sig.tp3 ? '  TP3 ' + fmt(sig.tp3, sig.dec) : ''}");
rep("<span class=\"pill\">STRATEGY: KPOI v2${S.cfg.orb ? ' + ORB+' : ''}</span>", '<span class="pill">STRATEGY: v1.17 A+ FIB PULLBACKS (5m)</span>');
rep("'[' + PHONE_LABEL + '] TradesbySci v2 test'", "'[' + PHONE_LABEL + '] Royal Trades v1.17 test'");
rep("notify('TradesbySci v2', ", "notify('Royal Trades v1.17', ");
// cards: three take-profits for v1.17
rep("<div>Take profit 1 <span class=\"tag\">${s.r1.toFixed(2)}R · ${s.sl12 != null",
  "${s.strategy === 'V17' ? `<div>Take profit 1 <span class=\"tag\">${s.r1.toFixed(2)}R · the win · SL of 1–2 moves here, 3 halfway</span></div><div class=\"pos\">${fmt(s.tp1, d)}</div><div>Take profit 2 <span class=\"tag\">${s.r2.toFixed(2)}R · 100% ext · runner guide</span></div><div class=\"pos\">${fmt(s.tp2, d)}</div><div>Take profit 3 <span class=\"tag\">${s.r3.toFixed(2)}R · 161.8% ext · runner guide · from +0.6R all stops trail 0.3R behind</span></div><div class=\"pos\">${fmt(s.tp3, d)}</div>` : `<div>Take profit 1 <span class=\"tag\">${s.r1.toFixed(2)}R · ${s.sl12 != null");
rep("<div class=\"pos\">${fmt(s.tp2, d)}</div>`}\n    </div>", "<div class=\"pos\">${fmt(s.tp2, d)}</div>`}`}\n    </div>");
rep("const far = s.tps ? s.tps[s.tps.length - 1] : s.tp2,", "const far = s.tps ? s.tps[s.tps.length - 1] : s.tp3 || s.tp2,");
rep("(open.tps || [open.tp1, open.tp2])", "(open.tps || [open.tp1, open.tp2, open.tp3].filter((x) => x != null))");
rep("TP1: ${fmt(s.tp1, d)} (${s.r1.toFixed(2)}R) — 3 positions: SL of 1–2 to TP1, SL of 3 halfway; all aim for TP2\nTP2: ${fmt(s.tp2, d)} (${s.r2.toFixed(2)}R)",
  "TP1: ${fmt(s.tp1, d)} (${s.r1.toFixed(2)}R)\nTP2: ${fmt(s.tp2, d)} (${s.r2.toFixed(2)}R)${s.tp3 ? `\\nTP3: ${fmt(s.tp3, d)} (${s.r3.toFixed(2)}R)\\n3 positions, same SL. At TP1: SL of 1–2 to TP1, 3 halfway. Then all run; from +0.6R trail stops 0.3R behind (TP2/TP3 are guides).` : ''}");
rep('— TradesbySci v2 · educational, not financial advice', '— Royal Trades v1.17 · educational, not financial advice', true);
// backtest engines
rep("v2: { label: 'TradesbySci v2', color: '#22d3ee', eng: async () => M, cfg: () => Object.assign({}, S.cfg, { orb: false }) },",
  "v2: { label: 'Royal Trades v1.17', color: '#22d3ee', eng: async () => M, cfg: () => Object.assign({}, S.cfg, { orb: false }) },");
rep("sci1: { label: 'TradesbySci sci-1.0', color: '#a78bfa', eng: () => loadEng('../sci/moxie-engine.js'), cfg: (E) => { const st = storedCfg('twmsci.cfg');",
  "sci1: { label: 'TradesbySci v2', color: '#a78bfa', eng: () => loadEng('../sci2/moxie-engine.js'), cfg: (E) => { const st = storedCfg('twmsci2.cfg');");
// settings wiring
rep("$('#sMode').value = S.cfg.trendMode; $('#sOrb').value = S.cfg.orb ? '1' : '0'; $('#sGrade').value = String(S.cfg.sci.minScore >= 85 ? 85 : S.cfg.sci.minScore >= 74 ? 74 : 62);",
  "$('#sFib').value = String(S.cfg.v17.entryFib); $('#sSmc').value = S.cfg.v17.smcOverride ? '1' : '0';");
fs.writeFileSync(path.join(root, 'v117', 'web.html'), s);
console.log('v117/web.html written');
// second pass: settings handlers
s = fs.readFileSync(path.join(root, 'v117', 'web.html'), 'utf8');
// hero text: what v1.17 is and what the backtest said
{ const i = s.indexOf('<p>Version 2 follows the full Master Rulebook'), j = s.indexOf('</p>', i);
  s = s.slice(0, i) + '<p>v1.17.1 trial (28 Nov 2026), A+ only. The orange and black lines (EMA 9 and 21) cross on the 5m and the 1H, 2H and 4H lines must all agree (golden rule). When the move pulls back to the 23.6% retrace, the signal says enter now. SL just beyond the start of the move. TP1 is a quick 0.25R (the win); then your 3-position plan: at TP1 the SL of positions 1–2 moves to TP1 and position 3 halfway, and all three run, trailing 0.3R behind once +0.6R (TP2/TP3 at the 100% and 161.8% Fib extensions are guides; reward to TP3 at least 1:2.5). <b>Backtest, 45 days of real Deriv data, synthetics: about 25 signals a day, TP1 reached 80% of the time (78.8–80.7% in each third of the data), profit factor 1.41, max drawdown 6.8R. Spreads not included.</b> Educational, not financial advice.' + s.slice(j); }
rep("  $('#sBlock').value = String(S.cfg.orBlock); $('#sOrm').value = String(S.cfg.orMinutes); $('#sChop').value = String(S.cfg.chopMin); $('#sGuard').value = S.cfg.lossGuard ? '1' : '0'; $('#sM5').value = S.cfg.m5Filter || 'momentum';\n", '');
const h1 = s.indexOf("$('#sMode').onchange"), h2 = s.indexOf("$('#sSave').onclick");
s = s.slice(0, h1) + "$('#sFib').onchange = (e) => { S.cfg.v17.entryFib = +e.target.value; saveCfg(); };\n$('#sSmc').onchange = (e) => { S.cfg.v17.smcOverride = e.target.value === '1'; saveCfg(); };\n" + s.slice(h2);
fs.writeFileSync(path.join(root, 'v117', 'web.html'), s);
console.log('settings wired');

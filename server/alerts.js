#!/usr/bin/env node
/*
 * Royal Trades always-on phone alerts.
 * Runs every live version's engine side by side on Deriv's public feed and pushes each new
 * synthetics signal to ntfy, starting with the version it came from: "[v1.16] BUY Boom 1000 A+".
 * Meant for GitHub Actions (.github/workflows/alerts.yml), but runs anywhere with Node 22:
 *   NTFY_TOPIC=your-topic node server/alerts.js
 * Env: NTFY_TOPIC (required), RUN_MINUTES (stop after this long; 0 = forever), MARKETS ('syn' default | 'all'),
 *      LOG_DIR (optional): keeps every version's full signal record in LOG_DIR/<version>.json. Open trades are
 *      loaded back at the next start and followed to the end, so the record is continuous across runs
 *      (the workflow stores LOG_DIR on the 'live-log' branch).
 *      IRL (optional, default on): '0' turns off the IRL->ERL forward test (irl/irl-engine.js, Vol 25 (1s) + Step 100),
 *      whose record goes to LOG_DIR/IRL.json and is shown on the public page /irl/.
 *      ZONES (optional, default on): '0' turns off the Step 100 floor/ceiling forward test (zones/zone-engine.js),
 *      whose record goes to LOG_DIR/ZONE.json and is shown on the public page /zones/.
 *      ALERTS_ALL (optional): '1' also sends phone alerts for the log-only streams (v1.17.1 and ZONE). Default: logged quietly.
 */
'use strict';
const path = require('path');
const root = path.join(__dirname, '..');

const TOPIC = (process.env.NTFY_TOPIC || '').trim();
const RUN_MIN = +(process.env.RUN_MINUTES || 0);
const ALL = process.env.MARKETS === 'all';
if (!TOPIC) { console.error('NTFY_TOPIC is not set'); process.exit(1); }

// Same settings each page uses on a fresh browser (see the page's applyMgmt / cfgVer steps).
const VERSIONS = [
  // Main page as it really runs in the browser since 24 Nov (saved settings: TP1 0.3R, 1H trend only), so alerts match the page.
  { label: 'v1.4.3', file: 'engine/moxie-engine.js', mgmt: null, extra: { trendMode: 'strict', r1Min: 0.3, r1Max: 0.3 } },
  { label: 'Pro', file: 'pro/moxie-engine.js', mgmt: null, name: 'TradesbySci Pro' }, // v1.5 test: TP1 0.2R, Royalty markets off
  { label: 'v1.11.1', file: 'server/engines/v1.11.1.js', mgmt: 'quality' },
  { label: 'v1.14.1', file: 'server/engines/v1.14.1.js', mgmt: 'volume' },
  { label: 'v1.15.1', file: 'v115/moxie-engine.js', mgmt: 'volume', extra: { softStop: null } },
  { label: 'v1.16', file: 'v116/moxie-engine.js', mgmt: 'volume', extra: { softStop: null } },
  { label: 'Sci', file: 'sci/moxie-engine.js', mgmt: null, name: 'TradesbySci' }, // Past Floor Retest test version
  { label: 'Sci2', file: 'sci2/moxie-engine.js', mgmt: null, name: 'TradesbySci v2' }, // KPOI + exhaustion (Master Rulebook)
  // Forward-logged only (quiet: no phone alerts), so every version has a live record for /compare/
  { label: 'v1.17.1', file: 'server/engines/v1.17.1.js', mgmt: null, name: 'TradesbySci v1.17.1 (A+ Fib pullbacks, TP1 0.25R)', quiet: true },
];
// Streams added for the side-by-side comparison stay silent unless ALERTS_ALL=1.
const LOUD_ALL = process.env.ALERTS_ALL === '1';

function cfgFor(M, v) {
  const c = Object.assign({}, M.DEFAULTS);
  delete c.signalsEnabledFrom;
  const m = v.mgmt && M.MANAGEMENT && (M.MANAGEMENT[v.mgmt] || M.MANAGEMENT.quality);
  if (m) Object.assign(c, { minOrAtr: m.minOrAtr, maxOrAtr: m.maxOrAtr, hours: m.hours ? Object.assign({}, m.hours) : null, beAtR: m.beAtR, beLockR: m.beLockR, tp1Lock: m.tp1Lock,
    softStop: m.softStop ? Object.assign({}, m.softStop) : null, dyn: m.dyn ? Object.assign({}, m.dyn) : null, trail: Object.assign({}, m.trail) });
  return Object.assign(c, v.extra || {});
}

let sent = 0;
const fs = require('fs');
const LOG_DIR = (process.env.LOG_DIR || '').trim();
const logged = []; // [{ v, engine }]
const slug = (v) => v.label.replace(/[^A-Za-z0-9.]+/g, '_');
function loadLog(v, engine) {
  if (!LOG_DIR) return null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(LOG_DIR, slug(v) + '.json'), 'utf8'));
    engine.restoreSignals(j.signals || []);
    if (j.meta && engine.restoreMeta) engine.restoreMeta(j.meta);
    console.log(v.label, `restored ${(j.signals || []).length} logged signals (${engine.openSignals().length} still open)`);
    return j;
  } catch (e) { console.log(v.label, 'no earlier log:', e.code || e.message); return null; }
}
function saveLogs() {
  if (!LOG_DIR) return;
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {}
  for (const { v, engine } of logged) {
    try { fs.writeFileSync(path.join(LOG_DIR, slug(v) + '.json'), JSON.stringify(Object.assign({ version: v.label, savedAt: new Date().toISOString() }, engine.meta ? { meta: engine.meta() } : {}, { signals: engine.signals }))); }
    catch (e) { console.log(v.label, 'log save failed:', e.message); }
  }
}
process.on('SIGTERM', () => { saveLogs(); process.exit(0); });
// Last line of every alert: a machine-readable copy of the signal for the MT5 auto-trader (mt5/TradesbySciAutoTrader.mq5).
// RTBOT|version|id|symbol|BUY/SELL|MARKET/LIMIT|entry|sl|tp1|tp2|grade|royalty 0/1|createdAt (unix s)|size
function robotLine(v, sig) {
  const n = (x) => (x == null || !isFinite(x) ? '0' : String(+x));
  return ['RTBOT', v.label, sig.id, sig.symbol, sig.dir, sig.entryType || 'MARKET', n(sig.entry), n(sig.sl), n(sig.tp1), n(sig.tp2),
    sig.grade || '', sig.unproven ? 1 : 0, Math.round(sig.createdAt || Date.now() / 1000), n(sig.size > 0 ? sig.size : 1)].join('|');
}
async function push(title, body, tags) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://ntfy.sh/' + encodeURIComponent(TOPIC), { method: 'POST', body, headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Tags: tags, Priority: '4' } });
      if (r.ok) { sent++; return true; }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  console.log('ntfy push failed:', title);
  return false;
}

async function main() {
  const started = Date.now();
  for (const v of VERSIONS) {
    const M = require(path.join(root, v.file));
    const symbols = M.DEFAULT_SYMBOLS.filter((s) => ALL || (s.market || 'synthetic') === 'synthetic');
    const engine = new M.Engine(cfgFor(M, v), {
      onSignal(sig) {
        if (!ALL && (sig.market || 'synthetic') !== 'synthetic') return;
        if (v.quiet && !LOUD_ALL) { console.log(new Date().toISOString(), `[${v.label}] (logged, no alert)`, sig.dir, sig.name); return; }
        const d = sig.dec, f = (x) => M.fmt(x, d);
        const title = `[${v.label}] ${sig.dir} ${sig.name} ${sig.grade}`;
        const chase = sig.entry + (sig.tp1 - sig.entry) / 2; // past halfway to TP1 the edge is gone (lab: entering 1 min late = break-even)
        const body = `Version: ${v.name || 'TradesbySci ' + v.label}\nEntry ${f(sig.entry)}  SL ${f(sig.sl)}  TP1 ${f(sig.tp1)}${sig.tp2 ? '  TP2 ' + f(sig.tp2) : ''}` +
          (sig.entryType === 'LIMIT' ? `\nLIMIT order: place it now at ${f(sig.entry)} (valid 30 min)` : `\nDon't chase: skip if price is already past ${f(chase)}`) +
          (sig.size > 0 && sig.size < 1 ? '\nHalf size (weaker pair)' : '') + (sig.unproven ? '\nRoyalty (no proven edge yet)' : '') + '\nEducational, not financial advice.'
          + '\n' + robotLine(v, sig);
        console.log(new Date().toISOString(), title, '|', body.split('\n')[1]);
        push(title, body, sig.dir === 'BUY' ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend');
      },
      // Pro only: early warnings about 2 candles (READY) and 1 candle (NEXT) before a signal
      onPre(p) {
        if (v.quiet && !LOUD_ALL) return;
        if (!ALL && (p.market || 'synthetic') !== 'synthetic') return;
        const f = (x) => M.fmt(x, p.dec), word = p.dir === 'BUY' ? 'above' : 'below';
        const title = p.stage === 'READY' ? `[${v.label}] GET READY: ${p.dir} ${p.name} ${p.grade}` : `[${v.label}] ${p.dir} LIKELY NEXT CANDLE: ${p.name} ${p.grade}`;
        const body = (p.stage === 'READY' ? `If a 2m candle closes ${word} ${f(p.level)}, a ${p.dir} signal fires. Not a signal yet.` : `Price is ${word} ${f(p.level)} now. If this 2m candle closes there (about 1 min), the ${p.dir} signal fires. To be in on time you can enter now near ${f(p.entry)} (same SL and TP1) and get out if the candle closes back inside ${f(p.level)}.`) +
          `\nPlanned entry ${f(p.entry)}  SL ${f(p.sl)}  TP1 ${f(p.tp1)}\nEducational, not financial advice.`;
        console.log(new Date().toISOString(), title);
        push(title, body, p.stage === 'READY' ? 'hourglass_flowing_sand' : 'zap');
      },
    });
    loadLog(v, engine); logged.push({ v, engine });
    const feed = new M.DerivFeed({ onStatus: (s) => console.log(v.label, 'feed:', s) });
    try { await feed.connect(); } catch (e) { console.log(v.label, 'connect failed, will retry:', e.message); }
    let ready = 0;
    M.startLive(engine, { deriv: feed }, symbols, {
      concurrency: 2, log: (m) => { if (!/^ready /.test(m)) console.log(v.label, m); },
      onReady: () => { if (++ready === symbols.length) console.log(v.label, `scanning ${ready} markets`); },
    }).catch((e) => console.log(v.label, 'start failed:', e.message));
    await new Promise((r) => setTimeout(r, 5000)); // stagger the versions so the feed is not hammered
  }
  if (process.env.IRL !== '0') await startIrl().catch((e) => console.log('IRL start failed:', e.message)); // never stops the other versions
  if (process.env.ZONES !== '0') await startZones().catch((e) => console.log('ZONE start failed:', e.message));
  if (RUN_MIN > 0) setTimeout(() => { saveLogs(); console.log(`stopping after ${RUN_MIN} min, ${sent} alerts sent`); process.exit(0); }, RUN_MIN * 60000);
  setInterval(saveLogs, 10 * 60000);
  setInterval(() => console.log(new Date().toISOString(), `alive, ${sent} alerts sent, up ${Math.round((Date.now() - started) / 60000)} min`), 30 * 60000);
}
// IRL -> ERL forward test (frozen rules, Vol 25 (1s) + Step 100). Every setup is a LIMIT order; the log keeps
// every setup, fill, TP1 and close so the public page can compare the live TP1 rate with chance (1/(1+0.4) = 71%).
async function startIrl() {
  const I = require(path.join(root, 'irl/irl-engine.js'));
  const M = require(path.join(root, 'pro/moxie-engine.js')); // only for its Deriv feed and number format
  const v = { label: 'IRL', name: 'TradesbySci IRL>ERL (forward test)' };
  const sast = (t) => new Date((t + 7200) * 1000).toISOString().slice(11, 16) + ' SAST';
  const alertSetup = (s) => {
    s.alerted = true;
    const f = (x) => M.fmt(x, s.dec);
    const title = `[IRL] LIMIT ${s.dir} ${s.name}` + (s.bl5 ? ' [5m line A+]' : '') + (s.late ? ' (found late)' : '');
    const body = `Version: ${v.name}\nLIMIT ${s.dir} at ${f(s.entry)}  SL ${f(s.sl)}  TP1 ${f(s.tp1)} (0.4R)  Target ${f(s.tgt)}` +
      `\nPlace the limit now; it is cancelled at ${sast(s.expiresAt)} or if price reaches ${f(s.tgt)} first.` +
      (s.late ? '\nFound after a runner restart: check price is still on the right side of the entry before placing it.' : '') +
      (s.bl5 == null ? '' : `\n5m black line (EMA 21): ${s.bl5 ? 'AGREES, A+ setup (the filtered version under test)' : 'against, plain IRL only'}`) +
      `\nPlan: 3 equal positions. At TP1: stops 1-2 to TP1, stop 3 halfway. From +0.6R trail all 0.3R behind.\nForward test, educational, not financial advice.` +
      '\n' + robotLine(v, Object.assign({}, s, { grade: 'IRL', createdAt: s.t, tp2: null }));
    console.log(new Date().toISOString(), title, '|', body.split('\n')[1]);
    push(title, body, s.dir === 'BUY' ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend');
  };
  const engine = new I.IrlEngine({
    onSignal(s) {
      if (s.late) { console.log('IRL setup found in the replay', s.id, s.dir); return; } // alerted after the replay, only if still waiting to fill
      alertSetup(s);
    },
    onUpdate(s, before, live) {
      if (!live) return; // replays after a restart update the log quietly
      const f = (x) => M.fmt(x, s.dec);
      let title = null, body = '';
      if (before === 'PENDING' && s.status === 'OPEN') { title = `[IRL] FILLED ${s.dir} ${s.name}`; body = `Limit filled at ${f(s.entry)}. SL ${f(s.sl)}  TP1 ${f(s.tp1)}`; }
      else if (s.status === 'CANCELLED') { title = `[IRL] CANCEL ${s.dir} ${s.name}`; body = `Remove the limit at ${f(s.entry)}: ${s.reason}.`; }
      else if (s.status === 'CLOSED') { title = `[IRL] CLOSED ${s.dir} ${s.name} ${s.R >= 0 ? '+' : ''}${s.R.toFixed(2)}R`; body = `${s.tp1Hit ? 'TP1 hit (win). ' : 'TP1 not hit (loss). '}${s.reason}.`; }
      else if (s.tp1Hit) { title = `[IRL] TP1 ${s.dir} ${s.name}`; body = `TP1 ${f(s.tp1)} reached: move stops 1-2 to ${f(s.tp1)}, stop 3 halfway.`; }
      if (!title) return;
      console.log(new Date().toISOString(), title);
      push(title, body + '\nForward test, educational, not financial advice.', s.status === 'CLOSED' ? (s.tp1Hit ? 'white_check_mark' : 'x') : 'bell');
    },
  });
  const j = loadLog(v, engine);
  if (!j || !j.meta) engine.createFrom = Math.floor(Date.now() / 1000) - 900; // first start: no back-filled setups
  logged.push({ v, engine });
  const feed = new M.DerivFeed({ onStatus: (st) => console.log('IRL feed:', st) });
  try { await feed.connect(); } catch (e) { console.log('IRL connect failed, will retry:', e.message); }
  I.startLive(engine, feed, { log: (m) => console.log('IRL', m) }).then(() => {
    for (const s of engine.signals) if (s.late && s.status === 'PENDING' && !s.alerted) alertSetup(s);
    console.log('IRL scanning', I.MARKETS.length, 'markets'); saveLogs();
  }).catch((e) => console.log('IRL failed:', e.message));
}

// ZONE forward test (frozen 5 Dec 2026 rules): Step 100 floors/ceilings with 4+ swings on 5m-2H, limit at the zone,
// stop 0.75E past it, target 0.35E. Phone alerts: the limit orders on 30m/1H/2H (slow enough to place by hand),
// and every fill and close on all timeframes. Unfilled limits expire quietly at their candle close.
async function startZones() {
  const Z = require(path.join(root, 'zones/zone-engine.js'));
  const M = require(path.join(root, 'pro/moxie-engine.js')); // only for its Deriv feed and number format
  const v = { label: 'ZONE', name: 'TradesbySci Zones (forward test)' };
  const sast = (t) => new Date((t + 7200) * 1000).toISOString().slice(11, 16) + ' SAST';
  const slow = (x) => x.tf === '30m' || x.tf === '1H' || x.tf === '2H';
  const f = (x) => M.fmt(x, 1);
  const engine = new Z.ZoneEngine({
    onSignal(x, live) {
      if (!live || !slow(x) || !LOUD_ALL) return; // logged only (no phone alerts) unless ALERTS_ALL=1
      x.alerted = true;
      const title = `[ZONE] LIMIT ${x.dir} ${x.name} ${x.tf}`;
      const body = `Version: ${v.name}\nLIMIT ${x.dir} at ${f(x.entry)}  SL ${f(x.sl)}  TP ${f(x.tp)}\n${x.touches}-touch ${x.d < 0 ? 'ceiling' : 'floor'} on the ${x.tf}. Valid until ${sast(x.expiresAt)}; if the other side fills first you get a cancel.` +
        `\nForward test, educational, not financial advice.\n` + robotLine(v, Object.assign({}, x, { grade: 'ZONE' + x.tf, createdAt: x.t, tp2: null }));
      console.log(new Date().toISOString(), title); push(title, body, x.d > 0 ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend');
    },
    onUpdate(x, before, live) {
      if (!live || !LOUD_ALL) return;
      let title = null, body = '';
      if (before === 'PENDING' && x.status === 'OPEN') { title = `[ZONE] FILLED ${x.dir} ${x.name} ${x.tf}`; body = `Filled at ${f(x.entry)}. SL ${f(x.sl)}  TP ${f(x.tp)}. Time exit ${sast(x.holdEnd + 60)}.`; }
      else if (x.status === 'CLOSED') { title = `[ZONE] CLOSED ${x.dir} ${x.name} ${x.tf} ${x.Rnet >= 0 ? '+' : ''}${x.Rnet.toFixed(2)}R`; body = `${x.win ? 'Win' : 'Loss'}: ${x.reason}.`; }
      else if (x.status === 'CANCELLED' && x.alerted && before === 'PENDING' && /other side|same minute/.test(x.reason || '')) { title = `[ZONE] CANCEL ${x.dir} ${x.name} ${x.tf}`; body = `Remove the limit at ${f(x.entry)}: ${x.reason}.`; }
      if (!title) return;
      console.log(new Date().toISOString(), title);
      push(title, body + '\nForward test, educational, not financial advice.', x.status === 'CLOSED' ? (x.win ? 'white_check_mark' : 'x') : 'bell');
    },
  });
  // markets must exist before the log's zone memory is restored, so restore after startLive seeds them
  let j = null;
  if (LOG_DIR) { try { j = JSON.parse(fs.readFileSync(path.join(LOG_DIR, 'ZONE.json'), 'utf8')); engine.restoreSignals(j.signals || []); engine._usedMeta = j.meta && j.meta.used; if (j.meta && j.meta.lastT) engine.lastT = j.meta.lastT; if (j.meta && j.meta.cancelled) engine.cancelled = j.meta.cancelled; console.log('ZONE restored', (j.signals || []).length, 'signals'); } catch (e) { console.log('ZONE no earlier log:', e.code || e.message); } }
  if (!j || !j.meta) engine.createFrom = Math.floor(Date.now() / 1000) - 60; // first start: nothing back-filled
  logged.push({ v, engine });
  const feed = new M.DerivFeed({ onStatus: (st) => console.log('ZONE feed:', st) });
  try { await feed.connect(); } catch (e) { console.log('ZONE connect failed, will retry:', e.message); }
  Z.startLive(engine, feed, { log: (m) => console.log('ZONE', m) }).then(() => { console.log('ZONE scanning', Z.MARKETS.length, 'market'); saveLogs(); })
    .catch((e) => console.log('ZONE failed:', e.message));
}

main().catch((e) => { console.error(e); process.exit(1); });

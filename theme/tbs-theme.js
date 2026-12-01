/* TradesbySci theme switch: light / dark, remembered in localStorage (key tbs.theme, shared by
   every page on this site), defaulting to the device setting. Also recolours the
   lightweight-charts canvases, which CSS can't reach. Visual only: it never touches the engine,
   signals, robot or any rt./twm storage key. Inlined into every page by tools/apply-theme.js. */
(function () {
  var KEY = 'tbs.theme', root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function saved() { try { var v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch (e) { return null; } }
  var theme = saved() || (mq && mq.matches ? 'dark' : 'light');
  root.setAttribute('data-theme', theme);

  // Chart colours per theme. Keys are the colours the pages pass to lightweight-charts.
  var P = {
    light: { bg: '#FFFFFF', text: '#5A5A74', grid: '#F2EDE5', border: 'rgba(24,24,44,0.12)', cross: '#8888A0' },
    dark: { bg: '#1C1C31', text: '#B7B5C8', grid: '#25253D', border: 'rgba(251,248,244,0.12)', cross: '#8888A0' }
  };
  var MAP = {
    light: { '#22c55e': '#2F9A7E', '#f43f5e': '#D9604A', '#f8fafc': '#18182C', '#e2e8f0': '#18182C', '#60a5fa': '#7468C6', '#a78bfa': '#8B7FD4', '#d946ef': '#E8735A', '#22d3ee': '#3FA7B5', '#f5b942': '#B8924F', 'rgba(217,70,239,.35)': 'rgba(232,115,90,0.28)', 'rgba(217,70,239,0)': 'rgba(232,115,90,0)' },
    dark: { '#22c55e': '#6FD0B4', '#f43f5e': '#F0907A', '#f8fafc': '#FBF8F4', '#e2e8f0': '#FBF8F4', '#60a5fa': '#A79CE8', '#a78bfa': '#A79CE8', '#d946ef': '#F0907A', '#22d3ee': '#7FD3DE', '#f5b942': '#D9BC84', 'rgba(217,70,239,.35)': 'rgba(240,144,122,0.30)', 'rgba(217,70,239,0)': 'rgba(240,144,122,0)' }
  };
  function mapC(c) { if (typeof c !== 'string') return c; var m = MAP[theme][c.toLowerCase().replace(/\s+/g, '')]; return m || c; }
  function mapO(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
    var r = {}; for (var k in o) { var v = o[k]; r[k] = /color/i.test(k) ? mapC(v) : (v && typeof v === 'object' && !Array.isArray(v) ? mapO(v) : v); }
    return r;
  }
  function merge(a, b) { var r = {}, k; for (k in a) r[k] = a[k]; for (k in b) r[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && r[k] && typeof r[k] === 'object') ? merge(r[k], b[k]) : b[k]; return r; }
  function chartLook() {
    var p = P[theme];
    return { layout: { background: { type: 'solid', color: p.bg }, textColor: p.text }, grid: { vertLines: { color: p.grid }, horzLines: { color: p.grid } },
      rightPriceScale: { borderColor: p.border }, leftPriceScale: { borderColor: p.border }, timeScale: { borderColor: p.border },
      crosshair: { vertLine: { color: p.cross, labelBackgroundColor: theme === 'dark' ? '#2C2C48' : '#18182C' }, horzLine: { color: p.cross, labelBackgroundColor: theme === 'dark' ? '#2C2C48' : '#18182C' } } };
  }
  var charts = [], items = [];
  function track(obj, opts) { var it = { o: obj, opts: opts || {} }; items.push(it); return it; }
  function wrapSeries(s, opts) {
    var it = track(s, opts);
    var ap = s.applyOptions; s.applyOptions = function (o) { it.opts = merge(it.opts, o || {}); return ap.call(s, mapO(o)); };
    if (s.createPriceLine) { var cp = s.createPriceLine; s.createPriceLine = function (o) { var pl = cp.call(s, mapO(o)); var pit = track(pl, o); pit.parent = s; var pap = pl.applyOptions; pl.applyOptions = function (x) { pit.opts = merge(pit.opts, x || {}); return pap.call(pl, mapO(x)); }; pl.__tbsAp = pap; return pl; }; }
    if (s.removePriceLine) { var rp = s.removePriceLine; s.removePriceLine = function (pl) { items = items.filter(function (i) { return i.o !== pl; }); return rp.call(s, pl); }; }
    if (s.setMarkers) { var sm = s.setMarkers; s.setMarkers = function (m) { it.markers = m; return sm.call(s, (m || []).map(mapO)); }; it.sm = sm; }
    it.ap = ap;
    return s;
  }
  function patch() {
    var LW = window.LightweightCharts;
    if (!LW || !LW.createChart || LW.__tbs) return;
    // The library's export object is read-only, so put a copy with a wrapped createChart in its place.
    var NS = {}; for (var k in LW) NS[k] = LW[k];
    NS.__tbs = true; window.LightweightCharts = NS;
    var cc = LW.createChart;
    NS.createChart = function (el, opts) {
      var ch = cc.call(LW, el, merge(opts || {}, chartLook()));
      charts.push(ch);
      ['addCandlestickSeries', 'addLineSeries', 'addAreaSeries', 'addHistogramSeries', 'addBarSeries', 'addBaselineSeries'].forEach(function (fn) {
        if (!ch[fn]) return; var f = ch[fn];
        ch[fn] = function (o) { return wrapSeries(f.call(ch, mapO(o)), o); };
      });
      var rm = ch.remove; ch.remove = function () { charts = charts.filter(function (c) { return c !== ch; }); return rm.apply(ch, arguments); };
      return ch;
    };
  }
  function recolour() {
    charts.forEach(function (c) { try { c.applyOptions(chartLook()); } catch (e) {} });
    items.forEach(function (it) {
      try {
        if (it.ap) { it.ap.call(it.o, mapO(it.opts)); if (it.sm && it.markers) it.sm.call(it.o, it.markers.map(mapO)); }
        else if (it.o.__tbsAp) it.o.__tbsAp.call(it.o, mapO(it.opts));
      } catch (e) {}
    });
  }
  function setMeta() { var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', theme === 'dark' ? '#12121F' : '#FBF8F4'); }
  function apply(t, store) {
    theme = t; root.setAttribute('data-theme', t); setMeta(); recolour();
    if (store) { try { localStorage.setItem(KEY, t); } catch (e) {} }
    var b = document.querySelector('.tbs-toggle'); if (b) { b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'); b.title = b.getAttribute('aria-label'); }
  }
  patch();
  if (mq && mq.addEventListener) mq.addEventListener('change', function (e) { if (!saved()) apply(e.matches ? 'dark' : 'light', false); });
  window.addEventListener('storage', function (e) { if (e.key === KEY && (e.newValue === 'dark' || e.newValue === 'light')) apply(e.newValue, false); });
  function mount() {
    patch(); setMeta();
    var row = document.querySelector('header.top .row'); if (!row || row.querySelector('.tbs-toggle')) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'tbs-toggle';
    b.innerHTML = '<svg class="moon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.2M12 19.8V22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2 12h2.2M19.8 12H22M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
    b.addEventListener('click', function () { apply(theme === 'dark' ? 'light' : 'dark', true); });
    row.appendChild(b); apply(theme, false);
  }
  window.TBSTheme = { get: function () { return theme; }, set: function (t) { apply(t, true); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();

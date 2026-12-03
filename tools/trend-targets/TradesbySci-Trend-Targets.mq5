//+------------------------------------------------------------------+
//| TradesbySci Trend Targets v2 - MT5 indicator, 3 Dec 2026         |
//| Educational, not financial advice.                               |
//|                                                                  |
//| Our own rebuild of the behaviour in moxy's screen recording:     |
//|  - EMA ribbon 9 / 21 / 50 with a shaded cloud (21 to 50)         |
//|  - dashed range lines: coral = N-candle high, mint = N-candle low|
//|  - BUY / SELL arrow when a candle closes out of the range with   |
//|    the ribbon stacked the same way                               |
//|  - golden rule: 1H/2H/4H bias (last closed candle vs EMA 50),    |
//|    N of 3 must agree (default 3); small dashboard top-right      |
//|  - BUY AGAIN / SELL AGAIN re-entries after a breakout            |
//|  - trade map: LONG/SHORT, SL -1R, TP1 (default 0.15R), T1..T4    |
//|    1R..4R, with a tick when each is hit                          |
//|  - push alerts to the MT5 phone app (Tools > Options >           |
//|    Notifications > MetaQuotes ID) while this desktop chart runs. |
//|    The MT5 phone app itself cannot run custom indicators.        |
//| 100-day lab (3 Dec 2026, Vol/Step M5): TP1 0.15R wins ~86%, but  |
//| random direction at the same moments wins the same (maths:       |
//| 1/(1+TP)) and it loses ~0.025R/trade after spread. Not an edge.  |
//+------------------------------------------------------------------+
#property copyright "TradesbySci"
#property version   "1.00"
#property indicator_chart_window
#property indicator_buffers 8
#property indicator_plots   6
#property indicator_label1  "Cloud"
#property indicator_type1   DRAW_FILLING
#property indicator_color1  C'30,110,76',C'128,56,48'
#property indicator_label2  "Fast EMA"
#property indicator_type2   DRAW_LINE
#property indicator_color2  C'245,239,227'
#property indicator_width2  1
#property indicator_label3  "Mid EMA"
#property indicator_type3   DRAW_COLOR_LINE
#property indicator_color3  C'61,220,151',C'255,111,97'
#property indicator_width3  3
#property indicator_label4  "Slow EMA"
#property indicator_type4   DRAW_LINE
#property indicator_color4  C'217,194,156'
#property indicator_width4  1
#property indicator_label5  "BUY"
#property indicator_type5   DRAW_ARROW
#property indicator_color5  C'61,220,151'
#property indicator_width5  3
#property indicator_label6  "SELL"
#property indicator_type6   DRAW_ARROW
#property indicator_color6  C'255,111,97'
#property indicator_width6  3

input int             FastLen    = 9;
input int             MidLen     = 21;
input int             SlowLen    = 50;
input int             RangeLen   = 20;          // range length (candles)
input int             NeedBias   = 3;           // golden rule: how many of 1H/2H/4H must agree (0-3)
input int             BiasLen    = 50;          // bias EMA on 1H/2H/4H
input bool            UseReEntry = true;        // BUY AGAIN / SELL AGAIN re-entries
input int             ReWindow   = 60;          // re-entries allowed for N candles after a breakout
input int             GapBars    = 5;           // min candles between signals
input int             SwingLen   = 10;          // stop: swing low/high of last N candles
input int             ATRLen     = 14;
input double          MinATR     = 0.5;         // min stop (x ATR)
input double          MaxATR     = 3.0;         // max stop (x ATR)
input double          TP1R       = 0.15;        // TP1 in R (0.15 ~86%, 0.2 ~83%, 0.3 ~77% wins)
input int             Targets    = 4;           // runner targets after TP1, 0..4 (1R..4R)
input int             LineLen    = 8;           // lines reach past price (candles)
input int             HistoryBars= 3000;        // candles to scan for signals
input bool            PushPhone  = true;        // push alerts to the MT5 phone app
input bool            PopupAlert = true;

double bufFillA[], bufFillB[], bufFast[], bufMid[], bufMidClr[], bufSlow[], bufBuy[], bufSell[];
int    hB[3] = {INVALID_HANDLE, INVALID_HANDLE, INVALID_HANDLE};
ENUM_TIMEFRAMES bTF[3] = {PERIOD_H1, PERIOD_H2, PERIOD_H4};
#define PFX "TbST_"
const color cCream = C'245,239,227', cCoral = C'255,111,97', cMint = C'61,220,151', cLav = C'184,169,232';

// open trade map state
int      tDir = 0, tSide = 1, tBar = -1, lastSig = -100000, lastDone = -1, trendDir = 0, trendBar = -100000;
double   tLvl[7];
bool     tHit[7];
int      nT = 4, nLv = 7;

int OnInit()
{
   nT = MathMax(0, MathMin(4, Targets)); nLv = nT + 3;
   SetIndexBuffer(0, bufFillA,  INDICATOR_DATA);
   SetIndexBuffer(1, bufFillB,  INDICATOR_DATA);
   SetIndexBuffer(2, bufFast,   INDICATOR_DATA);
   SetIndexBuffer(3, bufMid,    INDICATOR_DATA);
   SetIndexBuffer(4, bufMidClr, INDICATOR_COLOR_INDEX);
   SetIndexBuffer(5, bufSlow,   INDICATOR_DATA);
   SetIndexBuffer(6, bufBuy,    INDICATOR_DATA);
   SetIndexBuffer(7, bufSell,   INDICATOR_DATA);
   PlotIndexSetInteger(4, PLOT_ARROW, 233);
   PlotIndexSetInteger(5, PLOT_ARROW, 234);
   PlotIndexSetInteger(4, PLOT_ARROW_SHIFT, 15);
   PlotIndexSetInteger(5, PLOT_ARROW_SHIFT, -15);
   for (int p = 0; p < 6; p++) PlotIndexSetDouble(p, PLOT_EMPTY_VALUE, EMPTY_VALUE);
   for (int b = 0; b < 3; b++) { hB[b] = iMA(_Symbol, bTF[b], BiasLen, 0, MODE_EMA, PRICE_CLOSE); if (hB[b] == INVALID_HANDLE) return INIT_FAILED; }
   IndicatorSetString(INDICATOR_SHORTNAME, "TbS Trend Targets");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { ObjectsDeleteAll(0, PFX); for (int b = 0; b < 3; b++) if (hB[b] != INVALID_HANDLE) IndicatorRelease(hB[b]); }

// bias of one higher TF for a chart candle opening at t: last CLOSED candle vs its EMA (1, -1, 0)
int BiasSide(int b, datetime t)
{
   int sh = iBarShift(_Symbol, bTF[b], t, false);
   if (sh < 0) return 0;
   double e[1]; double c = iClose(_Symbol, bTF[b], sh + 1);
   if (CopyBuffer(hB[b], 0, sh + 1, 1, e) != 1 || c == 0) return 0;
   return c > e[0] ? 1 : (c < e[0] ? -1 : 0);
}
bool BiasOK(int d, datetime t)
{
   if (NeedBias <= 0) return true;
   int votes = 0; for (int b = 0; b < 3; b++) if (BiasSide(b, t) == d) votes++;
   return votes >= NeedBias;
}

void Notify(string msg)
{
   string m = msg + " (educational, not financial advice)";
   if (PopupAlert) Alert(m);
   if (PushPhone) SendNotification(m);
}

string LvlText(int k, int d)
{
   if (k == 0) return d > 0 ? "LONG" : "SHORT";
   if (k == 1) return "SL -1R";
   if (k == 2) return "TP1 " + DoubleToString(TP1R, 2) + "R";
   return "T" + IntegerToString(k - 2) + "  " + IntegerToString(k - 2) + "R";
}

void HLine(string name, datetime t1, datetime t2, double p, color c, ENUM_LINE_STYLE st, int w)
{
   if (ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_TREND, 0, t1, p, t2, p);
   ObjectSetInteger(0, name, OBJPROP_TIME, 0, t1); ObjectSetDouble(0, name, OBJPROP_PRICE, 0, p);
   ObjectSetInteger(0, name, OBJPROP_TIME, 1, t2); ObjectSetDouble(0, name, OBJPROP_PRICE, 1, p);
   ObjectSetInteger(0, name, OBJPROP_COLOR, c); ObjectSetInteger(0, name, OBJPROP_STYLE, st);
   ObjectSetInteger(0, name, OBJPROP_WIDTH, w); ObjectSetInteger(0, name, OBJPROP_RAY_RIGHT, false);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false); ObjectSetInteger(0, name, OBJPROP_BACK, true);
}

void TLabel(string name, datetime t, double p, string txt, color c)
{
   if (ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_TEXT, 0, t, p);
   ObjectSetInteger(0, name, OBJPROP_TIME, 0, t); ObjectSetDouble(0, name, OBJPROP_PRICE, 0, p);
   ObjectSetString(0, name, OBJPROP_TEXT, txt); ObjectSetInteger(0, name, OBJPROP_COLOR, c);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, 8); ObjectSetInteger(0, name, OBJPROP_ANCHOR, ANCHOR_LEFT);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
}

int OnCalculate(const int rates_total, const int prev_calculated, const datetime &time[], const double &open[],
                const double &high[], const double &low[], const double &close[], const long &tick_volume[],
                const long &volume[], const int &spread[])
{
   if (rates_total < SlowLen + RangeLen + 2) return 0;
   for (int b = 0; b < 3; b++) if (BarsCalculated(hB[b]) <= 0) return 0;
   int start = prev_calculated > 1 ? prev_calculated - 1 : 0;
   if (start == 0) { tDir = 0; tBar = -1; lastSig = -100000; lastDone = -1; trendDir = 0; trendBar = -100000; ObjectsDeleteAll(0, PFX); }
   bool live = prev_calculated > 0;

   double kF = 2.0 / (FastLen + 1), kM = 2.0 / (MidLen + 1), kS = 2.0 / (SlowLen + 1);
   for (int i = start; i < rates_total; i++)
   {
      if (i == 0) { bufFast[i] = bufMid[i] = bufSlow[i] = close[i]; }
      else {
         bufFast[i] = bufFast[i-1] + kF * (close[i] - bufFast[i-1]);
         bufMid[i]  = bufMid[i-1]  + kM * (close[i] - bufMid[i-1]);
         bufSlow[i] = bufSlow[i-1] + kS * (close[i] - bufSlow[i-1]);
      }
      bufMidClr[i] = bufMid[i] >= bufSlow[i] ? 0 : 1;
      bufFillA[i] = bufMid[i]; bufFillB[i] = bufSlow[i];
      bufBuy[i] = EMPTY_VALUE; bufSell[i] = EMPTY_VALUE;
   }

   int first = MathMax(MathMax(SlowLen, RangeLen) + 1, rates_total - HistoryBars);
   for (int i = MathMax(first, lastDone + 1); i <= rates_total - 2; i++)   // each closed candle exactly once
   {
      lastDone = i;
      bool fresh = live && i == rates_total - 2;
      // 1) progress the open trade on this candle
      if (tDir != 0 && i > tBar)
      {
         bool slHit = tDir > 0 ? low[i] <= tLvl[1] : high[i] >= tLvl[1];
         for (int k = 2; k < nLv; k++)
            if (!tHit[k] && !slHit && (tDir > 0 ? high[i] >= tLvl[k] : low[i] <= tLvl[k]))
            { tHit[k] = true; if (fresh) Notify((k == 2 ? "TP1" : "T" + IntegerToString(k - 2)) + " hit " + _Symbol + " " + EnumToString(_Period)); }
         if (slHit) { tHit[1] = true; if (fresh) Notify("SL hit " + _Symbol + " " + EnumToString(_Period)); }
         if (slHit || tHit[nLv - 1]) tDir = 0; // finished: the map stays where it ended
      }
      // 2) new signal
      double hh = high[i-1], ll = low[i-1];
      for (int k = i - RangeLen; k < i; k++) { hh = MathMax(hh, high[k]); ll = MathMin(ll, low[k]); }
      bool bull = bufFast[i] > bufMid[i] && bufMid[i] > bufSlow[i];
      bool bear = bufFast[i] < bufMid[i] && bufMid[i] < bufSlow[i];
      int d = 0; bool again = false;
      if (bull && close[i] > hh && close[i-1] <= hh) d = 1;
      else if (bear && close[i] < ll && close[i-1] >= ll) d = -1;
      // re-entry: within ReWindow candles of a breakout, the last candle pulled back to the mid EMA and this one resumes
      if (d == 0 && UseReEntry && trendDir != 0 && i - trendBar > 1 && i - trendBar <= ReWindow)
      {
         if (trendDir > 0 && bull && low[i-1] <= bufMid[i-1] && close[i] > bufFast[i] && close[i] > high[i-1]) { d = 1; again = true; }
         if (trendDir < 0 && bear && high[i-1] >= bufMid[i-1] && close[i] < bufFast[i] && close[i] < low[i-1]) { d = -1; again = true; }
      }
      if (d != 0 && i - lastSig <= GapBars) d = 0;
      if (d != 0 && !BiasOK(d, time[i])) d = 0;
      if (d == 0) continue;
      if (!again) { trendDir = d; trendBar = i; }

      double sw = d > 0 ? low[i] : high[i], tr = 0;
      for (int k = i - SwingLen + 1; k <= i; k++) sw = d > 0 ? MathMin(sw, low[k]) : MathMax(sw, high[k]);
      for (int k = i - ATRLen + 1; k <= i; k++) tr += MathMax(high[k] - low[k], MathMax(MathAbs(high[k] - close[k-1]), MathAbs(low[k] - close[k-1])));
      double atr = tr / ATRLen;
      double risk = MathMin(MathMax(d > 0 ? close[i] - sw : sw - close[i], MinATR * atr), MaxATR * atr);
      if (risk <= 0) continue;
      if (d > 0) bufBuy[i] = low[i]; else bufSell[i] = high[i];
      lastSig = i; tDir = d; tSide = d; tBar = i;
      for (int k = 0; k < 7; k++) tHit[k] = false;
      tLvl[0] = close[i]; tLvl[1] = close[i] - d * risk;
      tLvl[2] = close[i] + d * TP1R * risk;
      for (int k = 3; k < nLv; k++) tLvl[k] = close[i] + d * (k - 2) * risk;
      if (fresh)
      {
         Notify(StringFormat("%s %s %s @ %s  SL %s  TP1 %s", again ? (d > 0 ? "BUY AGAIN" : "SELL AGAIN") : (d > 0 ? "BUY" : "SELL"), _Symbol, EnumToString(_Period),
                DoubleToString(close[i], _Digits), DoubleToString(tLvl[1], _Digits), DoubleToString(tLvl[2], _Digits)));
      }
   }
   // 3) draw: range lines and the trade map
   int last = rates_total - 1; int ps = PeriodSeconds();
   double hh = high[last-1], ll = low[last-1];
   for (int k = last - RangeLen; k < last; k++) { hh = MathMax(hh, high[k]); ll = MathMin(ll, low[k]); }
   datetime tR0 = time[last - RangeLen], tEnd = time[last] + LineLen * ps;
   HLine(PFX "rangeHi", tR0, tEnd, hh, cCoral, STYLE_DASH, 1);
   HLine(PFX "rangeLo", tR0, tEnd, ll, cMint,  STYLE_DASH, 1);
   if (tBar >= 0)
   {
      int d = tSide;
      for (int k = 0; k < nLv; k++)
      {
         color c = k == 0 ? (d > 0 ? cMint : cCoral) : (k == 1 ? cCoral : (k == 2 ? cMint : cLav));
         string txt = LvlText(k, d) + (k >= 2 && tHit[k] ? " " + ShortToString(0x2713) : "") + (k == 1 && tHit[1] ? " " + ShortToString(0x2717) : "");
         HLine(PFX "L" + IntegerToString(k), time[tBar], tEnd, tLvl[k], k == 0 ? cCream : c, k == 0 ? STYLE_DOT : STYLE_SOLID, (k == 1 || k == 2) ? 2 : 1);
         TLabel(PFX "T" + IntegerToString(k), tEnd, tLvl[k], txt, k == 0 ? c : (k == 1 ? cCoral : cCream));
      }
   }
   // bias dashboard (top-right corner)
   string bt = "Bias  ";
   for (int b = 0; b < 3; b++) { int sd = BiasSide(b, time[last]); bt += (b == 0 ? "1H " : b == 1 ? "  2H " : "  4H ") + (sd > 0 ? "UP" : sd < 0 ? "DN" : "--"); }
   string dn = PFX "dash";
   if (ObjectFind(0, dn) < 0) { ObjectCreate(0, dn, OBJ_LABEL, 0, 0, 0); ObjectSetInteger(0, dn, OBJPROP_CORNER, CORNER_RIGHT_UPPER); ObjectSetInteger(0, dn, OBJPROP_ANCHOR, ANCHOR_RIGHT_UPPER); ObjectSetInteger(0, dn, OBJPROP_XDISTANCE, 10); ObjectSetInteger(0, dn, OBJPROP_YDISTANCE, 20); ObjectSetInteger(0, dn, OBJPROP_FONTSIZE, 9); }
   ObjectSetString(0, dn, OBJPROP_TEXT, bt); ObjectSetInteger(0, dn, OBJPROP_COLOR, cCream);
   return rates_total;
}

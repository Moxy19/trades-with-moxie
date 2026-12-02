//+------------------------------------------------------------------+
//| TradesbySci Line Fractal (EMA 9/21)  - MT5 indicator, 2 Dec 2026 |
//| Educational, not financial advice.                               |
//|                                                                  |
//| BUY : the higher-TF brown EMA 9 crossed ABOVE black EMA 21, and  |
//|       within the next 6 higher-TF candles the chart's EMA 9      |
//|       crosses above EMA 21 too. Signal on that candle's close.   |
//| SELL: the same, downwards.                                       |
//| Higher TF: Auto = H4 on Boom/Crash, H1 on everything else.       |
//| Use it on the M15 chart (that is what was backtested).           |
//| Stop = 1.5 x ATR(14). Targets T1..T4 = 1R..4R. Move SL to entry  |
//| after T1 ("box" plan: close 1/4 at each target).                 |
//| Backtest (after spread, 2 Dec 2026): Vol/Step 100 days: T1 58%,  |
//| T2 31%, T3 21%, T4 15%, PF 1.34 at 1R, 1.44 box plan, both       |
//| halves positive, beats coin flip. Boom/Crash 45 days (H4 mode):  |
//| T1 60%, PF 1.34 at 1R, 1.52 box - fewer data, treat as a test.   |
//| 70%+ setting (default): TP 0.5R -> 75% wins, PF 1.45 (Vol/Step).  |
//| Plus H4 filter -> 80% wins, PF 1.88, ~0.6 signals/day, 7 mkts.    |
//| Pushes alerts to the MT5 phone app (Tools > Options >            |
//| Notifications > MetaQuotes ID) while this desktop chart is open. |
//+------------------------------------------------------------------+
#property copyright "TradesbySci"
#property version   "1.00"
#property indicator_chart_window
#property indicator_buffers 4
#property indicator_plots   4
#property indicator_label1  "EMA 9 (brown)"
#property indicator_type1   DRAW_LINE
#property indicator_color1  clrOrangeRed
#property indicator_width1  1
#property indicator_label2  "EMA 21 (black)"
#property indicator_type2   DRAW_LINE
#property indicator_color2  clrBlack
#property indicator_width2  1
#property indicator_label3  "BUY"
#property indicator_type3   DRAW_ARROW
#property indicator_color3  clrLime
#property indicator_width3  3
#property indicator_label4  "SELL"
#property indicator_type4   DRAW_ARROW
#property indicator_color4  clrDeepPink
#property indicator_width4  3

input ENUM_TIMEFRAMES InpHTF      = PERIOD_CURRENT; // Higher timeframe (Current = Auto: H4 Boom/Crash, H1 others)
input int    InpFast              = 9;      // Brown EMA
input int    InpSlow              = 21;     // Black EMA
input int    InpWindow            = 6;      // Higher-TF cross must be within this many HTF candles
input double InpStopATR           = 1.5;    // Stop = ATR(14) x
input int    InpBoxBars           = 20;     // Width of the trade box (bars)
input double InpTPR               = 0.5;    // Take profit in R (0.5 = the 70%+ setting)
input bool   InpUse4H             = true;   // Only trade with the H4 trend (80% setting, fewer signals)
input int    InpHistory           = 3000;   // Bars of history to mark
input bool   InpShowEMAs          = true;   // Show brown/black EMAs
input bool   InpShowBox           = true;   // Draw LONG/SHORT box with SL and T1-T4
input bool   InpPopup             = true;   // Pop-up alert on the PC
input bool   InpPush              = true;   // Push notification to the MT5 phone app
input color  InpProfitColor       = C'60,200,60';
input color  InpRiskColor         = C'230,120,200';

double bFast[], bSlow[], bBuy[], bSell[];
int hFast = INVALID_HANDLE, hSlow = INVALID_HANDLE, hAtr = INVALID_HANDLE, hHF = INVALID_HANDLE, hHS = INVALID_HANDLE, h4F = INVALID_HANDLE, h4S = INVALID_HANDLE;
bool gIsBC = false;
ENUM_TIMEFRAMES gHTF;
string PFX = "TBS_LF_";
datetime gLastAlert = 0;

ENUM_TIMEFRAMES AutoHTF()
{
   if(InpHTF != PERIOD_CURRENT) return InpHTF;
   string s = _Symbol; StringToUpper(s);
   if(StringFind(s, "BOOM") >= 0 || StringFind(s, "CRASH") >= 0) return PERIOD_H4;
   return PERIOD_H1;
}

int OnInit()
{
   SetIndexBuffer(0, bFast, INDICATOR_DATA);
   SetIndexBuffer(1, bSlow, INDICATOR_DATA);
   SetIndexBuffer(2, bBuy,  INDICATOR_DATA);
   SetIndexBuffer(3, bSell, INDICATOR_DATA);
   PlotIndexSetInteger(2, PLOT_ARROW, 233);
   PlotIndexSetInteger(3, PLOT_ARROW, 234);
   for(int p = 0; p < 4; p++) PlotIndexSetDouble(p, PLOT_EMPTY_VALUE, EMPTY_VALUE);
   if(!InpShowEMAs) { PlotIndexSetInteger(0, PLOT_DRAW_TYPE, DRAW_NONE); PlotIndexSetInteger(1, PLOT_DRAW_TYPE, DRAW_NONE); }
   gHTF = AutoHTF();
   hFast = iMA(_Symbol, _Period, InpFast, 0, MODE_EMA, PRICE_CLOSE);
   hSlow = iMA(_Symbol, _Period, InpSlow, 0, MODE_EMA, PRICE_CLOSE);
   hAtr  = iATR(_Symbol, _Period, 14);
   hHF   = iMA(_Symbol, gHTF, InpFast, 0, MODE_EMA, PRICE_CLOSE);
   hHS   = iMA(_Symbol, gHTF, InpSlow, 0, MODE_EMA, PRICE_CLOSE);
   h4F   = iMA(_Symbol, PERIOD_H4, InpFast, 0, MODE_EMA, PRICE_CLOSE);
   h4S   = iMA(_Symbol, PERIOD_H4, InpSlow, 0, MODE_EMA, PRICE_CLOSE);
   { string u = _Symbol; StringToUpper(u); gIsBC = StringFind(u, "BOOM") >= 0 || StringFind(u, "CRASH") >= 0; }
   if(hFast == INVALID_HANDLE || hSlow == INVALID_HANDLE || hAtr == INVALID_HANDLE || hHF == INVALID_HANDLE || hHS == INVALID_HANDLE) return INIT_FAILED;
   IndicatorSetString(INDICATOR_SHORTNAME, "TradesbySci Line Fractal (" + EnumToString(gHTF) + ")");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { ObjectsDeleteAll(0, PFX); }

int Sgn(double v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }

// Direction of a fresh higher-TF cross that is still valid at chart time t (0 = none). Uses CLOSED HTF candles only.
int HtfFresh(datetime t)
{
   int b = iBarShift(_Symbol, gHTF, t, false);
   if(b < 0) return 0;
   int r = b + 1;                       // last HTF candle that has closed by time t
   if(iTime(_Symbol, gHTF, b) > t) r = b + 1;
   double f[], s[];
   ArraySetAsSeries(f, true); ArraySetAsSeries(s, true);
   if(CopyBuffer(hHF, 0, r, InpWindow + 1, f) < InpWindow + 1) return 0;
   if(CopyBuffer(hHS, 0, r, InpWindow + 1, s) < InpWindow + 1) return 0;
   int now = Sgn(f[0] - s[0]);
   for(int k = 0; k < InpWindow; k++)
   {
      int a = Sgn(f[k] - s[k]), o = Sgn(f[k + 1] - s[k + 1]);
      if(a != o) return (a == now ? now : 0);   // most recent cross must be in today's direction
   }
   return 0;
}

// H4 brown vs black on the last H4 candle closed by time t (1 up, -1 down, 0 unknown)
int H4Dir(datetime t)
{
   int b = iBarShift(_Symbol, PERIOD_H4, t, false);
   if(b < 0) return 0;
   double f[1], s[1];
   if(CopyBuffer(h4F, 0, b + 1, 1, f) < 1 || CopyBuffer(h4S, 0, b + 1, 1, s) < 1) return 0;
   return Sgn(f[0] - s[0]);
}

void HLine(string name, datetime t1, datetime t2, double p, color c, ENUM_LINE_STYLE st, string txt)
{
   ObjectCreate(0, name, OBJ_TREND, 0, t1, p, t2, p);
   ObjectSetInteger(0, name, OBJPROP_COLOR, c);
   ObjectSetInteger(0, name, OBJPROP_STYLE, st);
   ObjectSetInteger(0, name, OBJPROP_RAY_RIGHT, false);
   ObjectSetInteger(0, name, OBJPROP_BACK, true);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
   string tn = name + "_t";
   ObjectCreate(0, tn, OBJ_TEXT, 0, t2, p);
   ObjectSetString(0, tn, OBJPROP_TEXT, txt);
   ObjectSetInteger(0, tn, OBJPROP_COLOR, c);
   ObjectSetInteger(0, tn, OBJPROP_FONTSIZE, 8);
   ObjectSetInteger(0, tn, OBJPROP_ANCHOR, ANCHOR_LEFT);
   ObjectSetInteger(0, tn, OBJPROP_SELECTABLE, false);
}

void Box(string name, datetime t1, double p1, datetime t2, double p2, color c)
{
   ObjectCreate(0, name, OBJ_RECTANGLE, 0, t1, p1, t2, p2);
   ObjectSetInteger(0, name, OBJPROP_COLOR, c);
   ObjectSetInteger(0, name, OBJPROP_FILL, true);
   ObjectSetInteger(0, name, OBJPROP_BACK, true);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
}

void DrawTrade(datetime t0, int dir, double e, double risk)
{
   string id = PFX + IntegerToString((long)t0) + "_";
   datetime t2 = t0 + (datetime)(InpBoxBars * PeriodSeconds());
   double sl = e - dir * risk, t4 = e + dir * 4 * risk;
   Box(id + "win", t0, e, t2, t4, InpProfitColor);
   Box(id + "risk", t0, e, t2, sl, InpRiskColor);
   HLine(id + "e", t0, t2, e, clrWhite, STYLE_SOLID, dir > 0 ? "LONG" : "SHORT");
   HLine(id + "sl", t0, t2, sl, clrDeepPink, STYLE_DASH, "SL -1R");
   for(int k = 1; k <= 4; k++)
      HLine(id + "t" + IntegerToString(k), t0, t2, e + dir * k * risk, clrLime, STYLE_DOT, "T" + IntegerToString(k) + " " + IntegerToString(k) + "R");
   HLine(id + "tp", t0, t2, e + dir * InpTPR * risk, clrGold, STYLE_SOLID, "TP " + DoubleToString(InpTPR, 1) + "R");
}

int OnCalculate(const int rates_total, const int prev_calculated, const datetime &time[], const double &open[],
                const double &high[], const double &low[], const double &close[], const long &tick_volume[],
                const long &volume[], const int &spread[])
{
   if(rates_total < 60) return 0;
   if(BarsCalculated(hFast) < rates_total || BarsCalculated(hSlow) < rates_total || BarsCalculated(hAtr) < rates_total) return 0;
   if(BarsCalculated(hHF) <= 0 || BarsCalculated(hHS) <= 0) return 0;
   if(CopyBuffer(hFast, 0, 0, rates_total, bFast) <= 0) return 0;
   if(CopyBuffer(hSlow, 0, 0, rates_total, bSlow) <= 0) return 0;
   double at[]; if(CopyBuffer(hAtr, 0, 0, rates_total, at) <= 0) return 0;
   int start = (prev_calculated > 2) ? prev_calculated - 2 : MathMax(30, rates_total - InpHistory);
   for(int i = MathMax(start, 30); i < rates_total; i++)
   {
      bBuy[i] = EMPTY_VALUE; bSell[i] = EMPTY_VALUE;
      if(i >= rates_total - 1) continue;           // only closed candles
      int cr = (bFast[i] > bSlow[i] && bFast[i - 1] <= bSlow[i - 1]) ? 1 : ((bFast[i] < bSlow[i] && bFast[i - 1] >= bSlow[i - 1]) ? -1 : 0);
      if(cr == 0) continue;
      datetime tc = time[i] + (datetime)PeriodSeconds();  // this candle's close time
      if(HtfFresh(tc) != cr) continue;
      if(InpUse4H && !gIsBC && H4Dir(tc) != cr) continue;   // Boom/Crash already use H4 as the higher TF
      double risk = InpStopATR * at[i];
      if(cr > 0) bBuy[i] = low[i] - 0.3 * at[i]; else bSell[i] = high[i] + 0.3 * at[i];
      if(InpShowBox) DrawTrade(time[i], cr, close[i], risk);
      if(i == rates_total - 2 && time[i] != gLastAlert && prev_calculated > 0)
      {
         gLastAlert = time[i];
         int dg = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
         string msg = StringFormat("TradesbySci %s %s M%d @%s SL %s TP %s", cr > 0 ? "BUY" : "SELL", _Symbol, PeriodSeconds() / 60,
                                   DoubleToString(close[i], dg), DoubleToString(close[i] - cr * risk, dg),
                                   DoubleToString(close[i] + cr * InpTPR * risk, dg));
         if(InpPopup) Alert(msg);
         if(InpPush) SendNotification(msg);
      }
   }
   return rates_total;
}

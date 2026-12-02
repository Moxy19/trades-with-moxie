//+------------------------------------------------------------------+
//| TradesbySciAutoTrader.mq5                     2 Dec 2026         |
//| Takes the live TradesbySci / Royal Trades signals and trades     |
//| them on your MT5 account by itself, while your PC and MT5 are on.|
//|                                                                  |
//| Educational software, not financial advice. Automated trading    |
//| can lose money fast. Run it on a DEMO account first.             |
//|                                                                  |
//| Where the signals come from: the always-on GitHub engine sends   |
//| every new synthetics signal to your phone-alert topic on ntfy.sh.|
//| The last line of each alert is a robot code (RTBOT|...). This EA |
//| reads that topic every few seconds, so no server on your PC and  |
//| no paid token is needed.                                         |
//|                                                                  |
//| Setup (once):                                                    |
//| 1. MT5 > Tools > Options > Expert Advisors: tick "Allow algo      |
//|    trading" and "Allow WebRequest for listed URL", add            |
//|    https://ntfy.sh                                               |
//| 2. Put this file in File > Open Data Folder > MQL5 > Experts,     |
//|    open it in MetaEditor and press Compile.                      |
//| 3. Drag the EA onto ONE chart (any symbol), paste your alert      |
//|    topic into "Signal topic", pick the strategy, press OK.       |
//| 4. Use the START / STOP and CLOSE ALL buttons on the chart.       |
//| MT5 must stay open (PC awake, or a VPS) for the robot to trade.  |
//|                                                                  |
//| Trade plan (your 3-position plan): each signal opens up to 3     |
//| positions, nothing moves before TP1. At TP1 positions 1-2 move   |
//| their stop to TP1, position 3 to halfway entry/TP1. Then all     |
//| trail TrailDistR behind the best price once it is TrailFromR in  |
//| profit, up to TP2 (or MaxTargetR when the signal has no TP2).    |
//+------------------------------------------------------------------+
#property copyright "TradesbySci"
#property version   "1.00"
#property strict
#include <Trade\Trade.mqh>

enum StrategyT { S_V143 = 0, S_V1111 = 1, S_V1141 = 2, S_V1151 = 3, S_V116 = 4, S_SCI = 5, S_SCI2 = 6, S_ALL = 7 };
enum LotModeT  { LOT_FIXED = 0, LOT_RISK_PERCENT = 1 };
enum DirT      { DIR_BOTH = 0, DIR_BUY = 1, DIR_SELL = 2 };

input string    SignalTopic      = "";              // Signal topic (your ntfy phone-alert topic)
input StrategyT Strategy         = S_V143;          // Strategy to copy
input LotModeT  LotMode          = LOT_FIXED;       // Fixed lot, or lot from % risk
input double    FixedLot         = 0.01;            // Lot per position (Fixed lot mode)
input double    RiskPercent      = 1.0;             // % of balance lost if all positions stop out (risk mode)
input double    MaxRiskPercent   = 5.0;             // Skip a trade whose minimum lot would risk more than this %
input int       PositionsPerTrade= 3;               // 1, 2 or 3 positions per signal
input DirT      Direction        = DIR_BOTH;        // Buy, Sell or both
input string    Grades           = "A+,A,B";        // Grades to trade
input bool      SkipRoyalty      = true;            // Skip "Royalty" markets (no proven edge)
input string    OnlySymbols      = "";              // Only these signal symbols, e.g. "1HZ25V,stpRNG" (empty = all)
input int       MaxOpenTrades    = 2;               // Max signals open at once
input int       MaxTradesPerDay  = 10;              // Max new signals a day (SAST day)
input double    MaxDailyLossPct  = 5.0;             // Stop for the day after losing this % (0 = off)
input double    DailyTargetPct   = 0;               // Stop for the day after making this % (0 = off)
input int       StartHourSAST    = 0;               // Trade from this hour (SAST)
input int       EndHourSAST      = 24;              // ... until this hour (SAST)
input int       MaxSignalAgeSec  = 300;             // Skip signals older than this
input double    MaxSlipR         = 0.3;             // Skip if price already ran this many R past the entry
input int       PendingMinutes   = 30;              // Limit-entry signals: cancel if not filled in this time
input double    TrailFromR       = 0.6;             // Start trailing once this many R in profit (0 = off)
input double    TrailDistR       = 0.3;             // Trail this many R behind the best price
input double    MaxTargetR       = 5.0;             // Take-profit when the signal has no TP2
input int       MaxHoldMinutes   = 360;             // Close a trade after this long (0 = never)
input bool      PushToPhone      = true;            // MT5 phone notification on open/close
input int       PollSeconds      = 5;               // How often to read the signal topic
input long      Magic            = 7700219;
input string    SymbolMap        = "stpRNG=Step Index;R_25=Volatility 25 Index;R_50=Volatility 50 Index;R_75=Volatility 75 Index;R_100=Volatility 100 Index;1HZ25V=Volatility 25 (1s) Index;1HZ75V=Volatility 75 (1s) Index;BOOM1000=Boom 1000 Index;CRASH1000=Crash 1000 Index;BOOM300N=Boom 300 Index;CRASH300N=Crash 300 Index;BOOM500=Boom 500 Index;CRASH500=Crash 500 Index;BOOM600=Boom 600 Index;CRASH600=Crash 600 Index;BOOM900=Boom 900 Index;CRASH900=Crash 900 Index";
input string    SymbolSuffix     = "";              // e.g. ".0" if your broker adds one

CTrade trade;
string g_mapFrom[], g_mapTo[];
string g_done[];
string g_since = "15m";
string g_log[];
bool   g_running = true, g_halted = false;
string g_haltWhy = "";
int    g_dayKey = 0, g_dayCount = 0;
double g_dayStartBal = 0;
datetime g_lastFeedOk = 0;
int    g_feedErr = 0;
string P = "TBSAT_";

string StrategyLabel()
  {
   switch(Strategy)
     {
      case S_V143:  return "v1.4.3";
      case S_V1111: return "v1.11.1";
      case S_V1141: return "v1.14.1";
      case S_V1151: return "v1.15.1";
      case S_V116:  return "v1.16";
      case S_SCI:   return "Sci";
      case S_SCI2:  return "Sci2";
     }
   return "ALL";
  }

//+------------------------------------------------------------------+
int OnInit()
  {
   string pairs[]; int n = StringSplit(SymbolMap, ';', pairs);
   ArrayResize(g_mapFrom, n); ArrayResize(g_mapTo, n);
   for(int i = 0; i < n; i++)
     {
      string kv[];
      if(StringSplit(pairs[i], '=', kv) == 2) { g_mapFrom[i] = Trim(kv[0]); g_mapTo[i] = Trim(kv[1]); }
     }
   trade.SetExpertMagicNumber(Magic);
   trade.SetDeviationInPoints(100);
   NewDay();
   if(StringLen(Trim(SignalTopic)) < 4) Log("Paste your alert topic into 'Signal topic' (EA settings > Inputs)");
   Log("Robot ready: " + StrategyLabel() + (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO ? " on DEMO" : " on REAL account"));
   EventSetTimer(1);
   DrawPanel();
   return(INIT_SUCCEEDED);
  }
void OnDeinit(const int reason) { EventKillTimer(); ObjectsDeleteAll(0, P); Comment(""); }

string Trim(string s) { StringTrimLeft(s); StringTrimRight(s); return s; }
bool InList(const string csv, const string v)
  {
   string a[]; int n = StringSplit(csv, ',', a);
   for(int i = 0; i < n; i++) if(Trim(a[i]) == v) return true;
   return false;
  }
bool Done(const string id) { for(int i = 0; i < ArraySize(g_done); i++) if(g_done[i] == id) return true; return false; }
void MarkDone(const string id)
  {
   int n = ArraySize(g_done);
   if(n > 400) { ArrayRemove(g_done, 0, 100); n = ArraySize(g_done); }
   ArrayResize(g_done, n + 1); g_done[n] = id;
  }
void Log(const string m)
  {
   Print("TradesbySci robot: ", m);
   int n = ArraySize(g_log);
   if(n >= 6) { ArrayRemove(g_log, 0, 1); n = ArraySize(g_log); }
   ArrayResize(g_log, n + 1);
   MqlDateTime t; TimeToStruct(TimeGMT() + 2 * 3600, t);
   g_log[n] = StringFormat("%02d:%02d %s", t.hour, t.min, m);
  }
void Notify(const string m) { if(PushToPhone) SendNotification("TradesbySci robot: " + m); }

string MapSymbol(const string sym)
  {
   for(int i = 0; i < ArraySize(g_mapFrom); i++) if(g_mapFrom[i] == sym) return g_mapTo[i] + SymbolSuffix;
   return "";
  }

int SastDay() { return (int)((TimeGMT() + 2 * 3600) / 86400); }
int SastHour() { return (int)(((TimeGMT() + 2 * 3600) % 86400) / 3600); }
void NewDay()
  {
   int k = SastDay(); if(k == g_dayKey) return;
   g_dayKey = k; g_dayCount = 0; g_halted = false; g_haltWhy = "";
   g_dayStartBal = AccountInfoDouble(ACCOUNT_BALANCE);
  }
double PnlToday()
  {
   datetime from = (datetime)((long)g_dayKey * 86400 - 2 * 3600) + (TimeTradeServer() - TimeGMT());
   double s = 0;
   if(HistorySelect(from, TimeTradeServer() + 60))
      for(int i = HistoryDealsTotal() - 1; i >= 0; i--)
        {
         ulong d = HistoryDealGetTicket(i); if(d == 0) continue;
         if(HistoryDealGetInteger(d, DEAL_MAGIC) != Magic) continue;
         s += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_COMMISSION) + HistoryDealGetDouble(d, DEAL_SWAP);
        }
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i); if(t == 0 || PositionGetInteger(POSITION_MAGIC) != Magic) continue;
      s += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
     }
   return s;
  }

// Comment on every robot position/order: "TBS:<id>:<leg>"
string IdOf(const string comment)
  {
   string p[]; if(StringSplit(comment, ':', p) < 3 || p[0] != "TBS") return "";
   return p[1];
  }
int LegOf(const string comment) { string p[]; if(StringSplit(comment, ':', p) < 3) return 0; return (int)StringToInteger(p[2]); }
int OpenTradeCount()
  {
   string seen = "|"; int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i); if(t == 0 || PositionGetInteger(POSITION_MAGIC) != Magic) continue;
      string id = IdOf(PositionGetString(POSITION_COMMENT));
      if(id != "" && StringFind(seen, "|" + id + "|") < 0) { seen += id + "|"; n++; }
     }
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i); if(t == 0 || OrderGetInteger(ORDER_MAGIC) != Magic) continue;
      string id = IdOf(OrderGetString(ORDER_COMMENT));
      if(id != "" && StringFind(seen, "|" + id + "|") < 0) { seen += id + "|"; n++; }
     }
   return n;
  }

double NormLot(const string s, double lot)
  {
   double mn = SymbolInfoDouble(s, SYMBOL_VOLUME_MIN), mx = SymbolInfoDouble(s, SYMBOL_VOLUME_MAX), st = SymbolInfoDouble(s, SYMBOL_VOLUME_STEP);
   if(st <= 0) st = mn;
   lot = MathFloor(lot / st + 1e-9) * st;
   if(lot < mn) lot = mn;
   if(lot > mx) lot = mx;
   return NormalizeDouble(lot, 8);
  }
double LossPerLot(const string s, double dist)
  {
   double tv = SymbolInfoDouble(s, SYMBOL_TRADE_TICK_VALUE_LOSS), ts = SymbolInfoDouble(s, SYMBOL_TRADE_TICK_SIZE);
   if(tv <= 0) tv = SymbolInfoDouble(s, SYMBOL_TRADE_TICK_VALUE);
   if(tv <= 0 || ts <= 0) return 0;
   return dist / ts * tv;
  }

// Per-position plan, kept in terminal global variables so it survives an MT5 restart
string GvKey(ulong posId, const string k) { return "TBS_" + IntegerToString((long)posId) + "_" + k; }
void   GvSet(ulong posId, const string k, double v) { GlobalVariableSet(GvKey(posId, k), v); }
double GvGet(ulong posId, const string k) { return GlobalVariableCheck(GvKey(posId, k)) ? GlobalVariableGet(GvKey(posId, k)) : 0; }

//+------------------------------------------------------------------+
void OnTimer()
  {
   NewDay();
   Manage();
   static datetime lastPoll = 0;
   if(TimeLocal() - lastPoll >= MathMax(2, PollSeconds)) { lastPoll = TimeLocal(); Poll(); }
   DrawPanel();
  }

void Poll()
  {
   string topic = Trim(SignalTopic);
   if(StringLen(topic) < 4) return;
   string url = "https://ntfy.sh/" + topic + "/json?poll=1&since=" + g_since;
   char body[], res[]; string hdr;
   ResetLastError();
   int code = WebRequest("GET", url, "", 8000, body, res, hdr);
   if(code != 200)
     {
      g_feedErr++;
      if(g_feedErr == 1 || g_feedErr % 60 == 0)
         Log(code == -1 ? "Can't reach ntfy.sh: add https://ntfy.sh in Tools > Options > Expert Advisors" : "Signal feed error " + IntegerToString(code));
      return;
     }
   g_feedErr = 0; g_lastFeedOk = TimeLocal();
   string text = CharArrayToString(res, 0, WHOLE_ARRAY, CP_UTF8);
   string lines[]; int n = StringSplit(text, '\n', lines);
   for(int i = 0; i < n; i++)
     {
      string ln = lines[i];
      if(StringFind(ln, "\"event\":\"message\"") < 0) continue;
      string id = JsonStr(ln, "id"); if(id != "") g_since = id;
      int a = StringFind(ln, "RTBOT|"); if(a < 0) continue;
      int b = StringFind(ln, "\\n", a), c = StringFind(ln, "\"", a);
      int e = (b >= 0 && (c < 0 || b < c)) ? b : c;
      if(e < 0) e = StringLen(ln);
      Handle(StringSubstr(ln, a, e - a));
     }
  }
string JsonStr(const string js, const string key)
  {
   string k = "\"" + key + "\":\""; int a = StringFind(js, k); if(a < 0) return "";
   a += StringLen(k); int b = StringFind(js, "\"", a); if(b < 0) return "";
   return StringSubstr(js, a, b - a);
  }

// RTBOT|version|id|symbol|BUY/SELL|MARKET/LIMIT|entry|sl|tp1|tp2|grade|royalty|createdAt|size
void Handle(const string line)
  {
   string f[]; if(StringSplit(line, '|', f) < 13) return;
   string ver = f[1], id = f[2], sym = f[3], dir = f[4], etype = f[5], grade = f[10];
   double entry = StringToDouble(f[6]), sl = StringToDouble(f[7]), tp1 = StringToDouble(f[8]), tp2 = StringToDouble(f[9]);
   bool royalty = f[11] == "1";
   long created = StringToInteger(f[12]);
   if(Done(id)) return;
   if(Strategy != S_ALL && ver != StrategyLabel()) return;
   MarkDone(id);
   string tag = ver + " " + dir + " " + sym + " " + grade;
   if(!g_running) { Log("Skip " + tag + ": robot stopped"); return; }
   if(g_halted) { Log("Skip " + tag + ": " + g_haltWhy); return; }
   if(OnlySymbols != "" && !InList(OnlySymbols, sym)) return;
   if(!InList(Grades, grade)) { Log("Skip " + tag + ": grade"); return; }
   if((Direction == DIR_BUY && dir != "BUY") || (Direction == DIR_SELL && dir != "SELL")) return;
   if(SkipRoyalty && royalty) { Log("Skip " + tag + ": Royalty market"); return; }
   int h = SastHour();
   if(h < StartHourSAST || h >= EndHourSAST) { Log("Skip " + tag + ": outside trading hours"); return; }
   long age = (long)TimeGMT() - created;
   if(age > MaxSignalAgeSec) { Log("Skip " + tag + ": " + IntegerToString(age) + "s old"); return; }
   if(g_dayCount >= MaxTradesPerDay) { Log("Skip " + tag + ": daily trade limit"); return; }
   if(OpenTradeCount() >= MaxOpenTrades) { Log("Skip " + tag + ": max open trades"); return; }
   string s = MapSymbol(sym);
   if(s == "" || !SymbolSelect(s, true)) { Log("Skip " + tag + ": symbol not found at broker (check SymbolMap)"); return; }
   Open(id, s, dir, etype == "LIMIT", entry, sl, tp1, tp2, tag);
  }

void Open(const string id, const string s, const string dir, bool isLimit, double entry, double sl, double tp1, double tp2, const string tag)
  {
   bool buy = dir == "BUY";
   double sgn = buy ? 1 : -1;
   int dg = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
   double risk = MathAbs(entry - sl);
   double bid = SymbolInfoDouble(s, SYMBOL_BID), ask = SymbolInfoDouble(s, SYMBOL_ASK);
   if(risk <= 0 || bid <= 0) { Log("Skip " + tag + ": bad prices"); return; }
   double t1d = MathAbs(tp1 - entry), t2d = tp2 > 0 ? MathAbs(tp2 - entry) : MaxTargetR * risk;
   if(t1d <= 0) t1d = risk;
   double px = buy ? ask : bid;
   if(!isLimit)
     {
      double ranR = sgn * ((buy ? bid : ask) - entry) / risk;
      if(MathAbs(bid - entry) < 5 * risk && ranR > MaxSlipR) { Log("Skip " + tag + ": price already " + DoubleToString(ranR, 2) + "R past entry"); return; }
     }
   else px = entry;
   int legs = MathMax(1, MathMin(3, PositionsPerTrade));
   double lpl = LossPerLot(s, risk);
   if(lpl <= 0) { Log("Skip " + tag + ": no tick value"); return; }
   double lot = LotMode == LOT_FIXED ? NormLot(s, FixedLot) : NormLot(s, AccountInfoDouble(ACCOUNT_BALANCE) * RiskPercent / 100.0 / lpl / legs);
   double bal = AccountInfoDouble(ACCOUNT_BALANCE), cap = bal * MaxRiskPercent / 100.0;
   while(legs > 1 && lpl * lot * legs > cap) legs--;
   if(lpl * lot * legs > cap) { Log("Skip " + tag + ": min lot risks " + DoubleToString(lpl * lot, 2) + " " + AccountInfoString(ACCOUNT_CURRENCY) + ", over " + DoubleToString(MaxRiskPercent, 1) + "%"); return; }
   double slP = NormalizeDouble(px - sgn * risk, dg), tpP = NormalizeDouble(px + sgn * t2d, dg);
   int ok = 0;
   for(int k = 1; k <= legs; k++)
     {
      string cm = "TBS:" + id + ":" + IntegerToString(k);
      bool r;
      if(isLimit)
        {
         datetime exp = TimeTradeServer() + PendingMinutes * 60;
         r = buy ? trade.BuyLimit(lot, NormalizeDouble(entry, dg), s, slP, tpP, ORDER_TIME_GTC, exp, cm)
                 : trade.SellLimit(lot, NormalizeDouble(entry, dg), s, slP, tpP, ORDER_TIME_GTC, exp, cm);
        }
      else r = buy ? trade.Buy(lot, s, 0, slP, tpP, cm) : trade.Sell(lot, s, 0, slP, tpP, cm);
      uint rc = trade.ResultRetcode();
      if(r && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_PLACED)) ok++;
      else { Log("Order failed " + s + ": " + trade.ResultRetcodeDescription()); break; }
     }
   if(ok > 0)
     {
      // remember the plan in R for each leg (keyed by symbol+id, read when the position appears)
      GlobalVariableSet("TBSP_" + id + "_r", risk);
      GlobalVariableSet("TBSP_" + id + "_t1", t1d);
      GlobalVariableSet("TBSP_" + id + "_t", (double)TimeGMT());
      g_dayCount++;
      string m = (isLimit ? "Limit " : "Opened ") + tag + " " + IntegerToString(ok) + " x " + DoubleToString(lot, 2) + " lot, risk " + DoubleToString(lpl * lot * ok, 2) + " " + AccountInfoString(ACCOUNT_CURRENCY);
      Log(m); Notify(m);
     }
  }

// Every second: the 3-position plan, trailing, time exit, pending expiry, daily limits
void Manage()
  {
   // pending limit orders past their time
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i); if(t == 0 || OrderGetInteger(ORDER_MAGIC) != Magic) continue;
      if(TimeTradeServer() - (datetime)OrderGetInteger(ORDER_TIME_SETUP) > PendingMinutes * 60) { trade.OrderDelete(t); Log("Limit not filled, cancelled " + OrderGetString(ORDER_SYMBOL)); }
     }
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i); if(t == 0 || PositionGetInteger(POSITION_MAGIC) != Magic) continue;
      string cm = PositionGetString(POSITION_COMMENT), id = IdOf(cm); int leg = LegOf(cm);
      string s = PositionGetString(POSITION_SYMBOL);
      bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY; double sgn = buy ? 1 : -1;
      double open = PositionGetDouble(POSITION_PRICE_OPEN), cur = PositionGetDouble(POSITION_SL), tp = PositionGetDouble(POSITION_TP);
      double r = id != "" && GlobalVariableCheck("TBSP_" + id + "_r") ? GlobalVariableGet("TBSP_" + id + "_r") : 0;
      double t1d = id != "" && GlobalVariableCheck("TBSP_" + id + "_t1") ? GlobalVariableGet("TBSP_" + id + "_t1") : 0;
      if(r <= 0) r = MathAbs(open - cur);
      if(r <= 0) continue;
      if(t1d <= 0) t1d = r;
      int dg = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
      double pt = SymbolInfoDouble(s, SYMBOL_POINT);
      double px = buy ? SymbolInfoDouble(s, SYMBOL_BID) : SymbolInfoDouble(s, SYMBOL_ASK);
      ulong pid = (ulong)PositionGetInteger(POSITION_IDENTIFIER);
      double best = MathMax(GvGet(pid, "best"), sgn * (px - open));
      GvSet(pid, "best", best);
      // time exit
      if(MaxHoldMinutes > 0 && TimeCurrent() - (datetime)PositionGetInteger(POSITION_TIME) > MaxHoldMinutes * 60)
        { trade.PositionClose(t); Log("Time exit " + s); continue; }
      double want = cur;
      if(best >= t1d)   // TP1 touched: legs 1-2 stop to TP1, leg 3 halfway
        {
         double lockD = (leg >= 3) ? t1d / 2 : t1d;
         double lockP = open + sgn * lockD;
         if(cur == 0 || sgn * (lockP - cur) > 0) want = lockP;
         if(GvGet(pid, "tp1") == 0) { GvSet(pid, "tp1", 1); if(leg == 1) { Log("TP1 hit " + s + ", stops locked"); Notify("TP1 hit " + s); } }
        }
      if(TrailFromR > 0 && best >= TrailFromR * r)
        {
         double trailP = open + sgn * (best - TrailDistR * r);
         if(sgn * (trailP - want) > 0) want = trailP;
        }
      want = NormalizeDouble(want, dg);
      if(want != cur && (cur == 0 || sgn * (want - cur) > pt))
        {
         double bid = SymbolInfoDouble(s, SYMBOL_BID), ask = SymbolInfoDouble(s, SYMBOL_ASK);
         long lvl = SymbolInfoInteger(s, SYMBOL_TRADE_STOPS_LEVEL);
         if(buy ? want < bid - lvl * pt : want > ask + lvl * pt) trade.PositionModify(t, want, tp);
        }
     }
   // daily limits
   if(!g_halted && g_dayStartBal > 0)
     {
      double pnl = PnlToday();
      if(MaxDailyLossPct > 0 && -pnl >= g_dayStartBal * MaxDailyLossPct / 100.0) { g_halted = true; g_haltWhy = "daily loss limit reached"; Log("Paused for today: " + g_haltWhy); Notify("Paused for today: " + g_haltWhy); }
      if(DailyTargetPct > 0 && pnl >= g_dayStartBal * DailyTargetPct / 100.0) { g_halted = true; g_haltWhy = "daily profit target reached"; Log("Paused for today: " + g_haltWhy); Notify("Paused for today: " + g_haltWhy); }
     }
  }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &req, const MqlTradeResult &res)
  {
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   if(HistoryDealGetInteger(trans.deal, DEAL_MAGIC) != Magic) return;
   if(HistoryDealGetInteger(trans.deal, DEAL_ENTRY) != DEAL_ENTRY_OUT) return;
   double p = HistoryDealGetDouble(trans.deal, DEAL_PROFIT) + HistoryDealGetDouble(trans.deal, DEAL_COMMISSION) + HistoryDealGetDouble(trans.deal, DEAL_SWAP);
   string m = "Closed " + HistoryDealGetString(trans.deal, DEAL_SYMBOL) + " " + (p >= 0 ? "+" : "") + DoubleToString(p, 2) + " " + AccountInfoString(ACCOUNT_CURRENCY);
   Log(m); Notify(m);
  }

void CloseAll()
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--) { ulong t = PositionGetTicket(i); if(t != 0 && PositionGetInteger(POSITION_MAGIC) == Magic) trade.PositionClose(t); }
   for(int i = OrdersTotal() - 1; i >= 0; i--) { ulong t = OrderGetTicket(i); if(t != 0 && OrderGetInteger(ORDER_MAGIC) == Magic) trade.OrderDelete(t); }
   Log("Closed all robot trades");
  }

//+------------------------------------------------------------------+
//| Panel                                                            |
//+------------------------------------------------------------------+
void Label(const string name, int x, int y, const string text, color c, int size = 9, const string font = "Segoe UI")
  {
   string n = P + name;
   if(ObjectFind(0, n) < 0)
     {
      ObjectCreate(0, n, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, n, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, n, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, n, OBJPROP_HIDDEN, true);
     }
   ObjectSetInteger(0, n, OBJPROP_XDISTANCE, x); ObjectSetInteger(0, n, OBJPROP_YDISTANCE, y);
   ObjectSetString(0, n, OBJPROP_TEXT, text); ObjectSetString(0, n, OBJPROP_FONT, font);
   ObjectSetInteger(0, n, OBJPROP_FONTSIZE, size); ObjectSetInteger(0, n, OBJPROP_COLOR, c);
  }
void Button(const string name, int x, int y, int w, int h, const string text, color bg)
  {
   string n = P + name;
   if(ObjectFind(0, n) < 0)
     {
      ObjectCreate(0, n, OBJ_BUTTON, 0, 0, 0);
      ObjectSetInteger(0, n, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, n, OBJPROP_HIDDEN, true);
     }
   ObjectSetInteger(0, n, OBJPROP_XDISTANCE, x); ObjectSetInteger(0, n, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, n, OBJPROP_XSIZE, w); ObjectSetInteger(0, n, OBJPROP_YSIZE, h);
   ObjectSetString(0, n, OBJPROP_TEXT, text); ObjectSetInteger(0, n, OBJPROP_BGCOLOR, bg);
   ObjectSetInteger(0, n, OBJPROP_COLOR, clrWhite); ObjectSetInteger(0, n, OBJPROP_FONTSIZE, 9);
   ObjectSetInteger(0, n, OBJPROP_STATE, false);
  }
void DrawPanel()
  {
   string bg = P + "bg";
   if(ObjectFind(0, bg) < 0)
     {
      ObjectCreate(0, bg, OBJ_RECTANGLE_LABEL, 0, 0, 0);
      ObjectSetInteger(0, bg, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, bg, OBJPROP_XDISTANCE, 10); ObjectSetInteger(0, bg, OBJPROP_YDISTANCE, 20);
      ObjectSetInteger(0, bg, OBJPROP_XSIZE, 330); ObjectSetInteger(0, bg, OBJPROP_YSIZE, 300);
      ObjectSetInteger(0, bg, OBJPROP_BGCOLOR, C'27,35,64'); ObjectSetInteger(0, bg, OBJPROP_BORDER_TYPE, BORDER_FLAT);
      ObjectSetInteger(0, bg, OBJPROP_COLOR, C'240,128,128'); ObjectSetInteger(0, bg, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, bg, OBJPROP_HIDDEN, true);
     }
   bool demo = AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO;
   string state = !g_running ? "STOPPED" : g_halted ? "PAUSED (" + g_haltWhy + ")" : (g_feedErr > 0 || g_lastFeedOk == 0) ? "WAITING FOR SIGNAL FEED" : "RUNNING";
   color sc = !g_running ? clrSilver : g_halted ? clrOrange : (g_feedErr > 0 || g_lastFeedOk == 0) ? clrOrange : C'120,220,170';
   Label("t", 22, 28, "TradesbySci Auto-Trader", C'245,235,220', 12, "Georgia");
   Label("s", 22, 52, state, sc, 10, "Segoe UI Semibold");
   Label("a", 22, 72, "Account " + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + (demo ? "  DEMO" : "  REAL"), demo ? C'200,200,230' : clrTomato);
   Label("st", 22, 90, "Strategy " + StrategyLabel() + "   Grades " + Grades, C'200,200,230');
   double pnl = PnlToday();
   Label("p", 22, 108, "Today " + (pnl >= 0 ? "+" : "") + DoubleToString(pnl, 2) + " " + AccountInfoString(ACCOUNT_CURRENCY) + "   trades " + IntegerToString(g_dayCount) + "/" + IntegerToString(MaxTradesPerDay) + "   open " + IntegerToString(OpenTradeCount()), pnl >= 0 ? C'120,220,170' : clrTomato);
   Label("b", 22, 126, "Balance " + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) + "   Equity " + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2), C'200,200,230');
   Label("h", 22, 148, "Activity", C'245,235,220', 9, "Segoe UI Semibold");
   for(int i = 0; i < 6; i++)
     {
      int k = ArraySize(g_log) - 1 - i;
      Label("l" + IntegerToString(i), 22, 166 + i * 16, k >= 0 ? g_log[k] : "", C'180,180,205', 8);
     }
   Button("run", 22, 270, 140, 24, g_running ? "STOP" : "START", g_running ? C'200,80,90' : C'40,150,100');
   Button("close", 180, 270, 140, 24, "CLOSE ALL", C'90,90,120');
   Label("n", 22, 300, "Educational, not financial advice. Demo first.", C'150,150,175', 7);
   ChartRedraw();
  }
void OnChartEvent(const int id, const long &lp, const double &dp, const string &sp)
  {
   if(id != CHARTEVENT_OBJECT_CLICK) return;
   if(sp == P + "run") { g_running = !g_running; Log(g_running ? "Started" : "Stopped (open trades are still managed)"); }
   if(sp == P + "close") CloseAll();
   DrawPanel();
  }
//+------------------------------------------------------------------+

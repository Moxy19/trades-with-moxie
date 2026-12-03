# TradesbySci Trend Targets (3 Dec 2026)

Educational, not financial advice.

## What the screen recording shows

The video (25 s, filmed phone screen) shows an MT5 chart on **Volatility 25 Index, M1** (3 Dec 07:36 to 08:12) with an indicator that draws:

- an **EMA ribbon**: a thin white fast line, a thick green line, a darker line, and a shaded cloud between them;
- two **dashed horizontal lines**, a pink one above and a green one below (a range high and low);
- a **BUY arrow with the word BUY** under the candle where price broke up out of a sideways range with the ribbon pointing up;
- a **trade map** from the signal: a dotted **LONG** entry line, a red **SL -1R** line under it, and white lines **T1 1R, T2 2R, T3 3R, T4 4R** above, each getting a **tick** when price reaches it;
- in the trade list, several buy positions opened around 3106 and shown in profit near 3123.

No name or branding of the original indicator is used in our version.

## What we built

| File | Platform |
|---|---|
| `TradesbySci-Trend-Targets.pine` | TradingView, Pine v6 |
| `TradesbySci-Trend-Targets.mq5` | MT5 desktop, with push alerts to the MT5 phone app |

Rules (both files):
- Ribbon EMA 9 / 21 / 50. Cloud between 21 and 50, mint when up, coral when down.
- Range = highest high and lowest low of the last 20 candles (coral and mint dashed lines).
- **BUY**: a candle closes above the range high, EMA 9 > 21 > 50. **SELL** is the mirror.
- **Golden rule**: no signal against the higher timeframe (M15 EMA 50, last closed candle). On by default.
- Stop = swing low/high of the last 10 candles, kept between 0.5 and 3 ATR. 1R = entry to stop.
- Targets T1 to T4 at 1R to 4R; a tick when hit, a cross on SL. Alerts on signal, each target and SL.

Neither file has been compiled yet (no TradingView/MetaEditor in the cloud). The MT5 phone app can't run custom indicators: run the .mq5 on MT5 desktop and it pushes alerts to the phone via MetaQuotes ID.

## Backtest: 100 days of Deriv 1m data, 7 Vol/Step markets, after spread

Race of each signal on 1-minute candles, stop first if both are in the same candle. Full output in `lab-output-2026-12-03.txt`.

| Chart | Signals/day (all 7) | T1 1R | T2 2R | T3 3R | T4 4R | PF with TP 1R |
|---|---|---|---|---|---|---|
| M1 (as in the video) | 334 | 50% | 33% | 25% | 20% | 0.98 |
| M5 | 63 | 50% | 33% | 24% | 18% | 1.00 |
| M15 | 20 | 48% | 29% | 15% | 7% | 0.93 |
| **Random entries, same stops (M1)** | 95 | 50% | 34% | 26% | 20% | 0.95 |
| **Indicator on coin-flip data (M1)** | 326 | 49% | 33% | 25% | 20% | 0.97 |

Vol 25 (R_25) alone on M1: T1 50%, T2 34%, PF 1.01. Golden rule on or off makes no difference.

**Verdict: no edge.** The indicator matches random entries and coin-flip data at every level. On a random walk, hitting +1R before -1R is a 50/50 by maths, and that is what we see. The 75% win target can't come from these targets: at 1R the best possible on these markets is about 50%. A TP of about 0.33R would show ~75% wins, but only because the target is small, not because the signal is good.

What made the trade in the video look so good is one strong up-move caught on M1, with many positions stacked. A single screen recording shows the winners; it can't show the hit rate.

---

# v2: aiming for 85% wins (3 Dec 2026)

## How Vol and Step indices move (measured on 100 days of 1m data, `gbm-step-stats-2026-12-03.txt`)

- **Volatility indices are textbook GBM.** Measured annual volatility: Vol 25 = 25.0%, Vol 50 = 49.9%, Vol 75 = 75.0%, Vol 100 = 100.1%, Vol 25 (1s) = 25.0%. The number in the name is exactly the volatility, on every timeframe.
- **Step Index** moves in fixed 0.1 steps, up or down with equal chance (about 7.6% a year at its price level). It behaves like our coin-flip data.
- **No memory.** Lag-1 autocorrelation is 0.00 on 1m, 5m and 1H. After 3 or 5 candles in a row in one direction, the next candle goes the same way 49-51% of the time. There is no "momentum keeps going" effect.
- So moxy's theory is half right: GBM tells you **how far and how fast** price moves (that is what the stop in ATR does), but nothing in the chart picks **direction** better than a coin.
- The maths for any market with no drift: chance of reaching +TP before -1R = **1 / (1 + TP)**. TP 1R = 50%, 0.5R = 67%, 0.3R = 77%, 0.2R = 83%, **0.15R = 87%**, 0.1R = 91%.

## What v2 adds

- 1H / 2H / 4H bias (last closed candle vs EMA 50) with a dashboard; signals need 3 of 3 to agree (setting).
- **BUY AGAIN / SELL AGAIN** re-entries: within 60 candles of a breakout, a pullback that touches the mid EMA, then a candle that closes back past the fast EMA and the last candle's high/low.
- **TP1** before the runner targets, default **0.15R**; then T1-T4 at 1R-4R.

## Lab result, M5, 7 Vol/Step markets, 100 days, after spread (`lab85-m5-real-2026-12-03.txt`)

Control = the same moments with a random direction. Theory = 1/(1+TP).

| TP1 | Signals (3/3 bias) | Win | R per trade | PF | Random direction | Theory |
|---|---|---|---|---|---|---|
| 0.10R | 174/day | 90.0% | -0.025 | 0.75 | 90.0% | 90.9% |
| **0.15R** | 174/day | **86.1%** | **-0.025** | **0.82** | **86.1%** | 87.0% |
| 0.20R | 174/day | 82.4% | -0.026 | 0.85 | 82.4% | 83.3% |
| 0.30R | 174/day | 76.0% | -0.028 | 0.89 | 76.1% | 76.9% |
| 1R | 174/day | 49.0% | -0.035 | 0.93 | 49.9% | 50.0% |

Breakouts, re-entries and line-fractal crosses each match random direction too, with or without the 1H/2H/4H filter, in both halves of the data. The same indicator on **coin-flip data** wins 86.1% at TP1 0.15R as well (`lab85-m5-coinflip-2026-12-03.txt`).

**Verdict:** 85%+ is reachable, but only through the small TP1 (0.15R). It is the same win rate a coin would give, and after spread it loses about 0.025R per trade (PF 0.82). Our earlier 75-85% results (main, v1.15, Pro) fit the same maths: TP1 0.2-0.3R gives 77-83% from any direction.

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

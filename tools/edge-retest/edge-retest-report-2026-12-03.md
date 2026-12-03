# Strict re-test of our 3 best candidates (3 Dec 2026)

Educational, not financial advice.

**Control:** 15 "GBM twin" data sets (`make-gbm-twin.js`). Each one has the same 7 Vol/Step markets with the same volatility, start price and timestamps as the real 100 days (24 Aug to 2 Dec 2026), but it is pure chance (Step = ±0.1 coin flips). Any "edge" that also shows up on twins is not real. Same labs, same spread (2% of 15m ATR).

## 1. Pro (TP1 0.2R + runner), `tools/product/lab143.js`, Pro engine

| Data | Trades | TP1 win | PF | R/trade |
|---|---|---|---|---|
| Real 100d | 626 | 85.6% | 1.49 | +0.073 |
| 15 twins (range) | 366-710 | 81.2-86.8% | 0.96-1.57 | -0.007 to +0.080 |
| 15 twins (median) | | ~84% | ~1.17 | ~+0.03 |

Real ranks 2nd of 16 (one twin beat it). **Not proven.** Also, pure-chance data shows a median PF of ~1.17 in this harness, so the replay flatters every result by roughly +0.03R a trade (likely 1m-candle fills on the trailing exit). Live results will be lower than backtests.

## 2. IRL→ERL, frozen rules (15m FVG in 4H range, deep discount, proximal limit, stop past swing, golden rule, TP1 0.4R + runner)

| Data | All 7: win / PF | V25(1s)+Step: win / PF |
|---|---|---|
| Real 100d | 74% / 1.20 (thirds 1.12/1.08/1.38) | 78% / 1.49 (thirds 1.57/1.41/1.48) |
| 15 twins | 66-74% / 0.76-1.11 | 62-75% / 0.62-1.25 |

The frozen rule beats all 15 twins, and it held on 51 days it was never tuned on (PF 1.27; V25(1s)+Step 1.92). But choosing the best of ~60 variants on each twin gives PF 1.05-1.47, and real's best (1.39) ranks 3rd of 16, so part of the result may come from picking the best variant. **Weak but real-looking evidence, the best we have.**

## 3. Line fractal 9/21 + 4H (TP 0.5R)

| Data | Trades | Win | PF |
|---|---|---|---|
| Real 100d | 64 | 80% | 1.88 |
| 15 twins, same rule | 50-71 | 57-75% | 0.64-1.47 |
| 15 twins, best of the ~140 grid rows (n≥50) | | 55-90% | 1.24-2.57 |

Pure chance produced setups with **90% wins and PF 2.57** when we searched the same grid. Real's best (2.52) ranks 2nd of 16. **Not proven**: 64 trades picked from a big search.

## Verdict

- No candidate is clearly better than chance once the search itself is accounted for.
- IRL→ERL on Vol 25 (1s) + Step 100 is the only one with out-of-sample support. It is the one to forward-test.
- Searching enough rules on random data always finds "80-90% win, PF 2" setups. That is why a backtest alone can't prove an edge, and why a live, timestamped record is the only proof that counts.

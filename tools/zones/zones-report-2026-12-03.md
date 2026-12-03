# Do Vol/Step indices respect zones? (3 Dec 2026)

Educational, not financial advice. Lab: `zones-lab.js`, 100 days of 1m data, 7 Vol/Step markets, spread 2% of 15m ATR.

**Zones (15m and 1H):** order block = last opposite candle before a 1.5-ATR push within 3 candles; demand/supply = 1-3 small candles then a 1.5-ATR candle leaving; liquidity = 5-candle swing high/low. Only the FIRST touch of a fresh zone counts. "Unit" = the zone timeframe's ATR when the zone formed (the GBM move size).

**Fair line:** for a memoryless market, the chance of reaching A before B is distance-to-B / (distance-to-A + distance-to-B). It is worked out for every touch from its own distances, so a zone that is really respected would beat it (z above +2).

## Does price reverse at the zone or keep going?

Reverse = 1 unit away from the zone before breaking 0.3 unit past its far edge.

| Zone | Touches/day | Reverses first | Fair | Median time to 1 unit | Coin-flip data |
|---|---|---|---|---|---|
| 15m order block | 14.2 | 52.4% | 53.4% | 31 min | 54.2% (fair 53.6%) |
| 1H order block | 3.5 | 45.7% | 53.5% | 116 min | 52.9% (fair 53.5%) |
| 15m liquidity | 152.6 | 33.2% | 33.3% | 21 min | 33.8% |
| 1H liquidity | 38.1 | 33.3% | 33.3% | 86 min | 33.4% |
| All zones | 209 | 34.8% | 35.1% | 26 min | 35.4% (fair 35.0%) |

Demand/supply bases are rare (<1/day). With 1H/2H/4H bias 3/3 the numbers stay the same. Reversals, when they come, travel a median 0.5 unit (1.1 unit at 15m OBs), exactly the size GBM predicts for that distance. Zones get swept/broken as often as a random level would be.

## Trade it: limit at the near edge, stop 0.3 unit past the far edge

| TP1 | 15m OB | 15m OB + bias 3/3 | 1H OB | All zones | Fair 1/(1+TP) |
|---|---|---|---|---|---|
| 0.25R | 79.8%, PF 0.90 | 80.3%, PF 0.93 | 72.9%, PF 0.64 | 76.6%, PF 0.68 | 80.0% |
| 0.3R | 76.4%, PF 0.90 | 77.6%, PF 0.96 | 69.4%, PF 0.65 | 73.9%, PF 0.73 | 76.9% |
| 0.4R | 71.0%, PF 0.92 | 72.9%, PF 1.01 | 64.0%, PF 0.69 | 69.1%, PF 0.79 | 71.4% |
| 0.5R | 66.9%, PF 0.96 | 68.6%, PF 1.03 | 56.6%, PF 0.63 | 64.8%, PF 0.83 | 66.7% |

15m OB + bias = 5.6 trades/day; its small gap over fair (+1-2%, z under 1) is noise: coin-flip data gives the same (15m OB 76.5-77.0% at 0.3R). "All zones" sits a little under fair on both real and coin-flip data because the touch candle can stop the trade before a target can count.

## Verdict

No zone type is respected on Vol/Step indices. Price reverses at an order block, demand zone or liquidity level exactly as often as at any price at the same distance, and the move size after the touch matches GBM. The win rate at every TP1 equals 1/(1+TP). The size of the move is predictable, but the direction isn't.

## 1m, 2m and 5m zones + liquidity sweeps (`zones-lowtf-*.txt`)

Same rules, zones built on 1m/2m/5m candles; a sweep = a candle wicks past a fresh swing level and closes back, entry at the next open, stop 0.3 unit past the wick. Compared with two coin-flip data sets (rw1, rw2).

| Zone (TP1 0.3R) | Trades/day | Reverse first (fair) | Win (fair 76.9%) | PF | Coin-flip win |
|---|---|---|---|---|---|
| 1m order block | 298 | 50.3% (53.0%) | 66.7% | 0.41 | 70.1-70.6% |
| 2m order block | 132 | 50.9% (53.2%) | 71.4% | 0.59 | 73.6-73.8% |
| 5m order block | 46 | 51.6% (53.4%) | 73.8% | 0.73 | 74.9-76.5% |
| 1m sweep | 958 | 44.8% (44.3%) | 67.0% | 0.34 | 68.3-69.1% |
| 2m sweep | 508 | 43.9% (44.0%) | 72.0% | 0.52 | 73.3-73.8% |
| 5m sweep | 212 | 44.5% (43.8%) | 75.2% | 0.72 | 75.2-75.7% |
| 5m liquidity touch | 453 | 32.6% (33.3%) | 68.6% | 0.46 | 71.5-71.9% |

Lower timeframes are worse, not better: the reaction rate is still the coin-flip rate, and the spread is a bigger share of a small stop. (Wins sit under 76.9% on coin-flip data too because a 1m candle can hit the stop before a target can count; the fair comparison is real vs coin-flip, and real is never ahead.) 1H/2H/4H bias 3/3 changes nothing.

## Boom/Crash (45 days, 8 markets, `zones-boomcrash-*.txt`)

Control here = same direction and same stop size at a random moment (the 1/(1+TP) formula doesn't hold on Boom/Crash because of the drift and spikes). Spike stops are counted at -1R, which flatters every result.

| TP1 0.3R | Trades/day | Zone win | Random-moment win |
|---|---|---|---|
| 15m order block | 30.6 | 61.4% | 62.7% |
| 1H order block | 5.8 | 68.1% | 71.2% |
| 15m sweep | 57.6 | 72.0% | 70.7% |
| 1H sweep | 17.1 | 74.4% | 74.1% |
| 5m order block | 128.9 | 43.0% | 46.1% |

Crash 600 by direction (15m/1H zones): sell at supply zones 54.4% vs random sell 54.5%; buy at demand 63.1% vs random buy 80.9%. Selling Crash at a zone wins no more often than selling Crash at any moment.

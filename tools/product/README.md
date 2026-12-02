# TradesbySci Pro lab (2 Dec 2026)

`lab143.js` replays Deriv 1m history through an engine (default `engine/moxie-engine.js`, or `ENGINE=../../pro/moxie-engine.js`)
and writes every signal with its result in R and a spread cost (0.02 x median 15m ATR per market). `stats.js` summarises a run.
Data: `tools/v117/data` (45 days, 23 markets, to 28 Nov) and `tools/v117/data90` (100 days, Volatility/Step, to 2 Dec), on branch `claude/project-thread-wikvap`.

Win = TP1 reached. PF and R are after spread. Educational, not financial advice.

| Setup | Data | Trades/day | Win | PF | Net R | Max DD |
|---|---|---|---|---|---|---|
| v1.4.3 defaults (TP1 1-1.5R, adaptive) = old phone alerts | 45d, 23 mk | 13.7 | 48% | 1.21 | +96 | 23R |
| Main page as really run (strict, TP1 0.3R) | 45d, 23 mk | 22.3 | 77% | 1.44 | +142 | 11R |
| same | 100d Vol/Step | 8.4 | 76% | 1.07 | +15 | 20R |
| **Pro** (strict, TP1 0.2R, Royalty markets off) | 45d, 23 mk | 14.3 | 85% | 2.11 | +152 | 4.8R |
| **Pro** | 100d Vol/Step | 6.4 | 85% | 1.49 | +46 | 5.9R |
| Pro without Boom/Crash | 45d | 13.1 | 85% | 1.59 | +73 | 6.3R |

Pro holds in both halves (45d PF 2.33 / 1.84; 100d 1.37 / 1.63) and stays profitable at 2x spread (PF ~1.8 on 45d, 1.31 on 100d Vol/Step).

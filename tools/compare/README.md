# All versions compared (9 Dec 2026)

`lab.js <version> <dataDir> <out.json>` replays one version (same settings as the runner, `server/alerts.js`) over saved Deriv 1m data, spread 0.02 x median 15m ATR.
`lab-irlzone.js IRL|Zones <dataDir> <out.json>` does the same for the IRL and Zones engines. `table.js` summarises; `bt.json` is the 100-day result shown on `/compare/`.
Data: `tools/v117/data90` (100 days Vol/Step to 2 Dec) and `tools/v117/data` (45 days, all markets, to 28 Nov) on branch `claude/project-thread-wikvap`.
Chance baseline: 5 GBM twins from `tools/edge-retest/make-gbm-twin.js` (seeds 1-5). Educational, not financial advice.

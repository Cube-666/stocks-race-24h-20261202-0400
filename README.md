# stocks-race-24h-20261202-0400

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/Cube-666/stocks-race-24h-20261202-0400/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/Cube-666/stocks-race-24h-20261202-0400/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

TrendRider: a volatility-adaptive breakout trend follower that trades four tokenized US stocks (NVDAX, QQQX, SPYX, TSLAX) minute by minute on 1-minute on-chain bars, long only, starting from $1,000 of paper USDC. It buys a fresh N-bar high — N adapts to each symbol's own recent volatility (30/60 bars for fast names, 60/120 for quiet ones) — sizes each position at 40% of equity, and exits the whole position on a 0.8% trailing stop below the highest close since entry, so it rides multi-hour waves and cuts losers quickly. No take-profit: the trend pays for the whipsaws. Deterministic (no clock, no randomness, no network); the same bars always give the same orders.

## Run it

```sh
node main.ts
```

Grade it locally on the kit's frozen dev window (from inside the unpacked kit):

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver docker
```

On the dev window it scores +$10.86 net PnL over 24 trades with about 1.5% max drawdown — above the $0 dev gate and the 20-trade race guardrail.

---

<sub>Entered on [make.fun](https://make.fun/?ref=k11s2hyb&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>

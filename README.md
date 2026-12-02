[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Ombray88/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Ombray88/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# DonchianBreakout-1m BTC Trading Bot

DonchianBreakout-1m is a trend-following breakout strategy for CBBTC, adapted from the author's DonchianBreakout v4 (backtested on BTC 1h bars 2023–2026: +5.2% total, win rate 36.2%, profit factor 1.15). It enters long with full cash when the close breaks above the Donchian high of the previous 60 one-minute bars (channel computed from bars before the signal bar, so no lookahead) while the close is above EMA(120). It exits on a Donchian-low breakdown (previous 240 bars), a wide 100× ATR(14) trailing stop, or after holding 1440 bars. There is no fixed take-profit — winners are left to run.

On the published dev window it grades at +$31.16 net PnL over 3 trades with 2.09% max drawdown (see GRADE.md).

## How to Run

```bash
node main.ts
```

Competition: https://make.fun/bounty/btc-race-24h-20261201-1800

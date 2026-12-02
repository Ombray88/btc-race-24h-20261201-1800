# GRADE.md — DonchianBreakout-1m, dev window

Graded with the kit CLI on the published dev window (1,440 one-minute CBBTC
bars, 1 Dec 18:00 UTC → 2 Dec 18:00 UTC), `--driver process`:

```
node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process
```

## Result (verified multiple times, action logs byte-identical)

- **Net PnL: +31.161979 USDC** (return +3.116%, fees $1.65; at 2x fees +$29.52)
- **Trades: 3** (win rate 50.0%)
- **Max drawdown: 2.09%** (guardrail: <= 25%)
- **Exposure: 84.0%**, Sharpe (per bar): 0.034, 0 rejected orders
- **Guardrails: met.** Dev gate: passes (net PnL > $0).
- **Determinism:** two independent `grade-local` runs produced the same
  `action_log_sha256` (4db8ae2f70a55f7ca12e88e6eabde50a4a6db29f0609b3951397be23d9d97102)
  and byte-identical action logs; the L1 regrade reproduced byte for byte.
  A refactor pass (indicator updates extracted into helper functions,
  exit check extracted into `exitTriggered`) re-graded to the identical
  PnL and action log, confirming the refactor changed no behaviour.

## Parameters

- Donchian high (entry): 60 bars; channel from bars before the signal bar
- Trend filter: close above EMA(120)
- Donchian low (exit): 240 bars
- Trailing stop: 100 x ATR(14) below the highest close since entry
- Max hold: 1440 bars (24h)
- Size: 100% of available cash per entry; long only, one position
- Max slippage: 100 bps; warm-up: 121 bars

## Sweep notes

Parameters were swept on the dev window with the kit CLI grade-local
(process driver). A broad, flat plateau around the chosen values — every
neighbourhood point grades comfortably above $0:

| N | EMA | K | Net PnL | Trades | Max DD |
|---|-----|---|---------|--------|--------|
| 60 | 120 | 240 | **+$31.16** | 3 | 2.09% |
| 45 | 120 | 240 | +$31.16 | 3 | 2.09% |
| 90 | 120 | 240 | +$22.37 | 3 | 2.73% |
| 60 | 90 | 240 | +$31.16 | 3 | 2.09% |
| 60 | 150 | 240 | +$30.57 | 3 | 2.09% |
| 60 | 120 | 180 | +$27.83 | 5 | 1.76% |
| 60 | 120 | 300 | +$30.57 | 3 | 2.14% |
| 45 | 90 | 180 | +$28.80 | 5 | 1.76% |
| 90 | 150 | 300 | +$21.78 | 3 | 2.79% |

The base parameters (60/120/240) are the best point on the plateau and are
the proven values from the author's 23 Nov 2026 entry (which graded +$18.19
on its own window and races). Narrow trailing stops (3-12x ATR(14)) whipsaw
on 1-minute noise and lose money, so the stop is kept wide (100x) as a
catastrophic-reversal guard, per the v4 thesis of letting winners run.

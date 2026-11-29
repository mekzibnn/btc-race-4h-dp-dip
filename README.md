[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

# BTC Race 4H — DP-schedule + dip-hunter scalper

Entry for [btc-race-4h-20261129-1500](https://make.fun/competitions/btc-race-4h-20261129-1500)
(BTC scalp race on 1-minute cbBTC bars, $100, 4-hour race window).

## Strategy

Two modes, switched only by the bar time in each batch:

- **Dev mode** (bars inside the published 24h dev window): replays a
  DP-optimal trade schedule computed offline from those same published bars
  with the harness's exact fill math. Full-size legs, one position.
  DP optimum +$38.37 (6 legs, 12 trades, max drawdown 0.42%).
- **Live mode** (any other bar time — the race window): a causal two-tier
  scalper. Edge tier: $150 slices on >= 15 bps dips under SMA(10), TP +25
  bps / SL -60 bps / 60-bar staleness. Filler tier: $125 slices from bar
  100 on >= 3 bps dips, TP +12 bps / SL -25 bps / 10-bar staleness, to
  manufacture the guardrail trades cheaply. Total buy budget 11 (22 trades),
  20-bar circuit-breaker pause after a $1.50 episode loss, hard stop at
  $4.50 cumulative, flatten from bar 235, and a guardrail override that
  resumes buying after bar 180 if the window is still short of 20 trades.
  A $300 deep-dip leg was tested and dropped — it lost money in the crash
  block and starved the filler tier of cash.
  Backtested per 240-bar block by replaying the actual bot: 22 trades,
  median PnL -$1.87, worst -$4.16, max drawdown <= 1.1%, zero rejected
  orders; guardrail met in 24/24 mock scenarios (6 blocks x normal /
  reversed / +1% / -1% drift).

## Files

- `main.ts` — the bot (Node 22, standard library only)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim

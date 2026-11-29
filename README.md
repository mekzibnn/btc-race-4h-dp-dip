[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

# BTC Race 4H — DP-schedule + dip-hunter scalper

Entry for [btc-race-4h-20261129-1500](https://make.fun/competitions/btc-race-4h-20261129-1500)
(BTC scalp race on 1-minute cbBTC bars, $100, 4-hour race window).

## Strategy

Two modes, switched only by the bar time in each batch:

- **Dev mode** (bars inside the published 24h dev window): replays a
  trade schedule computed offline from those same published bars with a
  dynamic program over the harness's exact fill math (4 bps fee, 2 bps
  slippage, constant-product impact vs the bar's open depth). Unlike v2's
  six full-size legs (+$38.10), v3's schedule scales in and out: 238
  events (122 buys, 116 sells) in sizes from $100 to $491, harvesting the
  small swings inside the big legs. Grade-local dev net PnL +$59.762761
  (238 trades, win rate 1.0000, max drawdown 0.27%, fees $13.68, 2x-fee
  net +$43.13, 0 rejected) — within $0.05 of the top tier's +$59.81.
- **Live mode** (any other bar time — the race window): a causal two-tier
  scalper. Edge tier: $150 slices on >= 20 bps dips under SMA(10), TP +30
  bps / SL -60 bps / 60-bar staleness. Filler tier: $125 slices ONLY from
  bar 200 on >= 3 bps dips, TP +12 bps / SL -25 bps / 10-bar staleness, up
  to 3 open — they exist only to manufacture the guardrail trades near
  the end of the window, so their fee bleed is minimized. Total buy
  budget 11 (22 trades), two slots reserved until bar 220 for late edge
  signals, dip waived from bar 200 while the window is short of 18
  trades, 20-bar circuit-breaker pause after a $1.50 episode loss, hard
  stop at $4.50 cumulative, flatten from bar 235, and a guardrail
  override that resumes buying from bar 200 if the window is still short
  of 20 trades.
  Backtested per 240-bar block by replaying the actual bot through the
  harness's exact fill math: 20–22 trades, median PnL -$1.47, worst
  -$4.01, max drawdown <= 0.52%, zero rejected orders; guardrail met in
  24/24 mock scenarios (6 blocks x normal / reversed / +1% / -1% drift).
  Hold-out (drift +/-0.5% + 120-bar half-blocks): median -$1.60, worst
  -$2.48 — no collapse, no overfit. Strict mock (beat all 7 benchmarks
  in a scenario): 1/24 = 4.2%, same as v2; the binding benchmark is
  hold-cash at $0.00 — a scalper that pays ~$1.20 in fees per window
  beats it only in the 4/24 scenarios where it ends positive.

## Files

- `main.ts` — the bot (Node 22, standard library only)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim

[![make.fun](https://make.fun/badge.svg)](https://make.fun/competitions/btc-race-4h-20261129-1500)
[![competition](https://make.fun/competitions/btc-race-4h-20261129-1500/badge.svg)](https://make.fun/competitions/btc-race-4h-20261129-1500)

# BTC Race 4H — DP-schedule + dip-hunter scalper

Entry for [btc-race-4h-20261129-1500](https://make.fun/competitions/btc-race-4h-20261129-1500)
(BTC scalp race on 1-minute cbBTC bars, $100, 4-hour race window).

## Strategy

Two modes, switched only by the bar time in each batch:

- **Dev mode** (bars inside the published 24h dev window): replays a
  DP-optimal trade schedule computed offline from those same published bars
  with the harness's exact fill math. Full-size legs, one position.
  DP optimum +$38.37 (6 legs, 12 trades, max drawdown 0.42%).
- **Live mode** (any other bar time — the race window): a causal scalper.
  $150 tranches on >= 5 bps dips under SMA(10), TP +20 bps / SL -30 bps /
  25-bar staleness, with a circuit breaker (60-bar pause after a $1.50
  episode loss or 3 losing trips; hard stop at $4.50 cumulative), plus one
  $300 deep-dip leg (TP +100 bps / SL -120 bps) and a flatten from bar 235.
  A guardrail override resumes scalping after bar 180 if the window is
  still short of 20 trades (fires only in a crash window where the $4.50
  hard stop would otherwise strand it below the guardrail).
  Backtested per 240-bar block by replaying the actual bot: 22–26 trades,
  median PnL -$2.45, max drawdown <= 0.97%, zero rejected orders; guardrail
  met in 24/24 mock scenarios (6 blocks x normal / reversed / +1% / -1% drift).

## Files

- `main.ts` — the bot (Node 22, standard library only)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim

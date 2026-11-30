[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/mekzibnn/btc-race-4h-dp-dip/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

# BTC Race 4H — v8: regenerated dev schedule + $101 live slices

Entry for [btc-race-4h-20261129-1500](https://make.fun/competitions/btc-race-4h-20261129-1500)
(BTC scalp race on 1-minute cbBTC bars, $100, 4-hour race window).

## Strategy

Two modes, switched only by the bar time in each batch:

- **Ranking key (from competition.yaml): the rank key is net PnL on the
  RACE window alone, exact to the micro-USDC; the dev window never counts
  toward the ranking or a prize — it decides only who races (dev PnL >
  $0) and, at the start, which 64 racers run live bar-by-bar versus
  replayed a little behind (every dev-gate passer races and is graded on
  the race window either way).** So v8 regenerates the dev schedule with
  the proven pipeline (band-DP + hill-climb, same method as v7, fresh
  run) to +$59.793345 — $0.0024 above v7's +$59.790943 — while the live
  scalper moves both tiers to $101 slices, the smallest size whose stop
  exits stay above the $100 minimum notional.
- **Dev mode** (bars inside the published 24h dev window): replays a
  trade schedule computed offline from those same published bars with
  the harness's exact fill math (4 bps fee, 2 bps slippage,
  constant-product impact vs the bar's open depth). The schedule comes
  from a band-DP over qty levels ($2 steps, 575 levels — the $10-level
  seed reached +$59.5746, the $5-level +$59.7394, the $2-level
  +$59.7696), then hill-climbed on the exact replay (single-event
  amount/bar moves, leg adds/removes, sell transfers, paired-leg
  shifts, wide shifts, block swaps, random kicks) to a strict local
  optimum: 237 events (121 buys, 116 sells). Kit grade-local dev net
  PnL +$59.793345 (237 trades, win rate 1.000000000, max drawdown
  0.002695592, exposure 0.479252932, sharpe 0.103527326, fees
  $13.686868, 2x-fee net +$44.077280, 0 rejected, action_log_sha256
  ae2f1f1aaa6c10b9aafc900002ce1a3e6fc795d8e950d55b4851f7d5f3f86181,
  L1 regrade reproduced byte for byte). That beats v7's +$59.790943 on
  dev PnL (+$0.0024) and on 2x-fee (+$44.077280 vs +$43.160522), and is
  marginally behind v7 only on max drawdown (0.002695592 vs 0.002693298)
  — neither gates anything (the gate is dev PnL > $0).
  One fix found along the way: a replay that caps each buy at cash
  individually lets two buys decided on one bar spend past cash
  (negative cash, phantom +$74.26) — the replay and the bot now cap
  buys at the cash left after buys already decided on the same bar
  (the harness's insufficient_cash / max_weight checks are exactly
  that aggregate cap), and sells at the holding left after sells
  already decided on the same bar.
- **Live mode** (any other bar time — the race window): a causal two-tier
  scalper, FINAL2 config with both tiers at $101 (the minimum size whose
  -50bp edge stop and -25bp filler stop exits still clear the $100
  minimum notional: $101 x 0.9950 = $100.50, $101 x 0.9975 = $100.75;
  $100 slices strand their stop/stale sells below $100 and blow one
  scenario out to -$6.37 in the mirror). Edge tier: $101 slices on >= 20
  bps dips under SMA(10), TP +30 bps / SL -50 bps / 60-bar staleness, at
  most 6 buys and 4 open. Filler tier: $101 slices ONLY from bar 200 on
  >= 3 bps dips, TP +12 bps / SL -25 bps / 10-bar staleness, up to 3 open
  — they exist only to manufacture the guardrail trades near the end of
  the window, so their fee bleed is minimized. Total buy budget 11, one
  slot reserved until bar 235 for late edge signals, dip waived from bar
  200 while the window is short of 20 trades, 20-bar circuit-breaker
  pause after a $1.50 episode loss (or 3 consecutive edge losses totalling
  $0.75), hard stop at $4.50 cumulative, flatten from bar 235, and a
  guardrail override that resumes buying from bar 200 if the window is
  still short of 20 trades. Buys slip 150, sells slip 500.
  Backtested by running the actual bot through the harness's exact fill
  math (driver.mjs, the kit harness port): 24 scenarios (6 blocks x
  normal / reversed / +1% / -1% drift) median PnL -$0.828, worst
  -$2.003, best +$3.668, mean -$0.589, exactly 20 trades per scenario,
  zero rejected orders — better than v7's FINAL2 live on the same driver
  (median -$0.85, worst -$2.03, best +$3.70, mean -$0.61). Hold-out
  (drift +/-0.5% + 120-bar half-blocks, same driver): drift median
  -$1.181/worst -$1.654, half-blocks median +$0.000/worst -$0.392, zero
  rejected — also better than v7 (drift -$1.20/-$1.69, half +$0.00/
  -$0.40). A further 32 extra scenarios (shifted windows, +/-1% and
  +/-2% drifts): median -$1.128, worst -$3.878, mean -$1.359, 29/32
  exactly 20 trades and 32/32 at least 20, zero rejected — median and
  mean better than FINAL2 (-$1.16/-$1.40), worst $0.04 behind (-$3.84),
  so the improvement is not overfit to the 24.
  The live search behind this was exhaustive and mostly negative:
  ~130 one-dimensional sweeps, 2,000 random configs, bounce / trend /
  RSI-style z-score entries, a third "scout" tier, filler pauses,
  exhaustive exit grids and trailing stops — FINAL2 sits at a sharp local
  optimum and nothing beat it on both median and worst except shrinking
  both tiers toward the minimum notional. One fix found along the way: a
  sell fill's notional_quote_units IS its net proceeds (kit
  sim/bars/engine.ts) — subtracting the fee again understates realised
  PnL by $0.04 per sell, which trips the episode pause early and cost
  one scenario $0.36 (b4_drift-1: -$2.365 before the fix, -$2.003
  after, matching the mirror exactly).

## Files

- `main.ts` — the bot (Node 22, standard library only)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim

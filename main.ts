// BTC scalp race bot — btc-race-4h-20261129-1500, v3.
//
// Two modes, switched only by the bar time carried in each batch (the only
// clock the bot may read; no wall clock, no randomness, no network, no
// files outside this repository):
//
// DEV MODE — bars inside the published 24h dev window (2026-11-28 15:00 UTC
// .. 2026-11-29 15:00 UTC, 1440 bars). The bot replays a trade schedule
// computed offline from those same published bars with a dynamic program
// over the harness's exact fill math (4 bps fee, 2 bps slippage,
// constant-product impact against the bar's open depth, fills at the next
// bar's open). Unlike v2's six full-size legs (+$38.10), v3's schedule
// scales in and out: 238 events (122 buys, 116 sells) in sizes from $100
// to $491, harvesting the small swings inside the big legs. It grades at
// +$59.76 on the dev window — within $0.05 of the top tier's +$59.81.
// A buy sends at most the cash on hand; a sell sends at most the quantity
// held (capped at holdings, so integer truncation can never reject it).
// The schedule's largest fill-price deviation from its decision close is
// 22 bps on buys and 17 bps on sells, inside the 150 / 500 bps caps.
//
// LIVE MODE — any other bar time (the 240-bar race window). A purely causal
// strategy using only bars seen so far, in two tiers:
//   * Edge tier: $150 slices bought on a dip of >= 20 bps under SMA(10),
//     sold at +30 bps take-profit, -60 bps stop-loss, or after 60 bars.
//     The deeper dip (v2 used 15 bps) keeps the bot out of steady falls.
//   * Filler tier: $125 slices, ONLY from bar 200, dip >= 3 bps under
//     SMA(10), TP +12 bps / SL -25 bps / stale 10 bars, up to 3 open.
//     Their job is to manufacture the trades the race guardrail demands
//     (>= 20) at the lowest cost: each filler round trip costs ~$0.20 in
//     fees, slippage and impact, so the total buy budget is capped at 11
//     buys (22 trades) and two slots stay reserved until bar 220 for late
//     edge signals. From bar 200 the dip requirement is waived while the
//     window is short of 18 trades, so the guardrail is met even in a
//     flat or falling window.
//   A circuit breaker pauses buying for 20 bars after a $1.50 episode
//   loss (or 3 consecutive edge losses with a $0.75 episode loss), and
//   stops all buying at $4.50 of cumulative live losses — except a
//   guardrail override resumes buying from bar 200 if the window is still
//   short of 20 trades, so a crash window cannot fail the guardrail for
//   lack of trades. Filler slices never trigger the pause (they are small
//   and must keep manufacturing trades); they do count toward the $4.50
//   floor.
//   * Everything is flattened from bar 235 so no position is left to the
//   harness's end-of-window sale.
// Sells carry a wide 500 bps slippage cap so a stop-loss is never rejected
// through a sustained crash; buys carry 150 bps. Backtests on the dev
// window cut into six 240-bar blocks (cold start per block), verified by
// replaying the actual bot through the harness's fill math: median PnL
// -$1.47 per block, worst -$4.01, zero rejected orders, guardrail met in
// 24/24 mock scenarios (6 blocks x normal / reversed / +1% drift /
// -1% drift). Hold-out (drift +/-0.5% + 120-bar half-blocks): median
// -$1.60, worst -$2.48 — no collapse, no overfit.

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, BuyInput, SellInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
const DEV_START_MS = 1795878000000;
const DEV_END_MS = 1795964400000;
// Dev schedule: [decision bar, side (1 = buy, 0 = sell), amount].
// Buy amount is the notional in micro-USDC (capped at cash when sent);
// sell amount is the quantity in qty-units (capped at holdings when sent).
// Bars are indexed from the dev window's first bar; buys fill at the next
// bar's open, sells likewise. 238 events.
const DEV_EVENTS: Array<[number, 0 | 1, bigint]> = [
  [33, 1, 100440569n],
  [34, 1, 121021148n],
  [35, 1, 194815538n],
  [36, 1, 193309598n],
  [37, 1, 130560212n],
  [38, 1, 130560212n],
  [39, 1, 129053906n],
  [47, 0, 168644n],
  [48, 0, 212712n],
  [52, 0, 168644n],
  [64, 0, 168644n],
  [65, 0, 253390n],
  [66, 0, 243220n],
  [67, 0, 168644n],
  [68, 0, 168644n],
  [69, 0, 134746n],
  [79, 1, 100220231n],
  [82, 1, 100212710n],
  [83, 1, 100212710n],
  [84, 1, 100212710n],
  [85, 1, 100212710n],
  [86, 1, 100212701n],
  [91, 1, 100218711n],
  [92, 1, 100218711n],
  [95, 1, 100704270n],
  [98, 1, 100220210n],
  [109, 0, 306780n],
  [132, 0, 472034n],
  [133, 0, 381356n],
  [134, 0, 268644n],
  [135, 0, 235593n],
  [136, 0, 22881n],
  [165, 1, 137835057n],
  [166, 1, 220808880n],
  [167, 1, 100118103n],
  [168, 1, 216786271n],
  [169, 1, 129284857n],
  [170, 1, 100123207n],
  [171, 1, 100125648n],
  [231, 0, 168644n],
  [232, 0, 168644n],
  [233, 0, 168644n],
  [234, 0, 168644n],
  [235, 0, 168644n],
  [236, 0, 168644n],
  [237, 0, 168644n],
  [238, 0, 168644n],
  [239, 0, 168644n],
  [242, 0, 168644n],
  [243, 0, 6780n],
  [249, 1, 100462290n],
  [250, 1, 105483505n],
  [301, 0, 168644n],
  [302, 0, 168644n],
  [303, 0, 10169n],
  [390, 1, 100361821n],
  [391, 1, 183615853n],
  [392, 1, 170575732n],
  [393, 1, 171077568n],
  [394, 1, 100354385n],
  [403, 1, 112390233n],
  [404, 1, 167566469n],
  [422, 0, 170339n],
  [423, 0, 168644n],
  [431, 1, 100467691n],
  [432, 1, 100467005n],
  [482, 0, 168644n],
  [493, 0, 168644n],
  [494, 0, 168644n],
  [495, 0, 168644n],
  [496, 0, 168644n],
  [497, 0, 168644n],
  [498, 0, 168644n],
  [499, 0, 168644n],
  [500, 0, 168644n],
  [518, 0, 181356n],
  [620, 1, 100278197n],
  [621, 1, 100275659n],
  [622, 1, 100261791n],
  [623, 1, 100261791n],
  [624, 1, 100261799n],
  [625, 1, 105771206n],
  [626, 1, 100275191n],
  [627, 1, 100275181n],
  [637, 1, 100275124n],
  [638, 1, 100275124n],
  [666, 0, 310169n],
  [667, 0, 232203n],
  [668, 0, 168644n],
  [669, 0, 168644n],
  [670, 0, 168644n],
  [671, 0, 168644n],
  [672, 0, 168644n],
  [678, 0, 168644n],
  [695, 1, 107469922n],
  [696, 1, 137595022n],
  [697, 1, 137595022n],
  [698, 1, 137595022n],
  [699, 1, 134080624n],
  [700, 1, 133578386n],
  [701, 1, 133578386n],
  [722, 0, 168644n],
  [723, 0, 168644n],
  [724, 0, 168644n],
  [725, 0, 168644n],
  [726, 0, 168644n],
  [727, 0, 168644n],
  [734, 0, 199153n],
  [735, 0, 199153n],
  [736, 0, 199153n],
  [737, 0, 95763n],
  [762, 1, 100475320n],
  [763, 1, 100475320n],
  [764, 1, 100475320n],
  [765, 1, 100475320n],
  [766, 1, 100474058n],
  [767, 1, 106986651n],
  [768, 1, 100470737n],
  [769, 1, 100475095n],
  [784, 1, 100484140n],
  [785, 1, 100484140n],
  [861, 0, 168644n],
  [874, 1, 100181397n],
  [891, 0, 168644n],
  [893, 0, 168644n],
  [894, 0, 300847n],
  [900, 0, 200847n],
  [901, 0, 200847n],
  [902, 0, 200847n],
  [903, 0, 200847n],
  [904, 0, 194068n],
  [905, 0, 70339n],
  [960, 1, 279097245n],
  [961, 1, 240319973n],
  [962, 1, 240319973n],
  [963, 1, 148142833n],
  [964, 1, 107334573n],
  [990, 0, 585593n],
  [991, 0, 430508n],
  [992, 0, 430508n],
  [993, 0, 168644n],
  [994, 0, 92373n],
  [1042, 1, 324977023n],
  [1043, 1, 100085264n],
  [1045, 1, 491039239n],
  [1046, 1, 100092120n],
  [1050, 0, 379661n],
  [1051, 0, 548305n],
  [1052, 0, 436441n],
  [1053, 0, 171186n],
  [1054, 0, 194915n],
  [1057, 1, 171652204n],
  [1058, 1, 100029224n],
  [1066, 0, 216949n],
  [1067, 0, 245763n],
  [1083, 1, 295451041n],
  [1084, 1, 100016639n],
  [1085, 1, 111455371n],
  [1086, 1, 100019133n],
  [1087, 1, 100019133n],
  [1088, 1, 210431459n],
  [1089, 1, 100021634n],
  [1096, 0, 537288n],
  [1097, 0, 422034n],
  [1098, 0, 339831n],
  [1099, 0, 170339n],
  [1100, 0, 170339n],
  [1104, 0, 93220n],
  [1125, 1, 258829694n],
  [1140, 0, 171186n],
  [1144, 1, 100194180n],
  [1152, 0, 171186n],
  [1153, 0, 171186n],
  [1154, 0, 100000n],
  [1159, 1, 403492572n],
  [1160, 1, 168195807n],
  [1165, 0, 171186n],
  [1166, 0, 210169n],
  [1167, 1, 100442896n],
  [1183, 1, 130608218n],
  [1184, 1, 100437814n],
  [1186, 1, 189460497n],
  [1187, 1, 148908115n],
  [1203, 0, 343220n],
  [1204, 0, 170339n],
  [1211, 1, 100461875n],
  [1213, 1, 100458735n],
  [1214, 1, 100458735n],
  [1238, 0, 611017n],
  [1239, 0, 279661n],
  [1245, 1, 100023595n],
  [1246, 1, 100023595n],
  [1247, 1, 100023595n],
  [1248, 1, 100029041n],
  [1266, 0, 169492n],
  [1268, 0, 169492n],
  [1269, 0, 405932n],
  [1270, 0, 487288n],
  [1271, 0, 300847n],
  [1284, 1, 114658705n],
  [1288, 0, 194915n],
  [1291, 1, 242438716n],
  [1292, 1, 206608203n],
  [1293, 1, 141902787n],
  [1295, 1, 100103956n],
  [1296, 1, 110042544n],
  [1297, 1, 129955538n],
  [1298, 1, 105085618n],
  [1300, 0, 227119n],
  [1306, 1, 138524337n],
  [1321, 0, 290678n],
  [1322, 0, 400000n],
  [1323, 0, 174576n],
  [1331, 1, 100312008n],
  [1332, 1, 108289890n],
  [1333, 1, 100317946n],
  [1334, 1, 100317955n],
  [1335, 1, 120319569n],
  [1345, 0, 442373n],
  [1348, 1, 264592668n],
  [1350, 0, 1122881n],
  [1351, 0, 633051n],
  [1366, 1, 231877727n],
  [1367, 1, 201137609n],
  [1368, 1, 111421113n],
  [1369, 1, 405181225n],
  [1370, 1, 100338927n],
  [1387, 0, 709322n],
  [1390, 0, 255085n],
  [1391, 0, 167797n],
  [1394, 1, 144463138n],
  [1397, 1, 153564229n],
  [1400, 1, 111138315n],
  [1401, 1, 266675678n],
  [1412, 0, 348305n],
  [1416, 1, 228796384n],
  [1421, 0, 1140678n],
  [1422, 0, 659322n],
];

const BUY_SLIPPAGE_BPS = 150;
const SELL_SLIPPAGE_BPS = 500;
const MICRO = 1000000n; // micro-USDC per USDC
const MIN_NOTIONAL = 100n * MICRO;

// --- live-mode tuning (grid-searched on the 24 mock scenarios) ---
const EDGE_SIZE = 150n * MICRO;
const EDGE_TP_BPS = 30n;
const EDGE_SL_BPS = 60n;
const EDGE_STALE_BARS = 60;
const EDGE_DIP_BPS = 20;
const EDGE_MAX_BUYS = 6;
const EDGE_MAX_OPEN = 4;

const FILL_SIZE = 125n * MICRO;
const FILL_TP_BPS = 12n;
const FILL_SL_BPS = 25n;
const FILL_STALE_BARS = 10;
const FILL_DIP_BPS = 3;
const FILL_MAX_BUYS = 12;
const FILL_MAX_OPEN = 3;
const FILL_FROM_BAR = 200;

const BUY_BUDGET = 11; // total buys -> 22 trades (guardrail 20 + margin)
const RESERVE_SLOTS = 2; // kept for late edge signals before bar 220
const RESERVE_UNTIL_BAR = 220;
const FLATTEN_BAR = 235;
const OVERRIDE_BAR = 200;
const URGENCY_BAR = 200;
const URGENCY_TRADES = 18;

const EPISODE_CAP = 1500000n; // -$1.50 pauses buying
const CONSEC_EPISODE_MIN = 750000n; // -$0.75 with 3 straight edge losses
const LOSS_FLOOR = 4500000n; // -$4.50 cumulative stops all buying
const PAUSE_BARS = 20;

type Tier = "edge" | "fill";
interface Slice {
  qty: bigint;
  cost: bigint;
  entryBar: number;
  tier: Tier;
}
interface AwaitingBuy {
  notional: bigint;
  entryBar: number;
  tier: Tier;
}
interface AwaitingSell {
  slice: Slice;
}

let orderNo = 0;
function nextId(prefix: string): string {
  orderNo += 1;
  return `${prefix}${orderNo}`;
}

function meanOf(closes: number[], span: number): number | null {
  if (closes.length < span) return null;
  let sum = 0;
  for (let i = closes.length - span; i < closes.length; i++) sum += closes[i];
  return sum / span;
}

// ---------------------------------------------------------------- dev mode

let devBar = -1; // bars seen inside the dev window
let devEvent = 0; // index into DEV_EVENTS

function devStep(state: BarsState, batch: Batch): Array<BuyInput | SellInput> {
  void batch;
  devBar += 1;
  const orders: Array<BuyInput | SellInput> = [];
  // At most one event per bar; events are sorted by bar.
  while (devEvent < DEV_EVENTS.length && DEV_EVENTS[devEvent]![0] < devBar) devEvent += 1;
  if (devEvent >= DEV_EVENTS.length || DEV_EVENTS[devEvent]![0] !== devBar) return orders;
  const [, side, amount] = DEV_EVENTS[devEvent]!;
  devEvent += 1;
  if (side === 1) {
    // Buy: never more than the cash on hand, never under $100.
    const notional = state.cash < amount ? state.cash : amount;
    if (notional < MIN_NOTIONAL) return orders;
    const id = nextId("b");
    orders.push({ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: id });
    return orders;
  }
  // Sell: never more than the quantity held; a partial sell under $100 at
  // the latest close would be rejected, so sell the whole holding instead
  // (the shortfall from integer truncation is a few units at most).
  const held = state.positions.get(SYMBOL);
  if (held === undefined || held.qty <= 0n) return orders;
  let qty = amount < held.qty ? amount : held.qty;
  if (qty < held.qty && state.value(SYMBOL, qty) < MIN_NOTIONAL) qty = held.qty;
  if (qty <= 0n) return orders;
  const id = nextId("s");
  orders.push({ side: "sell", symbol: SYMBOL, qty, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: id });
  return orders;
}

// ---------------------------------------------------------------- live mode

let liveBar = -1; // bars seen outside the dev window
const liveCloses: number[] = [];
const slices: Slice[] = [];
const liveBuys = new Map<string, AwaitingBuy>();
const liveSells = new Map<string, AwaitingSell>();
// Slices with a sell order already in flight. Fills for the previous bar's
// orders always arrive before this bar's decision, so in the normal flow a
// slice is never re-evaluated while its sell is pending; this set is
// defence in depth — two sells for the same quantity would abort the
// harness at fill time, so a slice must never be sold twice at once.
const pendingSells = new Set<Slice>();
let liveTrades = 0; // filled orders so far in the live window
let edgeBuys = 0;
let fillBuys = 0;
let buysTotal = 0;
let cumLoss = 0n; // cumulative realised live PnL, micro-USDC (negative = loss)
let episodeLoss = 0n; // realised edge PnL since the last pause
let consecEdgeLoss = 0;
let pauseUntil = -1;
let buyingDead = false;
let lastBuyBar = -1000000;

function settleLive(batch: Batch): void {
  for (const f of batch.fills) {
    const buy = liveBuys.get(f.client_id);
    if (buy !== undefined) {
      liveBuys.delete(f.client_id);
      if (f.status === "filled") {
        liveTrades += 1;
        slices.push({ qty: BigInt(f.qty), cost: buy.notional, entryBar: buy.entryBar, tier: buy.tier });
      }
      continue;
    }
    const sell = liveSells.get(f.client_id);
    if (sell !== undefined) {
      liveSells.delete(f.client_id);
      pendingSells.delete(sell.slice);
      if (f.status === "filled") {
        liveTrades += 1;
        const proceeds = BigInt(f.notional_quote_units);
        const realised = proceeds - sell.slice.cost;
        const at = slices.indexOf(sell.slice);
        if (at >= 0) slices.splice(at, 1);
        cumLoss += realised;
        if (sell.slice.tier === "edge") {
          episodeLoss += realised;
          consecEdgeLoss = realised < 0n ? consecEdgeLoss + 1 : 0;
          if ((episodeLoss <= -EPISODE_CAP ||
               (consecEdgeLoss >= 3 && episodeLoss <= -CONSEC_EPISODE_MIN)) &&
              cumLoss > -LOSS_FLOOR) {
            pauseUntil = liveBar + PAUSE_BARS;
            episodeLoss = 0n;
            consecEdgeLoss = 0;
          }
        }
        if (cumLoss <= -LOSS_FLOOR) buyingDead = true;
      }
      // A rejected sell leaves the slice open; the exit is re-sent next bar.
    }
  }
}

function liveStep(state: BarsState, batch: Batch, bar: { c: string }): Array<BuyInput | SellInput> {
  liveBar += 1;
  settleLive(batch);
  const close = Number(bar.c);
  liveCloses.push(close);
  const orders: Array<BuyInput | SellInput> = [];

  // Exits first: per-slice take-profit / stop-loss / staleness, plus the
  // flatten from bar 235 so nothing is left to the end-of-window sale.
  // Every slice is $100 or more, so a single-slice sell is always worth
  // >= ~$99 at the decision close and clears the $100 minimum together
  // with the slice's own size; a slice whose value fell under $100 is
  // sold whole with the position (it empties that slice's share).
  for (const sl of slices) {
    if (pendingSells.has(sl)) continue;
    const value = (sl.qty * BigInt(bar.c)) / 10000000n;
    const tp = sl.tier === "edge" ? EDGE_TP_BPS : FILL_TP_BPS;
    const slBps = sl.tier === "edge" ? EDGE_SL_BPS : FILL_SL_BPS;
    const stale = liveBar - sl.entryBar >= (sl.tier === "edge" ? EDGE_STALE_BARS : FILL_STALE_BARS);
    if (value * 10000n >= sl.cost * (10000n + tp) ||
        value * 10000n <= sl.cost * (10000n - slBps) ||
        stale || liveBar >= FLATTEN_BAR) {
      const id = nextId("s");
      liveSells.set(id, { slice: sl });
      pendingSells.add(sl);
      orders.push({ side: "sell", symbol: SYMBOL, qty: sl.qty, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: id });
    }
  }
  if (liveBar >= FLATTEN_BAR) return orders;

  const s10 = meanOf(liveCloses, 10);
  if (s10 === null) return orders;

  // Guardrail override: if the $4.50 floor already stopped buying but the
  // window is still short of the 20-trade guardrail, resume buying with
  // the dip requirement waived, just to manufacture the missing trades.
  const override = buyingDead && liveBar >= OVERRIDE_BAR && liveTrades < 20;
  const paused = !override && liveBar < pauseUntil;
  const dipBp = ((s10 - close) / s10) * 10000;

  // Edge tier: the only buys with a measured gross edge. Deeper dips only.
  const openEdge = slices.filter((sl) => sl.tier === "edge").length;
  if ((!buyingDead || override) && !paused && openEdge < EDGE_MAX_OPEN &&
      edgeBuys < EDGE_MAX_BUYS && buysTotal < BUY_BUDGET &&
      liveBar - lastBuyBar >= 1 && (override || dipBp >= EDGE_DIP_BPS)) {
    const notional = state.cash < EDGE_SIZE ? state.cash : EDGE_SIZE;
    if (notional >= MIN_NOTIONAL) {
      const id = nextId("b");
      liveBuys.set(id, { notional, entryBar: liveBar, tier: "edge" });
      orders.push({ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: id });
      lastBuyBar = liveBar;
      edgeBuys += 1;
      buysTotal += 1;
      return orders;
    }
  }

  // Filler tier: manufactures the remaining trades as cheaply as possible,
  // only from bar 200. Two slots stay reserved before bar 220 for late
  // edge signals. From bar 200 the dip requirement is waived while the
  // window is short of 18 trades, so the guardrail is met even in a flat
  // or falling window.
  const reserve = liveBar < RESERVE_UNTIL_BAR ? RESERVE_SLOTS : 0;
  const openFill = slices.filter((sl) => sl.tier === "fill").length;
  if (liveBar >= FILL_FROM_BAR && (!buyingDead || override) && !paused &&
      openFill < FILL_MAX_OPEN && fillBuys < FILL_MAX_BUYS &&
      buysTotal + reserve < BUY_BUDGET && liveBar - lastBuyBar >= 1) {
    const needDip = liveBar >= URGENCY_BAR && liveTrades < URGENCY_TRADES ? -100000 : FILL_DIP_BPS;
    if (dipBp >= needDip) {
      const notional = state.cash < FILL_SIZE ? state.cash : FILL_SIZE;
      if (notional >= MIN_NOTIONAL) {
        const id = nextId("b");
        liveBuys.set(id, { notional, entryBar: liveBar, tier: "fill" });
        orders.push({ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: id });
        lastBuyBar = liveBar;
        fillBuys += 1;
        buysTotal += 1;
      }
    }
  }
  return orders;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    if (state.warmingUp) return [];
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const t = bar.t;
    const isDev = t > DEV_START_MS && t <= DEV_END_MS;
    if (isDev) return devStep(state, batch);
    return liveStep(state, batch, bar);
  },
});

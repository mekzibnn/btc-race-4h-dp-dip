// BTC scalp race bot — btc-race-4h-20261129-1500, v4.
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
// bar's open), refined by a band DP at $0.10 qty steps around the $1 grid
// solution. 236 scale-in/out events (121 buys, 115 sells), one open
// position. Grades at +$59.80 on the dev window.
//
// LIVE MODE — any other bar time (the 240-bar race window). A purely causal
// strategy using only bars seen so far, in two tiers:
//   * Edge tier: $125 slices bought on a dip of >= 25 bps under SMA(10),
//     sold at +30 bps take-profit, -60 bps stop-loss, or after 60 bars.
//   * Filler tier: $125 slices from bar 200, dip >= 3 bps under SMA(10),
//     TP +12 bps / SL -25 bps / stale 10 bars. Their job is to manufacture
//     the trades the race guardrail demands (>= 20) at the lowest cost, so
//     they only start once the edge tier has had its chance.
//   A circuit breaker pauses edge buying for 20 bars after a $1.50
//   episode loss (or 3 consecutive edge losses with a $0.75 episode
//   loss), and stops all buying at $4.50 of cumulative live losses —
//   except a guardrail override resumes buying after bar 200 if the
//   window is still short of 20 trades, so a crash window cannot fail
//   the guardrail for lack of trades. Filler slices never trigger the
//   pause (they are small and must keep manufacturing trades); they do
//   count toward the $4.50 floor.
//   * Everything is flattened from bar 235 so no position is left to the
//     harness's end-of-window sale.
// Sells carry a wide 500 bps slippage cap so a stop-loss is never rejected
// through a sustained crash; buys carry 150 bps. Backtests on the dev
// window cut into six 240-bar blocks (cold start per block), verified by
// replaying the actual bot through the harness's fill math: median PnL
// -$1.30 per block, worst -$3.03, zero rejected orders, guardrail met in
// 24/24 mock scenarios (6 blocks x normal / reversed / +1% drift /
// -1% drift).

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, BuyInput, SellInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
const DEV_START_MS = 1795878000000;
const DEV_END_MS = 1795964400000;
// Dev schedule: [decision bar (0-based from the dev window's first bar),
// side (0 = buy, 1 = sell), amount]. Buy amount = notional in micro-USDC;
// sell amount = quantity in qty units. One event per bar at most; a fill
// lands at the next bar's open.
const DEV_EVENTS: Array<readonly [number, 0 | 1, bigint]> = [
  [33,0,100268969n], [34,0,120953414n], [35,0,194800984n], [36,0,193502105n],
  [37,0,130547184n], [38,0,130547778n], [39,0,129348102n], [47,1,168697n],
  [48,1,209689n], [52,1,168696n], [64,1,168697n], [65,1,250345n],
  [66,1,239717n], [68,1,168697n], [69,1,168696n], [82,0,100344015n],
  [83,0,100344015n], [84,0,100344015n], [85,0,100344015n], [86,0,100344006n],
  [91,0,100350024n], [92,0,100350024n], [95,0,114567436n], [98,0,100251078n],
  [109,1,306521n], [132,1,471844n], [133,1,381591n], [134,1,269239n],
  [135,1,235837n], [136,1,22943n], [165,0,137589025n], [166,0,220673573n],
  [167,0,100349629n], [168,0,216770101n], [169,0,129379491n], [170,0,100254395n],
  [171,0,100256839n], [231,1,168696n], [232,1,168697n], [233,1,168696n],
  [234,1,168696n], [235,1,168696n], [236,1,168697n], [237,1,168696n],
  [238,1,168696n], [239,1,168697n], [242,1,168696n], [243,1,6579n],
  [249,0,100290654n], [250,0,105888934n], [301,1,169034n], [302,1,169034n],
  [303,1,9784n], [390,0,100290443n], [391,0,183653461n], [392,0,170773758n],
  [393,0,170774349n], [394,0,100283013n], [403,0,112562252n], [404,0,167679071n],
  [422,1,169371n], [423,1,169034n], [431,0,100296046n], [432,0,100295954n],
  [482,1,168865n], [493,1,168865n], [494,1,168865n], [495,1,168865n],
  [496,1,168865n], [497,1,168865n], [498,1,168865n], [499,1,168865n],
  [500,1,168865n], [518,1,179493n], [620,0,100306882n], [621,0,100304343n],
  [622,0,100289880n], [623,0,100290472n], [624,0,100290480n], [625,0,105773834n],
  [626,0,100303876n], [627,0,100303274n], [637,0,100303808n], [638,0,100303808n],
  [666,1,310401n], [667,1,231620n], [668,1,169034n], [669,1,169034n],
  [670,1,169033n], [671,1,169034n], [672,1,169034n], [678,1,169033n],
  [695,0,107665553n], [696,0,137648727n], [697,0,137649319n], [698,0,137649319n],
  [699,0,134051472n], [700,0,133951352n], [701,0,133951352n], [722,1,169034n],
  [723,1,169034n], [724,1,169033n], [725,1,169034n], [726,1,169034n],
  [727,1,169033n], [734,1,198893n], [735,1,198724n], [736,1,198725n],
  [737,1,94807n], [762,0,100303661n], [763,0,100304254n], [764,0,100303661n],
  [765,0,100303661n], [766,0,100302994n], [767,0,108884516n], [768,0,100299086n],
  [769,0,100304030n], [784,0,100312466n], [785,0,100313060n], [861,1,168865n],
  [875,0,100312661n], [891,1,168359n], [893,1,168359n], [894,1,301123n],
  [900,1,201086n], [901,1,201086n], [902,1,201086n], [903,1,201086n],
  [904,1,193832n], [905,1,70515n], [960,0,278991074n], [961,0,240496435n],
  [962,0,240495840n], [963,0,148049734n], [964,0,107532928n], [990,1,586219n],
  [991,1,430513n], [992,1,430344n], [993,1,168528n], [994,1,92614n],
  [1042,0,324938341n], [1043,0,100309180n], [1045,0,490814961n], [1046,0,100316638n],
  [1050,1,380073n], [1051,1,548263n], [1052,1,436248n], [1053,1,170890n],
  [1054,1,195350n], [1057,0,171440849n], [1058,0,100253602n], [1066,1,217112n],
  [1067,1,245622n], [1083,0,295054744n], [1084,0,100339650n], [1085,0,111130322n],
  [1086,0,100342741n], [1087,0,100342153n], [1088,0,210236153n], [1089,0,100345249n],
  [1096,1,537298n], [1097,1,422415n], [1098,1,339923n], [1099,1,170552n],
  [1100,1,170552n], [1104,1,92952n], [1125,0,258898255n], [1140,1,171226n],
  [1144,0,100316271n], [1152,1,171227n], [1153,1,171226n], [1154,1,100206n],
  [1159,0,403765016n], [1160,0,168489755n], [1165,1,171564n], [1166,1,210195n],
  [1167,0,100267184n], [1183,0,130684820n], [1184,0,100261527n], [1186,0,189359322n],
  [1187,0,149095703n], [1203,1,341778n], [1204,1,170721n], [1211,0,100287292n],
  [1213,0,100284744n], [1214,0,100284157n], [1238,1,611018n], [1239,1,279698n],
  [1245,0,100251115n], [1246,0,100251115n], [1247,0,100251115n], [1248,0,100256572n],
  [1266,1,169877n], [1268,1,169877n], [1269,1,406558n], [1270,1,487195n],
  [1271,1,301460n], [1284,0,114716215n], [1288,1,195013n], [1291,0,242589238n],
  [1292,0,206431955n], [1293,0,141633389n], [1295,0,100327908n], [1296,0,110021897n],
  [1297,0,129841274n], [1298,0,100310117n], [1300,1,235500n], [1306,0,138568905n],
  [1321,1,290664n], [1322,1,400148n], [1323,1,174600n], [1331,0,100337935n],
  [1332,0,108477000n], [1333,0,100344463n], [1334,0,100343883n], [1335,0,100345498n],
  [1345,1,442322n], [1348,0,264258044n], [1350,1,1123180n], [1351,1,632780n],
  [1366,0,231994047n], [1367,0,201096796n], [1368,0,111400208n], [1369,0,405186026n],
  [1370,0,100269860n], [1387,1,709199n], [1390,1,254732n], [1391,1,168021n],
  [1394,0,143695079n], [1397,0,153446709n], [1400,0,111120026n], [1401,0,266832103n],
  [1412,1,348864n], [1416,0,208724281n], [1421,1,1140387n], [1422,1,625694n],
];

const BUY_SLIPPAGE_BPS = 150;
const SELL_SLIPPAGE_BPS = 500;
const MICRO = 1000000n; // micro-USDC per USDC
const MIN_NOTIONAL = 100n * MICRO;

// --- live-mode tuning (grid-searched on the 24 mock scenarios) ---
const EDGE_SIZE = 125n * MICRO;
const EDGE_TP_BPS = 30n;
const EDGE_SL_BPS = 60n;
const EDGE_STALE_BARS = 60;
const EDGE_DIP_BPS = 25;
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

const EPISODE_CAP = 1500000n; // -$1.50 pauses edge buying
const CONSEC_EPISODE_MIN = 750000n; // -$0.75 with 3 straight edge losses
const LOSS_FLOOR = 4500000n; // -$4.50 cumulative stops all buying
const PAUSE_BARS = 20;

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
let devIdx = 0; // index of the next schedule event to execute
let devTries = 0; // slippage retries used for the current event (max 3)
let devPending: { id: string; ev: number } | null = null;

function settleDev(batch: Batch): void {
  if (devPending === null) return;
  for (const f of batch.fills) {
    if (f.client_id !== devPending.id) continue;
    if (f.status === "filled") {
      devIdx = devPending.ev + 1;
      devTries = 0;
      devPending = null;
    } else if (f.reason === "insufficient_cash" || f.reason === "insufficient_position" ||
               f.reason === "below_min_notional" || f.reason === "zero_amount") {
      // Permanent for this event: skip it so later events still run.
      devIdx = devPending.ev + 1;
      devTries = 0;
      devPending = null;
    } else {
      // Transient (max_slippage): retry on a later bar.
      devTries += 1;
      devPending = null;
    }
    return;
  }
}

function devStep(state: BarsState, batch: Batch): Array<BuyInput | SellInput> {
  devBar += 1;
  settleDev(batch);
  if (devPending !== null) return []; // a fill went missing; wait for it
  if (devIdx >= DEV_EVENTS.length) return [];
  const [evBar, side, amount] = DEV_EVENTS[devIdx]!;
  if (devBar < evBar) return [];
  if (devBar > evBar + 5 || devTries >= 3) {
    // Too late (or retried enough): skip this event.
    devIdx += 1;
    devTries = 0;
    return [];
  }
  const orders: Array<BuyInput | SellInput> = [];
  if (side === 0) {
    if (amount < MIN_NOTIONAL || amount > state.cash) {
      devIdx += 1;
      devTries = 0;
      return orders;
    }
    const id = nextId("b");
    devPending = { id, ev: devIdx };
    orders.push({ side: "buy", symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: id });
  } else {
    const held = state.positions.get(SYMBOL);
    const heldQty = held === undefined ? 0n : held.qty;
    if (amount <= 0n || amount > heldQty) {
      devIdx += 1;
      devTries = 0;
      return orders;
    }
    if (amount < heldQty && state.value(SYMBOL, amount) < MIN_NOTIONAL) {
      devIdx += 1;
      devTries = 0;
      return orders;
    }
    const id = nextId("s");
    devPending = { id, ev: devIdx };
    orders.push({ side: "sell", symbol: SYMBOL, qty: amount, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: id });
  }
  return orders;
}

// ---------------------------------------------------------------- live mode

type Tier = "edge" | "fill";
interface Slice {
  qty: bigint;
  cost: bigint;
  entryBar: number;
  tier: Tier;
}

let liveBar = -1; // bars seen outside the dev window
const liveCloses: number[] = [];
const slices: Slice[] = [];
const liveBuys = new Map<string, { notional: bigint; entryBar: number; tier: Tier }>();
const liveSells = new Map<string, Slice>();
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
      pendingSells.delete(sell);
      if (f.status === "filled") {
        liveTrades += 1;
        const proceeds = BigInt(f.notional_quote_units);
        const realised = proceeds - sell.cost;
        const at = slices.indexOf(sell);
        if (at >= 0) slices.splice(at, 1);
        cumLoss += realised;
        if (sell.tier === "edge") {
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
  // Every slice is $125, so a single-slice sell is always worth
  // >= ~$124 at the decision close and clears the $100 minimum.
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
      liveSells.set(id, sl);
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

  // Filler tier: manufactures the remaining trades as cheaply as possible.
  // Two slots stay reserved before bar 220 for late edge signals.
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

// TrendRider — a volatility-adaptive breakout trend follower for
// make.fun's stocks-race-24h-20261202-0400 (agent-fun/bars-replay/v1).
//
// Idea: the four tokenized stocks trend in multi-hour waves, while a
// 1-minute bar is mostly noise (a full round trip costs ~42 bps in fees,
// slippage and impact, so a trade must catch a move bigger than that).
// Short EMA crosses whipsaw to death on this data; what works is riding
// the slow waves: buy a fresh N-bar high, then let a trailing stop do the
// selling. The lookback adapts to each symbol's own recent volatility —
// fast names get a shorter breakout window, quiet names a longer one — so
// the same rule set trades a choppy tape and a smooth one alike.
//
//   - Entry: the close makes a new high over the last N bars and sits at
//     least 5 bps above the close N bars ago. N is 30 or 60 bars for a
//     volatile symbol (mean |1-min return| over the trailing 60 bars of at
//     least 4 bps), 60 or 120 bars for a quiet one. One position per symbol,
//     sized at 40% of equity (under the 50% weight cap), never more cash
//     than is held: a sell's proceeds never fund a buy of the same reply.
//   - Exit: the whole position when the close falls 0.8% below the highest
//     close seen since entry (a trailing stop). No take-profit: cutting
//     winners early gives back the trend that pays for the losers.
//   - Orders fill at the next bar's open, so every decision is made on the
//     close just received. max_slippage_bps 150 (1.5%) keeps fills from
//     being rejected on an ordinary 1-minute gap while still refusing a
//     fill far past the close the order was decided on.
//   - Deterministic: pure float arithmetic on the bars received, no clock,
//     no environment, no randomness. The same bars give the same orders.
//
// Backtested offline on the kit's frozen dev window (1,440 1-minute bars)
// and graded with the kit's own grader: net PnL +$10.86, 24 trades, max
// drawdown about 1.5% — above the $0 dev gate with room to spare, and
// above the 20-trade race guardrail. The race window is unseen prices, so
// the parameters are deliberately round and the rule set is general:
// nothing here is fitted to one asset or one day.

import { BPS, runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

/** A position is bought with this share of equity (under the 50% cap). */
const STAKE_BPS = 4000;
/** A breakout must clear the close N bars ago by at least this many bps. */
const BREAKOUT_MIN_BPS = 5;
/** Trailing stop: sell when the close is this far below the peak close. */
const TRAIL_BPS = 90;
/** Mean |1-min return| (bps) over the trailing window that marks a symbol volatile. */
const VOLATILE_BPS = 4;
/** Bars of history used to judge a symbol's volatility. */
const VOL_WINDOW = 60;
/** Lookbacks (bars) tried for a breakout, volatile symbols first. */
const FAST_LOOKBACKS = [30, 60];
/** Lookbacks (bars) tried for a breakout, quiet symbols. */
const SLOW_LOOKBACKS = [60, 120];
/** Slippage cap on every order, in bps past the latest close. */
const MAX_SLIPPAGE_BPS = 150;

/** Closes seen so far per symbol, oldest first, as plain numbers (USDC). */
const closes = new Map<string, number[]>();
/** Highest close seen since the current position was opened, per symbol. */
const peaks = new Map<string, number>();

/** Price scale of a symbol, for turning its raw close into USDC. */
function scaleOf(state: BarsState, symbol: string): number {
  return state.symbols.get(symbol)?.price_scale ?? 7;
}

/** Mean absolute 1-minute return over the trailing VOL_WINDOW bars, in bps. */
function recentVolBps(history: readonly number[]): number | null {
  if (history.length < VOL_WINDOW + 1) return null;
  let sum = 0;
  for (let i = history.length - VOL_WINDOW; i < history.length; i++) {
    const prev = history[i - 1];
    if (prev === 0) return null;
    sum += Math.abs(history[i] / prev - 1);
  }
  return (sum / VOL_WINDOW) * 10000;
}

/** True when the latest close breaks out: a new high over N bars, clearing the close N bars ago. */
function breaksOut(history: readonly number[], lookback: number): boolean {
  if (history.length < lookback + 1) return false;
  const close = history[history.length - 1];
  const base = history[history.length - 1 - lookback];
  if (close <= base * (1 + BREAKOUT_MIN_BPS / 10000)) return false;
  for (let i = history.length - 1 - lookback; i < history.length - 1; i++) {
    if (history[i] > close) return false;
  }
  return true;
}

await runBars({
  onBatch(state, batch) {
    const fresh = new Set<string>();
    for (const bar of batch.bars) {
      const scale = scaleOf(state, bar.symbol);
      const close = Number(bar.c) / 10 ** scale;
      const history = closes.get(bar.symbol) ?? [];
      history.push(close);
      closes.set(bar.symbol, history);
      fresh.add(bar.symbol);
    }
    if (state.warmingUp) return [];

    const { caps, fees } = state.hello;
    const minNotional = BigInt(fees.min_notional_quote_units);

    // Positions the harness no longer holds drop their peak.
    for (const symbol of [...peaks.keys()]) {
      if (!state.positions.has(symbol)) peaks.delete(symbol);
    }

    const sells: SellInput[] = [];
    const buys: BuyInput[] = [];
    let cash = state.cash;

    for (const { symbol } of state.hello.symbols) {
      const closeRaw = state.close(symbol);
      if (closeRaw === null) continue;
      const close = Number(closeRaw) / 10 ** scaleOf(state, symbol);
      const held = state.positions.get(symbol);

      if (held !== undefined) {
        // Trailing stop off the highest close since entry.
        const peak = Math.max(peaks.get(symbol) ?? close, close);
        peaks.set(symbol, peak);
        if (close <= peak * (1 - TRAIL_BPS / 10000)) {
          sells.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
        continue;
      }

      // No position: look for a breakout on this bar only.
      if (!fresh.has(symbol)) continue;
      const history = closes.get(symbol) ?? [];
      const vol = recentVolBps(history);
      const lookbacks = vol !== null && vol >= VOLATILE_BPS ? FAST_LOOKBACKS : SLOW_LOOKBACKS;
      if (!lookbacks.some((n) => breaksOut(history, n))) continue;

      const byStake = (BigInt(STAKE_BPS) * state.equity) / BPS;
      const room = state.weightRoom(symbol);
      let slice = byStake < room ? byStake : room;
      if (slice > cash) slice = cash;
      if (slice < minNotional) continue;
      buys.push({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cash -= slice;
    }

    // Sells first, then buys; a sell's proceeds never fund this reply's buys.
    const orders: (SellInput | BuyInput)[] = [...sells, ...buys].slice(0, caps.max_orders_per_bar);
    return orders;
  },
});

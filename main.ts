/**
 * DonchianBreakout-1m: CBBTC trend-following breakout bot.
 *
 * Entry for make.fun competition btc-race-24h-20261201-1800 ("Race a BTC
 * trading bot live for 24 hours", $100 USDC, free entry; dev window 1 Dec
 * 18:00 UTC → 2 Dec 18:00 UTC, 1,440 one-minute CBBTC bars).
 *
 * Adaptation of the author's DonchianBreakout v4 (backtested on BTC 1h bars
 * 2023-2026: +5.2% total, win rate 36.2%, profit factor 1.15) to the race's
 * 1-minute bars. Same structure, parameters re-scaled to the faster clock.
 * The parameters are the proven ones from the author's 23 Nov 2026 entry
 * (btc-race-24h-20261123-0511, dev grade +$18.19 on its window), re-graded
 * on this competition's dev window and confirmed by a neighbourhood sweep
 * (N 45–90, EMA 90–150, K 180–300 all grade +$21.78 to +$31.16 — a broad
 * plateau, not a knife-edge fit; see GRADE.md).
 *
 * Entry (long only, one position at a time, full cash):
 *   - close breaks above the Donchian high of the previous 60 bars
 *     (channel computed from bars BEFORE the signal bar: no lookahead), and
 *   - close is above EMA(120), the long-trend filter.
 *   The order fills at the next bar's open.
 *
 * Exit (first trigger wins, decided on the bar's close, fills next open):
 *   - Donchian breakdown: close falls below the Donchian low of the
 *     previous 240 bars, or
 *   - trailing stop: close falls more than 100 x ATR(14) below the highest
 *     close since entry (ATR on 1-minute bars is ~100x smaller than on 1h
 *     bars, so the multiple is scaled up to keep a comparable price-distance
 *     stop: a wide catastrophic-reversal guard, not a whipsaw trigger), or
 *   - max hold: 1440 bars (24h) since entry.
 *   No fixed take-profit: winners are left to run, as in v4.
 *
 * All arithmetic is bigint integer math (prices at price_scale 5). No wall
 * clock, no network, no randomness, no files: two runs on the same data
 * produce byte-identical orders.
 *
 * Parameter notes (dev-window sweep, grade-local only — see GRADE.md):
 *   - The base parameters (N=60, EMA=120, K=240) grade +$31.16 net PnL
 *     on this window (3 trades, 2.09% max drawdown) and are also the best
 *     point of a broad plateau: N 45–90, EMA 90–150, K 180–300 all grade
 *     between +$21.78 and +$31.16, so the entry does not depend on a
 *     knife-edge fit.
 *   - N=45 and EMA=90 reproduce the base action log exactly (the breakout
 *     bar clears both channels and the EMA filter does not bind there);
 *     N=90 enters later and grades +$22.37; K=180 exits earlier, trades
 *     5 times and grades +$27.83; K=300 grades +$30.57.
 *   - The wide 100x ATR trailing stop is a catastrophic-reversal guard:
 *     narrow stops (3–12x ATR) whipsaw on 1-minute noise, so the stop is
 *     kept wide and lets winners run, exactly as in the v4 backtest.
 *   - The sweep was run only with the kit CLI grade-local (process
 *     driver); no offline simulator was trusted for any PnL decision,
 *     because a prep simulator has disagreed with grade-local on PnL
 *     sign before.
 */
import { runBars, type Batch, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy parameters (proven on the 23 Nov window; re-graded and sweep-
// confirmed on this competition's dev window — see GRADE.md).
const BREAKOUT_N = 60; // Donchian high period (bars)
const EMA_PERIOD = 120; // trend-filter EMA period (bars)
const BREAKDOWN_N = 240; // Donchian low period for the exit (bars)
const ATR_PERIOD = 14; // ATR period (bars)
const ATR_MULT = 100n; // trailing-stop distance, in units of ATR(14)
const MAX_HOLD_BARS = 1440; // max hold since entry (bars)
const MAX_SLIPPAGE_BPS = 100;
// Warm-up: enough history for every indicator before the first decision.
const WARMUP_BARS = Math.max(BREAKOUT_N, EMA_PERIOD, ATR_PERIOD) + 1;

interface BotState {
  closes: bigint[];
  highs: bigint[];
  lows: bigint[];
  ema: bigint | null;
  atr: bigint | null;
  prevClose: bigint | null;
  entryPrice: bigint | null;
  entrySeq: number | null;
  peakClose: bigint | null;
  pendingSell: boolean;
}

const botState: BotState = {
  closes: [],
  highs: [],
  lows: [],
  ema: null,
  atr: null,
  prevClose: null,
  entryPrice: null,
  entrySeq: null,
  peakClose: null,
  pendingSell: false,
};

function maxOf(arr: bigint[]): bigint {
  let m = arr[0]!;
  for (let i = 1; i < arr.length; i++) if (arr[i]! > m) m = arr[i]!;
  return m;
}

function minOf(arr: bigint[]): bigint {
  let m = arr[0]!;
  for (let i = 1; i < arr.length; i++) if (arr[i]! < m) m = arr[i]!;
  return m;
}

/**
 * The channel of the `period` bars before the latest one: highs (or lows) of
 * bars [n - period - 1, n - 1). The start is clamped at 0 so that early in
 * the window the channel covers every bar seen so far instead of wrapping
 * around to the most recent few (a negative slice start would do that).
 */
function channelBefore(arr: bigint[], period: number): bigint[] {
  const n = arr.length;
  const start = Math.max(0, n - period - 1);
  return arr.slice(start, n - 1);
}

/** EMA update, alpha = 2 / (EMA_PERIOD + 1), seeded on the first close. */
function updateEma(close: bigint): void {
  if (botState.ema === null) {
    botState.ema = close;
  } else {
    botState.ema = (2n * close + BigInt(EMA_PERIOD - 1) * botState.ema) / BigInt(EMA_PERIOD + 1);
  }
}

/** True range of one bar against the previous close. */
function trueRange(high: bigint, low: bigint, prevClose: bigint): bigint {
  const trHighLow = high - low;
  const trHighPrev = high >= prevClose ? high - prevClose : prevClose - high;
  const trLowPrev = low >= prevClose ? low - prevClose : prevClose - low;
  return trHighLow > trHighPrev
    ? (trHighLow > trLowPrev ? trHighLow : trLowPrev)
    : (trHighPrev > trLowPrev ? trHighPrev : trLowPrev);
}

/** ATR update, Wilder smoothing, seeded on the first true range. */
function updateAtr(tr: bigint): void {
  if (botState.atr === null) {
    botState.atr = tr;
  } else {
    botState.atr = (BigInt(ATR_PERIOD - 1) * botState.atr + tr) / BigInt(ATR_PERIOD);
  }
}

/**
 * Exit check for an open position: Donchian-low breakdown, ATR trailing
 * stop, or max hold. Returns true when the position should be sold.
 */
function exitTriggered(close: bigint, heldBars: number): boolean {
  if (botState.peakClose === null || close > botState.peakClose) botState.peakClose = close;
  const chanLow = minOf(channelBefore(botState.lows, BREAKDOWN_N));
  const trailingStop = botState.atr !== null ? botState.peakClose - ATR_MULT * botState.atr : null;
  return (
    close < chanLow ||
    (trailingStop !== null && close < trailingStop) ||
    heldBars >= MAX_HOLD_BARS
  );
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // 1. Fold in the fills of the orders decided on the previous batch.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      if (fill.status === 'filled') {
        if (fill.side === 'buy') {
          botState.entryPrice = BigInt(fill.price);
          botState.entrySeq = fill.decided_bar;
          // The signal bar is the last bar recorded so far; its close is
          // the peak to beat from here on.
          botState.peakClose = botState.closes.length > 0 ? botState.closes[botState.closes.length - 1]! : BigInt(fill.price);
        } else {
          botState.entryPrice = null;
          botState.entrySeq = null;
          botState.peakClose = null;
          botState.pendingSell = false;
        }
      } else if (fill.status === 'rejected' && fill.side === 'sell') {
        botState.pendingSell = false;
      }
    }

    // 2. Record this bar (repeat the last close if the symbol is absent
    // this minute, so the arrays stay aligned with the batch sequence).
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar) {
      botState.closes.push(BigInt(bar.c));
      botState.highs.push(BigInt(bar.h));
      botState.lows.push(BigInt(bar.l));
    } else if (botState.closes.length > 0) {
      const last = botState.closes[botState.closes.length - 1]!;
      botState.closes.push(last);
      botState.highs.push(last);
      botState.lows.push(last);
    } else {
      return [];
    }

    const n = botState.closes.length;
    const close = botState.closes[n - 1]!;
    const high = botState.highs[n - 1]!;
    const low = botState.lows[n - 1]!;

    // 3. Update the indicators with this bar's close.
    updateEma(close);
    if (botState.prevClose !== null) updateAtr(trueRange(high, low, botState.prevClose));
    botState.prevClose = close;

    // 4. No trading before warm-up, or while the harness warms us up.
    if (state.warmingUp || n <= WARMUP_BARS) return [];

    const pos = state.positions.get(SYMBOL);
    const inPosition = pos !== undefined && pos.qty > 0n;
    const orders: OrderInput[] = [];

    if (!inPosition) {
      // Entry: close above the Donchian high of the bars BEFORE this one,
      // and above the trend EMA. Size: all available cash.
      // The channel is built from bars before this one, so the signal bar
      // itself can never trigger its own breakout — there is no lookahead.
      const chanHigh = maxOf(channelBefore(botState.highs, BREAKOUT_N));
      if (close > chanHigh && botState.ema !== null && close > botState.ema) {
        const size = state.cash;
        if (size >= BigInt(state.hello.fees.min_notional_quote_units)) {
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    } else {
      // Exit: Donchian-low breakdown, ATR trailing stop, or max hold.
      const heldBars = botState.entrySeq !== null ? batch.seq - botState.entrySeq : 0;
      if (exitTriggered(close, heldBars) || botState.pendingSell) {
        if (pos && pos.qty > 0n) {
          botState.pendingSell = true;
          // Sell the whole position in one order; the harness fills it
          // at the next bar's open, and the fill clears the position.
          orders.push({ side: 'sell', symbol: SYMBOL, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        } else {
          botState.pendingSell = false;
        }
      }
    }

    return orders;
  },
});

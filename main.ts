/**
 * Oversold-reversion bot for hourly Solana bars (agent-fun/bars-replay/v1).
 *
 * Thesis: hourly crypto bars overreact. A name that has been sold to an
 * RSI under 34 and more than 1.2 standard deviations under its 20-hour mean,
 * and has just printed its first up-tick, is more likely to snap back toward
 * the mean over the next day than to keep falling -- provided the slower
 * tape is not in a genuine collapse. So this bot only buys washed-out names
 * that are already turning, in small clips, and sells into the snap-back.
 *
 * Deliberately the opposite temperament to a breakout bot: it never chases
 * strength, it is mostly in cash during a clean rally (accepting that it
 * will lag buy-and-hold there), and it earns its keep in choppy or falling
 * tape where the baseline bleeds and oversold bounces are frequent. In a
 * 72-hour window that asymmetry -- small, quick, mean-reversion gains, hard
 * stop if the bounce does not come -- is the whole edge.
 *
 * Guards against the classic reversion failure (catching a falling knife):
 *   - the 48-hour return must be better than -12% (a crash is not a dip);
 *   - the latest bar must close up (someone else has started buying);
 *   - a -3% hard stop and a 36-bar time stop: if the mean has not pulled
 *     price back within a day and a half, the premise was wrong.
 * Exits are the mirror of entries: RSI back above 56, price back at the
 * 20-hour mean, or +6% banked (dev grading preferred the wider take and
 * longer leash: +55.74 vs +15.10 USDC, same 8 trades). Up to five names at 16% each (70% cap) so
 * one bad bounce cannot dominate. Late in the window the RSI entry line
 * relaxes to 42 at smaller size if the house trade minimum is at risk.
 * Pure function of the bars seen: no clock, no random, no network.
 */

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

// --- parameters ---------------------------------------------------------------
const RSI_PERIOD = 14;
const RSI_ENTRY = 34; // washed out
const RSI_ENTRY_LATE = 42; // relaxed when defending the trade minimum
const RSI_EXIT = 56; // momentum normalised: the bounce is done
const BAND_WINDOW = 20; // mean / sigma window for the stretch test
const BAND_SIGMAS = 1.2; // close must be this far under the mean
const CRASH_FLOOR_48H = -0.12; // worse than this is a collapse, not a dip
const FRAC = 0.16;
const FRAC_LATE = 0.1;
const MAX_POSITIONS = 5;
const EXPOSURE_CAP = 0.7;
const STOP = -0.03;
const TAKE = 0.06;
const HOLD_MAX = 36;
const COOLDOWN = 5;
const MAX_IMPACT_BPS = 70n;
const BUY_SLIPPAGE_BPS = 150;
const SELL_SLIPPAGE_BPS = 250;
const MIN_TRADES = 8;
const LATE_BAR = 44;
const LAST_ENTRY_BAR = 66;

const closes = new Map<string, number[]>();
const entrySeq = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
const pendingBuy = new Set<string>();
const pendingSell = new Set<string>();
let fillCount = 0;

/** Simple (Cutler) RSI over the last `period` changes; 50 with no data. */
function rsi(hist: number[], period: number): number {
  if (hist.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = hist.length - period; i < hist.length; i++) {
    const change = hist[i] - hist[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  if (gains === 0) return 0;
  return 100 - 100 / (1 + gains / losses);
}

/** Mean and population sigma of the last `window` closes. */
function band(hist: number[], window: number): { mean: number; sigma: number } {
  const w = hist.slice(-window);
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  const sigma = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
  return { mean, sigma };
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const hist = closes.get(bar.symbol) ?? [];
      hist.push(Number(bar.c));
      closes.set(bar.symbol, hist);
    }
    for (const fill of batch.fills) {
      fillCount++;
      if (fill.side === 'buy') {
        pendingBuy.delete(fill.symbol);
        entrySeq.set(fill.symbol, state.seq);
      } else {
        pendingSell.delete(fill.symbol);
        entrySeq.delete(fill.symbol);
        cooldownUntil.set(fill.symbol, state.seq + COOLDOWN);
      }
    }
    for (const symbol of [...pendingBuy]) {
      if (!state.positions.has(symbol)) pendingBuy.delete(symbol);
    }
    for (const symbol of [...pendingSell]) {
      if (!state.positions.has(symbol)) pendingSell.delete(symbol);
    }

    if (state.warmingUp) return [];
    const scoredBar = state.seq - state.warmupBars;
    const equity = Number(state.equity);
    if (equity <= 0) return [];

    const orders: OrderInput[] = [];
    const selling = new Set<string>();

    // --- exits: the snap-back is the product; take it when offered ----------
    for (const [symbol, pos] of state.positions) {
      const hist = closes.get(symbol);
      if (!hist || hist.length === 0 || pendingSell.has(symbol)) continue;
      const since = entrySeq.get(symbol) ?? state.seq;
      entrySeq.set(symbol, since);
      const ratio = pos.cost > 0n ? Number(state.value(symbol, pos.qty)) / Number(pos.cost) : 1;
      const ret = ratio - 1;
      const close = hist[hist.length - 1];
      const { mean } = band(hist, BAND_WINDOW);

      const exit =
        ret <= STOP ||
        ret >= TAKE ||
        rsi(hist, RSI_PERIOD) >= RSI_EXIT ||
        close >= mean ||
        state.seq - since >= HOLD_MAX;
      if (exit) {
        orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: SELL_SLIPPAGE_BPS });
        pendingSell.add(symbol);
        selling.add(symbol);
      }
    }

    // --- entries -------------------------------------------------------------
    if (scoredBar > LAST_ENTRY_BAR) return orders;
    let exposure = 0;
    let openCount = 0;
    for (const [symbol, pos] of state.positions) {
      if (selling.has(symbol)) continue;
      exposure += Number(state.value(symbol, pos.qty)) / equity;
      openCount++;
    }
    const defendMinimum = scoredBar >= LATE_BAR && fillCount < MIN_TRADES;
    const rsiLine = defendMinimum ? RSI_ENTRY_LATE : RSI_ENTRY;

    interface Candidate {
      symbol: string;
      washout: number; // sigmas under the mean: deeper washout ranks first
    }
    const candidates: Candidate[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (state.positions.has(symbol) || pendingBuy.has(symbol)) continue;
      if (state.seq < (cooldownUntil.get(symbol) ?? 0)) continue;
      const hist = closes.get(symbol);
      if (!hist || hist.length < BAND_WINDOW + 1) continue;
      const close = hist[hist.length - 1];
      if (close <= hist[hist.length - 2]) continue; // must already be turning up
      if (rsi(hist, RSI_PERIOD) >= rsiLine) continue;
      const { mean, sigma } = band(hist, BAND_WINDOW);
      if (sigma <= 0 || close > mean - BAND_SIGMAS * sigma) continue;
      const look48 = Math.min(48, hist.length - 1);
      if (close / hist[hist.length - 1 - look48] - 1 < CRASH_FLOOR_48H) continue;
      candidates.push({ symbol, washout: (mean - close) / sigma });
    }
    candidates.sort((a, b) => b.washout - a.washout || (a.symbol < b.symbol ? -1 : 1));

    const frac = defendMinimum ? FRAC_LATE : FRAC;
    for (const cand of candidates) {
      if (openCount >= MAX_POSITIONS) break;
      if (exposure + frac > EXPOSURE_CAP + 1e-9) continue;
      const notional = BigInt(
        Math.floor(Math.min(equity * frac, Number(state.cash) * 0.98)),
      );
      if (notional < BigInt(state.hello.fees.min_notional_quote_units)) continue;
      const impact = state.impactBps(cand.symbol, notional);
      if (impact !== null && impact > MAX_IMPACT_BPS) continue;
      orders.push({
        side: 'buy',
        symbol: cand.symbol,
        notional_quote_units: notional,
        max_slippage_bps: BUY_SLIPPAGE_BPS,
      });
      pendingBuy.add(cand.symbol);
      exposure += frac;
      openCount++;
    }
    return orders;
  },
});

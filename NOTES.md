# Notes — clean-solana-0636

Bounty: `u-luna-dev-clean-hourly-solana-06360413` (Clean Hourly Solana
Paper Bot Benchmark, Dec 23), deadline 2026-12-25T00:00Z (07:00 WIB),
pot $2.00, top 5 paid, qualifying bots must beat buy-and-hold on forward
hourly `solana-bars-1h` bars.

## Design choices

- Pure mean reversion, deliberately opposite in temperament to a breakout
  bot: entries need RSI(14) < 34 AND close > 1.2σ under the 20h mean AND
  an up-ticking latest bar. Requiring all three keeps it out of slow
  grinds down (RSI low but price near its mean) and out of single-bar
  wicks (stretched but momentum not washed out).
- Falling-knife guards: 48h return must be better than −12%, −3% hard
  stop, 36-bar time stop. If the mean has not pulled price back in a day
  and a half, the premise was wrong and the clip is recycled.
- Sizing is flat and small (16% × max 5, 70% cap) rather than
  conviction-scaled: washout depth is a weak predictor of bounce size,
  and diversification across names is the variance control.
- Exits take the snap-back when offered (RSI ≥ 56, close back at the 20h
  mean, +6%). Dev grading preferred +6%/36 bars over +4.5%/30 bars
  (+55.74 vs +15.10 USDC, same 8 trades, lower drawdown).
- Trade-minimum defence from bar 44 (RSI line 42, 10% clips) if fills
  are under 8; it did not trigger on dev. Deterministic, ties by symbol
  name; `vendor/makefun-bars.ts` is the kit SDK, unmodified.

## Dev-window result (kit grade-local, process driver, 2026-12-23)

Dev window is a broad selloff (buy-and-hold baseline −869.34 USDC on the
same kit dataset, per the earlier solana-hourly entry's grading).

| Bot | Net PnL (USDC) | Max DD | Trades |
| --- | ---: | ---: | ---: |
| This entry | +55.74 | 1.08% | 8 |
| Buy-and-hold baseline | −869.34 | 10.92% | 7 |

Guardrails met, win rate 0.75, 0 rejected orders, L1 regrade reproduced
byte for byte. Margin over buy-and-hold on dev: +925.08 USDC. Caveat:
dev is exactly the tape this strategy is built for; in a clean forward
rally it will sit mostly in cash and can lose to buy-and-hold. That
asymmetry is accepted — the alternative (chasing strength) is a different
bot, and this benchmark rewards beating the baseline, not matching it.

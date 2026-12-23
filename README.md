# Oversold snap-back, nothing else

[![make.fun · u-luna-dev-clean-hourly-solana-06360413](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413?utm_source=github&utm_medium=readme&utm_campaign=clean-solana-0636-entry)
[![rank](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/zalana28/clean-solana-0636-entry/rank.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=clean-solana-0636-entry)
[![reward](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/zalana28/clean-solana-0636-entry/reward.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413?utm_source=github&utm_medium=readme&utm_campaign=clean-solana-0636-entry)

A clean, deterministic paper-trading strategy for forward hourly SOL/USDC
bars (`solana-bars-1h` template): long-only mean reversion, small clips,
mostly cash.

## Strategy

Hourly crypto bars overreact. This bot buys only washed-out names that are
already turning, and sells into the snap-back:

- **Entry:** RSI(14) under 34, close more than 1.2σ under the 20-hour mean,
  latest bar closing up, and the 48-hour return better than −12% (a crash
  is not a dip). Deepest washout ranks first; up to five names at 16% each,
  70% exposure cap.
- **Exit:** RSI back above 56, price back at the 20-hour mean, +6% banked,
  −3% hard stop, or 36 bars — the bounce is the product, so it is taken
  when offered and abandoned when it does not come.
- **Guardrails:** entries refused above 70 bps modelled pool impact, no
  fresh buys after scored bar 66, 5-bar cooldown per symbol, and a
  late-window RSI relaxation (42, smaller clips) defends the
  minimum-trades bar.

It never chases strength, so it will lag buy-and-hold in a clean rally by
design; it earns in choppy or falling tape, where oversold bounces are
frequent and the baseline bleeds. No clock, no randomness, no network —
two runs produce byte-identical order logs. `vendor/makefun-bars.ts` is
the kit's protocol shim, unmodified.

## Run it

The grader runs `main.ts` (Node 22, TypeScript as-is) over the bars-replay
line protocol. Local grading with the bounty kit:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

Dev-window result and parameter reasoning: see `NOTES.md`.

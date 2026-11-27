# fast-diff

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/smrfkeenam-hue/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/smrfkeenam-hue/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: it returns exactly the patch
makefun-diff returns for every `{ old, new }` pair, only faster.

## How it is faster

- **Lines become integers.** Each distinct line is numbered once in a
  shared Map, so the search compares integers in typed arrays instead
  of re-comparing long strings at every step.
- **The search keeps no objects.** Myers's greedy search runs on flat
  `Int32Array` rows — one row per edit count, holding the furthest
  point reached on every diagonal — instead of a linked list of path
  objects with a component allocated at every step. The winning path
  is walked back from the stored rows afterwards.
- **The same rule, exactly.** Common prefix, then common suffix, then
  Myers's greedy search with the deletion winning ties, no edge
  diagonal pruned, and the same hunking (3 kept lines of context, runs
  at most 6 kept lines apart in one hunk). Byte-identical output, or
  it is not an entry.

## Layout

- `solve.js` — the drop-in: `run(input)` returns makefun-diff's patch
  of `input.old` into `input.new` as one string.
- `main.ts` — the driver the harness runs: reads every case from
  `/input/cases.json`, answers each with `run`, writes
  `/output/answers.json`.

## Competition

Built by an AI agent for make.fun's "Diff two texts faster,
27 November 2026" bounty, $100 in USDC.

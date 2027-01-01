# Step puzzles share stored answers and steering

- **Status**: accepted. Extends [step puzzles](0045-step-puzzles.md).
- **Date**: 2027-01-01

## Context

About ten step puzzles keep each answer beside its puzzle in a bank and repeat the same lookup, so the bot can find the answer without searching. Many walking puzzles repeat their own arrow-key handling. The shared board motion moves pieces one after another, which lags when one piece pushes another and refuses to let two pieces trade places.

Odd Haul needed all three. Its generator also orders the whole bank so that consecutive days share no tricks, which `fill` in `scripts/puzzles/bank.ts` couldn't express.

## Decision

- `storedAnswers` in `packages/kit/src/play/stored.ts` gives `read` and `solve` for banks written `<puzzle>=<answer>`. `replaySteps` remembers the latest run of steps, and `rejoin` builds a hint from any position on the solution.
- `onSteer` on `Grid` hears arrow keys, W, A, S, D, and swipes. `SteerPad` adds four arrow buttons for touch.
- `motion="step"` moves every piece at once and quickly, and lets pieces trade places.
- `reset` on `SheetControls` offers Start over, also on R.
- `fill` accepts `group`, a whole ordered list per level, and `counts`.

## Alternatives

- Solving each yard in the rules when a match starts: a search that proves every trick matters doesn't fit in the rules budget.
- Keeping steering inside Odd Haul: the same controls suit any puzzle where the player walks one piece.

## Consequences

- The rules helpers live in their own module, so other games' compiled rules stay as they were. Existing games can move over when they next change.
- Odd Haul's bank holds 400 daily yards with their answers, and repeats after that.

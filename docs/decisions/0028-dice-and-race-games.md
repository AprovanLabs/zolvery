# 0028. Shared dice and race turns

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Backgammon and the Royal Game of Ur both throw dice, pass the turn when a throw allows no move, and weigh the odds of future throws. They and Mancala also word turns the same way and guard against double presses.

## Decision

`raceTurns()` in `packages/kit/src/play/dice.ts` runs the roll-and-move cycle on a `Race` part of a game's state. It throws by hand or automatically, passes dead throws, and remembers them so the view can say what happened. `diceThrows()` and `diceTotals()` give bots the odds. `Dice` draws a race's throw. `useTable`, `useSend`, and `useDraft` serve any turn-based view.

## Alternatives

- A separate move for every throw: doubles the moves of a match and makes players press Roll when they have no choice.
- Keeping the helpers inside each game: two copies of the same cycle.

## Consequences

- Unlike the other `play` helpers, `raceTurns()` changes state in place, as moves usually do.
- At most 24 dead throws pass in one go. After that the seat to move rolls by hand, so games that throw automatically still offer a `roll` move.

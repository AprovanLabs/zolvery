# One shared draw-and-discard turn

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Card games in which each turn draws a card and discards one repeat the same bookkeeping: a stock, a discard pile, reshuffling, turn order, checking what a player sent, and hiding other hands. Dhumbal, Ninety-Nine, and games like Six Card Golf all need it, each with its own order of steps.

## Decision

`drawTurns` in `packages/kit/src/play/drawturns.ts` runs that cycle, shaped like `raceTurns`. A game extends `DrawTable` in its state and describes its variant once: which step comes first, which discards may be taken, how many cards go at once, whether draws are automatic or held aside for a swap, and how often the stock is refilled. Hooks let the game judge and score discards.

Each finished turn is kept in `plays` as the table saw it, so `usePace` can show it and bots can recall who took what. Cards drawn from the stock stay in `drawn`, which `see` shows only to their owner.

## Alternatives

- Loose helpers for each step: every game would still wire up the order of steps and the view.
- Moving existing games such as Gin Rummy onto it now: that would change their rules digests and close open matches.

## Consequences

- Existing games keep their own code until they are reworked for another reason.
- `plays` grows with every turn, so games bound the length of a round.

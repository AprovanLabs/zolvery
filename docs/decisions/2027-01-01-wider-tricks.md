# Wider tricks and tricks without suits

- **Status**: accepted
- **Date**: 2027-01-01

## Context

`<Trick>` arranged up to four seats and laid more out in a loose row ([0033](0033-card-table-kit.md)). `trickWinner` only knew suits and trumps, so games where suits don't count, ties go to the later card, or the last matching card wins had no shared rule.

## Decision

`<Trick>` seats five to eight players in two rows, clockwise from the viewer. `deep` keeps room for several cards from one seat, which overlap in that seat's place.

`TrickRules` gains `judge`, which decides a trick outright and returns null for a tie. `rankRules` and `matchRules` build the common ones. `judgeTrick` in `packages/kit/src/play/tricks.ts` follows a `judge` and otherwise defers to `trickWinner`. `useTrick` and `miniTrick` use `judgeTrick` and accept a null `winner` for a tied trick.

## Alternatives

- Teaching `trickWinner` about `judge`: one function would be tidier, but it would change the compiled rules of every trick game and the matches running on them.

## Consequences

- Games with a `judge` call `judgeTrick`. `trickWinner`, `beats`, and `followSuit` ignore it.
- Tables of more than eight seats still lay cards out in a row.

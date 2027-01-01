# Share chess rules and pieces through an added kit copy

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Checkmate in Two needs the rules and pieces of Chess. Games can't import from each other, and moving `games/chess/chess.ts` into the kit would change the rules digest of Chess, which closes its open matches and disturbs store review.

## Decision

- The kit gets a copy of the move generator in `packages/kit/src/play/chess.ts`, behind `chessPosition()`. `play/chessart.ts` holds the piece drawings and `ui/chess.tsx` holds `<ChessPiece>` and `<Chessboard>`.
- `games/chess` stays as it is. `scripts/game-tests/checkmate-in-two.test.ts` checks that both generators allow the same moves and both sets of drawings match.
- Puzzles come from the Lichess puzzle database (CC0). `scripts/puzzles/checkmate-in-two/positions.txt` keeps a graded selection, and `generate(seed, difficulty)` in `make.ts` beside it rechecks that exactly one first move works.

## Alternatives

- Moving Chess onto the kit now: one copy, at the cost of a new digest for Chess. It would also need the packed moves and evaluation tables its bot uses.
- A private copy inside the new game: the next chess game would need a third.

## Consequences

- New chess games use the kit. No existing digest changes.
- Chess can move onto the kit later, when a digest change is acceptable. Until then a fix to either generator belongs in both.

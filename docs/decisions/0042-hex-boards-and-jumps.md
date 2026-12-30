# 0042. Shared hex boards and jump moves

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Chinese Checkers needs a star of 121 holes on a hexagonal lattice and moves that chain jumps. Hex, Agon, and other board games use the same lattice, and Halma uses the same moves on squares.

## Decision

`hexGrid()` in `packages/kit/src/play/hex.ts` mirrors `grid()`: cells are indexes into a flat array, directions are `[row, col]`, and a position off the board is -1. It builds a hexagon, a six-pointed star, a slanted block, or any list of cells.

`Grid` draws one when given `hex`, so selection, keyboard focus, labels, and motion stay in one place. The ground is an SVG beneath clear, absolutely placed cells. The `pegs` look draws holes joined by lines. `turn` rotates the board in sixths, `trail` draws routes, and `onAim` reports the cell pointed at, as it does on `Hand`.

`jumps()` in `packages/kit/src/play/jumps.ts` finds steps and chains of jumps on either kind of board.

## Alternatives

- A separate `HexGrid` component: a second copy of focus, selection, and motion.
- Drawing the board inside the game: the next hex game would start over.

## Consequences

- `columns` on `Grid` is optional. `coords`, `clues`, and `blocks` apply only to square boards.
- A press that just misses a pressable hex cell goes to the nearest one, which helps on phones.
- `grid.ts` is untouched and the new modules have no top-level work, so the compiled rules of existing games are unchanged.

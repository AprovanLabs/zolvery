# Blocks that cover several cells

- **Status**: accepted
- **Date**: 2027-01-01

## Context

`Grid` moves pieces that fill one cell each. Sliding block puzzles, packing puzzles, and puzzles that fit dominoes into a grid all need pieces several cells long or bent into shapes, which players turn, fit, and drag.

## Decision

Two new kit modules cover these pieces, so open matches of other games keep running.

- `play/blocks.ts` describes a shape as a list of `[row, col]` from the top left of its box. Turning and flipping keep the cells in order, so each half of a domino keeps its value.
- `blockLayout(grid, options)` holds the rules of one board: how blocks slide, walls, and gates. Its methods take the list of blocks, which stays plain data in a game's state. A move is `[block, to]`, with -1 for leaving the board.
- A block that slides up to an open gate goes out through it in the same move. Resting just inside the gate is no separate stop, so the last slide and leaving count once.
- `ui/blocks.tsx` adds `BlockBoard`, which wraps `Grid` and draws blocks beneath its cells. The cells stay as the buttons that keyboards, screen readers, and voice control press. `BlockPiece` draws one block alone.

## Alternatives

- Adding blocks to `Grid` itself would grow a component every board game loads.
- Drawing blocks without cells would lose the keyboard and accessibility support `Grid` already has.

## Consequences

- The rules favor clarity over speed. A generator that searches millions of positions should use its own compact search and check its answers against `blockLayout`.

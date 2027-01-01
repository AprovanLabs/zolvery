# Every Grid can draw ground beneath its cells

- **Status**: accepted
- **Date**: 2027-01-01

## Context

`ground` on `Grid` drew SVG beneath the cells of a `places` board only. A board of rows and columns that wanted one drawing across many cells had to hang an oversized SVG off its first cell and fight the stacking of the others. Nine Dots Ahead also traced its own rounded outline around touching cells, and Odd Haul needed the same for joined walls.

## Decision

- `ground` works on boards of rows and columns too, one unit per cell. Plain cells there turn clear and drop their hairlines, while tinted and selected cells keep their fill.
- `cellOutline` in `packages/kit/src/play/celloutline.ts` traces groups of touching cells as one SVG path with rounded corners and an optional inset.

## Alternatives

- A layer behind the `Grid` inside each game: it has to copy the board's size and border, and it repeats the idea `ground` already covers.

## Consequences

- Nine Dots Ahead uses `cellOutline`. Thief in Fresh Snow still draws from its first cell and can move over when it next changes.

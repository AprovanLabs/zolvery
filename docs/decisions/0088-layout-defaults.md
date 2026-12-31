# 0088. Layout and type defaults for every board

- **Status**: accepted
- **Date**: 2026-12-31

## Context

After [0078](0078-steady-layouts-and-paced-turns.md), headers, status lines, and controls held still, but card tables, panels, rows, puzzle toolbars, and parts games draw themselves still changed size between turns. Pieces sized with `--z-grow` were grown twice, because browsers fill in `var()` before the kit reads the length. Type defaults applied only to boards with an `accent`, and the `font` shorthand dropped tabular figures.

## Decision

`Board` holds the height of the parts stacked in its column. Between fixed parts, such as seats, grids, hands, status lines, and controls, each stretch of tables, panels, rows, and custom parts keeps its length, so a part that shrinks, is redrawn, swapped, or removed moves nothing below. Up to 200px of empty room is held; a larger drop counts as a new phase. Spare room lent by growth is left out of account, and nothing is remembered while a player has something unfolded. `steady={false}` opts out. Puzzle toolbars hold their height like other controls.

Growth reads each piece's length at two growths and leaves alone any length that already follows it.

Type defaults apply in every board at zero specificity, so a game's own CSS wins. Tabular figures are also set on the fonts themselves, where the `font` shorthand leaves them. `Text` and `Column` cover words and stacks that had no component. The readability check also reports text under 10px and text cut off without an ellipsis.

## Alternatives

- Fixing each game: generated and older games would keep the same faults.
- Holding the whole board's height: parts inside would still move.

## Consequences

- Games gain steadier layouts without edits. A view may show some empty room after a tall moment.
- Real-time, aiming, hidden-role, and party boards keep their own layout.

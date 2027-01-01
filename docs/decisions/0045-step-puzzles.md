# 0045. Shared rules for step-by-step puzzles

- **Status**: accepted
- **Date**: 2026-12-30

## Context

`sheetPuzzle` (0043) covers puzzles where each cell takes a value. Some logic puzzles are solved by a sequence instead, such as drawing a path or moving pieces in order, where a step is legal only after the ones before it. They need the same daily rotation, difficulty, hidden solution, undo, hints, and leaderboard.

## Decision

`stepPuzzle` sits beside `sheetPuzzle` and shares how puzzles are picked, read, and scored. State holds `steps`, and the move `step` carries edits of the form `[keep, more]`: keep the first steps and add more. A game supplies `solve`, `problem` to check one step, `done`, and optionally `help` for hints.

`useSteps` applies steps at once and returns what `SheetHeader` and `SheetControls` read. There is no Check button, because these games show mistakes as they happen. `trail` on `Grid` now works on square boards too. Beside plain lists of cells it takes `Trail` objects with a color, width, arrowhead, and label.

A puzzle where any route counts and shorter is better sets `fewest` to the title of its board. It ranks by the number of steps, then time. A solve as short as `solve`'s ends at once, and a longer one waits for the `finish` move so the player can still improve it.

## Alternatives

- Encoding a path as one value per cell: it accepts impossible boards and loses the order of moves.
- Writing the rules in each game: every such game would repeat the same setup, validation, and controls.

## Consequences

- Undo comes from the state itself, so it survives a reload and a hint.
- `solve` runs in `setup` and in the bot, so generators keep searches small.

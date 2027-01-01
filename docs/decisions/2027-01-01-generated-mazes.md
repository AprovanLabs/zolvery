# Generated mazes

- **Status**: accepted. Extends [0102](0102-generated-layouts.md).
- **Date**: 2027-01-01

## Context

`edgeGrid` describes walls between cells, but every game that wanted a maze had to carve one, move through it, and draw it by hand. `EdgeBoard` is built for pressing the lines themselves.

## Decision

`packages/kit/src/play/maze.ts` holds a maze generator and the helpers for playing in one.

- `generateMaze` carves a maze from the match's `Random` in which every cell can be reached. It returns plain data: the size, one value per edge of an `edgeGrid`, a start, and an exit. Options vary how winding it is and which way its passages lean, add loops and rooms, and limit its shape. `generate` chooses among tries and `scatter` places rooms.
- `readMaze` turns that data into helpers for moving, measuring, and placing things. Its board works with `flood` and `routes`.
- `Grid` takes `walls`. It draws them over the cells, glides pieces along the passages, and lets arrow keys move a cursor only through openings, so a maze keeps trails, dragging, and motion.

Blunt Shears, the first game built on it, generates each maze in `setup`. It looks over a few dozen and studies the most promising, favoring mazes where the best way winds and the obvious snips fall short.

## Alternatives

- Storing walls as whole cells: passages get narrow and boards twice as wide.
- Drawing mazes with `EdgeBoard`: players press cells in a maze, and `Grid` already animates pieces and draws trails.
- One algorithm per style: a single growing-tree carver covers bushy and winding mazes with one number.

## Consequences

- Changing the generator changes the mazes of games that use it, including that day's.
- A large maze with many tries can exceed the budget of a rules run. The guide asks for about 12 columns at most.

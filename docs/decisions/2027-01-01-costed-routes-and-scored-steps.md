# Costed routes and scored step puzzles

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Tramplewise walks animals over a grid where tall grass costs twice what a worn path does, and ranks players by the grass left standing. `routes` counted every step equally, and `stepPuzzle` ([0045](0045-step-puzzles.md)) ranked only by time or by the number of steps.

## Decision

`routes` takes an optional `cost` for each step. `steps` and `most` then count cost, and the rest of the result reads the same. Without `cost` it keeps its plain search.

`stepPuzzle` takes `ranked`, with a title, a `score` for the steps taken, and an order. `solve` gives a best solution, and a worse one waits for `finish`. `fewest` is that ranking with the number of steps as its score. With `reveal`, the view receives the best solution as `answer` once the puzzle is over.

## Alternatives

- `edgeNet` already prices edges, but a grid game would first have to rebuild its board as a graph and map the result back.
- Overriding the moves and boards of `stepPuzzle` in each scored game repeats the same waiting and ranking.

## Consequences

- Costs are charged moving away from the start, so a game with one-way costs measures from where the walker sets off.
- Games that use `routes` or `stepPuzzle` get new compiled rules once, which closes their open matches.

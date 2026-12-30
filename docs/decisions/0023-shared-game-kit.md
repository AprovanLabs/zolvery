# 0023. Shared cards, grids, and bot search

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Many card, board, and puzzle games need the same decks, trick rules, board geometry, selection, and lookahead.

## Decision

`packages/kit/src/play` holds helpers that run in both rules and views, exported from `zolvery` and bundled into rules only when used. A card is a two-character string such as `'TH'`. A board is one flat list, and `grid()` supplies its geometry. `search()` is iterative deepening alpha-beta bounded by a count of positions, with scores always from the searching seat's view so extra turns and dice fit. `sample()` covers hidden information.

The existing `Card` and `Grid` components take the new forms. `Hand`, `Trick`, `Token`, and `useMove` build on them.

## Alternatives

- Separate import paths per family: the compiler, frame, and editor would each need them.
- Card objects and nested arrays: larger state and no comparison by value.
- A time limit on search: devices would disagree on the move.

## Consequences

- Helpers ship inside each game's compiled rules, so changing them affects only games built afterward.
- Every frame carries the components and their styles.
- Games tune `nodes` themselves, since the cost of a position varies.

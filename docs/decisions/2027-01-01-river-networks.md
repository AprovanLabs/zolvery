# River networks

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Slybrook needs a valley of channels that fork and rejoin, with a gate at each fork. Other planned games follow a raft down a branching river toward one of two harbors, or hide a single stream that winds downhill across a grid. `edgeNet` has no direction, and `corridor` draws one fixed line.

## Decision

`packages/kit/src/play/river.ts` holds two related shapes.

- A `River` is plain data: points numbered downstream and channels between them. `makeRiver` lays one out in rows so channels never cross. `even` puts the same number of forks on every way down.
- `riverNet` reads a river as an `edgeNet` whose paths run downstream. It adds `flow`, `odds`, `courses`, and `spots` for places on the banks. `EdgeBoard` draws it as it is.
- `makeStream` winds one stream across a grid without climbing. `streamStraights`, `streamSides`, and `streamBanks` describe the land around it, and `findStreams` counts the streams that fit a set of clues. `streamRiver` turns a stream into a `River`.

Slybrook keeps its own choice of valley in `games/slybrook/valley.ts`. It asks for a forked spring, at least one join, and ways down of similar worth.

Two rules in Slybrook come from games played between bots. Without a limit, most flips undid the flip just made, so a flipped gate rests for one turn. The first seat won most games, so later seats start with a few points. A bot that plays moves out to the end beats one that looks a single move ahead.

## Alternatives

- Numbering points freely and sorting them in `riverNet`: a fixed order rules out loops and keeps every pass over the river cheap.
- Reversing the turn order each round to even out Slybrook: it balanced two players and hurt the middle seats with three or four.
- A separate drawing component for rivers: `EdgeBoard` and `Grid` with `places` and `ground` already cover it.

## Consequences

- Changing `makeRiver` changes the valleys of every game that uses it.
- `findStreams` tries streams one by one, so large grids belong in puzzles made ahead of time.

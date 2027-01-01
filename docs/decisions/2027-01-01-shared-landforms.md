# Shared landforms for small boards

- **Status**: accepted
- **Date**: 2027-01-01

## Context

[Generated tile terrain](2027-01-01-generated-terrain.md) fills a whole map from noise. The games built alongside it mostly wanted something smaller and more exact: two ponds of four cells, a ridge with one gap, a river with two crossings, an island of 25 cells, or a board that is the same for both sides. Ten of them wrote their own versions of these shapes, and several older games with fixed maps need the same ones.

## Decision

`packages/kit/src/play/landforms.ts` holds the shapes. `makeLandforms()` lays a list of patches, ridges, and plots over a `grid` or `hexGrid`, keeps them apart, and keeps open ground joined. `growPatch()`, `makeRidge()`, and `makeBarrier()` make single shapes. `makeIsland()` makes an island of an exact size. `symmetry()` pairs the cells of two sides, `isJoined()` and `chokepoints()` measure what connects, `spreadKinds()` deals exact counts of kinds, and `linkCells()` joins cells into a network.

`heights.ts` adds `heightMap()`, `drainHeights()`, and `steepest()`, which feed `makeStream()`. `divide.ts` adds `divideNet()`, the counterpart of `makeBarrier()` for an `edgeNet`. `placenames.ts` takes over the name maker of `territory.ts` as `placeNames()`.

`makeRiver()` gains a `journey` mode, moved from Raft Astray, where every fork is a real choice between two mouths. `riverNet().reckon()` works values back up from the mouths.

`makeRidge()`, `makeBarrier()`, `makeLandforms()`, `makeIsland()`, `linkCells()`, and `divideNet()` return null when nothing fits, so callers choose among candidates with `generate()`. All generators draw only from the given `Random` and avoid inexact math, so every device makes the same map.

Maps that need bot testing are made ahead of time. `vet()` in `scripts/puzzles/bank.ts` plays each candidate with `botTrial()` or a trial of the caller's own and writes those whose mean score falls in range to `games/<slug>/maps.txt`.

The generators of Tramplewise, Thornstop, Cocklewalk, Scoop and Spill, Mill Without a River, Before the Orchard, Spellfoot, Thief in Fresh Snow, Gustgrove, and Raft Astray now use these. Their replaced code is deleted. Scoop and Spill keeps its own gullies on top of a shared slope.

## Alternatives

- Adding options to `terrain()`: shares of noise can't promise three ponds of four cells or a single gap in a ridge.
- Extending `flood.ts` with `isJoined()`: every game that uses `flood` would recompile.
- Moving every generator listed by the terrain games: the open landscapes of Back for Supper, Hunchmates, and From the Easel, the routes of Wrongpond and Forkfoot, and the solvers each serve one game. `territoryMap()` already covers new region maps like those of Least Pleased and Trumpwagon, and Least Pleased rebuilds stored islands with its own code.

## Consequences

- Stored puzzle banks are unchanged. Running `pnpm puzzles <slug> --yes` for a migrated game would write a new bank.
- `terrain.ts`, `flood.ts`, and `generate.ts` are untouched. Slybrook and Gullmarch recompile because `river.ts` and `territory.ts` changed, which closes their open matches once. Their maps come out as before.
- `even` remains on `makeRiver()` for journeys with the same number of forks on every way down.

# Generated race tracks

- **Status**: accepted. Amends [0102](0102-generated-layouts.md).
- **Date**: 2027-01-01

## Context

[0102](0102-generated-layouts.md) left games to compose tracks from `randomLoop`, `raceTrack`, and `loopGap`. A smooth curve through random corners makes wobbly loops with no straights and bends of any tightness. On a board where only three stretches of track fit side by side, as in Slot Cars, few such loops are drivable. The hand-made Slot Cars tracks are straight stretches joined by circular bends.

## Decision

`generateTrack` in `packages/kit/src/play/tracks.ts` makes a closed track for any racing game. A game gives the area, the least distance between stretches, the tightest bend, and how winding the track should be. It can reject or score tracks through `playable` and `score`, which pass through to `generate`.

A track is a short list of corners, each `[x, y, radius]`. `raceTrack` accepts that list and builds straights joined by circular bends. Lists of plain points keep their smooth curve. `raceTrack().crossings()` finds where a track crosses itself, for drawing a bridge.

The generator keeps one long straight for the start. It shapes the rest either by cutting bites from a coarse grid, which gives hooks, hairpins, and notches, or by pressing dents and steps into an open loop. It then slants some stretches and checks every result for room and bend radius. With `cross`, some tracks are figure eights.

Slot Cars offers **New every race** beside its three hand-made tracks, which stay the default. It accepts a track when a well driven lap has about the length, pace, and number of lifts of the hand-made ones.

## Alternatives

- Improving `randomLoop`: a loop of corners around one center can't fold into hairpins, and a curve through points gives no control over bend radius.
- Storing the points of the curve: a real-time match sends its state many times a second. About ten corners take far less room, and rebuilding from them is cheap.
- A set of hand-drawn shapes with varied proportions: less general for other games and other board sizes.

## Consequences

- Variety depends on room. Where three stretches fit across the board, tracks fall into a handful of families.
- Figure eights need an area about twice as long as it is wide.

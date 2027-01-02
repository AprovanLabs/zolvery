# Generated territory maps

- **Status**: accepted. Extends [0102](0102-generated-layouts.md).
- **Date**: 2027-01-01

## Context

Games of holding and taking land need a map of irregular territories grouped into regions. Gullmarch is the first, and the AI builder should be able to make others without writing a generator or a map renderer.

## Decision

`packages/kit/src/play/territory.ts` generates such maps on top of `generate.ts` and `flood.ts`.

- `territoryMap` grows land over a jittered triangular mesh, one territory per site. Lobes of land grow apart and are then joined by short necks, which gives an exact count and real chokepoints. `generate` keeps the best of up to three candidates, judged by proportions, even regions, and terrain, and falls back to looser growth.
- Regions split each landmass into even, joined parts. Mountains run in ridges, rivers follow borders downhill to the sea, passes are the territories whose loss would cut the land in two, and harbors spread along the coasts. Sea crossings join every island.
- The map is plain data kept in state, with corners shared between territories. `territoryGraph` reads it as a board for `flood` and `routes`, and `dealTerritories` shares it out.
- `<Grid map={map}>` draws it. Roughened edges are derived from the corners when drawn, so state stays small. Using `Grid` brings along cells, tokens, motion, trails, sound, and keyboard play.

Gullmarch replaces dice with a fixed cost for each capture, so terrain shows plainly in the price and turns stay short.

## Alternatives

- A separate map component would repeat what `Grid` already does for hex boards and boards of places.
- Territories of several mesh cells each look less regular, but cost more state and make small ones hard to press on a phone.
- Storing only a seed and rebuilding the map on every call would spend the rules budget each move.

## Consequences

- A map takes a little over 200 bytes of state per territory. The generator stops at 48.
- Changing the generator changes the maps of every game that uses it.

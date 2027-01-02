# Turned symmetric maps keep their lower half at the bottom

- **Status**: accepted. Extends [Symmetric territory maps for duels](2027-01-01-symmetric-territory-maps.md).
- **Date**: 2027-01-01

## Context

`<Grid map>` turns a wide map a quarter turn on a phone. A duel that seats the first player in `map.half` and flips the map for the second player then often showed each player's home at the top. A game can't tell whether its map was turned.

## Decision

When a symmetric map is turned a quarter, the layout keeps `map.half` at the bottom, or on the left when the halves lie level, by the same measure the generator uses. `flip` then shows the other half there. A game seats the first player in `map.half` and passes `flip={table.bottom === 1}`.

## Alternatives

- A new prop naming the territory to keep at the bottom: works on any map, but each game would have to store its starts and pass them.
- Dealing only starts that lie low both ways: narrows where players can begin.

## Consequences

Some symmetric maps appear the other way up on phones. Rules are unchanged.

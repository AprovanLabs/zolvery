# Symmetric territory maps for duels

- **Status**: accepted. Extends [Generated territory maps](2027-01-01-territory-maps.md).
- **Date**: 2027-01-01

## Context

Gullmarch's maps came out uneven, and `dealTerritories` only kept starts far apart. Income from land, passes, and regions compounds, so a better start often decided a duel. In bot games, a player who began with more income won about three games in four, and on roughly 45% of maps one start won at least 75% of the time.

Separately, the generator drew a random number inside a sort comparator. Engines compare in different orders, so native tests and the marketing toolkit made different maps from the same seed than the rules sandbox did.

## Decision

`territoryMap(random, { symmetry: 'half-turn' })` grows one half of a map and repeats it after half a turn. Terrain, rivers, passes, harbors, sea crossings, and regions come in pairs, and each region lies within one half. `front` asks for a least number of borders between the halves. `passes: false` leaves out passes on any map.

The map keeps `twins` and `half`. `territoryGraph(map).symmetry` reads them as the `Symmetry` that `symmetry()` gives for grids, with `twin`, `half`, `axis`, `both`, and `copy`. `dealTerritories` gives two seats matching starts and prefers starts with room to expand that don't already hold a pass, a harbor, or a whole region.

Several layouts for each shape, a curved seam, and a turn of the whole map keep maps varied. A gentle uneven warp bends the outlines only, so the halves play alike without looking stamped.

Two-player Gullmarch uses these maps, with four harbors, or two on islands. The second player keeps two extra troops, and spare troops go to the front first. Tables of three to six keep the earlier generator and rules.

Mountain sites now draw their chance before sorting.

## Alternatives

- Playing each map twice with sides swapped: cancels every edge, but doubles a match and leaves more than half of matches split 1–1.
- Choosing fairer starts on uneven maps, or handing the weaker start extra troops: removed about a fifth of the imbalance.
- Keeping only maps that bots found even: carried over poorly to other styles of play.
- Letting `symmetry()` accept territory maps: would change `landforms.ts`, close open matches of the games that use it, and pull its code into every territory game.

## Consequences

- In bot games the first player wins about half the time: 52% at medium and 49% at hard, and between 46% and 57% for each shape. One extra troop gives 66% and three give about 45%.
- Turn order can still favor one seat on a given map.
- Gullmarch's compiled rules change, which closes its open matches once. Maps for three to six players come out differently for the same seed because of the sorting fix.

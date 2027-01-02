# Symmetric territory maps for duels

- **Status**: accepted. Extends [Generated territory maps](2027-01-01-territory-maps.md).
- **Date**: 2027-01-01

## Context

Gullmarch's maps came out uneven, and `dealTerritories` only kept starts far apart. Income from land, passes, and regions compounds, so a better start often decided a duel. In bot games, a player who began with more income won about three games in four, and on roughly 45% of maps one start won at least 75% of the time.

Separately, the generator drew a random number inside a sort comparator. Engines compare in different orders, so native tests and the marketing toolkit made different maps from the same seed than the rules sandbox did.

## Decision

`territoryMap(random, { symmetry: 'half-turn' })` grows one half of a map and repeats it after half a turn. Terrain, rivers, passes, harbors, sea crossings, and regions come in pairs, and each region lies within one half. `front` asks for a least number of borders between the halves and adds sea crossings to make up a shortfall. `landFront` counts only borders by land, up to one for every four territories, and picks layouts whose halves touch. `passes: false` leaves out passes on any map.

Odd counts of regions, rivers, harbors, and crossings round up to an even number. `regions: 1` is the exception and makes one region of the whole map.

The map keeps `twins` and `half`. `territoryGraph(map).symmetry` reads them as the `Symmetry` that `symmetry()` gives for grids, with `twin`, `half`, `axis`, `both`, and `copy`. It adds `front`, the borders between the halves, and `twinBorder`. Both return the map's own borders, and `border()` reads their `kind` live, so a game can draw a river along the join.

`dealTerritories` gives two seats matching starts and prefers starts with room to expand that don't already hold a pass, a harbor, or a whole region. On any map, `gap` sets the distance between areas, `fits` limits which territories are dealt, and `starts` chooses where areas begin. `dealTerritoryGroups` returns the same deal with the starts it used.

Several layouts for each shape, a curved seam, and a turn of the whole map keep maps varied. A gentle uneven warp bends the outlines only, so the halves play alike without looking stamped.

Two-player Gullmarch uses these maps by default, with four harbors, or two on islands. The second player keeps two extra troops, and spare troops go to the front first. Turning off **Symmetric map** brings back the earlier generator. Tables of three to six keep the earlier generator and rules.

**Win from both sides**, off by default, plays a duel's map twice in one match. The second game swaps sides and turn order, so each side keeps its extra troops and its place in the order. More games won takes the match. A 1–1 split goes to the faster win, then the wider margin in territories, then the wider margin in troops. Speed counts rounds, and an early win in the eighth round beats a win after all eight. Only a match level on all three is a draw.

Both games live in one match's state. The second begins in the move that ends the first, and each player's view holds the finished board until they move on. The result carries no label, so the host names the winner, and the view says what decided it.

Mountain sites now draw their chance before sorting.

## Alternatives

- Playing every map twice by default: cancels every edge, but doubles a match and leaves more than half of matches split 1–1.
- Calling every split a draw: draws earn nothing on the weekly wins board, so most of these matches would count for nobody.
- A shared middle region for every odd count of regions: changes who can hold a region and needs layouts for each shape.
- Two separate matches: would need the platform to link matches and share a seed.
- Choosing fairer starts on uneven maps, or handing the weaker start extra troops: removed about a fifth of the imbalance.
- Keeping only maps that bots found even: carried over poorly to other styles of play.
- Letting `symmetry()` accept territory maps: would change `landforms.ts`, close open matches of the games that use it, and pull its code into every territory game.

## Consequences

- In bot games the first player wins about half the time: 52% at medium and 49% at hard, and between 46% and 57% for each shape. One extra troop gives 66% and three give about 45%.
- Turn order can still favor one seat on a given map. Playing both sides cancels that.
- Two identical bots sometimes replay a game move for move and draw. Easy bots, which vary more, drew 1 match in 200.
- Generating a symmetric map costs about as much as an uneven one. Maps of more than 16 territories try at most four candidates.
- Gullmarch's compiled rules change, which closes its open matches once. Maps for three to six players come out differently for the same seed because of the sorting fix.

# Generated tile terrain in the kit

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Strategy and exploration games want a new map of tiles each match. Written per game, such maps tend to come out noisy, lopsided, or cut off from one another, and the AI builder has to invent the same pieces each time.

## Decision

`packages/kit/src/play/terrain.ts` holds one generator for square and hex boards. `terrain()` makes a whole map: layered value noise, a shape (continent, islands, or lakes), biomes that claim fixed shares of the land, and starting cells. It compares a few maps through `generate()` and uses `scatter()` and `routes()`. `noiseField()`, `landmasses()`, and `fairStarts()` are exported for games that assemble their own maps. Results are plain data for game state.

Shares are fixed by rank, so a request for 30% forest gets 30% on every seed. `fairStarts()` spreads candidates, then moves each start to even out what lies around it. Unless a map is islands, `terrain()` bridges any water between starts. `home` promises every start the same neighbors.

`routes()` gains `halt`, for cells a piece may enter but not pass through.

Scrambleford is the first user. It keeps a conquest game to about ten rounds: three units, three crafts, and town levels that are both income and score. Each player gets two free villages on their own side, and a rival's town must be held for a full turn.

## Alternatives

- Thresholds on raw noise: the mix of land swings widely between seeds.
- Mirrored maps: exactly fair, but every map looks the same.
- Contested villages in the middle of Scrambleford: the first player won far more often.

## Consequences

- Games keep the generated tiles in state, so later changes to the generator don't alter a running match's map.
- The change to `routes()` recompiles the rules of games that already use it, which closes their open matches once.

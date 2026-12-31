# 0088. Seeded generation of layouts

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Pinball chose among five hand-made tables. Other games with courses and tracks, such as Mini Golf and Slot Cars, also list theirs by hand, and several board games each write their own loop that tries random layouts until one works. A layout made from the match seed gives endless variety and, in a daily game, one shared layout a day.

## Decision

`packages/kit/src/play/generate.ts` holds a few small pieces that games compose.

- `generate` tries candidates until one is playable, or keeps the best scored, and falls back to a known good layout. The number of tries bounds the work.
- `scatter` places points or board cells a set distance apart.
- `randomLoop`, `roundCorners`, `mirrorHalf`, and `splitEdge` shape outlines. `corridor` widens a middle line into a fairway or road, and `alongPath` finds spots along it.
- `reachFrom` finds where a round body can travel on ground described like an `arena()`, and measures the way around obstacles, which games can use to set par or guide a bot. `loopGap` measures how close a track comes to itself. Grids keep using `flood`, which `reachFrom` builds on.

Games generate in `setup` and store the layout in state. `setup` has the full budget of a rules run, while each replayed chunk of a real-time game has far less ([0015](0015-realtime-replays.md)). Every helper uses only the `Random` it is given and exactly rounded arithmetic.

Pinball keeps its lower half fixed, so flippers feel the same, and generates the upper frame, targets, and bumpers. A table is playable when the ball can reach every target, no ground is shut off, and at least four targets can be hit straight from a flipper.

Mini Golf builds each hole from a middle line widened with `corridor` and one kind of hazard. A hole is playable when `reachFrom` finds a dry way from tee to cup with room to spare, wider past water. The length and turns of that way set par and the order of holes. The same measure, taken from the cup, guides the computer player. The nine hand-made holes remain as a fallback and as a choice.

## Alternatives

- A generator for each kind of game: what makes a track or a board good differs too much between games.
- Storing only the seed and rebuilding the layout in each chunk: rebuilding would spend the replay budget.
- Playing simulated games to judge a layout: too costly for `setup`.

## Consequences

- Changing a game's generator changes its layouts, including that day's.
- Other games keep their own loops and hand-made layouts until they have a reason to move.
- `reachFrom` samples cells, so a gap barely wider than the body may count as shut. It checks at most about 10,000 cells.

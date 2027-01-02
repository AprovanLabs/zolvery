# Generated terrain for real-time arenas

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Capture the Flag had one hand-made field and its own code for finding the way around hedges. Other real-time arena games need the same things: cover, chokepoints, ground that changes speed, and bots that walk around it all. `court` blocks are fixed when the game loads, and `reachFrom` is too costly to ask for a route every step. [Generated layouts](0102-generated-layouts.md) and [landforms](2027-01-01-shared-landforms.md) cover turn-based boards and single pieces of a layout.

## Decision

`arenaMaps` in `packages/kit/src/play/arenamap.ts` makes terrain for a `court` and answers every question a game asks of it. `<ArenaTerrain>` draws it.

- Every piece is a capsule. One shape gives walls, corners, rocks, ponds, and rivers, with cheap collision and sight checks.
- A match keeps one whole number in state. The map is rebuilt from it and remembered. The number also names a chosen style or a hand-made map.
- Six plans lay out one half of the field and repeat it for the other. Separate obstacles always leave a set gap, so no ground is shut off. `generate` retries and `reachFrom` confirms that everything can be reached.
- Routes follow a graph of waypoints around obstacles, built the first time a route is asked for. Mud makes a way cost more.
- Capture the Flag plays a new field by default and keeps its original field as a choice.

## Alternatives

- Storing the pieces in state: a real-time match allows 4,000 characters, and a full map would take much of that.
- Routing on a grid: smoother routes need fewer waypoints, and a table of shortest ways between them makes each question cheap.
- Adding terrain to `court` and `teamSport`: every existing sport's rules would change.

## Consequences

- Any change to the generator changes the maps that numbers stand for, so a match in progress across a release may change its field.
- Plans are laid out along the length of the field. Arenas for free-for-all play get the same plans with four-way or no symmetry.

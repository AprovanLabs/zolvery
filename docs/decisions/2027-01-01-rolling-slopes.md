# Slopes that bend rolling balls

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Croquet had one flat, open lawn. Players asked for new courses with obstacles and slopes that bend a shot or carry it around something. `arena()` zones can already push bodies one way, and `arenaMaps` makes [terrain for real-time arenas](2027-01-01-arena-terrain.md), but each game had to draw its own polygons and aim across them by trial.

## Decision

`slopeField` in `packages/kit/src/play/slopes.ts` describes ramps, hills, and bowls as capsules, the same shape arena terrain uses. `<SlopeGround>` draws them.

- Slopes become ordinary `zones`. Hills and bowls are cut into wedges that each push one way. The physics engine is unchanged.
- `aim` corrects a shot over a few trial rolls, and `bank` looks to either side for a curve around an obstacle.
- Slopes are drawn as flat stepped bands with arrows pointing downhill, in keeping with the flat style.
- `rollTerrain` turns the obstacles and ground of an arena map into walls, posts, and zones.
- Croquet plays a generated garden by default and keeps the original lawn as the Classic choice. The whole layout is kept in state, because every rules call starts afresh and laying out hoops costs more than rebuilding them. The start and the ground in front of each hoop stay flat.

## Alternatives

- Adding heights to the physics engine: smoother curves, but every game that rolls would get new rules.
- Moving Mini Golf's slopes onto this: its hand-made holes would change, and so would its rules.
- Keeping one seed in state: the layout would be generated again on every move.

## Consequences

- A hill pushes in eight directions. Balls roll smoothly enough that the steps don't show.
- A bot that aims across slopes spends a few extra rolls on each plan.

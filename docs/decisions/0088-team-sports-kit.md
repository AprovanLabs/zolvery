# 0088. Shared pieces for real-time team sports

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Hockey, American Football, and Tennis each carried their own movement, passing, clock, and drawing. More real-time team sports are planned, and some differ from Hockey: several balls at once, players knocked out, flights through the air, carriers who stand still, and obstacles.

## Decision

The kit holds these pieces in two layers.

- `sportClock`, `court`, `sweep`, and `arcs` stand alone: match flow, a field with two ends, contact tests, and flights with height and curve.
- `teamSport` builds two sides of runners on them. `tick` runs a whole carry, pass, and shoot game, and hooks replace single parts. Its movement, control, possession, and team play methods can also be called from a game's own `tick`.
- Options take seconds and state stores steps, so one set of options works at any rate.
- Possession lives on the ball, so a game can keep several. Control lives on the seat, so several seats can share a side.
- Without the ball, a person switches runners only by pressing Switch or picking one. Control moves by itself only to follow the ball on their own side. Computer seats press Switch like anyone else.
- Drawing pieces are separate SVG components for `Playfield`. `Seats` takes `sides` to show one entry per side.

## Alternatives

- One configurable game generator: it would fit Hockey and little else.
- A set of loose helpers only: every game would wire the same loop again.
- Switching defenders to the nearest runner by itself: the jump was disorienting.

## Consequences

- Hockey runs on these pieces. American Football and Tennis keep their own code for now.
- Defaults come from Hockey, on a field about 1000 units long. Distances scale with a runner's radius.
- `teamSport` has exactly two sides of equal size.

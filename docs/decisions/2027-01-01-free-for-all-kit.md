# Shared pieces for free-for-all arenas

- **Status**: accepted
- **Date**: 2027-01-01

## Context

`teamSport` and `sportPlay` assume two sides, each with half the runners. A game where up to six players each play for themselves needs the same movement and match clock, but one runner a seat, rounds that last until one side is left, and a way to tell six players apart without color.

## Decision

- `freeForAll` runs rounds on `sportClock` and borrows movement and aiming from a `teamSport` it keeps inside. Each seat steers the runner of the same index. Seats may still share a side.
- Knockouts score at once. The match is decided only when a round ends, so a round in progress always finishes, even after the clock runs out.
- `returnFlight` and `pickupField` stand alone, for throws that come back and for power-ups.
- `FreeRunner` draws the seat shapes `Seats` already knows over a `RunnerFigure`, and `SeatKey` shows the same shape in a note under the score, since `Seats` leaves its own marks off in real-time games.
- Walls and the ways around them stay in each game.

## Alternatives

- Teaching `teamSport` more than two sides: its code is built around two ends of a field, and changing it would change the rules of every existing sport.
- Keeping all of it inside the first game: later arena games would copy the same round flow.

## Consequences

- Existing sports compile to the same rules.
- `freeForAll` relies on the borrowed methods reading only `p` and a seat's `on`. Its tests cover that.

# A second layer of shared play for team sports

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Seven more real-time team sports are being built at once. They share needs that `teamSport` leaves to each game: a timing meter, dribbling and tackling, balls in the air, a possession clock, goalkeepers, several balls, freezes, points that don't stop play, and innings. Basketball and Hockey already carry their own versions of some of these.

## Decision

- `shotMeter`, `holdClock`, `goalkeepers`, `scoreOn`, `innings`, and `turnSeat` stand alone, so a game with its own loop can use them.
- `sportPlay` wraps a `teamSport` and runs its own loop on that sport's single pieces. Every extra is off until its option turns it on. Extra state lives in `s.kit`, and only the parts in use are stored.
- Control still goes through `teamSport`'s methods, and options and start arguments pass through, so changes to how seats share a side reach `sportPlay` too.
- Each seat has its own meter, which several balls and fully shared sides need.
- `teamSport` and the games built on it stay as they are.

## Alternatives

- Adding the extras to `teamSport`: every existing sport's rules would change, and the work would collide with changes to teammate control.
- Moving Basketball and Hockey onto `sportPlay` now: it would delay the games waiting on this code and risk changing how they feel.
- One meter for the carrier: cheaper in state, but wrong for games with several balls.

## Consequences

- Two loops for team play exist for now. A fix to the shared flow may need making in both until the older games move over.
- `teamSport`'s `limit` is left out. `hold` replaces it.
- A meter costs about 65 characters of state per seat.

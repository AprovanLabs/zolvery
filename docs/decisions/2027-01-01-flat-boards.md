# Flat boards

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Bowling, Cornhole, and Clatterhoop drew their boards in perspective, with the far end foreshortened. They looked out of place beside Pool, Shuffleboard, and the rest of the catalog, and distances were hard to judge.

## Decision

Boards are drawn flat, from above or from the side. The three games keep their rules and bots and change only their views.

- Bowling and Cornhole play on `ShotTable` with its push gesture. `ShotTable` now also takes plain `ArenaOptions`, so a game whose rules never use `arena()` can draw a table without changing its compiled rules. The empty stretch before the pins or the board is drawn shorter than life, and the target keeps its true scale.
- Bowling's hook is a choice of left, none, or right, since a push has no curve.
- Cornhole keeps its drifting mark, and Clatterhoop keeps its flick. Both have fixed targets, so an exact numbered power would turn them into memorizing one setting.
- A ball or bag in the air grows a little and leaves a trail of dots.

## Alternatives

- Dropping the games. Each one plays well flat.
- Giving Cornhole wind, so that exact power would not settle it. That changes the rules and closes open matches.

## Consequences

- `DESIGN.md` and the maker guide ask for flat boards.
- Shared throwing controls can take over Cornhole's drift and Clatterhoop's flick.

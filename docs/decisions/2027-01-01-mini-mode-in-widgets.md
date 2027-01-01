# Mini mode reaches widgets as stages behind a flag

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md) and [matches in widgets](2027-01-01-matches-in-widgets.md).
- **Date**: 2027-01-01

## Context

Level 3 clients can show a picture with freely placed tap areas. About a hundred games may get a mini view, more than the 40 a widget list held, and a watch app wants the same routes. New kinds of play in a widget should arrive with an app release that describes them.

## Decision

- The release flag `zolvery-mini-mode` gates games with a mini view. Only the widget routes read it. `describeMini()`, `seatMini()`, and `playMini()` work without it.
- Games against the computer stay anonymous. While the flag covers only some accounts, those accounts get mini games in their matches and in the web preview, which has a session. Installed widgets get them against the computer once the flag is on for everyone.
- Every stage is an opaque picture with its own bar (`hideBar`), so solo games, teams, and tables of many seats look alike everywhere. A stage that can't be played carries an `open` spot in place of `opens`, which would turn off the picker and "Next game".
- Games with only `defineWidget` keep their grid on phones. On watches they are drawn as stages when they fit, whatever the flag.
- Matches go through one more `Layout`, ahead of the grid. A turn that is stuck or too tight is redrawn from what spectators see.
- The build records each game's `order` and whether it fits a watch, so listing a hundred games starts none of them. Level 3 lists hold up to 200 items and group them by category past 40.
- Watches are level 3 clients that name `surface: "watch"`. Every match they open gets a stage, if need be one with only the game's art.

## Alternatives

- Reading widget keys on game routes: it would tie anonymous play to an account and depend on a second flag.
- Transparent `bare` stages: text on them is hard to read over dark Home Screens.
- Moving the four grid games to stages on phones: nothing is gained there, and their grid is what most installed widgets show.

## Consequences

- Tokens carry a mini selection in an added field, so a game begun on either layout goes on in the other.
- Remembered views are bounded by size as well as count.

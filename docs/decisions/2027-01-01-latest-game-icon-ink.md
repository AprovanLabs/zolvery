# Latest game's icon is drawn like the game icons

- **Status**: accepted. Supersedes the drawing in [Latest game has one icon that looks like no game](2027-01-01-latest-game-icon.md). The rest of that record stands.
- **Date**: 2027-01-01

## Context

The Latest game entry had a clock on a solid blue tile. Beside the white tiles of the games, it didn't fit their look.

## Decision

The icon shows two players, one white and one black, on the same white tile as every game. It takes the same box, outline weight, and rounded joins as a game's icon, without the accent color. The subject tells it apart, since the games beside it show boards and pieces.

## Alternatives

- A clock or stopwatch: it suggests a timer, and these matches are unhurried.
- Circling arrows: Reversi's icon already uses them.
- Stacked tiles: the first icon was stacked tiles, and it was taken for a game.

## Consequences

- The server still draws the tile, so installed widgets pick it up without a release.
- The white tile keeps the drawing readable in dark system pickers, as it does for games.

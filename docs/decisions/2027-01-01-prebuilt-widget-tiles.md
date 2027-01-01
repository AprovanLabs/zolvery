# The build draws widget tiles, and long lists start no game

- **Status**: accepted. Supersedes the line in [choosing a widget's game](2027-01-01-widget-picker.md) that had the server draw tiles on request. Extends [mini mode in widgets](2027-01-01-mini-mode-in-widgets.md).
- **Date**: 2027-01-01

## Context

The server drew each icon tile on request, because a tile is cheap and the list held four games. With mini mode on, the list holds 123. Naming a tile needs its contents, so the first `GET /api/widgets` after every start drew all of them in one stretch, and started the four grid games only to read their `order`.

At half a CPU that list took about 3.7 seconds, and for nearly 3 of them the server answered nothing else. Taps that arrived meanwhile waited as long as the 2.5 seconds after which a queued tap gets a 503. Browser tests, which start a fresh server, failed while waiting for the same list.

## Decision

- The build draws the tile of every built-in game with an icon, since a widget can follow a match of any game. It writes `tile.png` beside the game's other pictures and records the tile's digest in the index.
- The server names a built tile from the index without reading it, and serves the file from disk.
- The same `widgetTile()` draws tiles in the build and on the server. The server still draws the two stock tiles, and the tile of a game the build left none for.
- Level 3 lists with mini mode take a grid game's `order` from its recorded listing. Opening the game still starts it as before.

## Alternatives

- Waiting longer in the tests: players would still meet the stall after each deploy.
- Drawing tiles in the background after startup: it spends the same CPU on every start and still competes with players.
- Naming tiles by the icon's digest and drawing them when fetched: a picker that loads a hundred icons would move the stall there.

## Consequences

| First list at half a CPU | Before    | After       |
| ------------------------ | --------- | ----------- |
| Time to answer           | 3.4–3.9 s | 0.2–0.4 s   |
| Longest wait for others  | 2.4–2.9 s | under 0.1 s |

- The list, its order, and every tile's address and bytes are unchanged.
- Tiles add about 1.7 MB to the image and a couple of seconds to the build.
- A grid game whose widget fails only when started for real now stays in that list and fails when opened. The publish checks try every built-in widget first.
- Level 2 lists still start their few games.

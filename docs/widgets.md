# Home screen widgets

A widget shows one game's board on a phone's home screen. The player taps a cell, and the computer answers. The server runs the game's own rules and bot and draws the board. Native code only shows that picture and reports taps. [This decision](decisions/2027-01-01-game-widgets.md) explains why. At [level 2 of the contract](widget-contract.md) widgets show a player's own matches, and at level 3 they show [mini mode](mini-mode.md#in-widgets) in layouts beyond a grid.

| Part                              | Where                                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| What a game declares              | [`packages/kit/src/widget.ts`](../packages/kit/src/widget.ts)                                                         |
| Checking and playing              | [`packages/kit/src/runtime/widget.ts`](../packages/kit/src/runtime/widget.ts)                                         |
| Routes                            | [`apps/server/src/widgets`](../apps/server/src/widgets/index.ts)                                                      |
| Drawing                           | `drawBoard`, `drawPiece`, and `drawTile` in [`apps/server/src/previews/draw.ts`](../apps/server/src/previews/draw.ts) |
| Web preview at `/widget/<slug>`   | [`apps/web/src/widgets`](../apps/web/src/widgets/Widgets.tsx)                                                         |
| Choosing a game at `/widget/pick` | [`Picker.tsx`](../apps/web/src/widgets/Picker.tsx)                                                                    |
| Android                           | `GameWidget` in [`apps/android`](../apps/android/README.md#home-screen-widget)                                        |
| iOS                               | `GameWidget` in [`apps/ios`](../apps/ios/README.md#home-screen-widget)                                                |

## The bar under the board

Each side is shown by one of its pieces, the player's on the left, and the side to move has a dark ring. The middle holds the game's name, or a note or result when there is one. A finished game with no winner and no note is a draw. Screen readers hear the full `status`. [`bar.ts`](../apps/web/src/widgets/bar.ts) on the web, `WidgetBar` on Android, and `Standing` on iOS read the optional `pieces`, `up`, `winner`, `scores`, and `note` fields, and infer the same from `status`, `taps`, and `won` when `pieces` is absent. [This decision](decisions/2027-01-01-widget-status-bar.md) explains the layout.

## Choosing a game

Players choose a widget's game by icon and name, as they browse games in the app. A grid button at the leading end of the bar opens the choice. [This decision](decisions/2027-01-01-widget-picker.md) explains the approach.

### Icons

`icon` is the path of a 192 by 192 PNG with transparency, at most 64 KB. It is a finished rounded tile with clear corners, so show it as it is. A game's tile has a white ground, and the entry for the latest game has a blue one. The server sends one for every item, and a generic tile for a game without art.

- Fetch only paths matching `/preview/[A-Za-z0-9_/-]{1,200}\.png` on the same origin, with a plain `GET`: no key, no cookies, no redirects. Accept PNGs up to 256 KB and 512 pixels a side.
- What a path holds never changes, so cache by path for good.
- Load icons in parallel and don't hold up the board for them. A missing, slow, or failed icon shows a placeholder with the first letter, and the item still works.

`subtitle` is an optional line of up to 80 characters under the name, such as the game's description. It appears only in the list. Drop a malformed `icon` or `subtitle` and keep the item. The list holds at most 40 items, or 200 at level 3 where mini mode is on.

### The page

`/widget/pick?current=<id>` lists the games in the rows of the website's catalog, with a check on the current one. With more than 10 games it adds the catalog's search and filters, which stay on the page.

Each choice is a link to `/widget/pick/<id>`. In a browser that opens `/widget/<id>`. An app that shows the page adds `shell=android` to the query, which leaves out the site's navigation and makes each choice a full navigation. The app catches a navigation to `/widget/pick/<id>` on the same origin, checks the id, and takes it as the choice. It allows `/widget/pick` itself with any query, since the page removes the `shell` mark from its address, and refuses every other navigation. The page needs JavaScript and DOM storage, and no bridge.

The Android app answers the page's `GET /api/widgets` itself, at its own level and with its widget key when it holds one, so the key stays out of the page. Before it has one, an app that [pairs](widget-contract.md#pairing-through-the-browser) adds `pair=1`, and the page leads with the entry that begins pairing.

## Give a game a widget

New games use [mini mode](mini-mode.md), which also covers cards, dice, and choices. `defineWidget` remains for games that older widgets should play.

Export `widget` from the game's `summary.ts`:

```ts
import { defineSummary, defineWidget } from 'zolvery';

export default defineSummary<State>((s) => ({ board: sketch(s) }));

export const widget = defineWidget<State>({
  view: (s, { me }) => ({
    moves: legal(s, me).map(({ from, to }) => ({ from, to, move: ['move', from, to] })),
  }),
});
```

- `view` gets what the player in seat `ctx.me` sees. Against easy bots the player holds seat 0. At a table they may hold any seat, so read `ctx.me`.
- `board` is a [summary sketch](../packages/kit/src/summary.ts) and defaults to the summary's. It has at most 10 cells a side. Cells add `alert` and a `label` for screen readers.
- Each move has a cell `to`. With `from`, the player picks up that piece first. `unmarked` hides the dot on a target. Of several moves between the same cells the first is played, so chess lists only promotion to a queen.
- `flip` turns the board around. `note` adds a few words, such as "Check!". Leave out whose turn it is and the score.
- `sides` names one piece for each seat to show under the board. By default it is the seat's first piece on the board, or a plain disc. Declare them when the board starts empty or a seat's pieces differ. `scored: true` shows the summary's `scores` beside them.
- `art` holds drawings of pieces in a 100 by 100 box, which a piece names in its own `art`. Keep them in a file both the view and the widget import, as [`games/chess/art.ts`](../games/chess/art.ts) does.
- `settings` fixes the settings of every widget game against bots. Tables keep their own. `order` sorts the list, and the first game is the default. `watch` gives a place in the watch's list or keeps the game off it ([Watches](mini-mode.md#watches)).

The game must be turn-based, admitted to the phone apps, playable locally, and either have a bot or be for one player. The build checks the widget from every seat and tries a sample of its moves. In tests, `await m.widget(widget, summary)` returns the checked view. Editing a widget leaves open matches running.

## Matches at tables

Clients at [level 2](widget-contract.md) or higher can show a player's matches at unhurried tables, for players the release flag `zolvery-widget-matches` includes. Widgets send a [widget key](../apps/server/src/widgetkeys/README.md), and the website's `/widget` and `/widget/pick` pages use the browser's session. Inside an app, `/widget/pick` asks at level 1.

- `_latest` follows the match that needs the player, and `_table_<id>` stays on one table. [`choose.ts`](../apps/server/src/widgets/choose.ts) puts matches waiting on the player first, then those finished in the last four hours, then those waiting on others. A move just made stays on screen until the next refresh.
- The bar shows each player's avatar. Its button steps to the next match, or asks for a rematch once one is over. While a rematch is pending, the bar says "Rematch asked" to the player who asked and "Rematch?" to those who can accept. The crown and `status` still tell who won.
- [`layout.ts`](../apps/server/src/widgets/layout.ts) holds the ways a match is drawn. The first `Layout` that can show it does: the game's [mini view](../apps/server/src/widgets/mini.ts), the game's widget, then the summary's board or the game's art. On a watch, the game's art on a stage takes the place of the last two. A layout gets the client's level and room, may keep any JSON selection in the token, and receives the words, avatars, and action before drawing.
- [`entries.ts`](../apps/server/src/widgets/entries.ts) answers requests. Ranked matches, terms due, and turns without a move show what spectators see and open the table. While the flag is on for only some accounts, everyone else gets level 1 answers.
- [`widgetpush`](../apps/server/src/widgetpush/README.md) tells devices to refresh when a match changes.
- `BUDGET.widgetMatches` bounds requests per key, caches, and refresh intervals. Refreshes wait while little of the time for taps is left.

- `seatWidget` in `runtime/widget.ts` shows a match to any seat and works out what a tap does. It plays nothing itself. The seat comes first in `sides`, and `seats` maps each side back. `stuck` marks a turn the widget has no move for. `watch` draws what spectators see, without taps. Callers carry `held` and `cell` as opaque numbers.
- [`boards.ts`](../apps/server/src/widgets/boards.ts) remembers recent views apart for each match, move, seat, and kind of view.
- `MOVES` in [`caller.ts`](../apps/server/src/matches/caller.ts) plays a move with the checks and limits of `POST /api/matches/:id/moves`, and only at the exact `seq` shown.
- `recent` and `rematch` of the [`TABLES` service](../apps/server/src/tables/README.md) list a player's matches and ask for another.

For games played at tables, the build also plays a few moves through the widget from each seat and with other values of each setting. A refused move fails it. Settings the widget can't show, and a widget that can't read the spectator's view, only warn, since those matches can open the full game.

## Routes

Neither route needs an account for games against the computer. [`platform/widgets.ts`](../packages/kit/src/platform/widgets.ts) has the types.

`GET /api/widgets` returns `{ v: 1, games: [{ slug, name, icon, path, subtitle }] }`. `icon` is the path of a PNG, which older servers may leave null, `path` opens the full game, and `subtitle` is optional. [Choosing a game](#choosing-a-game) describes both.

`POST /api/widgets/:slug` takes a JSON body. `{}` starts a game, `{ token }` shows it again, and `{ token, cell }` taps a cell. It returns:

| Field                   | Meaning                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `v`                     | `1`                                                                                                           |
| `game`                  | The game, as listed but without `subtitle`                                                                    |
| `token`                 | The game, sealed. Send it with the next tap                                                                   |
| `image`                 | A base64 PNG of the board                                                                                     |
| `rows`, `cols`          | The grid that divides the image evenly. Cells count row by row from the top left                              |
| `taps`                  | Cells worth tapping                                                                                           |
| `holding`               | True while a piece is held. Any other cell then puts it down                                                  |
| `labels`                | What a screen reader says for each cell                                                                       |
| `status`, `over`, `won` | This moment in words, for screen readers, and how the game ended                                              |
| `pieces`                | One base64 PNG with transparency for each side, the player's first. At most four                              |
| `up`, `winner`          | The side to move and the side that won, as indexes into `pieces`                                              |
| `scores`                | Each side's score, in games with `scored`                                                                     |
| `note`                  | The part of `status` worth printing. After the end, only an ending that is neither a win nor a draw has one   |
| `before`, `wait`        | The player's move as it stood before the answer, to show for `wait` milliseconds. Absent when no bot answered |

A token the server can't open, or one from before the game's own code changed, starts a new game with the status "Started a new game". Changes to the kit alone keep the game going. A game renamed with `formerly` still answers under its old slug, which `game.slug` repeats. Errors are `{ error }`: 404 for a game without a widget, 422 when the game failed or outgrew a token, and 429 or 503 when busy.

### Compatibility

Installed apps keep calling these routes for as long as people use them, and keep tokens for as long as a widget stays on a home screen.

- `v` stays `1`. Add only optional fields, and keep every existing field with its type and meaning.
- Clients ignore fields they don't know and treat `token` as opaque.
- After a 404 or 422 on a kept game, offer a new game or another game. After 429 or 503, keep the board and let the next tap retry.
- The server keeps reading every token shape it has issued ([`carry.ts`](../apps/server/src/widgets/carry.ts)). A test plays a token sealed when widgets launched.

## Limits

`BUDGET.widgets` in [`config.ts`](../apps/server/src/core/config.ts) lets taps keep the server busy for half the time, with a few seconds saved up for bursts. Taps run one at a time, and one that would wait too long gets a 503.

Many phones can share one carrier's address, so each game has its own limit on taps. An address has a higher limit, a limit on new games, and a fair share of taps. Past that share it may go on only while the server has time to spare. [This decision](decisions/2027-01-01-widget-limits-and-carry-over.md) has the measurements.

Tokens are sealed with a key derived from the seed secret, so changing `SEED_SECRET` restarts widget games. The server stores nothing about them.

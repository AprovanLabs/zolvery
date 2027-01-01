# Home screen widgets

A widget shows one game's board on a phone's home screen. The player taps a cell, and the computer answers. The server runs the game's own rules and bot and draws the board. Native code only shows that picture and reports taps. [This decision](decisions/2027-01-01-game-widgets.md) explains why.

| Part                            | Where                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| What a game declares            | [`packages/kit/src/widget.ts`](../packages/kit/src/widget.ts)                            |
| Checking and playing            | [`packages/kit/src/runtime/widget.ts`](../packages/kit/src/runtime/widget.ts)            |
| Routes                          | [`apps/server/src/widgets`](../apps/server/src/widgets/index.ts)                         |
| Drawing                         | `drawBoard` in [`apps/server/src/previews/draw.ts`](../apps/server/src/previews/draw.ts) |
| Web preview at `/widget/<slug>` | [`apps/web/src/widgets`](../apps/web/src/widgets/Widgets.tsx)                            |
| Android                         | `GameWidget` in [`apps/android`](../apps/android/README.md#home-screen-widget)           |
| iOS demo                        | [`apps/ios-widgets`](../apps/ios-widgets/README.md)                                      |

## The bar under the board

Each side is shown by one of its pieces, the player's on the left, and the side to move has a dark ring. The middle holds the game's name, or a note or result when there is one. A finished game with no winner and no note is a draw. Screen readers hear the full `status`. [`bar.ts`](../apps/web/src/widgets/bar.ts) on the web and `WidgetBar` on Android read the optional `pieces`, `up`, `winner`, `scores`, and `note` fields, and infer the same from `status`, `taps`, and `won` when `pieces` is absent. [This decision](decisions/2027-01-01-widget-status-bar.md) explains the layout.

## Give a game a widget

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

- `view` gets what the player in seat `ctx.me` sees. Players always hold seat 0, against easy bots.
- `board` is a [summary sketch](../packages/kit/src/summary.ts) and defaults to the summary's. It has at most 10 cells a side. Cells add `alert` and a `label` for screen readers.
- Each move has a cell `to`. With `from`, the player picks up that piece first. `unmarked` hides the dot on a target. Of several moves between the same cells the first is played, so chess lists only promotion to a queen.
- `flip` turns the board around. `note` replaces "Your turn".
- `art` holds drawings of pieces in a 100 by 100 box, which a piece names in its own `art`. Keep them in a file both the view and the widget import, as [`games/chess/art.ts`](../games/chess/art.ts) does.
- `settings` fixes the settings of every widget game. `order` sorts the list, and the first game is the default.

The game must be turn-based, admitted to the phone apps, playable locally, and either have a bot or be for one player. The build checks the widget and tries a sample of its moves. In tests, `await m.widget(widget, summary)` returns the checked view. Editing a widget leaves open matches running.

## Routes

Neither route needs an account. [`platform/widgets.ts`](../packages/kit/src/platform/widgets.ts) has the types.

`GET /api/widgets` returns `{ v: 1, games: [{ slug, name, icon, path }] }`. `icon` is the path of a PNG or null, and `path` opens the full game.

`POST /api/widgets/:slug` takes a JSON body. `{}` starts a game, `{ token }` shows it again, and `{ token, cell }` taps a cell. It returns:

| Field                   | Meaning                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `v`                     | `1`                                                                                                           |
| `game`                  | The game, as listed                                                                                           |
| `token`                 | The game, sealed. Send it with the next tap                                                                   |
| `image`                 | A base64 PNG of the board                                                                                     |
| `rows`, `cols`          | The grid that divides the image evenly. Cells count row by row from the top left                              |
| `taps`                  | Cells worth tapping                                                                                           |
| `holding`               | True while a piece is held. Any other cell then puts it down                                                  |
| `labels`                | What a screen reader says for each cell                                                                       |
| `status`, `over`, `won` | The line under the board, and how the game ended                                                              |
| `before`, `wait`        | The player's move as it stood before the answer, to show for `wait` milliseconds. Absent when no bot answered |

A token the server can't open, or one from older rules, starts a new game. Errors are `{ error }`: 404 for a game without a widget, 422 when the game failed or outgrew a token, and 429 or 503 when busy.

## Limits

`BUDGET.widgets` in [`config.ts`](../apps/server/src/core/config.ts) bounds taps a minute, taps at once, and the size of tokens and pictures. Tokens are sealed with a key derived from the seed secret, so changing `SEED_SECRET` restarts widget games. The server keeps nothing about them.

# Widget contract, levels 2 and 3

What installed widgets do so that the server can later show a player's own matches in them. [Widgets](widgets.md) describes level 1, which stays as it is. [This decision](decisions/2027-01-01-matches-in-widgets.md) explains the choices.

The server gives out [widget keys](../apps/server/src/widgetkeys/README.md) and answers at level 2 for players a release flag includes ([how](widgets.md#matches-at-tables)). Everyone else gets level 1 answers and behaves as before. The types are in [`platform/widgets.ts`](../packages/kit/src/platform/widgets.ts), and [`widget-fixtures.json`](widget-fixtures.json) has an example of each message for tests on every platform.

On iOS the client is in [`apps/ios/Board`](../apps/ios/Board) and [`WidgetKeys.swift`](../apps/ios/Shared/WidgetKeys.swift). On Android it is in `GameWidget`, `WidgetStage`, `WidgetApi`, and `WidgetKey` under [`apps/android`](../apps/android/README.md#matches-in-the-widget).

Clients know nothing about matches, tables, or turns. They show what the server sends and report taps.

## Level

Send `X-Zolvery-Widget: 2` with every request to `/api/widgets` and `/api/widgets/:slug`. `v` in answers stays `1`.

Without the header the server answers at level 1: it lists no entries and sends none of the fields this page adds. The bar's own fields (`pieces`, `up`, `winner`, `scores`, `note`) and a listed item's `subtitle` belong to both levels. It answers a higher level at the highest it knows.

## Entries

An id that starts with `_` is an entry the server fills in. No game's slug starts that way. Entries appear in `GET /api/widgets` beside games and are played through the same `POST /api/widgets/:slug`.

- Accept any id matching `[A-Za-z0-9_-]{1,80}` and give it no other meaning. The server reserves `_latest` and `_table_<id>`.
- Keep state under the id asked for. `game.slug` in the answer repeats it.
- `game.name` and `game.path` describe what is shown now and can change with each answer. `game.icon` can too. Open the `path` of the answer on screen, with its query. Entries use any path in `APP_LINKS` (`/table/…`, `/t/…`, `/play/…`, `/tables`), so accept all of them.
- The first item in the list is the default for a new widget. A widget keeps the id it started with, even after that id leaves the list. One exception: a widget the player never chose for may move to the first item once a key arrives, when that item is an entry.

## Choosing

[Choosing a game](widgets.md#choosing-a-game) describes icons, `subtitle`, and the shared page. Level 2 adds three optional fields to items in `GET /api/widgets`: `section`, a heading of up to 30 characters, `strong`, and `turn`.

- Keep the server's order and start a new group whenever `section` differs from the item before. An item without one stands under no heading.
- `strong: true` marks an entry that needs the player now, which is a match where it is their turn. A client may use it to point out that entry.
- `turn` comes with `strong` on phones and names the turn the entry waits on. It is an opaque string of up to 40 characters that changes when the entry has a new turn. Compare it only for equality. Watches don't get it.
- `subtitle`, `section`, `strong`, and `turn` appear only in the list. Ignore them in an answer's `game`.
- Decode all four leniently, dropping only a malformed field, and keep them with the saved list.

`_latest` has one fixed icon in the list and in every answer, whatever it shows. A `_table_<id>` has its game's icon in both. The server lists at most 40 items at level 2, of which at most 10 are tables, with [`listing.ts`](../apps/server/src/widgets/listing.ts).

## Widget key

A key lets one device's widgets see and play its player's matches. The app gets it with the session. The widget never holds the session.

### Getting a key

`GET /api/app/catalog`, for the app and for chat, carries `widget: { "keys": true }` while the server may give keys. The app's catalog is the same for everyone, so this doesn't promise one to this player.

While that field is present and an account or guest is signed in, send `POST /api/widget-key` with the session cookie and `{}`, or `{ "key": "<key>" }` when a key is held for this session.

The answer is `{ "key": "<43 base64url characters>", "expires": 1800000000000 }`. `expires` is in milliseconds since the epoch and is the latest the key can last. Each session has one key. Sending a key that is still good returns the same one. Otherwise the server issues a new one and ends the old.

| Answer            | Client does                                                                             |
| ----------------- | --------------------------------------------------------------------------------------- |
| 200               | Keep the key with a mark of the session it came from, and reload widgets if it changed. |
| 401, 403, 404     | Drop any key held. Don't ask again for this session for an hour.                        |
| 429, 5xx, network | Keep what is held and try later.                                                        |

- Ask when there is no key for this session or it has expired. Asking once more per launch with the held key is fine. After a widget drops a key, ask again, at most once every few minutes.
- When the session ends or changes, delete the key at once, before asking for another.
- When a fresh catalog lacks `widget`, delete the key.
- Ask one at a time. If the session changed while asking, discard the answer.
- Store the key only on this device, readable in the background after the first unlock. Never log it or put it in a URL.

### Pairing through the browser

An app that runs the site in a browser can't read the session. It gets a key this way in place of the steps above. `WIDGET_PAIRING` names the addresses.

1. The app makes a random `verifier` of 32 bytes and keeps it. It opens `/widget/connect?challenge=<SHA-256 of the verifier, base64url>` in the browser that holds the session.
2. The player signs in if needed and approves. The page sends `POST /api/widget-key/pair` with `{ challenge }` and gets `{ code }`.
3. The page returns to the app at `app.aprovan.zolvery://widget/paired?code=<code>`, or at `/cancel` when the player declines.
4. The app sends `POST /api/widget-key/claim` with `{ code, verifier }` and no session, and gets a key as above. A code works once, within five minutes.

Verifier, challenge, and code have the shape of a key. A 400, 401, 403, or 404 from the claim means the pairing is over and the player has to begin again. The app never asks for a key by itself. When a key ends, a card with the `signin` icon begins pairing, and so does choosing an entry while no key is held.

`GET /api/widget-key/pair` answers `{ open, entry?, rest? }`. `open` says whether this visitor may pair. `entry` is the item that leads to pairing and `rest` the heading for games beside it, given to whoever may pair and to visitors while everyone may. An app that can pair adds `pair=1` to the addresses it opens. The site then puts `entry` ahead of a list without entries in the app's picker, and offers pairing on the account page, which calls the app at `/start?entry=<id>`.

### Using a key

Send `Authorization: Bearer <key>` with `GET /api/widgets` and with `POST /api/widgets/<entry>`. Never send it for a game's own slug, to another path or origin, or along a redirect. Widget requests carry no cookies.

Mark each kept answer for an entry with a digest of the key used, or with none. Show a kept answer only while that matches the current key. Otherwise discard it and start with `{}`.

Handle 401 before any general rule for 4xx answers. It means the key is no longer good. Delete that key, unless another has replaced it meanwhile, discard every answer kept with it, and ask once more with `{}` and no key. The app gets a new key the next time it runs.

Never show an entry's kept answer in a widget gallery or other preview. Delete it when its widget is removed, wherever the platform says so.

## Requests

`POST /api/widgets/:slug` takes two more optional fields.

| Field    | Meaning                                                                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action` | The `id` of the action tapped. Sent with `token` and never with `cell`.                                                                                       |
| `push`   | Where to tell this device to refresh, in the shape of `POST /api/notifications`: `{ "transport": "apns", "endpoint": "<hex>", "environment": "production" }`. |

Send `push` with every request that carries a key, whenever the device has a push token. The server remembers the latest for that key and ignores one it can't use. A request without `push` leaves the one remembered. A push only says to refresh and holds no content. On iOS it is a WidgetKit push to the topic `app.aprovan.zolvery.push-type.widgets`. On Android send `{ "transport": "fcm", "endpoint": "<Firebase installation ID>" }`; the push is a data message `{ "wake": "1" }`.

## Answers

Every field this page adds is optional. `opens`, `title`, and `result` belong to a picture, so `before` can have them too.

| Field     | Meaning                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refresh` | Seconds until asking again. Present when the answer can change without a tap.                                                                     |
| `action`  | `{ id, icon, label, strong? }` replaces the button that starts over. `null` hides that button and keeps its space. Absent keeps the usual button. |
| `card`    | `{ icon, title, text? }` is shown in place of the board and the bar.                                                                              |
| `opens`   | `true`: a tap anywhere on the board opens `game.path`. `taps` is empty and `holding` is false.                                                    |
| `title`   | Up to 24 characters for the middle of the bar while the game goes on, in the quiet style of the game's name.                                      |
| `result`  | Up to 24 characters for the middle of the bar once the game is `over`, in the strong style of a result.                                           |

Keep every one of these fields, and the bar's, when saving an answer. `status` remains the full sentence for screen readers, with scores and the reason a game ended.

### The bar

Entries use the same bar as games. `pieces` holds up to four base64 PNGs, one per side, and index 0 is always the player, whichever seat they hold. `up`, `winner`, and `scores` use those indexes. The server sends `pieces` with every board of an entry, since a board without taps may be anyone's turn. `pieces` can change from one answer to the next.

In an answer with `refresh`, the sides, rings, crowns, and scores work as usual, and the middle shows the first of these that applies:

1. The client's few words for a tap that failed.
2. Once `over`: `result`, ahead of `note` and of the client's own words, also when there is a `winner`. Without `result`, the usual words.
3. In `before`, while another side is `up`: the usual three dots.
4. `note`, in its strong style.
5. `title`, else `game.name`, in the quiet style. This holds whichever side is `up` and when none is. A wait of hours shows words in place of dots or "No moves left".

About 14 characters fit the middle on a small phone, fewer beside scores. Clients shrink and then truncate longer ones on one line. The bar keeps its height and its slots.

### Refreshing

This applies only to a kept answer with `refresh`.

- When the system reloads the widget, or a push arrives, ask with `{ token }`. Reuse an answer received in the last 10 seconds, so the reload after a tap costs nothing and keeps what the tap's answer said.
- Ask the system for the next reload after `refresh` seconds, held between 900 and 86400.
- A tap on a cell that takes no tap, while nothing is held and `opens` is absent, asks with `{ token }`. The same 10 seconds apply.
- The app reloads widgets when the key changes and after the player may have moved in the app.
- Refresh only while the widget may show games, so never ahead of an age check.
- A widget showing a game while it holds a key may ask for `GET /api/widgets` on the same occasions, and point out the first entry marked `strong: true`. Choosing that takes the widget to the entry. A client may let the player dismiss it. It then keeps the entry's id and `turn` and passes over that entry until `turn` differs, or, without `turn`, until a list shows the entry without `strong`. To hear pushes there, it may send `push` once in a request to an entry and discard the answer.
- If a tap was answered while a refresh was under way, drop the refresh's answer. If a refresh changed what is shown, drop taps aimed at the earlier board.

`{ token }` for an entry may be answered `{ "v": 1, "same": true, "refresh": 1800 }` when nothing shown has changed. Keep the answer and its token, count them as received now, and take the new `refresh`. Check for `same` before reading the body as a board. Requests with `cell` or `action`, and `{}`, always get a whole answer.

A tap on an outdated board is answered 200 with the current board. Never queue taps or resend one with a newer token.

### Failures

These apply to entries and to any kept answer with `refresh`.

| Answer                                   | Client does                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 401                                      | As under [Using a key](#using-a-key).                                                                          |
| Network, 429, 5xx after a reload or push | Keep what is shown, without an error. Don't retry at once. The next timed reload is at least 900 seconds away. |
| Network, 429, 5xx after a tap            | Keep what is shown and say so in the bar's usual few words.                                                    |
| 404, 422, or another 4xx, with a token   | Discard the kept answer and ask once with `{}`.                                                                |
| 404 for `{}`                             | Forget the id and show the first other item in the list.                                                       |

With nothing kept, other failures show the widget's usual message. The same way out of a 404 suits a game that was removed.

### Actions

The action takes the slot and look of the button that starts over. Tapping sends `{ token, action: id }` and is handled like a tap on a cell. `id` matches `[a-z0-9_-]{1,40}`. `label` is what a screen reader says. Only `strong: true` fills the button; `over` alone doesn't. While `before` shows, the button takes no tap. With `null` the slot stays empty, so the middle doesn't move.

| `icon`    | Shows                                                             |
| --------- | ----------------------------------------------------------------- |
| `next`    | A forward chevron. Also used for an icon the client doesn't know. |
| `again`   | The circular arrow of starting over.                              |
| `refresh` | A clockwise arrow.                                                |

### Cards

Draw a card like the widget's other messages: an icon, a `title` of up to 40 characters, and optional `text` of up to 100. A tap anywhere opens `game.path`. `icon` is `play`, `signin`, `wait`, or `info`, and an unknown one draws as `info`. The picture fields beside a card hold an empty 1 by 1 board, which clients ignore. Cards refresh like boards.

A client that draws its own control for choosing another game keeps that control on the card.

### Tolerance

Ignore unknown fields. Decode icons as strings. Treat a path the app wouldn't open as the app's home.

## Level 3: stages

Level 3 lets the server draw any layout into `image` and place tap areas freely over it. Clients that follow it send `X-Zolvery-Widget: 3` and do everything level 2 asks. The server sends stages for games with [mini mode](mini-mode.md) to players the release flag `zolvery-mini-mode` includes, and answers everyone else as at level 2, except on [watches](#watches). Games that have only a grid widget keep their grid on phones. `stages` in the fixtures has examples, two of them malformed.

Where the server sends stages, `GET /api/widgets` lists up to 200 items. Past 40 games they are grouped by kind of game under `section`. Load icons as they come into view.

### Room

Every `POST /api/widgets/:slug` may carry `room: [width, height]`, the whole points a client has inside its margins for the picture and the bar together. Clients keep it with the saved answer so that taps can send it, and leave it out when they don't know it. The server holds it between 280 and 480 wide and 280 and 640 tall, and assumes 320 by 340 without it.

Clients with a game picker inside the widget also send `picker: true` with every such request. Servers draw a `pick` spot only for them.

### The stage

`stage` is an optional object on a picture, so `before` can have one. The server keeps `rows`, `cols`, `taps`, `holding`, and `labels` valid beside it. A client that can't read the stage as a whole shows that grid.

| Field     | Meaning                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------ |
| `w`, `h`  | The stage's size in its own units, each above 0 and at most 10000, with `w / h` from 1:4 to 4:1. |
| `spots`   | Up to 100 areas, in place of the grid. Later ones lie above earlier ones.                        |
| `idle`    | The `cell` sent for a tap outside every spot. It takes the place of `holding`.                   |
| `bare`    | `true`: no frame and no rounded corners. Transparency shows the widget's background.             |
| `hideBar` | `true`: the client draws no bar and gives its room to the stage.                                 |
| `private` | `true`: hidden while the device is locked, where the platform can do that.                       |
| `spare`   | `{ r, later? }`: with `hideBar`, room in the drawn bar where a client may point out an entry.    |

Clients fit the picture to `w / h` and center it. On tinted and clear Home Screens the background behind a `bare` stage may be dark, so text drawn there needs a ground of its own. Pictures are PNG, JPEG, or WebP, up to 960 pixels on the longer side, and keep their colors.

### Spots

| Field    | Meaning                                                                                |
| -------- | -------------------------------------------------------------------------------------- |
| `r`      | `[x, y, width, height]` from the top left in stage units. Clients cut it to the stage. |
| `label`  | What a screen reader says.                                                             |
| `cell`   | Sends `{ token, cell }`. Any whole number from 0 to 9999, unrelated to the grid.       |
| `open`   | Opens this page in the app, with its query.                                            |
| `again`  | `true`: starts over with `{}`.                                                         |
| `action` | Sends `{ token, action }`, as the bar's action does. The id follows the same rule.     |
| `pick`   | `true`: opens the client's game picker. Only for clients that sent `picker`.           |
| `round`  | `true`: only the ellipse inside `r` takes taps.                                        |

A spot has at most one of `cell`, `open`, `again`, `action`, and `pick`. With none it only speaks its `label` and lets taps through. An `open` path the app wouldn't open, an `action` that breaks the rule, or a kind of spot the client doesn't know, does the same. Clients skip a malformed spot and keep the rest.

Without `idle`, a tap outside every spot does what a tap on an idle cell does. `opens` and `before` turn every spot off.

With `hideBar`, the server draws the bar and supplies `open` and `pick` spots and `again` or `action` spots. When a tap fails, the client shows its usual few words over the bottom of the stage. After a failure only a new game mends, a tap anywhere on the stage starts over.

`spare` is sent only for games and only to clients that sent `picker`. Its `r` is measured like a spot's and holds no controls. A client that points out an entry there covers all of `r` with an opaque ground. With `later: true`, the game's own words or its result stand in `r`, so leave them in view for a few minutes after the answer arrives. Without `spare`, or when it is malformed or too small, show nothing over the stage.

### The bar and actions

`result` wins once `over`, with or without `refresh`. Without `refresh`, `title` takes the place of the game's name and of "No moves left", after `note` and outside `before`. `action` works for games as well as entries.

### Watches

A watch is a level 3 client, such as [the Apple Watch app](../apps/ios/README.md#apple-watch). It asks for `GET /api/widgets?surface=watch` and adds `surface: "watch"` to every `POST`. `watch` in the fixtures has examples. Every field here is optional and sent only to watches.

- The list repeats `surface: "watch"` when the server filtered it, also while mini mode is off. It holds only games that fit a watch, leaves out `_latest`, puts matches that can be played there first, and keeps each `subtitle` to about 18 characters. `strong: true` marks an entry where the player is to move.
- `room` is held between 140 and 240 wide and 120 and 260 tall. Without it the server assumes 176 by 160.
- Every answer but a card has a `stage` with `hideBar`. Its picture is an opaque PNG on white, at most 520 pixels on the longer side.
- `crown: false` leaves a spot, such as Back or a paging arrow, out when the crown steps through spots. `main: true` marks at most one spot, the likeliest choice.
- `feel` on the answer to a tap that made no move is `select` when only the selection or page changed, `nope` when the rules refused the move, and `none` when nothing happened.
- `live` is the seconds to wait before asking again while a match that waits on someone else is on screen. It comes with `same` too, grows while the server is busy, and `0` stops asking.
- An `open` spot leads to the phone. The client supplies its own way to start over, and the server draws "Play again" once a game ends.
- A watch shares its phone's widget key and sends no `push`. A notification about a match names its entry in `zolvery.widget`, which a watch opens even when the list leaves that match out.

## What the server promises

### Play

- Only these two routes accept a key. It can list the player's turn-based tables, show their own board, play a move offered there, ask for a rematch, and register for pushes.
- A key ends with its session.
- Pictures for play come from the player's own view. Boards that only open the app come from what spectators see. Any cache of boards tells seats apart.
- Whatever needs the app, such as signing in, accepting new terms, a ranked match, or a move the widget can't make, arrives as a card, a board with `opens`, or a stage with an `open` spot.
- Every answer for an entry has `refresh` and `action`. Every finished board has `result`, which tells of a pending rematch while there is one. Shorten names to fit.
- Boards have at most 10 cells a side.
- The website's own widget page may use the session cookie in place of a key.

### Answers and errors

- Clients show fixed words for errors, so anything a player should read comes as 200, in `note`, `result`, or a card. A closed or blocked table moves on to another or shows a card.
- 401 only for a key that is no longer good, 404 only for an entry the server doesn't offer, and 429 or 503 when busy or when a failure may pass, such as a rules worker that timed out.
- Tokens for entries outlive deploys. One the server can't read, or that belongs to another key, plays nothing and is answered as `{}` would be.

### Load

Running rules costs CPU, and a whole answer is often 50 to 120 KB.

- An unchanged board costs no rules run and no drawing. Remember boards in a bounded cache and answer `same`.
- Work for entries shares the time allowed to widget taps. Refreshes give way to taps when little is left.
- Limit requests per key. Many phones share one carrier's address, so `{}` with a key doesn't count against that address's limit on new games.
- Answer or refuse within a few seconds. Some clients give up after 5.
- Vary `refresh` a little and merge pushes, so that many widgets don't ask together.

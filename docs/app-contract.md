# Phone app contract

What native phone apps use from the server and the web app. The TypeScript types are in `packages/kit/src/platform/app.ts` and `bridge.ts` beside it. Installed apps lag behind the site, so changes here add fields and never rename or remove them. Native code ignores fields it doesn't know.

## Admitting a game

A first-party game appears in the phone apps only when its `listing.json` has an `app` field. Maker games never do.

```json
{ "app": true }
{ "app": { "chat": { "players": 2, "sizes": [2, 3, 4], "settings": { "size": "4" }, "order": 3 } } }
```

- `"app": true` admits the game. Leave it out for games with simulated gambling and for games where players send each other free text or freehand drawings. The build refuses it when such a game's [`playerContent`](game-tags.md#player-content) is `free`.
- `chat` also offers the game inside a chat. It is `true` or a preset. `players` defaults to the fewest the game takes, `sizes` lists every number offered, `settings` fixes the game's settings, and a lower `order` starts higher in the list, before popularity moves it. The build refuses a preset the game can't play.
- A chat game suits turns taken hours apart: a whole turn finishes in one sitting, a match takes about 20 exchanges or fewer per player, and the board fits a phone held upright.

## Platforms

`ios` and `android` share one catalog. The iOS app hosts the site in its own web view. The Android app is a Trusted Web Activity: Chrome opens the site with `?shell=android`, so it uses the catalog and the site's own pages and no native bridge. Its links are proven through [asset links](../apps/android/README.md#asset-links).

## Sign-in

Sign-in goes through Cognito. A server with `SIGN_IN_PROVIDERS` also offers Apple and Google, listed as `providers` in `GET /api/session`. Google refuses embedded web views, so an app that supports this hands sign-in to the system's browser sheet. The Android app needs nothing, since it runs in Chrome.

A web view whose user agent has `ZolveryApp/` and lacks `ZolveryHandoff/1` gets email sign-in alone, inside the web view. Keep `ZolveryApp/` in every web view and keep allowing `*.amazoncognito.com` and `auth.zolvery.com` there. The server never sends a web view to `appleid.apple.com`, so don't allow it there. In web views without the handoff, deleting an account connected to Apple ends at `/signin?done=deleted&left=apple`, which links to `support.apple.com`.

1. Add `ZolveryHandoff/1` as a separate word in the user agent of web views that support this: `Mobile/15E148 ZolveryApp/2 ZolveryHandoff/1`.
2. When a main-frame navigation targets the site's path `/api/auth/handoff`, cancel it. It comes as a redirect from `/api/auth/signin` or `/api/auth/finish`, or as a load after `POST /api/account/delete`. Ignore a second one while the first is open.
3. Make a PKCE pair. `verifier` is 32 random bytes in base64url without padding, and `challenge` is the base64url SHA-256 of that text. Both are 43 characters.
4. Add `challenge=<challenge>` to that URL's query and open it in an `ASWebAuthenticationSession` for the scheme `app.aprovan.zolvery`, with `prefersEphemeralWebBrowserSession` on. The server relies on that by skipping Cognito's sign-out.
5. The sheet ends at `app.aprovan.zolvery://signin?code=<code>` or `?error=<error>`. With a code, load `/api/auth/handoff/finish?code=<code>&verifier=<verifier>` in the same web view. The server sets or clears the session cookie and redirects to the usual page, also when sign-in failed inside the sheet. With an error, load `/signin?error=expired`. When the player closes the sheet, stay on the page.

A code works once, for two minutes, and only with the session cookie the web view had at the start. Don't log these URLs. The scheme needs no registration.

## Requests

Native calls send the session cookie (`__Host-zolvery_session` on https, `zolvery_session` on http) in a `Cookie` header. POSTs send `Content-Type: application/json` and a JSON body, `{}` when empty, and no `Origin`. Errors are `{ "error": "text", "code"?: "terms" | "plan" | "limit" }`.

[Release flags](../apps/server/src/flags/README.md#platforms) limited to some platforms read the caller's client. The web app sends `x-zolvery-client`, such as `ios/1.2` with the release from the bridge's `build`. The server knows native iOS calls by the user agent `Zolvery/<release> ZolveryApp/<bridge>`. Other native calls can send the same header. [Internal test builds](../apps/server/src/flags/README.md#internal-builds) also name their channel: the iOS app adds the word `ZolveryChannel/internal` to both user agents, and the Android app adds `channel=internal` to the addresses it opens and sends `android-internal` when it claims notifications. The web app then sends `ios-internal/1.2` or `android-internal`.

## Catalog

`GET /api/app/catalog` needs no session and returns an `AppCatalog`.

- `for=app` (default) lists every admitted game, featured ones first. `for=chat` lists chat games.
- `players=N` keeps games for N people. With `for=chat`, each `chat.players` and `chat.start` then use N.
- `people=N` with `for=chat` keeps every game and puts those for N people ahead of the rest among the most popular.

With `for=chat`, send the session cookie when there is one. The server arranges the list for that player and returns `sections: [{ id, title, games }]`, where `games` holds slugs. Show the sections and their games in the order given. Each game appears once and empty sections are left out:

1. `favorites`: every chat game the account marked as a favorite, newest first. Those games also carry `favorite: true`.
2. `recent`: up to 8 other games the player or guest had matches in lately, newest first.
3. `popular`: the rest, ranked as the site's catalog is, starting from each game's `order`.

`games` at the top level follows the same order. Titles and the set of sections may change, so show `title` as sent.

Each game has `slug`, `name`, `description`, `category`, `length`, `icon` (240×240 PNG), `cover` (1200×630 PNG), `path`, `quick` (starts at once, against the computer where there are opponents), `invite` (opens inviting), `seats` (how many people play), `daily`, `realtime`, `featured`, `detail` (with `for=app`, a line for under the name, such as "Daily · Under 5 min"), and for chat games `chat: { players, sizes, firstMove, start }`. Paths are on this site. `firstMove` hints that the host usually moves before sending the invitation; the table decides.

`widget`, when present, lets the app get a key for home screen widgets ([widget contract](widget-contract.md#widget-key)).

`terms` is the current version of the terms, `pages` names the site's pages for native menus, and `categories` lists those in use. Cache the last good answer on the device, and keep a chat's answer only for the session it came with.

`GET /api/games?app=ios` (or `android`) returns the usual list limited to admitted games, and `GET /api/games/:slug?app=ios` answers 404 for any other. `GET /api/today` and `GET /api/players/:id/matches` take the same parameter. This is curation; the ordinary API stays public.

### Search and filters

The server searches and filters the app catalog with the same code as the website, so new filters and better matching need no app release. The types are in `packages/kit/src/platform/browse.ts`.

With `for=app`, the catalog has `browse: { path, start }`. `start` is the answer for no search and no filters, as a signed-out visitor gets it. Ask `GET <path>?q=<text>&<filters>` for anything else, and send the session cookie so that an account's favorites are offered. Wait about a quarter of a second after typing and drop answers to earlier requests. Without `browse`, the server doesn't search.

Filters are an opaque query string. Each choice is `{ id, label, on?, count?, to, fresh? }`: tapping it asks again with `to` as the filters, and `fresh` also empties the search field. Show the home screen while both the text and the filters are empty.

| Field     | Holds                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| `filters` | The filters in effect. The server drops any it doesn't know.                                               |
| `tabs`    | The row of choices under the search field.                                                                 |
| `narrow`  | A second row that narrows the chosen category or tag.                                                      |
| `chosen`  | Filters in effect that neither row shows. Tapping one removes it.                                          |
| `ideas`   | Categories and tags that match the text. With nothing typed, popular tags to show while the field is open. |
| `title`   | Such as "12 games". `about` may add a sentence on the chosen category or tag.                              |
| `games`   | Slugs of catalog games, in order. Skip any the device doesn't have.                                        |
| `empty`   | `{ title, text, action, ways? }` when nothing matches. `ways` is `{ title, choices }`.                     |
| `filter`  | `{ title, count, groups, clear?, done }`, absent for a short catalog. `count` is how many filters are on.  |

Each group is `{ id, title, kind, choices, shown?, more? }`. `kind` is `order` (always one choice), `one` (at most one), or `many` (switches). Draw an unknown kind as `one`. With `shown`, hide later choices that are off behind a control labeled `more`. Every `to` starts from the current answer, so wait for the next answer before taking another tap.

When a page goes to `/?<filters>`, as "See all" beside similar games does, the app may leave the page and show that list. `browse.links` lists prefixes of other pages that are lists too, such as `/browse/` for a game's tags. For one of those, ask with `page=<its path and query, encoded>` as the filters.

## Tables

`POST /api/tables` with `{ "game": "<slug>", "preset": "chat", "players": 2 }` opens a casual, unhurried, server-run invitation from the game's preset. `players` is optional. `POST /api/tables/guest` takes the same fields beside `name` and `terms`. The answer is a `Table`, shown at `/table/<id>`. 400 means the game or size isn't offered in chat.

`GET /api/tables`, `GET /api/table-invites`, and `GET /api/tables/:id/brief` are unchanged; see `packages/kit/src/platform/tables.ts`.

## Notifications

`GET /api/notifications` returns `{ key, on, transports }`, with `transport` naming the one in use while on. It needs a guest or an account. `POST /api/notifications` turns them on for this session's device and `POST /api/notifications/off` turns them off. Signing out and deletion remove the device.

On iOS, subscribe with `{ "transport": "apns", "endpoint": "<hex device token>", "environment": "production" }`, or `"sandbox"` for builds run from Xcode. The payload is an `ApnsMessage` from `packages/kit/src/platform/notifications.ts`. Open `zolvery.path` on a tap. `aps["mutable-content"]` is set when `zolvery.image` is present.

On Android, `fcm` in `transports` means the server delivers through Firebase Cloud Messaging. Each message holds only data, an `FcmData`. `sealed` is an `FcmMessage` encrypted as web push is (RFC 8291, `aes128gcm`) and written in base64url. Open `path` on a tap, and replace an earlier notification with the same `tag`.

### Linking the Android app

`POST /api/notifications` refuses `fcm`. `PUSH_LINK` names the addresses, and verifier, challenge, code, and `owner` have the shape of a widget key.

1. The app keeps a random `verifier` and adds `?push=<SHA-256 of it, base64url>` to every page it opens, replacing any value already there. The site keeps it on the device for later pages inside the app.
2. When the player turns notifications on, the page sends `POST /api/notifications/link` with `{ challenge }` and gets `{ outcome: "waiting", code }`. It opens `app.aprovan.zolvery://push/on?code=<code>`.
3. The app sends `POST /api/notifications/claim` with `{ verifier, code }` and no session. The answer's `client` holds the public values Firebase starts with.
4. The app sends the same again with `endpoint` and `keys`, which links it and answers `{ on: true, owner }`, or with `refused` set to `declined`, `blocked`, or `failed`. A code works once, within ten minutes.
5. Meanwhile the page asks with `{ code }` until `outcome` is no longer `waiting`. `taken` says the app has the code.

For a player who chose notifications before, the page sends `{ challenge, again: true }` and opens nothing. That links a session that has web push, or the player named by `owner`. `waiting` means web push goes on until the app collects it.

Without `code`, a claim brings the app in step. Send `endpoint`, `keys`, and `owner` when held, and `was` when the endpoint changed. `wanted` asks for `endpoint` and `keys`. `ended` means the app should forget its keys and `owner`: the player turned notifications off, the account was deleted, or more than 30 days passed since the link lapsed, as on signing out. `off: true` unlinks the device. 404 means FCM isn't set up.

## Inside the apps

The web app applies the apps' limits itself, in `apps/web/src/app/shell.ts`. It recognizes an app by the bridge below, or on Android by `?shell=android`, the `android-app://app.aprovan.zolvery` referrer, or a remembered mark in an installed window that a notification opened. Web push addresses carry `shell=alert` for that, so the installed web app in the same browser otherwise keeps the whole site. There it adds `?app=` to catalog reads, so search, suggestions, favorites, history, tables, invitations, leaderboards, and the archive show only admitted games.

- Features, routes, and slots marked `webOnly` are left out: the editor, remixing, review, AI help, and moderation tools. Players can still report and block.
- The Android app keeps moderators' tools for signed-in moderators. Those routes, slots, and navigation items are marked `webOnly: 'staff'`, and every feature's `moderation` parts come with them. A moderator there may open any single game, and moderation pages read the whole catalog. Everyone else, and every iOS user, sees the usual limits. See [the decision](decisions/2027-01-01-moderators-in-android-app.md).
- Friends lists and finding players stay out of the apps while their flags reach the website alone, or the website and internal test builds. The server enforces that, and their pages answer as missing.
- A link to a game or page left out explains that it isn't available in the app and offers only a way back. Never offer to open it in a browser.
- Nothing is sold. Prices and links to buy are hidden, as `sells()` decides. The tip link in the home page's footer shows only where `openWeb()` is sure the tab is an ordinary browser's, so no app, embed, or prerendered page has it.
- The Android app keeps the site's own navigation, sharing, and web push. Its service worker answers narrowed reads offline and hides saved games the apps leave out.

## Entry pages

Addresses are the same as on the web. The bridge's `surface` decides the layout.

| Path                                     | Shows                                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/chat/<slug>`, `/chat/<slug>?players=N` | Asks a newcomer for a name, opens a table from the chat preset, and replaces itself with `/table/<id>`. For a game without a preset, it leads to inviting outside a chat.       |
| `/table/<id>`, `/t/<id>`                 | A table. In a chat: the board, whose turn it is in the game's status line, a Send button, and a menu with rules, sound, favorite (with an account), forfeit, report, and block. |
| `/`                                      | The catalog.                                                                                                                                                                    |
| `/play/<slug>`                           | A game's setup. `?mode=online` opens inviting and `?mode=local` starts at once.                                                                                                 |
| `/tables`                                | Tables waiting on this player, invitations, and other open tables.                                                                                                              |
| `/account?delete=1`                      | Account settings with deletion opened, for accounts and guests.                                                                                                                 |
| `/signin?next=<path>`                    | Sign-in.                                                                                                                                                                        |

## Bridge

A native app that hosts the site in a web view talks to it through bridge v2. The types are in `packages/kit/src/platform/bridge.ts`, and `e2e/native-app.ts` is a working stand-in.

### Setup

Before the page loads, set this in the main frame only:

```js
window.__zolveryHost = { v: 2, origin: 'https://zolvery.com', surface: 'chat', build: '1.0 (1)' };
```

`surface` is `app` or `chat`. `platform` is `ios` (the default) or `android`. `root: true` marks the [root web view](#root-web-view). The page ignores a host whose `origin` differs from its own. On iOS, also end the user agent with `ZolveryApp/2`.

- WebKit: register a `WKScriptMessageHandlerWithReply` named `zolveryBridge`. The page posts a JSON string and awaits one. Accept calls only from the main frame at the site's origin.
- Elsewhere: expose `window.zolveryBridge.postMessage(json)`. Calls carry an `id`, and the app answers through `window.__zolveryBridge.reply(json)` with the same `id`.

A call is `{"v":2,"call":"turnDone","args":{...}}`. A reply is `{"ok":true,"result":{...}}` or `{"ok":false,"error":"unsupported"|"invalid"|"failed"}`. Always reply, with `{}` where there is no result and `unsupported` for unknown calls. Validate every field and cap messages at 32 KB. IDs and slugs match `[A-Za-z0-9_-]{1,80}`.

### Calls from the page

`hello` comes first. After it the page makes only calls listed in `capabilities`, and does without the rest.

| Call                                     | Args                                    | Result                                                         |
| ---------------------------------------- | --------------------------------------- | -------------------------------------------------------------- |
| `hello`                                  | `{ versions: [2], surface }`            | `{ v: 2, capabilities: [call], style: "compact"\|"expanded" }` |
| `route`                                  | `{ path, title, canGoBack }`            | `{}`                                                           |
| `ready`                                  | `{ path }`                              | `{}`                                                           |
| `sessionChanged`                         | `{ id: string\|null, name, guest }`     | `{}`                                                           |
| `share`                                  | `{ url, title, text?, table? }`         | `{ outcome: "sent"\|"staged"\|"cancelled"\|"failed" }`         |
| `table`                                  | `{ table: ChatTable }`                  | `{}`                                                           |
| `turnDone`                               | `{ reason, table: ChatTable }`          | `{ outcome: "sent"\|"staged"\|"needsTap"\|"failed" }`          |
| `unavailable`                            | `{ reason, message }`                   | `{}`                                                           |
| `expand`, `close`                        | `{}`                                    | `{}`                                                           |
| `openApp`                                | `{ path }`                              | `{}`                                                           |
| `openOutside`                            | `{ url }`                               | `{}`                                                           |
| `pushState`, `enablePush`, `disablePush` | `{}`                                    | `{ state: "on"\|"off"\|"blocked"\|"none" }`                    |
| `badge`                                  | `{ count }`                             | `{}`                                                           |
| `seen`                                   | `{ table }`                             | `{}`                                                           |
| `haptic`                                 | `{ kind: "tap"\|"success"\|"warning" }` | `{}`                                                           |
| `orientation`                            | `{ turns }`                             | `{}`                                                           |
| `appTransaction`                         | `{}`                                    | `{ jws: string\|null }`                                        |
| `listen`                                 | `{ on, hints? }`                        | `{ state: \"on\"\|\"off\"\|\"blocked\"\|\"none\" }`            |
| `refreshed`                              | `{}`                                    | `{}`                                                           |

- `route` follows each load and navigation. The app draws the back button and the page hides its own, though it keeps its title. While `canGoBack` is true, send `back`. Otherwise, or when `back` returns false, leave the page.
- `ready` says a board can be played.
- `sessionChanged` comes on load and when the player changes. Keep the cookie before replying. An anonymous daily player has `id: null` and still has a cookie.
- `share` carries an absolute URL on this site. In the app, show the share sheet. In a chat with `table`, send that table's bubble; without one, stage the URL.
- `table` (chat) reports the table on opening and on every change.
- `turnDone` (chat) follows something this player did that the chat should hear. `reason` is `invite`, `move`, `over`, `rematch`, or `start`. Send a bubble. Reply `needsTap` when the chat app refuses without a touch, and the page offers Send, which calls `share`. Reply `staged` when the bubble waits in the compose field. Collapse after `sent` or `staged`, except for `over`. The page holds back duplicate notifications itself.
- `unavailable` has `reason` `closed`, `barred`, `removed`, `notInApp`, or `offline`. The page explains it too, so a native screen is optional. For `notInApp` offer only a way back.
- `expand` asks for the expanded sheet. `close` returns to the game picker in a chat and to the tab's root in the app.
- `openApp` opens a path in the main app, such as sign-in from a chat. `openOutside` opens an https URL in the browser.
- The push calls (app) report, ask for, and end notifications. `enablePush` answers `blocked` when the player refuses. Answering `off` tells the page that registering failed, and the page says so. `seen` clears those delivered for a table.
- `orientation` (app) says whether the phone may turn sideways. An iPad turns freely and ignores it.
- `listen` (app) turns speech recognition on and off. See [Listening](#listening).
- `refreshed` (root) ends a pull to refresh. See [Root web view](#root-web-view).
- `appTransaction` (iOS, both surfaces) returns StoreKit's signed app transaction. See [Age assurance](#age-assurance).

A `ChatTable` holds nothing hidden: `id`, `game`, `title`, `rev`, `status` (`waiting`, `playing`, `over`), `seated`, `myTurn`, `invite`, `players: [{ id, name }]`, `match: { id, seq } | null`, and `caption`, `subcaption`, and `summary`, which read correctly for everyone and fit 80, 80, and 160 characters. Build the bubble's URL as `<origin>/table/<id>`, adding `?turn=<first 8 of match.id>.<seq>` when there is a match. For its image ask `GET /api/preview?path=<path>` without a cookie and fall back to the game's icon. Never capture the web view.

### Events to the page

Call `window.__zolveryBridge?.receive(json) ?? false` with `{"v":2,"event":"<name>","data":{...}}`. It returns whether the page took the event.

| Event       | Data                          | The page                                                                   |
| ----------- | ----------------------------- | -------------------------------------------------------------------------- |
| `style`     | `{ style }`                   | Adapts its layout.                                                         |
| `bubble`    | `{ table }`                   | Reads that table again.                                                    |
| `resume`    | `{}`                          | Reads the session and table again. Reload instead when the cookie changed. |
| `sent`      | `{ table }`                   | Marks a staged bubble sent.                                                |
| `withdrawn` | `{ table }`                   | Offers Send again.                                                         |
| `navigate`  | `{ path }`                    | Goes to a path on this site without reloading.                             |
| `back`      | `{}`                          | Closes a dialog or goes back one step.                                     |
| `push`      | `{ state }`                   | Updates notification controls.                                             |
| `heard`     | `{ text?, final?, stopped? }` | Shows or follows spoken words. See [Listening](#listening).                |
| `refresh`   | `{}`                          | At the root, reads everything again in place.                              |
| `search`    | `{}`                          | At the root, opens search.                                                 |

In a chat the page draws its own controls and sends other links through `openApp` or `close`. As a backstop, refuse main-frame navigation there outside `/chat/*`, `/table/*`, and `/t/*`. The page registers no service worker under the bridge.

### Root web view

An app may show the website's catalog as the root of its tab of games. Set `root: true` with `surface: "app"` on that one web view, load `/`, and keep it alive for the whole launch. Give it the same storage as other web views, so favorites and recently played games are shared. List `refreshed` beside the usual `app` calls. `openApp` is required. Web views without `root` behave as before.

- **Chrome.** Draw no navigation bar, title, back button, or search field. The page draws the logo, search, and its own Back button. Place the web view inside the safe area. Up to 700 points wide the catalog has one column. Above that it fills the width with two columns, and three from 1100.
- **Links.** `/`, `/browse`, and `/browse/<id>`, with any query, stay in this web view. Every other path on the site goes to `openApp`, and this page stays where it is. Answer `{}` at once and ignore a repeat while a page is opening. `/tables` selects the tab of tables, `/account…` opens under the account tab, and `/signin…` opens over this tab and returns here when sign-in ends at a catalog path. Everything else opens over this tab. As a backstop, refuse main-frame navigation outside the catalog's paths.
- **`navigate`** to `/` closes any dialog and returns to the top of home, which suits a tap on the selected tab. Any other catalog path opens one step above home. Paths outside the catalog return false; if the page hasn't loaded, load `/` and send it again. When another web view heads for a catalog path, close it and send that path here.
- **`back`** closes a dialog or goes back one step, restoring the scroll position and the carousel's place. `canGoBack` is false only on plain home, where `back` returns false and the app does nothing. The page handles its own "Go back" and sends neither `close` nor `unavailable`.
- **`resume`** after another page closes, on returning to the tab, and on returning to the foreground. The page rereads the session, favorites, recently played games, tables, and today's status, and the catalog once it is five minutes old. It keeps its place.
- **`refresh`** follows a pull on the scroll view, which needs vertical bounce. On true, end refreshing at `refreshed`, which comes within 10 seconds either way. After a failure the page keeps what it showed and says so. On false, reload the web view. Also end refreshing after 12 seconds or when the document goes away.
- **`search`** opens search and focuses the field, for a keyboard shortcut. It returns false until the catalog has loaded.

### Listening

Voice control asks the app to recognize speech. The page decides what the words mean and draws every control. List `listen` in `hello`'s `capabilities` on the `app` surface only. Without it the page offers typed commands. Inside an app the page never opens the microphone itself.

```json
{"v":2,"call":"listen","args":{"on":true,"hints":["Pawn to e4","Knight to f3"]}}
{"ok":true,"result":{"state":"on"}}
{"v":2,"event":"heard","data":{"text":"pawn to"}}
{"v":2,"event":"heard","data":{"text":"pawn to e4","final":true}}
{"v":2,"event":"heard","data":{"stopped":"off"}}
```

- `hints` is optional: up to 40 phrases of up to 80 characters that are likely to be said. Ignore hints you can't use.
- Ask for permission on the first call and answer once capture runs. `blocked` means permission was denied, `none` that recognition is unavailable, and `off` that listening couldn't start. An error reply counts as `off`. The player can try again after any of them.
- Handle calls in order. The page may send `on: false` before the answer to `on: true`, which cancels that start. Repeating either call is safe. `on: false` always answers `off`, drops any unfinished phrase, and ends events for that session.
- Recognize US English continuously. `text` is the whole current phrase. Send partials early, since they hold a countdown, and one `final: true` after about a second of quiet. The page never ends a phrase itself. Restart recognition quietly through silence.
- `stopped` alone says listening ended unasked: the app went to the background, another page covered this one, audio was interrupted, or recognition kept failing. Don't resume unasked. Stop silently when the page closes, reloads, or crashes, and when `heard` returns false during a live session.
- Keep one session for the whole app. Leave game sounds audible while listening.
- Never store, upload, or log audio, and keep transcripts out of logs.

## Links

With `APPLE_TEAM_ID` set, `/.well-known/apple-app-site-association` claims `/table/*`, `/t/*`, `/play/*`, and `/tables` for `app.aprovan.zolvery`.

## Support and game index

`/support` shows the contact from `PRIVACY_CONTACT`, explains reporting, blocking, notifications, and deletion, and links to `/games`. `/games` lists every game in `GET /api/app/catalog`, each linking to its `path`, which the apps claim. Both pages are public and show the same in a browser and in an app. The home page's footer and the account page link to `/support`.

`/support`, `/games`, `/terms`, and `/privacy` are written for every platform. Keep them free of the names of particular phone platforms and stores.

## Age assurance

The iPhone app checks the age range on the device and keeps it in memory. No age, age range, declaration type, or sign that the check applied ever leaves the device. Every install links the same way. [Age assurance](../apps/server/src/consent/README.md) describes the server.

The Android app runs the same check before it opens the site and links nothing to the server. See [its README](../apps/android/README.md#age-check).

### The `appTransaction` call

Support it on both surfaces and list it in `hello`'s `capabilities`.

```json
{"v":2,"call":"appTransaction","args":{}}
{"ok":true,"result":{"jws":"eyJhbGciOiJFUzI1NiIsIng1YyI6..."}}
```

- `jws` is `(try await AppTransaction.shared).jwsRepresentation`, unchanged, whether or not StoreKit verified it. The server verifies it. Never call `AppTransaction.refresh()`, which can prompt for sign-in.
- Answer `{ "jws": null }` when there is none, and answer within about 10 seconds. A reply is usually 5 to 8 KB.
- Keep the value in memory. Don't log it or write it to disk.
- The page calls in the background once a session exists, when a daily match opens for an anonymous visitor, and on `resume` after a failure. Builds that don't list the call are left alone.
- If the Messages extension can't read the transaction, it may answer with one the main app handed over, or leave the call out.

### Linking

`POST /api/app/transaction` with `{ "jws": "..." }` and nothing else links the install to the player behind the cookie. The page calls it. Native code should call it too, once per launch when it holds a session, because a launch may open no web view.

| Status                    | Meaning                                       | Client does                     |
| ------------------------- | --------------------------------------------- | ------------------------------- |
| 200 `{ "linked": true }`  | Linked                                        | Done for this player and launch |
| 200 `{ "linked": false }` | Valid, without an `appTransactionId`          | Done                            |
| 400, 404, 413, 415        | Refused, unsupported, over 32 KB, or not JSON | Don't retry this launch         |
| 401                       | No session                                    | Try again when one appears      |
| 429, 5xx, network         | Temporary                                     | Retry later, quietly            |

### Withdrawn consent

Apple posts App Store Server Notifications V2 to `/api/app-store/notifications` for production and sandbox. The app never calls it. After a parent withdraws consent, the linked players' cookies stop working and requests behave as signed out. Signing in to such an account ends at `/signin?error=suspended&until=<ms>`, so leave the web view on `/signin`. The server deletes the account 30 days after suspending it unless a moderator restores access. Moderators' accounts are exempt.

### Testing locally

Under `ZOLVERY_DEV=1` both endpoints accept unsigned data in any environment. A debug build in the simulator can answer with `<base64url header>.<base64url payload>.dev` and the payload `{ "bundleId": "app.aprovan.zolvery", "appTransactionId": "sim-1", "receiptType": "LocalTesting" }`. To withdraw consent:

```sh
b64() { printf %s "$1" | base64 | tr '+/' '-_' | tr -d '=\n'; }
jws() { printf '%s.%s.dev' "$(b64 '{"alg":"ES256"}')" "$(b64 "$1")"; }
T=$(jws '{"bundleId":"app.aprovan.zolvery","appTransactionId":"sim-1","receiptType":"LocalTesting"}')
N=$(jws "{\"notificationType\":\"RESCIND_CONSENT\",\"notificationUUID\":\"$(uuidgen)\",\"version\":\"2.0\",\"appData\":{\"bundleId\":\"app.aprovan.zolvery\",\"environment\":\"LocalTesting\",\"signedAppTransactionInfo\":\"$T\"}}")
curl -X POST http://127.0.0.1:3799/api/app-store/notifications \
  -H 'content-type: application/json' -d "{\"signedPayload\":\"$N\"}"
```

### Later

Consent for significant changes isn't built. The plan adds `changes: [{ id, effective, description }]` to the catalog, handled natively with PermissionKit. See [the design](../apps/server/src/consent/README.md#later-significant-changes).

## Local server

```sh
pnpm build --skip-checks
PORT=3799 HOST=127.0.0.1 ORIGIN=http://127.0.0.1:3799 DATA_DIR=$(mktemp -d) \
  ZOLVERY_DEV=1 APPLE_TEAM_ID=ABCDE12345 PRIVACY_CONTACT=support@example.test \
  node --max-old-space-size=96 dist/server.mjs
```

Without APNs keys this server accepts `apns` subscriptions and logs notifications. Add `SIGN_IN_PROVIDERS=apple,google` to try the sign-in handoff.

# Phone app contract

What native phone apps use from the server and the web app. The TypeScript types are in `packages/kit/src/platform/app.ts`. Installed apps lag behind the site, so changes here add fields and never rename or remove them. Native code ignores fields it doesn't know.

## Admitting a game

A first-party game appears in the phone apps only when its `listing.json` has an `app` field. Maker games never do.

```json
{ "app": true }
{ "app": { "chat": { "players": 2, "sizes": [2, 3, 4], "settings": { "size": "4" }, "order": 3 } } }
```

- `"app": true` admits the game. Leave it out for games with simulated gambling and for games where players send each other free text or freehand drawings.
- `chat` also offers the game inside a chat. It is `true` or a preset. `players` defaults to the fewest the game takes, `sizes` lists every number offered, `settings` fixes the game's settings, and a lower `order` comes first. The build refuses a preset the game can't play.
- A chat game suits turns taken hours apart: a whole turn finishes in one sitting, a match takes about 20 exchanges or fewer per player, and the board fits a phone held upright.

## Platforms

`ios` and `android` share one catalog. The iOS app hosts the site in its own web view. The Android app is a Trusted Web Activity: Chrome opens the site with `?shell=android`, so it uses the catalog and the site's own pages and no native bridge. Its links are proven through [asset links](../apps/android/README.md#asset-links).

Sign-in is by email through Cognito. Keep it that way, or revisit App Review guideline 4.8 and Google's refusal of embedded web views first.

## Requests

Native calls send the session cookie (`__Host-zolvery_session` on https, `zolvery_session` on http) in a `Cookie` header. POSTs send `Content-Type: application/json` and a JSON body, `{}` when empty, and no `Origin`. Errors are `{ "error": "text", "code"?: "terms" | "plan" | "limit" }`.

## Catalog

`GET /api/app/catalog` needs no session and returns an `AppCatalog`.

- `for=app` (default) lists every admitted game, featured ones first. `for=chat` lists chat games in their `order`.
- `players=N` keeps games for N people. With `for=chat`, each `chat.players` and `chat.start` then use N.

Each game has `slug`, `name`, `description`, `category`, `length`, `icon` (240×240 PNG), `cover` (1200×630 PNG), `path`, `quick` (starts at once, against the computer where there are opponents), `invite` (opens inviting), `seats` (how many people play), `daily`, `realtime`, `featured`, and for chat games `chat: { players, sizes, firstMove, start }`. Paths are on this site. `firstMove` hints that the host usually moves before sending the invitation; the table decides.

`terms` is the current version of the terms, `pages` names the site's pages for native menus, and `categories` lists those in use. Cache the last good answer on the device.

`GET /api/games?app=ios` (or `android`) returns the usual list limited to admitted games, and `GET /api/games/:slug?app=ios` answers 404 for any other. `GET /api/today` and `GET /api/players/:id/matches` take the same parameter. This is curation; the ordinary API stays public.

## Tables

`POST /api/tables` with `{ "game": "<slug>", "preset": "chat", "players": 2 }` opens a casual, unhurried, server-run invitation from the game's preset. `players` is optional. `POST /api/tables/guest` takes the same fields beside `name` and `terms`. The answer is a `Table`, shown at `/table/<id>`. 400 means the game or size isn't offered in chat.

`GET /api/tables`, `GET /api/table-invites`, and `GET /api/tables/:id/brief` are unchanged; see `packages/kit/src/platform/tables.ts`.

## Notifications

`GET /api/notifications` returns `{ key, on, transports }`. It needs a guest or an account. `POST /api/notifications` turns them on for this session's device and `POST /api/notifications/off` turns them off. Signing out and deletion remove the device.

On iOS, subscribe with `{ "transport": "apns", "endpoint": "<hex device token>", "environment": "production" }`, or `"sandbox"` for builds run from Xcode. The payload is an `ApnsMessage` from `packages/kit/src/platform/notifications.ts`. Open `zolvery.path` on a tap. `aps["mutable-content"]` is set when `zolvery.image` is present.

## Links

With `APPLE_TEAM_ID` set, `/.well-known/apple-app-site-association` claims `/table/*`, `/t/*`, `/play/*`, and `/tables` for `app.aprovan.zolvery`.

## Support and game index

`/support` shows the contact from `PRIVACY_CONTACT`, explains reporting, blocking, notifications, and deletion, and links to `/games`. `/games` lists every game in `GET /api/app/catalog`, each linking to its `path`, which the apps claim. Both pages are public and show the same in a browser and in an app. The home page's footer and the account page link to `/support`.

`/support`, `/games`, `/terms`, and `/privacy` are written for every platform. Keep them free of the names of particular phone platforms and stores.

## Local server

```sh
pnpm build --skip-checks
PORT=3799 HOST=127.0.0.1 ORIGIN=http://127.0.0.1:3799 DATA_DIR=$(mktemp -d) \
  ZOLVERY_DEV=1 APPLE_TEAM_ID=ABCDE12345 PRIVACY_CONTACT=support@example.test \
  node --max-old-space-size=96 dist/server.mjs
```

Without APNs keys this server accepts `apns` subscriptions and logs notifications.

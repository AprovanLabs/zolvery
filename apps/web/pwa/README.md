# Installable app and offline play

`pnpm build` adds `manifest.webmanifest`, icons, and a generated `/sw.js` to `dist/web`. `pnpm dev` registers no service worker, so test this with `pnpm build && pnpm start`.

`pnpm icons` draws the icons in `public/` from [the logo](../src/app/logo.svg). Their names carry a digest of the drawing, so a changed logo gets [new addresses](../../../docs/decisions/2026-12-31-one-logo-drawing.md).

## What is stored

- **The app:** `index.html`, the entry bundle, the rules worker, and QuickJS. Code behind a dynamic import, such as the editor, is stored only after someone loads it. A page whose code is missing says it needs a connection.
- **Games:** the last 6 played and up to 20 the player saves with **Save offline** beside the player count on a game's setup screen, managed at `/offline`. Withdrawn games, including those a moderator unlisted, are dropped and new versions and icons fetched on the next online visit. An open tab also drops them when the server's answer for the catalog or for that game suggests one is gone, when the player opens the list of offline games, and every half hour or so. A game's undated [data files](../../../docs/game-data.md) are stored with it as one file, and the worker answers requests for single chunks from that.

## Where frames are kept

Browsers skip service workers when a sandboxed iframe loads. With `FRAME_ORIGIN` set, each saved game's frame is therefore kept in Patchwork's cache on that origin, at `/f/cache`. The worker keeps the list and the rules, and asks the page that made the request to store the frame. After each change the page removes frames the list no longer names. A frame the browser evicted is fetched again on the next online visit.

Online, games load their frames directly. Offline practice shows the stored copy inside the cache page, in a nested sandboxed iframe. In Safari that copy takes keyboard input only after a click or tap.

Without `FRAME_ORIGIN`, the worker stores frames itself, and offline play lasts only while the browser's HTTP cache holds them. Setting or clearing `FRAME_ORIGIN` needs no new build: saved games move on the next online visit.

To try the cache locally, run `ORIGIN=http://localhost:3700 FRAME_ORIGIN=http://127.0.0.1:3700 pnpm start` and open `http://localhost:3700`.

## Offline play

Offline play is always local practice, with a new seed and no ranking. A link to a daily or ranked match opens practice too.

- The server counts as out of reach when a request fails or times out, or when a proxy answers 502, 504, or a 503 that isn't JSON. The server's own JSON 503 means it is busy.
- If an online match can't open because the server is out of reach, a saved game falls back to practice.
- If the connection drops during an online match, the match stays on screen and the player may switch to practice.
- Reconnecting never interrupts practice. The player chooses **Go online**.

Only games that pass `localBlock()` in `src/play/model.ts`, which includes `playsLocally()`, are stored. Stored games are checked again whenever they are read. The worker remembers the slugs of up to 200 public games that fail the check, so opening one offline says it needs a connection.

While [paid plans](../../server/src/billing/README.md#plan-settings) keep `game.offline` for a plan the player lacks, `access.ts` remembers that on the device. No more games are saved, and stored ones are hidden but kept, since the browser shares them with the Android app. It also remembers `game.saved`, how many games the player may keep.

## Privacy

The worker never stores a response it passed through for a signed-in player. It fetches its own copies with `credentials: 'omit'`, keeps only the public fields of `GameDetail`, and refuses hidden games and files that aren't `public` and `immutable`. `/api/session` is never stored. A page opened offline runs as a guest. A page already open keeps its session in memory, so unsaved work survives a dropped connection.

Only `/api/session`, `/api/games`, and `/api/games/:slug` have offline answers. With `?app=` those answers hold only games the phone apps offer, though the library keeps the rest for the browser. Every other `/api` request, `/embed/`, and `/f/:hash?embed=1` bypass the worker. The worker stays off inside a native app that uses the bridge.

## Updates

Pages load from the network, so a fresh visit gets the current build. A new worker waits. If the open page already runs that build, the worker takes over quietly. Otherwise the page offers **Update**, and applies it on its own when the player goes back home. The previous build's files stay for tabs still using them.

## Notifications

The worker shows pushed [notifications](../../server/src/notifications/README.md) in browsers that don't show declarative web push themselves, sets the badge on the app's icon, and opens the table on a tap. A new window it opens carries `shell=alert`, which lets the [Android app](../../../docs/app-contract.md#inside-the-apps) keep its limits there, unless the page is offered only on the website. `alerts.ts` turns them on and off. Turning them on first replaces a worker too old to show them. It remembers which players turned them on in this browser and registers again when one of them signs back in. Changes and checks run one at a time across tabs. A refusal that comes back too fast for anyone to have answered shows an error. Failures on the device aren't reported to the server. `apps/web/src/notifications` decides when to offer them.

Inside an Android app that marks its pages with `push`, and while the server offers FCM, `alerts.ts` [links the app](../../../docs/app-contract.md#linking-the-android-app) in place of subscribing the browser. Players who had web push move over without asking, and the browser's subscription is dropped once the app is linked. Other tabs of that browser leave the app's registration alone. When the app fails to link, the device uses web push for a day.

## For other features

- `useSession().offline` is true while the server is out of reach. `apiOrStored()` says whether one answer came from this device.
- **Save offline** fills the `setup.actions` slot. A game with no setup screen lists that slot in the More menu of its top bar.
- While a game or the home page is offline, the shell offers only local play and turns off feature slots.
- Any `HostSource` gets the same fallback when `open()` rejects with an `ApiFailure` that `unreachable()` accepts.
- To keep a game off devices, extend `localBlock()`, withhold its `rules` from guests, or serve its files without `public, immutable`.
- Playwright blocks service workers by default so `page.route` keeps working.

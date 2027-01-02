# Widget keys

Keys that let one device's home screen widgets reach its player's matches without holding the session. [Level 2 of the widget contract](../../../../docs/widget-contract.md#widget-key) describes what clients do. The [flag](../flags/README.md) `zolvery-widget-matches` turns them on, and `POST /api/widget-key` answers 404 for anyone it is off for.

## Issuing

`POST /api/widget-key` takes the session cookie of an account or a guest, under `account.widget`. While the flag is on for anyone, `GET /api/app/catalog` carries `widget: { "keys": true }`.

Each session has one key of 32 random bytes. `widget_keys` stores its SHA-256 hash. Sending the key still held returns it again. Anything else issues a new key and ends the old one. A key lasts at most 30 days and never outlasts an account's session.

## Pairing

The Android app can't read the session, so its player approves a key in the browser. [The contract](../../../../docs/widget-contract.md#pairing-through-the-browser) has the steps. An approval waits in memory for `BUDGET.widgetKeys.pairingMs` and works once, also after a wrong verifier. The key is made when the app collects it, after the session, the flag, and `can()` are checked again. A restart forgets approvals, and the player approves again.

## Checking

`WIDGET_KEYS.bearer(req)` in `service.ts` reads `Authorization: Bearer <key>` and answers with the player and an opaque `id` for that key. It throws 401 when the key is unknown or expired, its session has ended, the flag is off for the player, or `can()` refuses them. Only the widget routes call it. `app.identify` ignores the header, so a key signs in nowhere else.

`session(actor, req)` answers the same for the website's own widget page, from the browser's session. Other features ask this service and never read the flag.

Every check asks `SESSIONS.holder`, which applies the same checks as the session cookie and entitles the actor the same way. Up to `BUDGET.widgetKeys.cached` keys are remembered in memory.

## Pushes

`keep` stores beside a key where its widgets hear of changes, for [widget pushes](../widgetpush/README.md). It ends with the key. `reaches` answers from memory whether a player keeps any, so moves cost no query for everyone else.

## Ending

- Signing out, deleting the account, hiding the player, and suspension after withdrawn consent delete keys at once.
- A session that expires or is pushed out ends its key at once too. An hourly sweep deletes the row.
- When a guest signs in, the key moves to the account's new session.
- Turning the flag off refuses keys and keeps their rows until they expire.

## Limits

`BUDGET.widgetKeys` bounds keys in all and per player, asks a minute per player, and new keys and pairing claims an hour per client address. A player's oldest keys go first. Guests get no more once most of the room is taken.

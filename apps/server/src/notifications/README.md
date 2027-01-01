# Notifications

Players who turn notifications on hear about invitations and their tables while away. See [decision 0054](../../../../docs/decisions/0054-turn-notifications.md) and [Offering notifications where they help](../../../../docs/decisions/2027-01-01-offering-notifications.md).

- At unhurried tables: someone joined, a match started, it's your turn, the match ended, someone wants a rematch. At any table: an invitation.
- News waits three seconds, so that several events become one notification. It is then checked against the table as the recipient may see it, and dropped when it no longer holds or the recipient has the table in sight.
- Words come only from a `TableBrief`. The picture is the one [link previews](../previews/README.md) draw. A newer notification about a table replaces the older one, and the badge counts the turns waiting.
- One device per session. Signing out, expiry, hiding, and deletion remove it. A guest's device follows them into an account. Browsers and the iPhone app remember that the player chose notifications and register again after the next sign-in.
- Devices live in `push_devices`. A unique index on `transport` and `endpoint_hash`, a SHA-256 of the endpoint, keeps each endpoint to one session, however long it is. Setup fills in hashes for devices stored before that column existed. `id` orders devices added in the same millisecond.
- Adding a device checks the session and the limit on devices under a `guard` in the same transaction. The outcome of a delivery applies only to the device it was sent to, so one added meanwhile is spared. The hourly sweep reads devices in pages.
- `BUDGET.notifications` holds the limits. Waiting news lives in memory, so a restart drops a few seconds of it.

## API

Types are in `packages/kit/src/platform/notifications.ts`.

- `GET /api/notifications`, `POST /api/notifications`, and `POST /api/notifications/off`.
- `POST /api/notifications/failed` with a `reason` from `NOTIFICATION_FAILURES` reports an attempt that failed on the device.
- `POST /api/notifications/hold` before moving inside a chat app delays news of the caller's actions at that table for 15 seconds. `POST /api/notifications/sent` drops it once the chat app has passed it along, for everyone or only for `players`.

## Counts in the log

A minute after the first outcome, and when the server stops, `outcomes.ts` writes one line such as `Notifications: failed.unasked.account.chrome.android_app=1 no_device.invited=3 registered.web=2`. Names come from fixed lists, so the line holds no player, table, or endpoint.

- `registered.<transport>`, `renewed.<transport>`, `turned_off`: devices added, registered again in the same session, and removed by their client.
- `rejected.<reason>`: registrations refused. `Refusal` lists the reasons.
- `failed.<reason>`: failures reported by devices. `failed.unasked.<page>.<browser>.<window>` is a browser that refused permission without asking the player, with the kind of page, the browser, and whether it hosted the Android app.
- `no_device.<kind>`: news for a player with no device. News about a table the player has in sight, or that a chat app holds, isn't counted.
- `sent.<transport>`, `gone.<transport>`, `undelivered.<transport>`: deliveries accepted, devices the push service no longer knows, and deliveries given up on.

## Web push

`webpush.ts` implements RFC 8030, 8291, and 8292 with `node:crypto`. It posts only to known push services. The signing key is created once on first use, even when several requests ask together, and kept in the database; losing it turns notifications off for every browser. Messages use the declarative format, with `app_badge` both at the top level and inside `notification` for older Safari. `navigate` carries `shell=alert`, so a window opened from a notification on a device with the Android app [keeps that app's limits](../../../../docs/app-contract.md#inside-the-apps).

## APNs

`apns.ts` delivers to the iPhone app as the `apns` transport. Clients subscribe with a hex device token as `endpoint` and an `environment`, `production` or `sandbox`, which is kept in `keys`. It needs `APPLE_TEAM_ID`, `APNS_KEY_ID`, and `APNS_PRIVATE_KEY`; without them a development server logs each notification instead. One HTTP/2 connection per environment is reused, and the provider token is renewed every 40 minutes. `ApnsMessage` is the payload. Dead tokens are dropped.

## Other transports

List `notifications` in `after` and call `NOTIFICATIONS.carry(name, transport)`. Clients then subscribe with that `transport`. On the web side, a native host replaces `alerts` through `setHost` in `apps/web/src/app/host.ts`.

`NOTIFICATIONS.transport(name)` lends a transport to another feature. One with `wake` can tell a device's widgets to refresh, as [widget pushes](../widgetpush/README.md) do over the same APNs connection.

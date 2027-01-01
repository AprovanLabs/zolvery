# A native iPhone app goes ahead

- **Status**: accepted. Supersedes [0059](0059-ios-prototype.md).
- **Date**: 2026-12-31

## Context

[0059](0059-ios-prototype.md) kept the web app as the default on iOS until a native prototype with an iMessage extension had been compared with it. The prototype showed that the site's games play inside Messages and that the app and the extension can share a session. The owner chose to ship the full app.

## Decision

Zolvery ships a native iPhone app, `app.aprovan.zolvery`, with an iMessage extension. It launches in the United States, on iPhone only. The design of the prototype holds: a thin native shell loads the live site, matches stay on the server, and a bubble carries only a table link.

The site now supports phone apps directly, through [one contract](../app-contract.md) that doesn't depend on iOS.

- **Catalog.** A first-party game is admitted by an `app` field in its `listing.json`. Maker games and the editor stay out. So do Blackjack, for simulated gambling, and games where players send each other free text or freehand drawings. Real-time games are in, since one person can play them on the device.
- **Chat presets.** The same field can give the settings and number of players for play inside a chat. `POST /api/tables` with `preset: 'chat'` opens a casual, unhurried, server-run invitation from it, which uses [first moves before joining](0066-chat-invitations.md).
- **Sign-in.** Accounts stay email-only through [Cognito](0007-accounts.md), inside the app's web view. App Review guideline 4.8 asks for a private alternative only when an app offers a third-party login.
- **Links and push.** The server publishes `apple-app-site-association` for `APPLE_TEAM_ID`, and APNs is a second transport for [turn notifications](0054-turn-notifications.md).

## Alternatives

- Admitting every first-party game except a list: a new game would reach the app before anyone had weighed it against the app's age rating.
- Keeping presets in the native app: every change would wait for a store release.
- Bundling the site or writing native games: rejected in 0059 for the same reasons.

## Consequences

- New first-party games need `"app": true` to appear in the apps.
- The filter curates what the apps show. The ordinary API and the website are unchanged.
- Links and push stay off until `APPLE_TEAM_ID`, `APNS_KEY_ID`, and `APNS_PRIVATE_KEY` are set. No database migration is needed.
- Adding Google or another social login later would need Sign in with Apple or an equivalent, and sign-in in the system's browser sheet, since Google refuses embedded web views.
- Replaying an opponent's last move on reopening a table waits until after launch.

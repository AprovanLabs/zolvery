# Moderators keep their tools in the Android app

- **Status**: accepted. Amends [The site adapts itself to phone apps](2026-12-31-app-bridge.md).
- **Date**: 2027-01-01

## Context

The phone apps left out every moderation tool. A moderator who opened the Android app lost the **Moderation** link and **Unlist**, and with one destination left the navigation bar disappeared. The mark remembered for windows opened from notifications also applied to any installed web app in the same Chrome profile, which then behaved like the Android app. On the web, **Unlist** sat at the bottom of a game's Scores or Details dialog.

## Decision

- Signed-in moderators get moderation and unlisting inside the Android app. Routes, slots, and navigation items for them are marked `webOnly: 'staff'`, and every feature's `moderation` parts come along. `admits()` in `apps/web/src/app/shell.ts` checks `can(actor, 'moderate')`.
- A moderator in the Android app may open any single game, so links from moderation and the page of a game just unlisted work. Moderation pages read the whole catalog. The moderator's home page keeps the app's catalog.
- The editor, remixing, AI help, and other maker tools stay out of the app for everyone. Players, guests, and visitors see the app as before. The iOS app is unchanged.
- The remembered mark counts only in an installed window that a notification opened. Web push addresses carry `shell=alert` for this. The server adds it so that service workers already installed carry it too.
- **Unlist** has its own slot, `game.staff`. It shows beside the player count on a game's setup screen and with the other game actions during a match. The notice above an unlisted game offers **Relist**.

## Alternatives

- Telling moderators to use a browser: they look for their tools where they play.
- Opening moderation in the iOS app too: its native navigation has no place for it, and App Store review is stricter about maker content.
- Keeping moderators to the app's catalog: a game would vanish from under them once unlisted, and reports about other games would lead nowhere.
- Dropping the remembered mark: a notification could open the Android app without its limits.

## Consequences

- New moderation tools need `webOnly: 'staff'`. Tools for makers keep `webOnly: true`.
- A notification from an installed web app on a device that has run the Android app still opens with the app's limits.
- As before, these limits curate what the app shows. The server enforces who may moderate.

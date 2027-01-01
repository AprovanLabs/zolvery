# The server arranges a chat's list of games

- **Status**: accepted. Extends [0057](0057-favorite-games.md), [0034](0034-usage-ranking-and-ratings.md), and [the native iPhone app](2026-12-31-native-ios-app.md).
- **Date**: 2027-01-01

## Context

The game picker in Messages showed every chat game in a fixed hand-set order. Players who come back to the same few games had to look for them each time.

## Decision

`GET /api/app/catalog?for=chat` reads the session and returns titled `sections`: all of the player's favorites, up to 8 recently played games, then the rest by popularity. Each game appears once. Native code draws the sections as given and marks games with `favorite: true`. `people=N` moves the choice of which games fit a conversation to the server too.

Favorites are the account's favorites from the site. The board's menu in a chat now offers the same control to signed-in players.

Recently played games come from the matches the server already stores, casual and unfinished ones included, so guests get them as well.

Popularity uses the measure behind the site's catalog, with each chat preset's `order` as the starting point. That starting point fades as more people play.

## Alternatives

- Ordering on the device: every change would wait for an app release, and the site's favorites would need a second copy.
- Sending the browser's list of recent games: the privacy page promises that list stays on the device.
- Keeping the hand-set `order` fixed: every chat game has one, so popularity would never count.
- Showing the favorite control to guests in a chat: their favorites stay inside the web view, where the server can't read them.

## Consequences

- Installed apps that send no session get the popularity order.
- Games played only on a device, without a stored match, don't count as recently played here.
- The app keeps a cached chat catalog only for the session it came with.

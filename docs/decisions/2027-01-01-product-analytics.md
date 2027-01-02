# Product analytics from two sources

- **Status**: accepted. Extends [website analytics](2027-01-01-website-analytics.md), [telemetry](2027-01-01-otlp-telemetry.md), [0034](0034-usage-ranking-and-ratings.md), and [game popularity](2027-01-01-game-popularity.md).
- **Date**: 2027-01-01

## Context

Website analytics said which games were started and finished, and telemetry counts server work without naming games. Neither showed which kinds of games people return to, how they like to play, or how groups of players differ.

## Decision

Product events in PostHog answer these questions. See [the README](../../apps/server/src/insights/README.md).

- One vocabulary in `zolvery/platform` and `zolvery/browse` describes players, matches, and games for browsers and the server. Every event about a game carries its traits, so any question can be split by them.
- Browsers that take part in website analytics send events about visits, matches, actions, sharing, and browsing. Each event and property is declared in one list.
- The server can send daily totals of players, returns, ratings, favorites, and matches across everyone, worked out from records it already keeps. It is off unless `ZOLVERY_INSIGHTS` is set, stores nothing new, and leaves out games and groups with fewer than five players.
- Features offer further totals through `offerTotals()` in `core/totals.ts`. Records kept for one stated purpose, such as notifications and searches for players, stay out, and devices report nothing new.
- Favorites appear only as totals and rates per game and per group of games, read from the popularity report. `/privacy` allows totals of favorites for improving Zolvery, and both store labels cover them. No website event says that one visitor favorited a game.
- Splitting those totals by platform or plan, and counting games started from chat, each wait behind a switch of their own.
- Analytics inside the phone apps and iMessage is left for later, including events without an identifier.

## Alternatives

- One server event per player under a hashed id: it ties use to an account in PostHog, which the store labels don't cover.
- Person profiles or group analytics in PostHog: profiles break the promise of anonymous visitors, and groups are paid.
- A dormant analytics client in the apps: app review disfavors features switched on remotely, and iOS would need a native client.

## Consequences

- Website figures describe only visitors who agreed. Server figures about returns describe only accounts.
- Ratings, favorite totals, and popularity come from `USAGE.popularity()`. `planOf()` is the one place analytics reads plans.
- Hourly counts are held in memory and are lost if the server crashes.

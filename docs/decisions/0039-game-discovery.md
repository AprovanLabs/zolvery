# 0039. Game discovery

- **Status**: accepted
- **Date**: 2026-12-30

## Context

The home page listed every game and filtered only by solo, multiplayer, or daily play. Any daily game could lead the page, and near-copies made by remixing stood beside their originals.

## Decision

A game may have one category, up to three tags from a fixed list, a typical length, and other names for search. These live beside the game, in `listing.json` for first-party games and in a table for maker games, so editing them creates no version and closes no matches. What the rules already say is derived. A maker proposes details, and the reviewer who approves the game confirms the ones shown beside it. Changes to a listed game outside a review wait for a moderator. Games without details still appear.

Past ten games, the home page shows one row of categories, one Filter control, and short shelves that mix maker and first-party games. Each game appears once. Filters live in the address. The featured game comes from a set moderators approve. Remixes fold under their original unless a moderator lists one apart.

Filtering and suggestions run in the browser. Similar games share category, tags, player count, and length. Personal picks come from games recently played on the device, so they work for guests and send nothing new. The server adds pairs of games played by the same people only when at least ten accounts share the pair. Only public games are offered; private games appear only where they were shared.

## Alternatives

- Fields in `defineGame`: every edit would publish a new version.
- Free-form tags: they drift and need moderation.
- Server search now: the whole catalog is small enough to send. Paged search with SQLite full-text search can follow at a few hundred games.
- Personal picks on the server: needs an account and keeps more personal data.

## Consequences

- A game without a category is missing from category shelves and filters, and is found through Popular, New, More games, and search.
- Length is an estimate until measured play time replaces it.

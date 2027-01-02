# Maker stats

Makers see plays, completion, and errors for their published games, in total and for the last 14 days.

- Matches the server ran come from `MATCHES.stats` and `MATCHES.daily`. Failures in their rules arrive through `MATCHES.onError`.
- `MATCHES.stats` leaves out daily matches started without an account.
- Practice on a player's device, and daily matches started without an account, are counted by the browser from the first move or the start of a real-time run. Browsers also report a broken view, and broken rules in practice, at most once per match.
- `POST /api/games/:slug/activity` takes those counts from anyone. Limits apply per client address, per game, and overall. Addresses are held only in memory. Counts from browsers can be inflated, so treat them as estimates.
- `STATS.onActivity` in `service.ts` passes starts, resumes, and finishes on to other features, for first-party games too. The [usage feature](../usage/README.md) listens there. `STATS.counts` and `STATS.daily` give plays and finishes of any game; for first-party games these cover server-run matches only.
- Each game keeps its 20 most recent distinct errors. Deleting the game removes its stats.
- Counts are added with single upserts, and `GET /api/stats` reads the stored totals of all of a maker's games in one statement.

## API

Types are in `packages/kit/src/platform/stats.ts`. `GET /api/stats` returns totals by draft id and `GET /api/stats/:id` the detail.

`apps/web/src/stats` fills `maker.game`, `maker.actions`, and `editor.panel`. It counts through `Feature.watch`, which any feature can use to hear about matches.

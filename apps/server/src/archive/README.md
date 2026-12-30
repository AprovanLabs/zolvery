# Archive of daily games

Players can go back and play earlier days of a daily game. Replays never count: they stay off leaderboards, spend no attempts, and appear in neither public history, streaks, nor maker stats.

- **Which games:** `hasArchive(manifest)` in `packages/kit/src/platform/archive.ts`. The game has a daily match that one person can play, and that match is more than an entry for a vote.
- **Which days:** a day opens once its ranked matches can no longer finish, 15 minutes after it ends (`MATCHES.settled()`). Games that make their own content reach back to 30 days before the server first saw them. Games that depend on stored content offer every day that has some.
- **Access:** `ARCHIVE_POLICY` is the one rule. `freeDays` limits everyone to the latest days and `full` exempts a player. It is fully open today. A later feature, such as subscriptions, calls `ARCHIVE.setPolicy({ freeDays: 7, full })`. The server enforces it and marks other days `locked`.
- **Content:** replays and today's match both read `MATCHES.days` (`matches/days.ts`). [Generated dailies](../generate/README.md) are one source. To add another, call `MATCHES.days.supply({ get, days })` during setup with `after: ['matches']`. Uploaded content wins, then sources in order, then the game's own `daily.content`. `days` must be cheap, because listings and `today` call it. A source that generates on demand can return `everyDay(from, to, limit)`.
- **Replays:** `MATCHES.create({ archive: day })` runs the match on the server with that day's seed and content and default settings. The rules see `daily: true`. The record is casual and unranked. Each player keeps one replay per day and at most `BUDGET.archive.keptPerPlayer` in all. Starting one needs `game.rank`. `MATCHES.discardArchived(game, day)` removes a day's replays when its content is withdrawn.

## API

Types are in `packages/kit/src/platform/archive.ts`.

- `GET /api/games/:slug/archive?before=YYYY-MM-DD&limit=n` lists days, newest first, with the viewer's results and any unfinished replay.
- `POST /api/games/:slug/archive/:day` with `{ fresh? }` reopens that day's latest replay, finished or not, or starts one, and answers a `LiveMatch` with `archived: true`. Moves go to `/api/matches/:id/moves`.

## Web

`apps/web/src/archive` lists recent days on a game's setup screen and every day at `/archive/:slug`. `/play/:slug?mode=archive&day=YYYY-MM-DD` opens a replay, with that day's leaderboard beside it.

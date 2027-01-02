# Archive of daily games

Players can go back and play earlier days of a daily game. Replays never count: they stay off leaderboards, spend no attempts, and appear in neither public history, streaks, nor maker stats.

- **Which games:** `hasArchive(manifest)` in `packages/kit/src/platform/series.ts`. The game has a daily match that one person can play, and that match is more than an entry for a vote.
- **Which days:** a day opens once its ranked matches can no longer finish, 15 minutes after it ends (`MATCHES.settled()`). Games that make their own content reach back to 30 days before the server first saw them, or further once their author adds days. Games that depend on stored content offer every day that has some.
- **Access:** every day is open while [billing](../billing/README.md) is off for the player. With it on, the latest `archiveDays` (7 unless [plan settings](../billing/README.md#plan-settings) say otherwise) settled days are open to everyone and older ones need `archive.full`, which a game's own maker always has. The server enforces it, marks other days `locked`, and, when the game has older days, sends a short `note` saying which days are open. Pages carry `unlock`, the entitlement that opens the rest, and refusals have `code: 'plan'`. Starting a replay counts against the `serverMatches` allowance.
- **Content:** replays and today's match both read `MATCHES.series` (`matches/series.ts`). [Generated dailies](../generate/README.md) are one source. To add another, call `MATCHES.series.supply({ get, list })` during setup with `after: ['matches']`. Uploaded content wins, then sources in order, then the game's own `daily.content`. `list` must be cheap, because listings and `today` call it. A source that generates on demand can return `everyDay(from, to, limit)`.
- **Replays:** `MATCHES.create({ entry: dayRef(slug, day) })` runs the match on the server with that day's seed and content and default settings. The rules see `daily: true`. The record is casual and unranked. Each player keeps one replay per day and at most `BUDGET.archive.keptPerPlayer` in all. Starting one needs `game.rank`. `MATCHES.discardArchived(entry)` removes a day's replays when its content is withdrawn.

## Series

The calendar is one kind of series. An `EntryRef` of `{ game, series, key }` names each entry; on the calendar the series is `daily` and the key is the day. Stored content and daily matches are keyed the same way.

`series.ts` lists and plays entries of any kind. A `SeriesKind` decides which keys are valid, when entries open, their order, who may play each, and the day and seed the rules get. `calendar.ts` is the only kind. `ARCHIVE.addKind` adds another, served through `ARCHIVE.page` and `ARCHIVE.play`.

## Adding past days

Whoever `game.author` allows, the maker or moderators for first-party games, can add days before the archive's start. `backfill.ts` fills settled days backward from the newest free one. Limits are in `BUDGET.backfill`.

- **One rule:** `MATCHES.fill.fillable` in `matches/fill.ts` decides whether any content may be written for a day. Added days must have settled and been played by nobody, which `played_entries` records for good. In games that make their own content they lie before the start; in others they are empty days. Today and the grace period stay closed.
- **Replacing:** while [paid plans](../billing/README.md) are off for everyone, moderators may also give unplayed built-in days of official games new content with `replace`.
- **Built-in:** moves the start earlier, after starting a spread of the new days in the sandbox. A game may add `daily.distinct` days, up to 365, or 30 when it declares none.
- **Uploaded:** up to 60 puzzles at a time, 16 KB each and 365 in all, each with an optional title of up to 60 characters. Every puzzle must start, and the batch is stored whole or not at all. Uploads for listed maker games wait for [review](../review/README.md) like other content.
- **Generated:** [generated dailies](../generate/README.md#past-days) register through `ARCHIVE.maker` and fill days in the background.
- **One at a time:** each addition checks the limits and the days again in the transaction that stores it. That transaction takes `daysGuard(game)`, as generated dailies do, so two additions can't pass a limit or take the same day. The first start stored for a game is kept.
- **Fixed content:** an added day keeps its puzzle. Moderators can withdraw an upload, which removes its replays. Authors can withdraw uploads still waiting for review.

## API

Types are in `packages/kit/src/platform/series.ts`.

- `GET /api/games/:slug/archive?before=YYYY-MM-DD&limit=n` lists days, newest first, with the viewer's results and any unfinished replay.
- `POST /api/games/:slug/archive/:day` with `{ fresh? }` reopens that day's latest replay, finished or not, or starts one, and answers a `LiveMatch` with `archived: true`. Moves go to `/api/matches/:id/moves`. Added days carry `backfill` and any `title`, and their replays carry both in `info`.
- `DELETE /api/games/:slug/archive/:day` closes the caller's unfinished replay of that day. Finished replays stay.
- `GET /api/games/:slug/backfill` answers what each source may still add.
- `POST /api/games/:slug/backfill` with a `BackfillRequest` previews the days it would fill, and fills them with `confirm: true`. `expect` refuses the request if those days changed.
- `DELETE /api/games/:slug/backfill/:day` withdraws an uploaded day.

## Web

`apps/web/src/archive` lists recent days on a game's setup screen and every day at `/archive/:slug`. `/play/:slug?mode=archive&day=YYYY-MM-DD` opens a replay, with that day's leaderboard beside it. `series.tsx` there draws any kind of series, and `model.ts` holds the calendar's dates and addresses. `Backfill.tsx` fills the `content.more` slot on `/boards/:slug/content` and a section of `/moderation/puzzles`. Replays of added days show no leaderboard.

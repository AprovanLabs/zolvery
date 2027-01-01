# Usage ranking and ratings

Orders `GET /api/games` by how much each game is played, and collects thumbs ratings. See [ADR 0034](../../../../docs/decisions/0034-usage-ranking-and-ratings.md).

## Counting

One row per account, game, and platform day, kept 90 days. A row comes from a finished match: `MATCHES.onFinish` for matches the server runs and `STATS.onActivity` for play on a device. `game.count` in `can()` needs an account (`hasAccount`) and leaves out guests, hidden players, and the game's maker. Guests see the offer of an account after a game in place of the rating prompt. Forfeits and matches under five seconds don't count; development servers skip that minimum. Play on a device is timed on the server from its reported start. Matches a device may have run count like local play.

## Order

`score.ts` holds the arithmetic and its constants. `prior.ts` is the hand-set order blended in while traffic is small; games it omits start in the middle. The order is recomputed hourly and when a new game is listed. Scores never leave the server.

A sudden rise holds a game's score until a moderator releases it. Moderators can exclude accounts from ranking and ratings.

## Ratings

Players who finished a game may rate it. The prompt appears once per game, at most once a day, and not for 30 days after one is skipped. `GameSummary.liked` appears from 20 ratings. Ratings given while a game is private are stored apart and never count publicly. Only the maker and reviewers see them.

## Storage

Expired and outdated rows are deleted in batches, and records of play are read `BUDGET.usage.page` at a time. Relisting or retiring a game deletes one batch per table in that transaction and the rest after it commits. A player's rows can be removed in stages when deleting the account is too large for one transaction. Counting and prompting are guarded per player. When each game joined the catalog is remembered in memory and dropped after any change commits.

## Services and API

`USAGE` in `service.ts` gives totals, recomputes, says when one game or many joined the catalog, and pairs games the same accounts play. `listing.ts` is the one place that reads whether a game is private.

- `GET` and `POST /api/games/:slug/rating`, `POST .../rating/ask`, `POST .../rating/dismiss`
- `GET /api/usage/ratings/:id` (maker or moderator)
- `GET /api/usage/review`, `POST /api/usage/release/:slug`, `GET` and `POST /api/usage/exclude/:id` (moderators)

`apps/web/src/usage` fills `game.result`, `game.about`, `stats.more`, and `profile.section`, and adds a section to `/moderation/catalog`.

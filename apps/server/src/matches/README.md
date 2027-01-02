# Matches and leaderboards

## Services

List `matches` or `boards` in `after` and get `MATCHES` from `matches/service.ts` or `BOARDS` from `boards/service.ts`.

- **Tables:** `create({ game, seats, settings, ranked })` starts a shared match. Use `move`, `observe(record, player)`, `view(record, player)`, `subscribe(id, fn)`, `onMove(fn)` for every match, `mover(id)`, `forfeit`, `carryOn`, `concede`, and `close`. `concede` is a forfeit that can be decided inside a transaction: the match stops taking moves at once and ends as soon as it is scored, or unscored after a few failed tries. See [tables](../tables/README.md). When seats may act at once, a move still applies if only other seats moved since its `seq`, each once, and this seat may still act. `carryOn` logs the reserved move `~carryOn`, which players can't send, and no move made before it applies late. In a direct match it goes to the `delegate` too, which hands it back with `relayed`. `MatchRecord.match` holds secrets, so send clients only what `observe` returns. A casual match may hold a `vacant` seat for someone `take` seats later. `create` refuses it with `NotAhead` unless a seated player moves first, and no move may end the match while a seat is vacant.
- **Bots:** `create` and `move` play up to 50 bot moves before answering. If only bots may act after that, the server plays on in the background, 50 moves at a time with a short pause, and `LiveMatch.botting` is set. Each run is saved and pushed to subscribers, and `sweep` resumes runs a restart cut short. A match whose bots pass 1000 moves in a row, reach the limits below, or fail is closed.
- **Bot steps:** bots answer at once. For a short while `view` adds `steps`, what that player would have seen along the way, so each device can show the moves one by one. `BUDGET.steps` bounds them.
- **One run a turn:** `create` and `move` ask `prepareTurn()` to work out the move, bot replies, entries, and seated players' views in one rules run. The usual calls then read those answers, and anything missing or failed runs on its own.
- **Moves from other features:** `MOVES` in `caller.ts` applies the checks and rate limits of `POST /api/matches/:id/moves`. `allowed` says whether a player may move at all. `play` is strict: it applies only at exactly `seq` and otherwise answers `stale`, unless the same move already landed there. It refuses direct matches.
- **Casual matches:** `create({ casual: true })` starts a match that is never ranked or daily and stays out of `history` unless asked for with `casual: true`, which `?casual=1` offers only to the player. `transfer` moves casual seats from a guest to an account, and `count` counts a player's matches. Moves from HTTP go through `submit`, which offers them to the `delegate` tables install unless the match was created with `direct: false`. `partners(player)` lists recent co-players, leaving out matches created with `matched: true`.
- **Daily matches without an account:** `create({ guest: true })` starts today's daily match with the same seed, content, and attempts as everyone's, unranked. `POST /api/matches` does this for callers without an account, and `caller` and `ownMatch` in `caller.ts` find the visitor behind later requests. `dailyAction(actor)` names the permission. These matches appear only in casual `history`, stay out of `stats` and `daily`, and `count(player, since, true)` counts them apart. On sign-in `settleGuest` keeps the ones played. `claim`, called by `POST /api/matches` for an account, enters the vote with a kept match in a game whose daily boards only take votes. `BUDGET.guests.daily` bounds them. See the [decision](../../../../docs/decisions/2026-12-31-daily-games-without-an-account.md).
- **Device-run matches:** `create({ casual: true, device: true })` records a match players' devices run. It has no seed or state, `observe` gives a null state, `move` refuses, and `log` is empty. `report` records the `seq`, `turn`, last mover, and result a device gives, and `history` marks such results `unverified`. See [tables](../tables/README.md#device-run-matches).
- **Replay:** `create` starts real-time games in `replay` mode. Feed inputs to `advance(id, inputs, step)`, or run rules yourself with `rules(version)`. The [replay feature](../replay/README.md) passes a whole `Tape` to `advance`, which applies it at once and logs it.
- **Profiles and stats:** `history`, `today`, `stats`, `daily`, `onFinish`, `onError`, and `BOARDS.standing` or `BOARDS.overview`. `BOARDS.standings` reads one player's places on many boards at once.
- **Publishing:** `BOARDS.unknown(manifest)` finds unregistered rankings and `BOARDS.reset(game, board)` starts a board over. Publishing with a reset also calls `unrank(game)`, which keeps open matches off the boards, and deleting a game calls `drop(game)`. `onGame` hears both. Old versions stay in the catalog so open matches can finish. A first-party game keeps only its current version, so at startup `carryOver()` moves matches from a vanished version to the current one when both run identical rules, or rules the earlier compiler built from the same source (`earlierRules` in the built index). A game's `summary.ts` is no part of its rules, so editing it keeps matches open.
- **Content:** `MATCHES.content` reads and writes private daily content for games where `takesContent(manifest)` holds. Games that require it declare `daily: { content: 'authored' }`. Games with [data files](../../../../docs/game-data.md) get content loaded from `app.catalog.data` when no source supplies any. `MATCHES.series` is the one lookup matches use, by `EntryRef`, and `series.supply` adds other sources, such as [generated dailies](../generate/README.md). `content.hold` lets [review](../review/README.md) keep authors' uploads aside, and `content.replace` swaps all of a game's content when it is first listed.
- **Filling days:** `MATCHES.fill.fillable` is the one rule for which days may take content, upcoming or [added to the archive](../archive/README.md#adding-past-days). `fill.played` remembers every entry anyone started. `MATCHES.trial` starts a day with its real seed without keeping it.
- **Allowance:** while [billing](../billing/README.md) is on, starting a ranked solo match or a replay counts against the player's daily `serverMatches` allowance.
- **Archive:** `create({ entry })` plays an entry of a series unranked, such as `dayRef(slug, day)` for a past daily match. See [archive](../archive/README.md).
- **Judged boards:** vote boards with a `style` run in rounds (`platform/judging.ts` in the kit, `boards/judged.ts` here). `list` and `overview` default to the latest results, and sealed rounds answer with none. `sheet` deals a batch, `deal` chooses entries for a match, and `entry` finds an entry by id in any round. `BUDGET.judging` bounds them. See the [decision](../../../../docs/decisions/2026-12-31-judged-rounds.md).
- **Shared entries:** `BOARDS.sharing` opens entries by link, lists a showcase, and keeps reactions apart from votes. `POST /api/matches` with `challenge` starts a replay in the `challenge` series that is dealt one entry. See [shared entries](../showcase/README.md).
- **Screening:** `BOARDS.screening.check()` runs before a finished match with vote entries is saved and may refuse the move. See [entry screening](../screening/README.md).
- **Moderation:** `BOARDS.entry`, `hide`, `onHide`, and `hidePlayer`. Lists and ballots leave out players the viewer blocked. `BOARDS.oversight` holds, withdraws, and reviews judged entries, `inspect` lists a round for moderators, and `pause` stops entries and judging in one game. See [moderation](../moderation/README.md).
- **New rankings:** register a `Ranking` in `app.rankings`. Add `standings` to answer for many boards in one read and `drain` to remove a player's rows in batches. A ranking that may hold more than 3,000 rows for one player needs `drain`, or deleting that account fails.

When the rules fail, callers get a `MatchFault` (422) with a generic message, because the details may hold hidden state. `onError` and the server log get the details. Refusals from `refuse()` still reach players. Views are cached per match, move, and seat, so don't change the state `observe` returns.

`MATCH_LIMITS` in `service.ts` bounds storage. One match logs at most 5000 moves and 256K characters of them. Moves and state last 90 days after a match ends, or less once a player's ended matches pass 8M characters. The oldest go first, and results stay.

Deleting an account removes its matches, attempts, results, and votes. When that is too much for one transaction, `drain` removes them in batches first.

## Storage

`db.ts` holds the SQL for matches, and `retention.ts` decides what is kept and runs every bulk change.

Queries in `matches/` and `boards/` use only SQL that both SQLite and Postgres accept: name the columns of an insert, name the key in `ON CONFLICT ... DO UPDATE`, write conditions used as values with `CASE WHEN`, build optional filters in TypeScript, and read JSON there. `matches.arrival` records the order matches were made in, which breaks ties between equal times. Pass lists as an array to `IN (?)`.

- A request loads its match, seats included, in one query. `submit`, `move`, and `advance` take that record in place of an id and load it again only if the match changed since. Saving returns the record it wrote. An ordinary move costs at most 5 statements and a finish at most 12, counting the lookup of players' names.
- `match_versions` rows never change, so they are cached in memory, as are board epochs.
- A match's content is stored once in `match_content`, and each move rewrites only the rest. Matches from before that keep their content inline.
- `sweep`, `carryOver`, and trimming work in batches of at most `BUDGET.db.batchRows` rows. Trimming runs after the transaction that ends a match.
- `unrank`, `drop`, and `discardArchived` may run inside another feature's transaction. They change a bounded number of rows there and record the rest in `match_jobs`, which is carried out after the commit. Until then, reads and writes treat the affected matches as already changed, and `sweep` finishes jobs a restart cut short.
- Daily attempts are spent in one conditional statement. Starting replays, writing a day's content, and voting take a `guard`, so concurrent calls keep their limits.
- `board_points` and `board_entries` store `score` and `tie` negated in `rank_score` and `rank_tie`, so their rank index sorts every column the same way. Write all four together.

## API

Types are in `packages/kit/src/platform/matches.ts` and `boards.ts`.

- `POST /api/matches`, `GET /api/matches/:id`, `POST /api/matches/:id/moves`
- `GET /api/games/:slug/unfinished` says how the player's open ranked match was set up, so the setup screen can offer to resume it. `POST /api/matches/:id/close` ends such a match without a result, as starting another would. It refuses daily matches and matches at tables.
- `GET /api/games/:slug/today`, `GET /api/today`, `GET /api/players/:id/matches`
- `GET /api/games/:slug/boards[/:board]`, `GET .../entries`, `POST .../entries/:entry`
- `POST .../hide` (moderators) and `POST .../reset` (maker or moderator)
- `GET /api/games/:slug/content`, `PUT` and `DELETE .../content/:day` (maker, or moderators for first-party games)

## Web

`apps/web/src/boards` offers the `daily` and `ranked` modes, so `/play/:slug?mode=daily` opens one directly. The setup screen shows `daily` as a card and `ranked` as a switch. It fills the `game.boards`, `game.banner`, `game.result`, `game.actions`, `home.game`, `profile.section`, and `account.section` slots. Through `preview.result` it also shows the ballot of a judged board under a finished match in the editor, filled with the board's examples. Votes there stay in the page.

Other features can reuse `Boards` from `Board.tsx` and `liveHost` from `live.ts`. A host made with `liveHost` also gets its placing under the result, and `update` takes pushed copies. Solo hosts fetch the match again while `botting` is set. The `ranked` mode appears only when `ranks(manifest, 'solo')` holds. Pages are `/boards/:slug` (with optional `?board=<id>&vote=1`) and `/boards/:slug/content`. The `board.entry` slot adds a control to each row and ballot entry, and to the viewer's own judged entry. The `content.more` slot adds sections to the content page. Boards with `format: 'duration'` read values as milliseconds, and boards with `tiebreak: 'time'` add `time` to each standing.

Vote boards accept `batch`, `start`, and `entrantsOnly` in `votes`, and `format` and `examples` on the board (ADR 0014). Voting appears under the result and on the leaderboard. Moderators can hide an unranked entry by sending `{ entry }` to `.../hide`. `Judging.tsx` draws the ballot of boards with a `style`. The `board.share` slot adds a way to share one entry and `board.showcase` follows the ballot.

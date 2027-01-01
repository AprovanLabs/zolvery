# Daily games without an account

- **Status**: accepted. Extends [0009](0009-server-run-matches.md) and [0036](0036-guests-at-casual-tables.md).
- **Date**: 2026-12-31

## Context

Only account holders could start a daily match. Everyone else got local practice with a random seed, so a friend opening a shared link saw a different puzzle. Asking for an account before the first move also turns newcomers away.

## Decision

Anyone may start today's daily match of a public game. The server runs it through the same path as ranked daily matches, with the same seed, content, settings, and attempts, so every daily game is covered at once. The server alone picks the day, and clients see only what `observe()` returns.

A caller without an id becomes a visitor when their first daily match starts. A visitor is a guest row with no name and no accepted terms. The rest of the server treats them as anonymous; only match routes and the lookup of a reported mistake ask who they are. Visitors last seven days. Guests with a name play daily matches the same way.

`game.daily` permits starting and moving in these matches. It needs no terms, because nothing is shared. `dailyAction()` keeps account holders on `game.rank`.

A match started without an account is marked `guest` and never counts on a leaderboard, in public history, or in server-side stats. After it ends, one line under the result offers a free account.

Signing in keeps the matches the player moved in, with their attempts, in private unranked history. An existing account keeps its own match for any game and day it had started. Matches nobody moved in are dropped, so that day can still be played ranked. Entries in games whose daily boards only take votes are kept too, and join the vote once the account may rank ([judged rounds](2026-12-31-judged-rounds.md)).

`BUDGET.guests.daily` bounds visitors and their matches, per address and in all, apart from guests at tables. Guests' real-time replays leave half the replay allowance to accounts.

## Alternatives

- Sending today's seed and content to the browser: authored content and hidden answers would reach every device, and nothing trustworthy could be carried over.
- Ranking carried results: anyone could practice in private windows and sign up with the best one. It would also share results made before the terms were accepted.
- A separate store for anonymous matches: a second path for moves, attempts, retention, and carry-over.

## Consequences

- Clearing cookies gives another unranked try. Accounts could always be used the same way, at more cost.
- Anonymous play now uses the rules worker. Past the limits, visitors are asked to try later or sign in, and may practice where the game allows it.
- A visitor's match marks that day's content as played, as an account holder's does.
- Embedded games and offline play stay local practice.

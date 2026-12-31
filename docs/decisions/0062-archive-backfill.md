# 0062. Adding past days to the archive

- **Status**: accepted
- **Date**: 2026-12-30

## Context

An archive (0030) starts shortly before its game appears, and generated dailies (0035) fill only coming days. A new game therefore has little to replay. Authors want to add earlier days without changing a puzzle players have already seen.

## Decision

Whoever may author a game can add settled days to its archive, from the game's own puzzles, from uploads, or from the generator. One rule, `fillable`, replaces the separate date checks in content, review, and generation. Added days run backward from the newest free day: before the archive's start in games that make their own content, and empty days in others. Today and the grace period stay closed.

The server records for good every entry anyone started, because attempts and replays expire. A played day is never filled, and an open day keeps its puzzle unless a moderator withdraws it. Until paid plans are on, moderators may also replace unplayed built-in days of official games.

Every source has limits in `BUDGET.backfill`. Built-in days are capped by an optional `daily.distinct`, so a fixed set of puzzles doesn't repeat. Uploads come in batches that are checked and stored whole, and pass the same review as other content. Generated batches spend from a separate one-time ledger with ceilings per batch, per game, and in all, and stay off until an operator sets that budget. They run after upcoming days and take a date only once their content passes.

Requests preview unless confirmed. Added days follow the archive's usual access rule, may carry a short title, and show no leaderboard.

## Alternatives

- Generating a day when someone opens it: browsing old dates would run up the bill.
- Sharing the daily generation budget: one batch would starve tomorrow's puzzles.
- Fixing dates before generating: failed days would leave gaps.
- Letting authors overwrite any past day: a date would stop meaning one puzzle.

## Consequences

- Players see nothing new until an author adds days, apart from the year shown on dates from other years.
- Checks of uploaded and generated content now use the day's real seed and default settings.
- Generation rejects exact repeats from any day of the game.
- Adding `daily.distinct` to the manifest changes the compiled rules of built-in games once.

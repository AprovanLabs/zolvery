# 0030. Unranked replays of past daily games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players miss days and want to play earlier daily puzzles. Leaderboards for those days must stay as they ended, and access may later depend on a subscription.

## Decision

The server runs replays through the same matches service as ranked play, with that day's seed, content, and default settings. A replay is stored as a casual, unranked daily match, so it never reaches boards, attempts, history, or streaks.

A day opens only after the grace period for finishing its ranked matches. Games that generate their own content also offer the 30 days before the server first saw them. Games whose daily match exists only to collect votes have no archive.

One policy, `ARCHIVE_POLICY`, decides how far back a player may go. It can limit everyone to the latest few days and exempt some players. While traffic is private and nothing can be bought, every day is open to signed-in players.

Today's match and replays find content through one lookup, to which other features can add sources.

## Alternatives

- Replaying on the device: it would hand out the day's seed and private content, and need a second path for authored games.
- Counting late results on the old board: players would have unlimited tries and advance knowledge.
- Limiting everyone to seven days now: with no way to unlock more, older days would be unreachable.
- Starting the archive on launch day: it would be empty at first.

## Consequences

- Replays need an account and cost the server what other matches cost. Each player keeps one per day, within a cap.
- Replays use the game's current version. If a game's generator changes, older days change with it unless a content source stored them.
- Views may still speak of "today" during a replay.

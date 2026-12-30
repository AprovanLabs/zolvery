# 0035. Generated daily content for official games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Built-in daily puzzles are finite and readable in a game's public rules. A strong model can write fresh ones, but it costs money, can fail, and can write things nobody reviewed.

## Decision

The server generates content for official games on a schedule, a few days ahead, and stores it privately by game and day. Matches read it as a source in the shared lookup of ADR 0030, after uploaded content (ADR 0009) and before built-in content. Each game has a generator in `apps/server/src/generate/games/` with its own budget, schedule, and checks. Only games with built-in content qualify, so a missed day falls back to it.

Generation is off until an operator sets a budget and a key. It spends from its own ledger, built on the reservations of ADR 0016, with a cap for all games and one per game.

Every result passes the generator's checks, a trial run of the rules, and a separate review by the model. Operators can also require a moderator's approval. The server writes only future days on its own. Content from another version of the game is tried again before it is served.

## Alternatives

- Generating when the first player arrives: players would wait, and a failure would land on them.
- Sharing the AI help budget: makers and puzzles would starve each other.
- Turning on with `OPENROUTER_API_KEY` alone: enabling AI help would start new spending.
- Storing generated puzzles with uploaded content: moderators' edits and generated content would be mixed, and old content a new version refuses would break replays.
- Keeping generators in game folders: trusted server code would ship in remixable source.

## Consequences

- The first generated day is the day after generation is turned on.
- Content is kept indefinitely, so replays of past days get the puzzle players had that day.
- A model reviews its own work by default. Moderators can withdraw a day before it begins or after it ends, and not while it is under way.
- Third-party games can't use this yet.

# 0006. Optional daily matches and time as a tiebreak

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Yacht Dice needs one shared-dice daily attempt beside ordinary solo and multiplayer matches. Lettered ranks by fewest guesses and breaks ties by time, which rules cannot measure.

## Decision

`daily.optional` lets one game offer both a one-seat daily match and ordinary matches. Hosts ask `isDaily()` before starting, and use the day's seed and attempt limit only when it is true. Rules and board filters read `daily` from their context.

`tiebreak: 'time'` is recorded in the manifest like `score: 'time'`. `rankBy()` fills in the server-measured duration for both and signs the tiebreak so the faster match wins under either order.

## Alternatives

- A separate daily copy of each game: two games to maintain and find.
- Counting each player's first ordinary match of the day: players would not share dice.
- Passing the duration into the engine: the duration already reaches rankings with the entries.

## Consequences

- Hosts that start daily matches call `isDaily()`, and rankings call `rankBy()`.
- Local play of an optional daily game is an ordinary match.

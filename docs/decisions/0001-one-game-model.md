# 0001. One game model with executable rules

- **Status**: accepted
- **Date**: 2026-12-30

## Context

The previous platform mixed several kinds of games and ran rules in the browser, so scores could be forged.

## Decision

Every game is a folder whose `game.tsx` exports rules made with `defineGame()` and a React view. A match is one play of an immutable version: seats, a secret seed, and the accepted moves. A daily game is a one-seat match whose seed and content come from the day. The platform derives the manifest from the code.

The compiler produces a rules program and a view bundle from the same source. One engine, compiled into the rules program, serves local play, the server, and tests. The host validates every answer the engine gives.

## Alternatives

- Separate models for matches and daily puzzles: doubles the runtime and the API.
- A declarative rules format: too narrow for the games we want.

## Consequences

- Rules must be synchronous, deterministic, and limited to JSON state.
- Ranked scores can only come from moves the server applied or replayed.
- The platform day is the date in Asia/Tokyo.

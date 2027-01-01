# One sandbox run per turn

- **Status**: accepted. Extends the batched replay of [device-run matches](0065-device-run-matches.md) and replaces the `Rules.ahead()` of [widget limits](2027-01-01-widget-limits-and-carry-over.md).
- **Date**: 2027-01-01

## Context

Every rules call builds a fresh sandbox and parses the whole game, which costs far more than most moves. A turn took one call for the move, two for each bot reply, and one for each view, so the server's single rules worker limited how many people could play at once. Widgets paired a move with one bot reply, which covered only part of a turn. Resuming a local match replayed its moves one call at a time.

## Decision

- `prepareTurn()` in `packages/kit/src/runtime/ahead.ts` works out a turn's calls in one run: the start or move, the bot replies, entries, and views. It returns rules that answer those calls from memory.
- Hosts keep calling `call`, `playBots`, and `observe`. Those stay the only judges of what happens, and any call that wasn't prepared runs on its own.
- The wrapper is appended to the program at run time, as for replays. Each call inside it gets its own copy of the match, and the host checks every answer as before.
- A run that exceeds its budget, memory, or output falls back to single calls, and later runs for that game take on fewer bot moves. `busy` still propagates.
- Server matches, local and peer hosts, and widget taps all use it. A copy of rules that replaced `call` still sees every call.
- `createLocalHost` resumes with `replayMoves`. Games without a `view` show their state without a call.

## Alternatives

- A new engine operation: changing compiled rules would close open matches and miss games already published.
- Returning the finished turn to each host: hosts would need a second path for errors and partial results.
- The sandbox's `fold`: it only chains moves, and the in-process executor doesn't offer it.

## Consequences

- Stored games and open matches are unaffected, and `RUNTIME_VERSION` stays the same.
- The wrapper repeats how `playBots` chooses bots. If the two drift apart, turns get slower but stay correct. `scripts/turns.test.ts` compares both paths on every built-in game.
- A game that keeps state in module variables can behave differently within one run. Rules are expected to keep everything in match state.

# Shared pushing boards and puzzle search

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Several new daily puzzles have one walker push blocks around a walled board, each with its own twist. Their boards are generated and graded by search. Odd Haul has all of this in code tied to its own tricks.

## Decision

- `pushBoard` in `packages/kit/src/play/push.ts` holds the rules of a pushing puzzle with one walker. Games add their twist through hooks. `usePush` and `PushGrid` draw and control it, and `miniPush` gives its mini view.
- Boards are rows of characters split by `/`, stored with their answer as `urdl` steps through `storedAnswers`. Search counts pushes.
- `packages/kit/src/play/explore.ts` holds breadth-first search, beam search, and random and greedy trial play for any puzzle described by its moves. Every search is bounded by a count of positions, so results match on every machine.
- `puzzleMaker` turns one try into a function from a seed and a level to a puzzle. `fill` in `scripts/puzzles/bank.ts` runs such a function in several processes and keeps the results in seed order.
- Odd Haul keeps its own code, so its rules and digest stay as they are.
- The `block-pusher` tag groups these games.

## Alternatives

- Generalizing Odd Haul's engine: it tracks several walkers and many interacting tricks, which most games don't need, and moving it would change its digest.
- Keeping search in `scripts/`: makers and the rules themselves could not use it.

## Consequences

- A win has to follow a push. Games where walking alone can win, or with several walkers, need their own search.
- Searches inside the rules keep to a few hundred positions. Larger boards carry their answer in the bank.

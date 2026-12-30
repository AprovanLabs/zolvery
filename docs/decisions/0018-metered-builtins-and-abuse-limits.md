# 0018. Metered builtins, forfeits on blocking, and per-maker AI shares

- **Status**: accepted. Replaces the rule in [0016](0016-ai-budget-and-moderation.md) that a match ended by a block has no result.
- **Date**: 2026-12-30

## Context

QuickJS checks its work budget only at some points, so one builtin call, such as a string search or reversing a huge sparse array, could run for minutes. The browser's rules worker had no limit of its own. Blocking an opponent ended a losing match without a result, and one maker could spend the whole daily AI budget.

## Decision

The sandbox rewrites the engine's WebAssembly when it loads, so that every function call and loop iteration inside the engine spends fuel. A run gets a fixed allowance plus fuel for each tick, and running out fails as `budget`. Fuel is counted the same on every host, and results of runs that finish are unchanged, so `RUNTIME_VERSION` stays.

The browser and the server run rules through one supervised worker. It takes calls one at a time and kills and replaces a worker that overruns a wall-clock limit.

Blocking a player during a shared match is the blocker's forfeit, with the same effect as forfeiting directly. The forfeit is decided in the transaction that records the block and scored right after. Hiding a player still ends their matches without a result.

Each maker may spend half of the day's AI cap. A maker's first call of the day is allowed even when it alone passes that share.

## Alternatives

- Wrapping or removing costly builtins: there are too many paths, including implicit conversions, and wrappers are easy to get around.
- Metering loops alone: cheaper, but the time one unit stood for varied too widely.
- Ending a blocked match with a loss that boards ignore: it would be a second kind of forfeit.
- A smaller AI share: one reservation at the default price is about $0.20 to $0.40.

## Consequences

- Rules run roughly 10 to 20% slower. Code that leans heavily on builtins can run out of fuel before ticks.
- Fuel tracks time only loosely. Large budgets, such as those for a game's tests, still rely on the wall-clock limit.
- A new engine build that uses WebAssembly instructions the rewriter doesn't know fails to load.
- Someone escaping harassment mid-match takes a loss, and the other player can gain a win.
- A single active maker can use only half the AI budget.

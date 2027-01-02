# Rules workers keep compiled bytecode between runs

- **Status**: accepted. Extends [0025](0025-shared-rules-sandbox.md) and [one sandbox run per turn](2027-01-01-one-sandbox-run-per-turn.md).
- **Date**: 2027-01-01

## Context

Every rules run builds a fresh sandbox and parses the whole game. With a turn down to one run, parsing is most of its cost, about 20 ms. `@aprovan/rules-sandbox` 0.2.0 keeps compiled bytecode between runs and still gives each run a fresh engine.

## Decision

- The server's rules worker keeps up to 8 MiB of bytecode (`BUDGET.rules.bytecodeCacheBytes`), about 22 games. The build's metered worker gets the same settings (`workerData()`, `sandboxOptions()`), as do other tools that start `worker.mjs`.
- The browser's rules worker keeps up to 4 MiB. Local play, direct play, device-run matches, and the editor preview all use it.
- The build's fuel meter (`scripts/meter.ts`) counts only the engine that runs the program, leaving out those that compile it. The sandbox charges a cached run for parsing without the refill hook, so the meter works out that charge from what compiling took and adds it. A run counts the same whether or not its program was cached, and the build fails if this stops adding up.
- `RUNTIME_VERSION` stays the same, since runs that finish give the same results.

## Alternatives

- 12 or 16 MiB on the server: both served somewhat more moves, and both passed 165 MB when the server was saturated across many games while checking a game for review. 8 MiB kept most of the gain.
- Caching on the server only: devices and the server replay each other's moves, and where a limit falls can shift slightly with the cache on. It would also leave local play and the editor slower.
- Leaving the cache out of the build: the meter would stay simpler, but the build would be slower and would check games on a path the server no longer takes.
- Keeping snapshots of started engines: faster, but about six times the memory for each game.
- Minifying rules: it didn't make parsing faster.

## Consequences

- The median turn fell from 20 ms to 7 ms, and the server handled about twice as many moves. The first run of a program takes about 9 ms longer, which the next turn repays. Programs run once, such as each draft in the editor, cost a little more.
- Bytecode sits outside the worker's 32 MB heap. Evicted entries linger until garbage collection, so the cache can hold more than its limit for a while. Measure memory under load before raising the limit.
- The cache is lost when the worker exits after 60 seconds idle.
- Turns and replays share one entry for each game. A call made outside a prepared turn uses the bare program and takes a second entry.
- A run that ends right at a fuel or memory limit may now end differently. Across the built-in games the shift was at most 2% of the budget, and single turn-based calls used under a fifth of it. A combined turn that overruns falls back to single calls. Both caches are far larger than any game's bytecode, because a program that doesn't fit runs from source.

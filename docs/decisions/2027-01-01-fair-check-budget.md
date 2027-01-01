# Charge publish checks only for a game's own work

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Publish checks had 20 seconds of wall-clock time. Their sandbox runs waited in the same first-in, first-out queue as live moves, so Yacht Dice needed about 6 seconds alone and 17 to 22 beside six busy players. The smoke test sometimes failed with "Self-play took too long". Checks also held up players: a single test could keep the worker for 5 seconds.

The build ran the same checks with 120 seconds and 60 seconds per run. Ten built-in games passed there and failed when remixed on an idle server.

## Decision

- `createMeter()` in `packages/kit/src/maker/clock.ts` counts the time a game's own runs take. Tests, self-play, the extra checks before review, and the replay check all spend that time. Extra checks receive the meter.
- `app.rules.behind()` gives checks the same worker at lower priority and reports the time spent. Live runs go first, and checks keep a third of the worker's time (`BUDGET.rules.behind`). `slots()` counts that share in time, so it holds whether a turn takes several short runs or one long one.
- If waits stretch the checks past 60 seconds (`checkWaitMs`), they fail as `busy`. Makers get a 503 to retry, and AI help retries by itself.
- One test gets 2000 ticks, the same as one move. Self-play batches aim for 200 ms.
- Self-play opens with hard bots, changes to medium after 400 ms in a match, and to easy after 1200 ms. Cheap games still play hard throughout.
- The build holds every built-in game to the server's budget. It counts sandbox fuel and charges 40 ms a slice (`scripts/meter.ts`). Heavy games took about 20 to 30 ms a slice at half a CPU, so the margin covers slower hosts.
- Built-in tests that play many matches or sweep all of a game's content live in `scripts/game-tests/<slug>.test.ts` and run natively in `pnpm test`.

## Alternatives

- A longer limit: players would wait longer, and the result would still depend on load.
- A lighter game in the smoke test: it would hide the problem.
- Wall-clock limits in the build: results would vary with the machine and its load.
- Leaving built-in tests out of remixes: heavy self-play would remain, and remixes would lose their tests.
- Strict priority for live runs: steady play would starve checks.

## Consequences

- A check's result no longer depends on how many people are playing, though it still depends on the host's speed.
- Under heavy load a check takes longer to answer. A live move still waits for a check's run that has started.
- Makers' drafts with a test that needs more than 2000 ticks fail their checks until the test does less.
- Costly games get fewer hard moves in self-play. The extra checks before review still try every strength.
- The sandbox doesn't report fuel, so the build listens to its refill hook. The build fails if an update of the sandbox changes that hook.
- Game versions and `RUNTIME_VERSION` stay the same.

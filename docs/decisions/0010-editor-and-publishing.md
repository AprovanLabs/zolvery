# 0010. Server-side compiling and immutable versions

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Makers need to edit, test, and publish games in the browser and from a local folder. The server has about 200 MB of memory, and a game's tests are untrusted code.

## Decision

The server compiles drafts with the same compiler the build uses. One compile runs at a time behind a bounded queue, each maker may have one job waiting, and esbuild is stopped as soon as compiling ends or when it passes its time or memory limit. Source is capped at 160 KB of code and 512 KB in all.

Publish checks live in `packages/kit/src/maker` and run unchanged on the server and in the CLI. A game's `*.test.ts` files run inside the rules sandbox against a subset of vitest.

Each maker's game has one draft, guarded by `seq`. Publishing stores an immutable version with its own id, and older versions stay in the catalog so open matches can finish. Leaderboards carry over by board id unless the maker publishes with `reset: true`. A reset starts every board of the game over in the same transaction, and matches already open stop counting, so results from the old rules can't reach the fresh boards. Every published game can be remixed, and a remix credits its parent.

The CLI signs in with an API token. Tokens pass through `app.identify`, reach only routes marked `token: true`, and are limited by a scope that `can()` enforces.

## Alternatives

- Compiling in the browser: the server would have to trust or recheck the output, and esbuild's wasm build is large.
- A separate build service: more to run than a handful of invited makers need.
- Running tests in Node: arbitrary code on the server.

## Consequences

- `dist/node_modules` holds an esbuild binary for the platform that built it, so build for the platform you serve on.
- With five makers compiling at once and twenty clients reading the catalog, the server and esbuild together peaked near 165 MB for real games and 175 MB for games at the size limit. `MALLOC_ARENA_MAX=2` saves roughly 20 MB of that.
- esbuild restarts before each bundle, because it keeps much of the memory earlier bundles used, and a test bundle carries one copy of the kit. The largest built-in games then peak near 19 MB of the 40 MB limit, and a test fails past 30 MB.
- Tests can't use mocks, timers, or Node modules, and seeds derived in sandboxed tests differ from those under vitest.
- Players and other makers can read a game's source. Private data belongs in uploaded daily content, declared with `daily: { content: 'authored' }`.
- The slug of a deleted game is never reused, because other features key data by slug.

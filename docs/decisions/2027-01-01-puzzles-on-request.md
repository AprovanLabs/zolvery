# The server makes more daily puzzles on request

- **Status**: accepted. Supersedes the rejection of a server-side generator in [0043](0043-fill-in-puzzles.md). Extends [0035](0035-generated-dailies.md) and [0077](0077-reviewed-puzzle-supply.md).
- **Date**: 2027-01-01

## Context

0043 turned down a server-side generator because it needed storage and scheduling for puzzles that need no model. Both exist now: generated dailies and reviewed supply keep content by date in `generate_days`. The cost of fixed banks has grown with the catalog. Banks run out and repeat, their answers ship in the rules, and enlarging one changes the compiled rules and closes open matches.

## Decision

`GENERATE.request(requester, game, count)` asks for more instances of one game's daily content. The server makes them in the background and stores each on the next free day. Only moderators can ask for now, at `/moderation/puzzles`. Nothing starts a request by itself.

One path serves both kinds of generator. A `Source` in `generate/service.ts` wraps either a model `Generator` or a `CodeGenerator`, and requests share the batch loop and table that generated past days use. A code generator is the script that already fills a game's bank, `scripts/puzzles/<slug>.ts`, opted in with `export const supply = {...}`. The build bundles it into `dist/makers`.

Who pays is a `Charger` in `generate/charge.ts`, which returns a `Wallet` for each request. Today code is free and model calls draw on the game's daily budget. Charging a requester's credits later takes another `Charger` and a route that lets them ask.

Instances made by code are scheduled without review once they pass the generator's own grading and check, the repeat check, and a proof in the rules sandbox. The proof replays the stored solution of a `stepPuzzle` or `sheetPuzzle`, the moves the generator gives, or the game's bot. Instances made by a model keep their usual checks and approval.

Requests fill only future days that are empty and unstarted, and store content beside the game. Its compiled rules stay the same, so open matches and past days are untouched. Shipped banks remain the fallback.

One request runs at a time. Its generator lives in a worker thread for that request alone, with limits on CPU time and heap, rests between slices of work, and waits while the server is short of memory. Proofs queue behind players' moves. `BUDGET.requests` holds the limits.

## Alternatives

- Larger banks or data files: each addition still changes the game, and the answers stay public.
- Generating on a schedule: it spends server time nobody asked for. A schedule can call `request` later.
- A separate feature for code generators: it would repeat batches, progress, stopping, storage, and withdrawal.
- Running generators in the rules sandbox: grading a puzzle often takes far longer than a rules call allows.
- Reviewing each generated puzzle: the generator's grading is what the shipped banks already rely on.

## Consequences

- A generator must be fast and small enough for the server. Slower offline work moves to `<slug>-offline.ts`.
- A generator that fails its trial in the build is left out with a warning, so it can't block other work.
- Only first-party code runs this way. The worker has no secrets but is no sandbox.
- Days made by code are marked `supplied = 2`, which keeps `generate_days` unchanged for older servers.

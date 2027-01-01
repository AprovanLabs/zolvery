# Lighter checks on pull requests

- **Status**: accepted. Extends [0078](0078-steady-layouts-and-paced-turns.md).
- **Date**: 2026-12-31

## Context

Every run of CI took about 30 runner minutes, three quarters of them in browser tests. The organization shares about 20 runners, so a burst of pull requests waited in line for half an hour. Many of those pull requests changed one game. Others ran CI again only because two records in `docs/decisions/` had claimed the same number or the same line of the index.

## Decision

**Chosen tests.** On a pull request, `scripts/select-e2e.ts` compares the merge commit with its base. A change inside `games/<slug>/` runs `e2e/<slug>.spec.ts`, every spec that names the game, and the few specs that look across the catalog. A changed spec runs itself. Documentation, unit tests, puzzle generators, and the native apps run only specs that read them. Anything else runs the full suite: shared code, helpers in `e2e/`, a removed game, a game without a spec, a game that shared code imports, and any failure in choosing. Runs on `main` and manual runs always test everything. Each shard chooses for itself, and shards with nothing to do stop early.

**Test speed.** Browser tests shorten the pause before a bot's move from 450 to 50 ms and play the kit's animations and pauses at a fifth of their length. This needs both `dev` in the session, which the server sends only under `ZOLVERY_DEV`, and a mark that `e2e/returning.ts` leaves on the window. It applies only at the `fast` speed. It is never stored, and frames can't ask for it.

**One machine.** `pnpm ci:local` runs the same workflow's jobs locally. It builds once, overlaps the container test, and gives browser tests two workers per core. It reads further jobs from the workflow and fails on any it can't run, unless told to skip them.

**Decision records.** The shared index is gone. New records are named `YYYY-MM-DD-<slug>.md`, and older ones keep their numbers.

## Alternatives

- Fewer tests for changes to shared code: saves more, but breaks in single games would surface after merge.
- A separate job to plan the shards: every run would wait in line twice.
- Reduced motion in every test: animations would go untested.
- Union merges for the index: keeps a file that repeats what each record says.

## Consequences

- A break that selection misses shows up on `main` after merge. Specs should name the games they use literally.
- A new spec that depends on the whole catalog belongs in `CATALOG`.
- Tests must not rely on the opening position lasting until they look, because a bot may move first. `defaultSpeed()` keeps the pace players get.
- CSS animations and timers inside single games keep their length.
- Shards with nothing to do still take a runner briefly.

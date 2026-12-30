# 0002. A generic deterministic sandbox for rules

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Rules written by other people run on the server and on devices, and must give the same answer in both.

## Decision

`packages/sandbox` runs a synchronous JavaScript function in a fresh QuickJS instance compiled to WebAssembly, through a pinned `quickjs-wasi`. Work is limited by a count of interpreter checks. Clock, randomness, promises, and I/O are removed. The package knows nothing about games, so it can move to a shared repository unchanged.

## Alternatives

- `quickjs-emscripten`: slow to fail on memory exhaustion, and its stack limit could crash the host.
- V8 isolates or `node:vm`: not available in browsers, and timing-based limits vary between runs.
- Reusing an engine instance: state could leak between matches.

## Consequences

- Each call reparses the program, about 5 ms for a small game. Long replays should batch steps.
- Upgrading the engine can change results and needs care for stored matches.

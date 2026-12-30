# 0004. One small Node server with SQLite

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Zolvery will share a small host and has modest traffic.

## Decision

One Node process serves the API, static files, and frames using `node:http` and `node:sqlite`. The whole container is budgeted at about 200 MB. Connections, in-flight requests, bodies, and caches are capped in `BUDGET`. Rules run one at a time in a single worker behind a bounded queue, and overload returns 503. `GET /health` checks the process and the database.

Features are folders discovered at build time. They register routes, migrations, services, and rankings with the core.

## Alternatives

- Serverless functions and a managed database: more infrastructure and no fixed ceiling.
- A worker pool: more memory and CPU than a shared host can spare.

## Consequences

- Throughput for rules is one core at most. Heavy or long work needs batching or its own limits.
- One server is a single point of failure, which is acceptable at this size.
- Players will sign in through a user pool used only by Zolvery.

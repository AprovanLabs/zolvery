# 0050. Unhurried tables and a tables service

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Tables assumed everyone plays at once: three minutes a turn before a forfeit can be claimed, invitations that last two hours, and casual matches run between devices. People who pass a link around a chat play over hours or days. Other server features had no way to read a table or hear that a turn passed.

## Decision

A table has a `pace`, `live` by default or `unhurried`. An unhurried table gives each turn three days before the others may claim a forfeit, keeps waiting tables and invitations for seven days, always runs its matches on the server, and counts against a separate, larger cap per player.

`TABLES` in `apps/server/src/tables/events.ts` offers tables to other features. They read a `TableBrief`, which says where a table stands using only what every spectator may know, and hear joins, invitations, starts, passed turns, results, and rematch requests. `GET /api/tables/:id/brief` serves the same brief to clients.

## Alternatives

- Longer limits for every table: players waiting at a live table would be stuck.
- A separate kind of correspondence match: two ways to run one table.
- Letting each feature watch matches itself: each would repeat the access checks and turn detection.

## Consequences

- Previews, notifications, and later chat integrations share one description of a table.
- The host may slow a table down at any time between matches, and speed it up only before others join.
- A match still closes after seven days without a move, which leaves four days to claim a forfeit. A guest's seven days can end mid-match.
- Events live in memory. One in flight during a restart is lost.

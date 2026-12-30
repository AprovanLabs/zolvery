# 0012. Online tables over shared matches

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players want to invite friends to a game, play it live on their own devices, and come back after losing a connection.

## Decision

A table is a row in SQLite that seats players and points at one ordinary server-run match. Actions and moves are HTTP requests. A WebSocket only pushes each viewer their own copy of the table, and sends a fresh one on every connect, so reconnecting needs no replay.

A forfeit ends the match for everyone. `result.forfeit` names the seat and the other seats win. Boards count forfeits only when they declare `forfeits: true`.

When compiling a game, the platform probes each board's `when` with the shapes of daily, solo, and online matches. A board records the kinds it can be reached in, and ranked play is offered only there. A probe that depends on unknown values counts as reachable.

A match that outlives a reset of the leaderboards stays playable. Replacing it takes the same agreement as a rematch. Deleting a game removes its tables.

## Alternatives

- Moves over the socket: a second path beside the one solo matches use.
- Polling alone: slower turns and constant load.
- Continuing without the player who forfeited: every game would need rules for an empty seat.
- Counting every forfeit: scores from a half-played game would distort most boards.
- A new manifest field for where a board applies: authors would repeat what `when` already says.

## Consequences

- Sockets share the connection budget, so their number is capped and clients fall back to polling.
- Authors should check `daily`, `humans`, and `seats` before `state` in `when`.
- Manifests compiled before this change have no `only` and count as reachable everywhere.
- A proxy in front of the server must pass WebSocket upgrades on `/api/live`.

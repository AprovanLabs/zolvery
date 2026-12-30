# 0024. Simultaneous moves on the server

- **Status**: accepted
- **Date**: 2026-12-30

## Context

A game's `turn` may name several seats, as when everyone passes cards at once. Two moves sent from the same observation carried the same sequence number, and the server refused the second. A bot that moved beside others also stopped when the turn then came to it alone.

## Decision

A move with an older sequence number still applies when every move since then came from another seat, each of those seats moved once, and this seat may act now. The rules judge it against the current state. If they refuse it, the answer stays "The game moved on."

A retry is recognized by this seat's first move since that number, so a move that was applied late is not applied twice.

A bot that moved beside others waits only while it could keep moving beside them. Once the turn belongs to one seat, or only waiting bots can act, bots play on.

## Alternatives

- Resending from the client: the refusal would flash, and each client would need the logic.
- A new field marking moves as concurrent: authors would repeat what `turn` says.

## Consequences

- Games where several seats act at once should check each move against the state, since it may arrive after another seat's.
- Turn-based games behave as before for moves sent on one's own turn.

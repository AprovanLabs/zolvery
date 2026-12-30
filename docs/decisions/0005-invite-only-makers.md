# 0005. Invite-only makers and capped AI help

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Open publishing and model-assisted editing both carry costs before the platform has an audience.

## Decision

Anyone can play. Only invited makers can create, publish, or remix games. AI help in the editor is available to makers with a hard cap of $2 a day. Moderators can hide and restore games but cannot edit them. These rules live in `can()`.

## Alternatives

- Open publishing: needs active moderation from the start.
- No AI help: makers would need their own coding agent.

## Consequences

- Opening publishing later is a change to `can()` plus stronger moderation.

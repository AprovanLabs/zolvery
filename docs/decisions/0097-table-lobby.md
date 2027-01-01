# 0097. A lobby built around seats

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Before a game, a table showed its players, link, and settings as one loose list. Computer players were a setting far from the seats they filled, and the start button could sit below the fold.

## Decision

The lobby takes the setup screen's column and reads in one order: where the table stands, the way to invite, the seats, people played with before, settings, and how to leave. The host's start button stays at the foot of the screen.

Seats are one bordered list. The host adds a computer player from an open seat and removes one from its own row, and their difficulty and speed sit directly beneath. `Seat`, `PlayerSeat`, `BotSeat`, `OpenSeat`, `SeatGroup`, and `SeatSection` in `apps/web/src/table/seats.tsx` draw every seat. [In-person groups](2026-12-31-in-person-groups.md) moved the shared ones to `apps/web/src/play/seats.tsx`. A group can carry its own mark, title, and action, so teams are drawn as one group each with the same rows. The arithmetic, including whether inviting or starting comes first, lives in `seating.ts`.

Someone arriving sees who invited them, the kind of table, their seat, and one answer. An invitation sent to them directly can be declined there. A host leaving others behind is told who hosts next. `CopyField` with `share` joins the link to its button everywhere.

## Alternatives

- Two columns on wide screens: more room, but a second layout to keep in step.
- Keeping computer players among the settings: fewer controls in the list, and less obvious.

## Consequences

- The server and its table actions are unchanged. Who sent an invitation comes from the viewer's inbox, since live updates leave it out.
- More than three computer players share one row before a game.

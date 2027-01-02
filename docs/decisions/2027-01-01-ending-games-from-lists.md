# Unfinished games can be ended where they are listed

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Closing a table or forfeiting a game meant opening it first. A solo game left unfinished could only be replaced by starting another.

## Decision

Each listed unfinished game has a three-dot menu, `EndMenu` in `apps/web/src/play/ending.tsx`, built on the shared `Menu` and `Ask` in `apps/web/src/app/ui.tsx`. `Menu` draws the same list as More in the [game bar](2027-01-01-icons-in-the-game-bar.md). It sits beside rows on the setup screen, tables on the home page and `/tables`, and replays in progress on the archive page. Every ending does what the game's own page already did.

- **Tables:** `apps/web/src/table/exit.ts` decides the action, its words, and whether to ask first, for the table's page and the menu alike. Opening the menu reads the table, so the choice fits where it stands now. A forfeit names its match. Inside a chat that hears of forfeits, only the table's page offers them.
- **Local games:** discarding drops the kept game from the device.
- **Ranked solo games:** `POST /api/matches/:id/close` ends the match without a result, as starting another does. `GET /api/games/:slug/unfinished` gives the id, so an old page can't end a newer match. The route refuses daily matches and matches at tables.
- **Replays:** `DELETE /api/games/:slug/archive/:day` closes an unfinished replay and leaves finished ones.
- Discarding a solo game asks first, since it can't be undone.

## Alternatives

- Discarding today's daily game: its attempt is already spent, so closing it would only take away the rest of it.
- Putting each table's way out in `GET /api/tables`: it would widen a list polled often for a menu opened rarely.
- Also leaving the table after a forfeit from a list: it would do more than the same choice on the table's page.

## Consequences

- A forfeited table leaves the list at once. The other players see the result as before.
- Every `HostSource` that keeps unfinished games offers discarding through `Unfinished.discard`.

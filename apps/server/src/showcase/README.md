# Shared entries

Entries of judged boards outside their round. See the [decision](../../../../docs/decisions/2026-12-31-shared-entries.md). Types are in `packages/kit/src/platform/showcase.ts`.

`BOARDS.sharing` (`boards/sharing.ts`) decides what each viewer sees, and `boards/reactions.ts` stores likes, late answers, and arrivals. This feature serves them. `BUDGET.sharing` bounds them.

- `GET /api/entries/:link` returns a `SharedEntry`.
- `POST /api/entries/:link/like` with `{ on }` and `POST .../answer` with `{ value }` need `entry.react`. A caller without an id becomes a visitor.
- `POST /api/entries/:link/arrive` with `{ ref }` counts a visit and remembers whose link brought the caller.
- `GET /api/games/:slug/boards/:board/showcase` returns the best past entries a moderator approved.
- `POST /api/entries/:link/withdraw` lets an author take their entry down for good.
- `GET /api/showcase/review` lists top entries waiting for moderators and the games that take entries. `POST` there approves or leaves out entries.
- `GET /api/games/:slug/boards/:board/sheet?day=` lists one round's entries for moderators, reported ones first.
- `POST /api/games/:slug/pause` with `{ paused }` stops or resumes entries and judging in a game.
- `GET /api/arrivals` gives moderators visit totals.
- `POST /api/matches` with `challenge` plays one entry, and `arrived` passes on links the browser remembers. See [matches](../matches/README.md).
- Previews of `/e/:link` come from [previews](../previews/README.md).

On the web, `apps/web/src/showcase` serves `/e/:link`, offers the linked `challenge` mode at `/play/:slug?mode=challenge&entry=:link`, fills the `board.share` and `board.showcase` slots, and adds the Entries area to moderation. In browser tests, `s.link()` from `e2e/boards-server.ts` gives an author's link and `s.approve()` lets a showcase show a game's entries.

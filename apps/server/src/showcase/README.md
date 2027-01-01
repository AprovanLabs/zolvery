# Shared entries

Entries of judged boards outside their round. See the [decision](../../../../docs/decisions/2026-12-31-shared-entries.md). Types are in `packages/kit/src/platform/showcase.ts`.

`BOARDS.sharing` (`boards/sharing.ts`) decides what each viewer sees, and `boards/reactions.ts` stores likes, late answers, and arrivals. This feature serves them. `BUDGET.sharing` bounds them.

- `GET /api/entries/:link` returns a `SharedEntry`.
- `POST /api/entries/:link/like` with `{ on }` and `POST .../answer` with `{ value }` need `entry.react`. A caller without an id becomes a visitor.
- `POST /api/entries/:link/arrive` with `{ ref }` counts a visit and remembers whose link brought the caller.
- `GET /api/games/:slug/boards/:board/showcase` returns the best past entries.
- `GET /api/arrivals` gives moderators visit totals.
- `POST /api/matches` with `challenge` plays one entry, and `arrived` passes on links the browser remembers. See [matches](../matches/README.md).
- Previews of `/e/:link` come from [previews](../previews/README.md).

On the web, `apps/web/src/showcase` serves `/e/:link`, offers the linked `challenge` mode at `/play/:slug?mode=challenge&entry=:link`, and fills the `board.share` and `board.showcase` slots. In browser tests, `s.link()` from `e2e/boards-server.ts` gives an author's link.

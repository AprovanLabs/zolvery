# Zolvery

A platform where a game is one `game.tsx` file. See `README.md` to run it and `DESIGN.md` for the look.

## Commands

Node 24 and pnpm 9 (`corepack enable`).

- `pnpm check`: lint, types, unit tests, and build. Works offline. Run before every push.
- `pnpm format`: fix formatting.
- `pnpm test:pg`: every server test on Postgres, with `ZOLVERY_TEST_POSTGRES`. Run it after changing SQL or migrations.
- `pnpm e2e`: Playwright against `dist/`. Run `pnpm build` first. Install the browser once with `pnpm exec playwright install chromium`.
- `pnpm ci:local`: every CI job on this machine, with the full browser suite. `--skip <job>` leaves one out.
- `pnpm dev`: web app on 5173, server on 3700.

## Layout

- `packages/kit`: the `zolvery` package. `src/api.ts` is the game contract; `src/runtime` is the engine and host side; `src/platform` holds API types and `can()`; `src/browse` holds catalog search and filters; `src/voice` matches spoken commands to moves; `src/play` holds card, grid, physics, and bot search helpers; `src/ui` holds game components.
- `vendor/`: shared packages as pinned tarballs: the `@aprovan/rules-sandbox` rules engine and `@aprovan/patchwork`, whose `/frame` and `/host` isolate game views.
- `apps/server/src/core`, `apps/web/src/app`: shared foundations.
- `apps/server/src/<feature>/index.ts`, `apps/web/src/<feature>/index.tsx`: features, discovered automatically.
- `games/<slug>`: first-party games, discovered automatically. Adding one needs no edits elsewhere, so tests must not assume the set or count of games. Name its browser test `e2e/<slug>.spec.ts` so CI runs only what a change to the game needs. A `listing.json` describes one for browsing and, in games people share, must declare `playerContent` (`docs/game-tags.md`), and `data/` holds content loaded on demand (`docs/game-data.md`).
- `deploy/`: container image, Compose file, backups, and the list of every setting.
- `marketing/`: makes promo videos and images. Follow [the skill](.agents/skills/marketing-media/SKILL.md) to use it.

## Rules

- One implementation of each idea. Extend a shared primitive before adding a second path, an override, or a special case. Delete replaced code in the same change.
- Add features as new folders. Features talk through `app.services` on the server and slots on the web.
- Authorize with `can()` or `ctx.require()`. Touch the database only through `app.store`. Migrations are append-only. Write SQL and migrations that run on both SQLite and Aurora DSQL (`apps/server/src/core/db/README.md`).
- Run untrusted rules only through `app.rules` or `localRules()`. Mount views only through `GameFrame`.
- Never send a `Match` or its seed to a client. Send the result of `observe()`.
- The server fits in a 200 MB container. Limits live in `BUDGET` in `apps/server/src/core/config.ts`. Bound every cache, queue, and body.
- Bump `RUNTIME_VERSION` when engine behavior changes incompatibly.
- Scripts that publish or deploy dry-run unless given `--yes`.
- Give each new turn-based game a `mini.ts`, which widgets and voice control play through, or say in one line of the pull request why it has none. See [mini mode](docs/mini-mode.md).
- Record lasting decisions in `docs/decisions/YYYY-MM-DD-<slug>.md`. There is no index and no number to claim. To change course, add a record that supersedes the old one.
- This repository is public. Keep secrets and private code out of it.

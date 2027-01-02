# Review

Private games, invitations to them, and review before they are listed. See [decision 0038](../../../../docs/decisions/0038-private-games-and-review.md).

This feature calls `LISTINGS.gate()` from [publishing](../publish/README.md). A server built without it lists games as soon as they are published.

## Access

`can()` closes a `private` game to everyone but its maker and moderators unless it carries `invited`. `gameFor()` in `core/shared.ts` sets that flag through `seenBy()`. Use one of them wherever a caller names a game.

`ACCESS` in `core/app.ts` tells other features who was invited. `onLose` fires when players lose access, and tables use it to remove them.

`REVIEW_LIMITS` in `packages/kit/src/platform/review.ts` caps players per game (25), open submissions per maker (2), and the size of notes, playthroughs, and content. `BUDGET.review` holds the rest, including caps in bytes on the content and playthrough one submission stores. `review_submissions.seq` numbers each game's submissions in the order they were made, which settles ties between those made in the same millisecond.

## Unlisted games

Moderators unlist any listed game with **Unlist** beside the player count on its setup screen, or under **More** in its top bar during a match, and relist it from the notice above the game. They find unlisted games at `/moderation/catalog`, where they can open and relist them and search for a game to unlist. See [decision 0075](../../../../docs/decisions/0075-unlisting-games.md). An unlisted game is `private` and `unlisted`, and `ACCESS` admits no invited players to it. `GET /api/unlisted` lists such games for moderators. `GET /api/shared`, which feeds the home page, leaves out every game a moderator unlisted or hid, so no one's home page shows them or their tables. Makers still find their own at `/make`. See [the decision on where they appear](../../../../docs/decisions/2026-12-31-unlisted-games-in-moderation.md).

The server also holds first-party games whose vote boards show the public freer [player content](../../../../docs/game-tags.md#public-entries) than `ZOLVERY_PUBLIC_CONTENT` allows. They are served the same way, marked `heldForContent`, and listed at `/moderation/catalog` without **Relist**. `POST /api/games/:slug/unlisted` answers 409 to relisting one. While [entry screening](../screening/README.md) guards a held text game, it is marked `screened` instead and can be relisted after a confirmation.

## Checks

`scanGame` in `packages/kit/src/maker/scan.ts` is the stricter tier of `checkGame`, turned on with `scan`. Throw `warn()` from a check to advise without blocking.

`packages/kit/src/view/probe.ts` measures layout inside a frame built with `probe`. `apps/web/src/review/layout.ts` runs it at 360 and 900 pixels, at the start and mid-game. On the phone it also plays the first moves one by one and `packages/kit/src/view/shift.ts` judges whether the main parts stay put. It compares the `Token` and `Figure` pieces of different seats, so a new kind of piece belongs in its list. Findings from the maker's browser are advice only.

## Daily content

`MATCHES.content.hold` keeps uploads for listed games aside and opens a content review. A first submission freezes the content uploaded so far. Approval lists the game with only that content, and anything added since waits for review. [Days added to the archive](../archive/README.md#adding-past-days) go through the same review and stay waiting after their date, since it has already passed.

## Catalog listing

A review of a game carries its `listing` from [discovery](../discovery/README.md). Approving confirms the maker's proposed details in the same transaction, provided `seen` in the decision matches them.

## Storage

Transactions that add an invitation or a submission, or change a game's held content, call `store.guard`, so overlapping ones can't pass a cap or open two reviews of one game. `review_submissions.seq` orders a game's submissions made in the same millisecond. The hourly cleanup of stale held content takes one game per transaction.

## API

Types are in `packages/kit/src/platform/review.ts`.

- Invitations: `GET` and `POST /api/games/:slug/invites`, `POST .../link`, `POST .../:player/remove`
- Joining: `GET` and `POST /api/join/:token`, `POST .../guest`, `GET /api/shared`, `POST /api/shared/:slug/leave`
- Makers: `GET /api/maker/reviews`, `GET /api/maker/games/:id/review`, `POST .../scan`, `/submit`, `/withdraw`, `/unlist`
- Reviewers: `GET /api/review[/:id]`, `POST /api/review/:id[/scan]`, `POST /api/games/:slug/delist`, `GET /api/unlisted`, `POST /api/games/:slug/unlisted`

With `ZOLVERY_DEV=1`, `POST /api/dev/list/:slug` lists a game without review. `publish()` in `e2e/people.ts` uses it, and `release()` leaves a game private.

## Web

`apps/web/src/review` serves `/join/:token`, `/review/:id`, and `/review/submit/:id`. It lists submissions at `/moderation/reviews`, where `/review` leads, and fills `home.sections`, `game.notice`, `game.share`, `editor.publish`, and others. Fill `review.panel` to show reviewers more about a submitted game, and `review.submit` to ask makers for more when they submit. `Feature.unlisted` supplies the private games of `GET /api/shared` to lists on the home page.

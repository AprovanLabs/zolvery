# Publishing

Drafts, previews, publish checks, versions, and remixes for makers' games. The feature wraps `app.catalog`, so listed games appear beside first-party ones. The [review](../review/README.md) feature keeps new games private until a moderator approves them.

Moderators and Zolvery Max subscribers who aren't invited makers may keep up to 20 private drafts and remix games. Subscribers are also limited in builds. Publishing stays with invited makers.

## Use it from another feature

List `publish` in `after` and get `PUBLISHING` from `service.ts`, or look it up with `app.services.find` at request time. Callers check `can()` themselves.

- **AI help:** `draft(id)`, `create`, `save`, and `remove` handle drafts. `check(owner, files)` runs the publish checks on proposed files and `preview(id, files)` builds them. `previewRules(id, key)` returns the rules kept for a preview with a [mini view](../../../../docs/mini-mode.md#in-the-editor).
- **Other features:** `onPublish(fn)` runs inside the transaction that makes a version live, with the previous version and whether boards were reset. `addCheck` adds a publish check, which also receives the owner's id and a `meter` to run rules through.
- **Moderation:** `setHidden(slug, hidden)`. A maker can't publish or delete a hidden game.
- **Listing:** `LISTINGS.listedAt(slug)` says when a maker game was listed, or null while it is private. `onChange(fn)` runs inside the transaction that lists or unlists one. Listing starts leaderboards fresh. `catalog.list()` omits private games, and `catalog.get()` returns them marked `private`, so use `gameFor()` for anything a caller names. Files of unlisted versions have expiring addresses from `catalog.files`.
- **Unlisting:** `LISTINGS.setUnlisted(slug, on)` takes any listed game out of the catalog without changing its listing or firing `onChange`. The game is then served as private and marked `unlisted`. `withheld(slug)` gives what `can()` needs for it, and `onUnlist(fn)` hears of changes. See [decision 0075](../../../../docs/decisions/0075-unlisting-games.md).
- **Held games:** first-party games for which `publicContentExceeds()` is true under `ZOLVERY_PUBLIC_CONTENT` count as unlisted too, and carry `heldForContent`. The set comes from the build at startup and is never stored, so changing the setting and restarting brings the games back. `setUnlisted()` refuses to relist one. See [the decision](../../../../docs/decisions/2027-01-01-held-public-content.md).
- **Released games:** under `limited`, while `SCREENING.guards()` covers a held game, it carries `screened` in place of `heldForContent` and `setUnlisted()` can relist it. `released_games` remembers that. The game is held again while screening doesn't guard it, and `onUnlist` hears of that outside a transaction. See [entry screening](../screening/README.md).
- **Stats:** `game(idOrSlug)`, `games(owner)`, `release(version)`, and `onRetire(fn)`.

## Time for checks

A game's checks may spend `BUDGET.compile.checkMs` running its rules. Time spent waiting behind other runs doesn't count. Checks run through `app.rules.behind()`, so live moves go first while checks keep a third of the worker's time. If waiting stretches the checks past `checkWaitMs`, they fail as busy and the caller gets a 503 to retry. The extra checks before review and the replay check count time the same way. See the [decision](../../../../docs/decisions/2027-01-01-fair-check-budget.md).

## Matches and leaderboards

Old versions stay readable through `app.catalog.rules(version)` and `frame(version)` until the game is deleted, so open matches finish on the version they started with.

Leaderboards carry over between versions by board id. `reset: true` on `POST .../publish` calls `BOARDS.reset` for every board any version of the game declared, in the same transaction. Matches open at that moment can finish but don't count, and players who come back get a new match and any daily attempt back. At an online table, players choose whether to finish or start over. Making an older version live keeps the boards.

A board whose results can't be compared with earlier ones starts fresh by itself, on publish and when an older version goes live. `boardChange` decides: a changed kind, ranking, `order`, source, tiebreak, vote range, style, or tally. Other boards carry over, and open matches stop counting as after a reset. The server remembers each board's definition even while a version omits it. The editor warns beforehand, and responses list `restarted` boards. Publish checks refuse rankings that `BOARDS.unknown` reports.

Deleting a game, or its maker's account, closes its open matches and online tables and removes its daily content.

Files in the `published` storage folder (`DATA_DIR/published` by default) that no version uses are removed after each deletion, at startup, and hourly. A new column that refers to such a file must be added to `used` in `db.ts`. Preview frames in the `previews` storage folder, and the rules kept beside those with a mini view, last an hour, go with their game or maker, and aren't backed up.

## Storage

- `onPublish`, `onRetire`, `onChange`, and `onUnlist` run inside a transaction that may run more than once. Keep them to database work and put the rest in `store.afterCommit`.
- Listing dates and whether a version's files are public are remembered in memory (`memo.ts`, sized by `BUDGET.review.remembered`), as is the set of unlisted games. Every transaction that changes them calls `db.changed()`, which drops them after the commit. Reads inside a transaction go to the database. `LISTINGS.listedAtAll(slugs)` answers for many games at once.
- The caps on games per maker and on unlisted games are guarded with `store.guard`.
- When deleting an account is too large for one transaction, its games are removed one at a time.

## API

Types are in `packages/kit/src/platform/editor.ts`.

- `GET` and `POST /api/maker/games`
- `GET` and `POST /api/maker/games/:id`, `GET .../icon` for the draft's icon, then `POST .../preview`, `/check`, `/publish`, `/delete`. `POST .../mini/:preview` is served by widgets.
- `GET .../versions[/:number]`, `POST .../versions/:number/live`
- `GET` and `POST /api/remix/:slug`, `GET /api/maker/types`

## Web

`apps/web/src/editor` serves `/make` and `/make/:id`. Fill the `editor.assist` slot for a pane beside the preview and `maker.start` above the list of games, with `Feature.assists` saying when they apply. Fill `editor.panel` for a section beside versions, `editor.publish` for one in the Publish panel, `maker.game` for detail on a row of My games, and `maker.actions` for a control beside it.

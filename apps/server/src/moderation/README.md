# Moderation

Signed-in players report games, leaderboard entries, other players, and their profile pictures. Moderators review reports at `/moderation` and hide or restore what they concern. They can also [unlist any game](../review/README.md#unlisted-games) for a while.

## Reports and hiding

- Reports about the same target form one case. A player has one open report per target and sends at most 20 a day. Closed reports are deleted after 90 days. Each report in `mod_reports` has its own `id`.
- The limits on reports and blocks are checked under a `guard` in the transaction that adds one, so requests sent together can't pass them. A guest's report counts once against the shared limits even when its transaction runs again.
- Closing reports, the hourly sweep, and clearing a deleted player's rows when there are too many for one transaction all work in batches of `BUDGET.db.batchRows`.
- Hiding closes the open reports. Moderators can also hide something nobody reported. Entries are hidden from the options menu on a leaderboard row or ballot card, and appear in the same list.
- A hidden player loses their public profile, profile picture, results, and games, leaves every online table, and can't play ranked or online, vote, report, rename themselves, change their profile picture, or make games. `can()` enforces this through `actor.hidden`.
- A [profile picture](../pictures/README.md) is reported from its owner's options with the target `{ kind: 'picture', picture }`, which names one upload. Hiding it, which the app calls removing, takes it out of view and keeps its owner from adding another until a moderator restores it. A case about a picture its owner has since replaced or removed shows that it is gone.
- [Guests](../auth/README.md#guests) can be reported, blocked, and hidden like anyone else. They may report players, their pictures, and [private games](../review/README.md) they joined, and block players, within the caps in `BUDGET.guests`. Their reports go with them when they expire or are deleted, and reports they made move to an account they create or sign in to. Signing in to an existing account drops reports about that account and open reports about anything it has an open report on. The host of a table can remove a guest from the same menu.
- Example entries from a game can be reported and hidden like any other. They have no player.
- First-party games and moderators can't be hidden.
- A maker can report a suggestion from [AI help](../assist/README.md) with the target `{ kind: 'ai', job }`. The report keeps a copy of the request and up to 8,000 characters of the model's answer. Only that maker saw it, so moderators review and close the case.

## Email alerts

With [email](../mail/README.md) on, a new report sends an email to `ZOLVERY_REPORT_EMAIL`. Without that setting alerts are off. See the [decision](../../../../docs/decisions/2026-12-31-report-alerts.md).

- The first report after a quiet hour is sent at once. Reports in the hour after an email wait and go together in the next. Reports closed meanwhile are left out. The limits are in `BUDGET.reportAlerts`.
- The email counts reports by kind and reason and links to `/moderation`. It holds no names, notes, or content.
- `mod_alerts` remembers the newest report covered, so waiting reports survive a restart. The first email after turning alerts on covers every open report.
- A failed email is logged and tried again after five minutes. Each failure in a row doubles the wait, up to an hour. Reporting never waits for email.
- Other features send news to the same address through `ALERTS` in `alerts.ts`. Call `watch()` in `onStart` with a topic whose `news()` returns counts only. Each topic is paced on its own and remembered in `mod_alert_topics`. [Suspensions](../consent/README.md#suspension) and [entry screening](../screening/README.md#moderation) use this.

## Judged entries

Entries of [judged boards](../matches/README.md) get more. `BOARDS.oversight` (`boards/oversight.ts`) holds the rules and `BUDGET.judging` the limits. See the [decision](../../../../docs/decisions/2026-12-31-moderating-judged-entries.md).

- A report hides the entry from its reporter on ballots, in deals, in results, and behind links.
- Reports weighing at least 3 and a tenth of the people who saw the entry hold it. Accounts under three days old count half. A held entry's `Subject` has `held`, and its reports stay open. Dismissing them puts it back for good, and so does restoring it after hiding.
- Authors withdraw their own entry through the [shared entries](../showcase/README.md) routes. That closes its reports.
- Hiding a player removes their votes from open rounds for good.
- [Entry screening](../screening/README.md) can hold an entry before anyone sees it. Those wait at `/moderation/entries`.

## Blocking

Blocking removes a player's profile picture, results, ballot entries, and games from what the blocker sees, and keeps the two apart at [online tables](../tables/README.md) and in invitations. Blocking someone during a shared match forfeits it for the blocker. A player can block up to 500 others. On a judged board, a judge can block an anonymous author with `POST /api/blocks` or `block` in a report. Until that round's results are out, the list shows an alias marked `anonymous` and the block applies only to boards. Ballots don't mark examples, so blocking one there looks the same: it keeps that example from the blocker and stays in the list until results come out. Other ballots refuse such blocks, because the block list would name the author.

## Use it from another feature

- `PLAYERS.onHide(fn)` runs inside the transaction that hides or restores a player. `PLAYERS.names` leaves hidden players out.
- `blockedBy(app, viewer)` from `core/app.ts` returns the players a viewer blocked. Use it wherever one player's content reaches another. Pass `true` as its third argument only where entries are shown, to include blocks of anonymous authors.
- `playerContentWithin(game)` from `zolvery/platform` says whether a game is known to carry nothing players wrote, drew, or built. See [player content](../../../../docs/game-tags.md#player-content).
- `BLOCKS.apart(a, b)`, `BLOCKS.apartFrom(player)`, and `BLOCKS.onBlock(fn)` suit shared spaces. List `moderation` in `after` to subscribe. `onBlock` doesn't hear blocks of anonymous authors. Pass `{ late: true }` to hear one that took effect before it is lifted.
- A custom ranking supports moderation with `find`, `hide`, and for votes `owner` and the `skip` argument of `ballot`. Only the built-in rankings drop a hidden player's results.

## API

Types are in `packages/kit/src/platform/moderation.ts`.

- `POST /api/reports`
- `GET /api/blocks`, `POST /api/blocks`, `POST /api/blocks/:player`
- `GET /api/moderation`, `POST /api/moderation/:key`, `POST /api/moderation/act`

## Web

`apps/web/src/moderation` fills `game.about`, `board.entry`, `table.player`, `assist.suggestion`, `profile.actions`, `profile.section`, `account.links`, and `account.section`. Its dialog lives in `app.overlay`, so it survives the row it was opened from. The moderation page has one area for each kind of work: reports at `/moderation`, then `/moderation/reviews`, `/moderation/entries`, `/moderation/puzzles`, `/moderation/feedback`, `/moderation/catalog`, and `/moderation/settings`. Features add a section to an area through `Feature.moderation`, and `waiting` there counts what needs a moderator. Sections are built from `apps/web/src/app/manage.tsx`. See [decision 0083](../../../../docs/decisions/0083-moderation-areas.md).

The privacy page is `apps/web/src/privacy`. Update it when a feature keeps or shares new data.

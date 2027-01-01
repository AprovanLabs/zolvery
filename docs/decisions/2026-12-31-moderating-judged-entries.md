# Reports hold judged entries, and moderators approve showcases

- **Status**: accepted. Extends [judged rounds](2026-12-31-judged-rounds.md) and [shared entries](2026-12-31-shared-entries.md).
- **Date**: 2026-12-31

## Context

Judged boards deal players' text and drawings to strangers, and showcases put the best of them in front of everyone. A reported entry stayed in circulation until a moderator looked, its reporter kept seeing it, anonymous authors couldn't be blocked, authors couldn't take an entry down, and a hidden player's votes kept counting.

## Decision

- Reporting an entry on a judged board hides it from the reporter at once, everywhere entries appear. "Personal information" joins the reasons.
- Enough reports hold an entry out of sight until a moderator decides: at least three, and a tenth of the people who saw it. Reports from accounts under three days old count half. The reports stay open. Dismissing them puts the entry back and keeps later reports from holding it.
- A judge may block an anonymous author. Until results are out, the block list shows "A player you blocked" under an alias, and the block applies only to boards, so nothing else gives the author away. Ballots don't mark [examples](2026-12-31-examples-for-every-prompt.md), so blocking one looks the same until results come out. Then that block leaves the list and the example stays away from the blocker.
- Authors may withdraw their own entry. Its content, secret, and key are erased and its reports closed. The empty row stays, so the place in the round stays used.
- Hiding a player removes their votes from open rounds for good.
- A showcase shows only entries a moderator approved. The three best of each recent round wait in a new moderation area, `/moderation/entries`, which also lists every entry of one round and can pause a game.
- Pausing a game stops new entries, ballots, deals, and shared links into open rounds. Players can still play.
- Holds and withdrawals are further values of `hidden`, so every query that shows entries skips them. Reports, reviews, and blocked examples are rows in `board_reactions`, and a pause is a reserved row in `board_epochs`. Only blocks needed new columns, both nullable.

## Alternatives

- An outside service to screen drawings: it misses hate symbols and sends players' work to a third party.
- Holding on a fixed number of reports: a few friends could bury a rival in a large round.
- Applying an anonymous block everywhere at once: a vanished profile picture or table seat would name the author.
- Showing top entries until someone reports them: a showcase is the platform's own recommendation.

## Consequences

- Showcases stay empty until a moderator approves entries.
- An entry finished while its game is paused is dropped.
- Restoring a hidden player doesn't bring back their votes in rounds that were open.
- A match already dealt an entry keeps it after the entry is held or withdrawn.
- Vote boards without a style keep their old rules.

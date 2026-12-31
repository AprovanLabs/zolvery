# 0089. Player names shown once

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Most games for several players named an opponent in `Seats` and again in the body: "Bot is playing…", under every card of a trick, on tags, and in labels. Some showed one name four or five times at once.

## Decision

`Seats` is the one place players are named. While it is on screen, the kit spares names elsewhere:

- `Status` and `Heading` drop the name from a closing waiting line ("Ada is playing…" reads "Waiting…", "Ada is bidding…" reads "Bidding…"). `Seats` lights that seat unless the game chose whom to light.
- `SeatTag`, `Trick`, and `Scorecard` columns show a seat's mark, its color and the shape `Token marked` uses. `Seats` shows the same marks once any are in use. Screen readers still hear the name.
- `Status`, `Heading`, and `Text` join two sentences about the same player and turn a repeated possessive into "Their".
- `useTable()` adds `them` and `their` for a lone opponent. `Seats` takes `names` for tables whose places aren't the match's seats.

The layout checks warn when the body repeats a name `Seats` shows. Views without `Seats`, including hidden-role games, keep their names.

## Alternatives

- Changing what `useTable().name` returns: games compare and build labels from it, and it runs before `Seats` mounts.
- Rewriting every name in the page: too likely to break sentences and custom layouts.

## Consequences

- Existing and generated games repeat fewer names without edits. Games that draw their own labels move to `SeatTag`.

# 0056. One prompt and a private panel in hidden-role views

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Games built on the hidden-role pieces ([0049](0049-hidden-role-games.md)) spread their instructions between a header and a status line, mixed private knowledge in with public facts, and kept full grids of past rounds in view. Players found it hard to tell what they saw and what to do, and remembering what others did is part of the fun.

## Decision

`RoleHeader` takes a `prompt`: one sentence saying what to do now or what the table is waiting for. It is the headline and the view's status, so `Controls` carries no status of its own. `news` is one brief line about the latest event.

Everything private shares one look, a dashed outline and a lock. The role, its goal, and its secrets sit in a panel marked "Only you see this". `Private` frames other private content, and a `Roster` seat's `secret` marks private knowledge about one player. Seats carry about one short line each.

`VoteHistory` and anything in `GameRecord` show only once the match is over. A game where past rounds are central may offer `record: recordSetting()`, off by default. Reference such as the roles in play folds into `Reference`.

The same holds for maps: who laid or searched each square shows only for recent moves until the end. Where a later vote depends on what happened, a view may keep one short reminder, such as the tricks that tipped or how many beacons each player found.

## Alternatives

- A record folded behind a button during play: opening it becomes the expected way to play.
- No record at all: players enjoy looking back once roles are revealed.

## Consequences

- Rules and bots are unchanged, so bots still weigh every past round.
- A `RoleHeader` without `prompt` keeps its title as the headline.

# 0049. Shared pieces for hidden-role games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Mafia carried its own code for dealing secret roles, hiding them per seat, collecting votes, composing statements, and weighing suspicions in its bot. Further social deduction games need the same, along with team proposals, cards revealed without their owners, and a record of past votes.

## Decision

`packages/kit/src/play/roles.ts` holds the rules side. `hiddenRoles` declares each role's side and what it learns of others, and returns a `Cast` that deals roles, builds what one seat may see, and awards a win to a side. Secret choices are `Ballot`s, revealed by seat with `votesBySeat` or shuffled with `anonymousVotes`. `deduce` weighs every possible hidden side against clues about single seats, pairs, and groups.

`packages/kit/src/ui/council.tsx` holds the view side: `useCover` and `RoleHeader` for a role the player can cover, `Roster` for the players, `Talk` for composing a statement, `VoteButtons`, `Reveal` for secret cards, `VoteHistory` for past proposals and votes, and `Council` to set that record beside the table on wide screens. Art may be a `Figure` name or the game's own drawing.

Discussion stays inside the game as structured statements, one per player per phase, with `discussionSetting` offering talk out loud instead. Free text stays out: computer players can read fixed choices, and players share only their moves. Mafia now uses these pieces and plays as before.

## Alternatives

- A table chat with free text: computer players couldn't read it, and it would need moderation.
- A fixed engine for phases and roles: games differ most in exactly that.
- A written log of rounds: a grid of players and rounds is quicker to scan and fits the house style.

## Consequences

- `castVote` changes its list in place, like `raceTurns`.
- `deduce` enumerates every possibility, so it suits tables of about a dozen seats.
- Such games declare `serverHosted: true` ([0046](0046-server-hosted-games.md)) to keep hidden roles off players' devices.

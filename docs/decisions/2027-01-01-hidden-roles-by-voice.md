# Hidden-role games by voice

- **Status**: accepted. Extends [voice control](2027-01-01-voice-control.md) and [hidden-role games](0049-hidden-role-games.md).
- **Date**: 2027-01-01

## Context

Hidden-role games share a table of players, a secret role, statements, and votes. None of the nine party games of this kind had a mini view, so none could be played by voice. Their turns are mostly a choice of player, but some statements join several parts and some turns pair a place with a player or a false report.

## Decision

- `miniCouncil()` in `packages/kit/src/mini/council.ts` builds the view, the votes, and the statements. Games supply their roles, facts, and moves.
- These games use ordinary mini views, so they also play in widgets at their usual table size.
- A single statement is one command. A statement of several parts, or a turn of several steps, is gathered in the draft and then sent as one move.
- A vote for a player asks for confirmation. Teams are never suggested.
- Descriptions hold only what the full game shows. Past rounds are told only when the record setting is on or the match is over.
- `useCover()` without arguments keeps the cover in the same draft, so hiding a role by voice hides it on the board too. Where the moves would reveal a role, a covered view offers only the way to show it, for every role.

## Alternatives

- Listing every combination of a statement or a turn: the lists outgrow what voice control takes.
- Suggesting the truthful report or a likely team: that would advise the player.
- A separate voice-only view for each game: these tables fit a widget, and existing drafts cover turns of several steps.

## Consequences

- No rules change.
- A role hidden in the full game stays hidden when the match is reloaded.
- Speaking a secret move aloud gives it away to anyone in the room.

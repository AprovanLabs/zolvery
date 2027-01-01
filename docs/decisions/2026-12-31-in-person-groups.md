# In-person groups chosen on the setup screen

- **Status**: accepted. Extends [0084](0084-party-kit.md) and [0098](0098-teams.md), and replaces the group size of [0063](0063-specific-tags.md).
- **Date**: 2026-12-31

## Context

Each party game drew its own screen for choosing players, teams, and options, after the platform's setup screen had been skipped. The platform saw one seat, so these games read "1 player" unless a listing repeated their range by hand. Nobody could join or leave a game under way, and the next game forgot everyone's names.

## Decision

- A game declares `group`: how many people play, the ways they may keep score, and how many teams. The engine still runs one seat. The chosen `Group` travels with the match and reaches the rules as `ctx.group`.
- The setup screen asks for scoring, teams, and players with the same rows as every other setting, and remembers them. `partyGame` turns its `options` into ordinary settings.
- Teams are the teams of [0098](0098-teams.md): the same names, colors, limits, and declaration. `group.split` gives each player's team, so teams may be uneven, with at least two players each. `runtime/teams.ts` holds how both kinds are arranged: players are dealt alternately, a newcomer joins the smallest team, shuffling keeps each team's size, and a move that would break a team's limits trades places with the last player on the other team. The server applies the same `shuffleTeams`, `mustTrade`, and `moveToTeam` at tables.
- `apps/web/src/play/seats.tsx` draws seats and teams for the lobby and the setup screen alike: `Seat`, `OpenSeat`, `SeatGroup`, `SeatSection`, `TeamSection`, `MoveButton`, and `RemoveButton`. Whoever holds the device arranges teams as a host does at a table.
- What follows from one shared device stays in `group.tsx`: typed names, a chosen number of players and teams, uneven teams with their sizes shown, and changes during a match that are saved together. Switching oneself, choosing whom to trade with, host permissions, and computer players stay with tables.
- Teams list no players until someone chooses Add names, the same control that opens names in other groups. Such a group has an empty `players` list, as an `open` group does, and `takerName` gives the team alone. Turns and scores belong to teams either way, so names can be added or removed during a match. Groups scored per player keep one entry per player, since each holds a score, and fall back to "Player 1".
- A game with `group.change` lets players join, leave, rename themselves, and switch teams during a match, from Players in the top bar. The change is the reserved move `regroup`, so saved matches and replays carry it. `hold` says why a change must wait, and `anytime` lists settings that may change too. Scoring and the number of teams stay fixed.
- A group that always plays together declares `coop: true`, as [cooperative games](2026-12-31-cooperative-games.md) do, and its outcome is worded for several people.
- Each player has an id that is never reused. `PartyRoster` keeps the turn, and `regroup` carries scores and turns across a change.
- `playersOf(manifest)` in `zolvery/platform` is the one answer to how many people play a game and how. The catalog, filters, search, setup, details, review, and link previews read it. `seats` stays an engine detail. `GameMeta.group` is gone.
- In-person games read "In person · Team · 2–8 players", or "Group" without teams. Search finds them by the words of the `in-person` and `teams` tags even when untagged, and finds any game that declares `teams` by the latter.

## Alternatives

- One seat per player with pass and play: seats are fixed for a match, cap at 12, and bring online tables, bots, and hand-over screens these games don't want.
- Keeping setup inside each game: every game would draw it again, and the platform would still guess the count.
- A separate switch for in-person play in the filters: the `in-person` tag already offers it.

## Consequences

- Games with a `group` are casual and local: no daily match, leaderboards, real-time play, or online tables.
- Recorded playthroughs for review drop typed names.
- Games published with the earlier `RosterSetup` and `readRoster` keep working, and need updating before they are built again.
- The rules dialog explains changing players for every such game, so `rules.md` needn't.

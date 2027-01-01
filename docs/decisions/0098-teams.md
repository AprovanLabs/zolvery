# 0098. Teams chosen before a match

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Partnership card games and team sports put several people on one side. The platform knew only seats: lobbies couldn't group players, a shared win read as a tie, and a forfeit gave the win to the forfeiter's teammates too.

## Decision

- A game declares `teams`, a count or a list of names. Seat `n` plays for team `n % count`, which is how partnership games already seat partners.
- Only seat counts that divide evenly are played. `seatCounts`, `seatsFit`, and `seatsFor` answer which.
- Choosing teams at a table only arranges seats. Matches, replays, and the game's own rules carry nothing new. `lineup` in `zolvery/platform` arranges them for the server and the page alike.
- Anyone may switch teams, and the host may move others or shuffle. Moving to a full team trades places.
- At casual tables of a game with bots, bots always fill empty seats, so any number of people can split up as they like. Elsewhere teams stay even.
- A full live table waits for its host, so the last to join can choose. Rematches keep teams and rotate seats within each.
- `seatColor` gives each seat its team's color, so every kit component matches the lobby.
- One person playing a real-time team game alone gets its fewest seats. More seats are for more people.
- When exactly one team wins, `won` is true for each of its seats and the result reads as a team win. A forfeit gives the win to the other teams, and only they may claim one.
- Real-time matches relayed through the server get a larger budget with more than two people. `relayPace` sets the rate for both sides.

## Alternatives

- Passing each seat's team into `setup`: it allows uneven teams, but every match record, replay, and device protocol would carry it.
- Bots off by default: two friends would have to find a setting before they could team up.

## Consequences

- Teams declared with `teams` are always on and the same size. Hidden or uneven sides stay inside a game's rules.
- `teamOf`, `teamSeats`, `teamWins`, and `winningTeam` also accept a list giving each seat's team, and `TeamSection` draws teams apart from a table. Teams that are optional or uneven can build on these, as [in-person groups](2026-12-31-in-person-groups.md) do.
- A game with teams has no daily match.

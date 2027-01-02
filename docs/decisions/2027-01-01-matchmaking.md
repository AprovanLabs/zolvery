# Players can look for others to play with

- **Status**: accepted, behind the `zolvery-matchmaking` flag.
- **Date**: 2027-01-01

## Context

Online tables needed someone to invite. Few people play at the same moment, so a queue for each game would rarely fill.

## Decision

One shared search covers every suitable game. Players pick several games or any game, and the server seats those whose wishes overlap. [Finding players](../matchmaking.md) describes it.

- Any game is the default. Games, player count, length, and ranked play are firm. Skill is what players say of themselves and widens as they wait.
- Only accounts take part, and only in first-party games the phone apps offer. There is no chat.
- A live match needs everyone's acceptance within 30 seconds. A turn-based match starts at once, since its players may be away.
- A matched table is an ordinary table with no host and no way in for others. Its matches run on the server, so strangers never connect to each other's devices. This is an exception to live casual matches defaulting to direct play.
- Searches are stored in the database and matched in memory by the one server process. Pages ask for news every few seconds.

## Alternatives

- A list of open tables: it shows strangers' names to everyone and splits few players across many tables.
- A rating for each game: most players have too few matches for one to mean anything.
- Direct play between matched players: it would show each player the other's IP address.
- A socket for news: tables share a small budget of sockets, and a few seconds' delay doesn't matter here.

## Consequences

- Matched live games use the rules worker and, under paid plans, a daily allowance.
- Matching in memory assumes one server process.
- People matched once can later invite each other like any recent opponents.
- Turning the flag on in production needs the app stores' listings and review notes updated first.

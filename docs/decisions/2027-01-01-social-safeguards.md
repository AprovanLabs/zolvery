# Matched strangers don't become contacts

- **Status**: accepted. Supersedes the line in [Players can look for others to play with](2027-01-01-matchmaking.md) that lets matched players invite each other later.
- **Date**: 2027-01-01

## Context

Sharing one match made two players contacts. After a matched game, either could invite the other to any table, including private games and games with free text, or to a private game of their own. Anyone could also send a friend request to a known display name.

## Decision

- Matches at matched tables are marked, and `MATCHES.partners()` leaves them out. Every list of recent co-players reads that one function, so invitations to tables and private games and friend suggestions all follow.
- Rematches at the same table stay, since everyone there has to agree.
- A player can turn friend requests off. New requests are then refused openly, and waiting ones are declined.
- The sign-up checkbox says "I'm 13 or older", which the terms already require.
- [Finding players](../matchmaking.md) offers only games that declare no [player content](2027-01-01-player-content.md).

## Alternatives

- Allowing invitations only to games matchmaking offers: more rules, and strangers could still keep reaching each other.
- Accepting requests silently while they are off: it stores unwanted requests and leaves senders waiting.

## Consequences

- A matched opponent can still send a friend request from a profile. It needs approval, and turning requests off stops it.
- Players who met by choice as well, or who are friends, invite each other as before.

# Real-time games join matchmaking through the server

- **Status**: accepted. Amends [matchmaking](2027-01-01-matchmaking.md), [0069](0069-realtime-multiplayer.md), and [0098](0098-teams.md).
- **Date**: 2027-01-01

## Context

[Finding players](../matchmaking.md) left out real-time games, which only players' devices can run. Between strangers, a host who hid their tab froze the game, nobody could claim a win from an absent player, and a modified host could write any text on the result screen.

## Decision

Every competitive real-time game without [player content](2027-01-01-social-safeguards.md) is offered at once, under the same `zolvery-matchmaking` flag, which [reaches the website alone](2027-01-01-web-only-flags.md) for now.

- Players opt in. A search for any game leaves them out unless asked.
- Matches are casual and pass through the server's existing relay. Devices never connect directly, so the promise that strangers don't see each other's IP address holds.
- Two people play. Bots fill the rest. In simulation at 120 ms round trip, four and six people still saw the puck corrected 1.6 and 2.7 times as far as two, and cost 2.5 to 3 times the traffic.
- The server decides who is absent from what it sees itself, and ends matches that stall. Only winners survive from a reported result.
- These matches are marked as matched like any other, so strangers don't become contacts.
- One cap on matches at once protects the server. There is no metering, staged rollout, or cooldown.
- Guests on relayed links send inputs up to 20 times a second (`relayInputPace`), or 15 in larger matches, at every table. Inputs are small, and sending them sooner cut corrections of a player's own skater in Hockey by more than half.

## Alternatives

- A TURN relay: shorter paths abroad, but a vendor, a secret, and no hard spending cap.
- Direct play: it shows each player the other's IP address.
- Running these games on the server: needed for ranked play, and far beyond its budget.

## Consequences

- Each match holds two of the server's 120 table sockets and about 25 KB a second.
- A modified host can still report a false winner. These results count for nothing.
- Players far from the server may find play laggy.
- Before an app gets the flag, notes for its review that say matched games run on the server should say they run on or pass through it.

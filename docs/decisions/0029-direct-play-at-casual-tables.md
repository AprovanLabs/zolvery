# 0029. Direct play at casual tables

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players want to invite friends and play directly between their devices. The previous site used a public PeerJS broker, sent the full state to every peer, and trusted scores from clients. A device that runs a match can read hidden hands and the seed, and can make moves for other seats.

## Decision

Tables come in two kinds. Casual tables, the default, let one player's device run the match over WebRTC data channels, unless the table's host keeps them on the server. Ranked tables stay entirely on the server. Casual results stay off leaderboards and public profiles.

Direct play sits behind the existing table and `MatchHost`. Every game with tables gets it unchanged.

Our server introduces devices over the existing socket and HTTP API, and only between the chosen host and seated players. It accepts descriptions for data channels only. Browsers use a public STUN server, Cloudflare's by default, to learn their address. There is no TURN relay.

The server remains the referee. It chooses the host, gives each handover a new term, and replays every move the host commits. It alone decides the result. The host sends each player only their own view, and both ends validate and bound every message.

Each player falls back to the server on their own. Moves that reach the server are relayed to the host. A silent, failing, or absent host is replaced from the server's copy, and the server runs the match when no device can. Leaving during a match is still a forfeit.

Casual tables may fill seats with the game's bots. Server and host share the code that plays them. Both stop after 50 bot moves in one go. If only bots can act then, as when every person is out, the server takes the match back and plays on in the background until a person may act, the match ends, or 1000 bot moves in a row close it.

The host of a casual table may have the server alone run it. Bots still play there, and no device receives the full state. In a game that hides information, direct play can't be turned on after others have joined. The table explains this tradeoff beside the choice.

Invitees need an account. Joining puts a name in front of others and can expose an IP address, so it needs the age check, the terms, and blocks that come with an account. Guests may watch, and signing in returns them to the table, where they choose to join. Players can also invite people they have played with.

Players are told before joining that others can see their IP address, and can turn direct connections off.

## Alternatives

- Ranking direct matches: replay proves moves legal, but not that the host kept secrets or that each player made their own move.
- No server copy: handover and fallback would depend on trusting a device.
- Signing each move with a player's key: it would stop forged moves but not peeking.
- Ranked by default: most tables are among friends, and few would find direct play or bots.
- Server-run by default for games that hide information: card games are the main use for direct play, so the choice is offered and explained instead.
- Bots at ranked tables: results against bots would mix with results against people.
- Playing every bot move inside the request: a long run would outlast request and relay timeouts.
- Anonymous guests: no age check, no accepted terms, and blocks anyone could evade.
- A TURN relay: another service to run, when the server path already works.

## Consequences

- The server still runs every move, so direct play saves it no work.
- Over time any player at a casual table with direct play may host and so receive the full state. Turning off one's own direct connection doesn't prevent that.
- A host can show a false view for a while or play for others. The harm ends with that match.
- Players who want leaderboard results choose Ranked once; the browser remembers it.
- Invitations reach only players who have Zolvery open.

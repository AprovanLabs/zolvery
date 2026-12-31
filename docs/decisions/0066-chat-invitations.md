# 0066. Invitations that start the game

- **Status**: accepted. Amends [0050](0050-unhurried-tables.md) and [0059](0059-ios-prototype.md).
- **Date**: 2026-12-30

## Context

Inviting someone over chat meant opening a table, copying a link, waiting for them to join, and in games for more than two coming back to start it. The switch that chose slower play, "Take your time", didn't say what it changed.

## Decision

Players choose between **Live** and **Turn-based** with two icon pills. The API still calls the second `unhurried`. Live tables work as before.

A turn-based table opened from the web app or the iMessage prototype is an invitation. `OpenTable.players` says how many people its first match is for, and that match starts as soon as the last of them accepts. The host picks the number up front and may change it, or start early, while the table waits.

In a casual two-player invitation to a public game, the match begins at once when the host has the first turn. The other seat is held open, and whoever accepts takes it through `Matches.take`. The host may also send the invitation before moving. Everywhere else the table waits and starts on acceptance.

One button sends the invitation through the host in [0053](0053-sharing-through-a-host.md): the share sheet on touch screens and the clipboard elsewhere, with a link to Messages on a Mac. After a first move it is a per-turn link, so the preview shows the board. Invitations keep a line of words beside the link, as invitations always have.

The web app reads `window.__zolveryHost`, which the iMessage prototype sets. Inside a chat it opens only casual invitations and leaves sending to the app.

## Alternatives

- Moving the host to whichever seat goes first: it would override a chosen side, as in chess.
- Trying seeds until the host goes first: it would skew games that pick the first player at random.
- Early moves in ranked games: a host could cancel and reopen until the deal suited them.
- Early moves in larger groups: the number of seats would be fixed before anyone answered.
- Opening the share sheet straight from the setup screen: browsers may refuse a sheet after a request to the server, and the host would lose the chance to move first.

## Consequences

- `players` is optional, so older clients and other callers open ordinary tables.
- A held seat has no player and no bot. The table forgets `players` once everyone is seated, so a later deleted account is never mistaken for one.
- A move that would end the match before anyone accepts is refused. Cancelling closes the match without a result, and an invitation whose match lapses waits again.
- Settings are fixed once an early match begins. To change them the host cancels and invites again.
- `started` is announced when the held seat is taken.
- While paid plans are on ([0065](0065-device-run-matches.md)), an early match counts against the host's daily allowance when the invitation opens. Opening it again returns the same one. A full invitation whose host has none left waits for the host to start it.

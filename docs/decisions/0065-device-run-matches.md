# 0065. Casual matches run on players' devices

- **Status**: accepted. Amends [0029](0029-direct-play-at-casual-tables.md) while paid plans are on.
- **Date**: 2026-12-30

## Context

Under [0029](0029-direct-play-at-casual-tables.md) the server referees every direct match, so direct play saves it no work. Paid plans sell tables the server runs, where no player's device holds hidden state and no player sees another's IP address. Free casual tables should cost the rules worker nothing.

## Decision

Everything here applies only while paid plans are on (`ZOLVERY_BILLING`). With them off, 0029 holds unchanged.

**Who runs a match.** Direct matches at live casual tables run on players' devices alone. The server chooses the host, introduces devices, forwards messages when they can't connect, and records the result. Ranked and unhurried tables, and games with `serverHosted`, stay on the server.

**Plans.** `table.private` lets a host keep a casual table on the server, which covers everyone seated there. Holders get that by default. Without it, live casual tables are always direct. Only a holder's choice of direct play is stored, so tables opened before subscribing move to the server. A holder who joins someone else's direct table connects through the server by default, and the server refuses to pass signals to or from that device. Other players learn only that the connection goes through the server, as it does for browsers without WebRTC. Players without it still see the notice before opening or joining, and anyone who turned direct connections off earlier is asked again.

**Allowance.** Each host may start `allowance(owner, 'tableMatches')` server-run table matches a day, counted by `billing(app).spend`. Joining other people's tables is never limited.

**A record without state.** A device-run match is an ordinary casual `MATCHES` row with `direct = 2`, no seed, and no state. The host reports `seq`, `turn`, the last mover, and the result. The server bounds these and marks reported results unverified. Forfeits, claims, rematches, transfers, history, and table events keep their one path.

**Seeds.** The hosting device creates the match with a seed of its own. The server never makes or sends a seed or a `Match` for these matches, so the rule against sending either to a client still holds for everything the server creates. The copy a host leaves with the server is opaque to it and goes only to the next host, or, in games that hide nothing, to players checking the end.

**Checking moves.** In games without a `view`, the host sends the seed and the moves, and every other device replays them in the sandbox. `replayMoves` plays many moves in one sandbox run, and a device skips moves it has already checked. An illegal move, a different state, rewritten history, or a move in that device's name it never made stops the match with no result. The server holds a reported result until another device agrees, for at most 12 seconds. A device that missed the end replays the host's copy. Games with a `view` trust the host.

**Recovery.** Leases persist across restarts. Devices keep the match in local storage, and the host leaves one bounded, rate-limited copy with the server. A host away for 20 seconds is replaced by another account holder's device, which carries on from the furthest copy it has. A match no device runs for 3 minutes closes with no result.

**Forwarding.** When a direct connection fails, or a device can't or may not make one, the same peer messages travel over the table's socket. `acceptSocket` takes larger frames only where a handler asks, and `BUDGET.devices` bounds what is forwarded.

## Alternatives

- Refereeing batches of moves in one call: it keeps the server's copy and still runs every move.
- A TURN relay: another vendor and credentials, when forwarding over the open socket costs less.
- Forwarding to spectators: more traffic and state for a rare case. Spectators see who plays and the result.
- Waiting for every device to agree on a result: one closed tab would hold up the end.
- Letting free players opt out of direct play: that is what the plan sells.

## Consequences

- In games with hidden information the host can make illegal moves, choose the shuffle, and invent the result. In open games the host still chooses the seed, and any player can end a match by disputing it.
- A few moves after the last saved copy can be lost when a host leaves a game with hidden information.
- Moderators have no move log for these matches.
- A player who blocks WebRTC is forwarded and so hides their address for free.
- Withholding IP privacy from free players, who may be 13, needs review before paid plans launch.

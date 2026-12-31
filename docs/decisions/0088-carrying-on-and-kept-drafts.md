# 0088. Carrying on without absent players, and kept drafts

- **Status**: accepted
- **Date**: 2026-12-31

## Context

In online party games such as Doodles Astray, every round waits for every player. When one player left, the others could only end the game. Players also spend a while on a drawing or an answer, and reloading the page threw that work away.

## Decision

A `serverHosted` game may declare `carryOn: { after?, play }`. At a table, the claim a waiting player is offered then carries on instead of ending the match. The server keeps the time, a minute without a move unless the game sets `after`, and the same `claim` action applies it. `play(state, absent, ctx)` skips or fills in for the seats whose turn it was. `fillEntries` and `fillRelay` do the filling in.

The engine takes this as the reserved move `~carryOn`, logged under the seat that asked. Players can't send that name, and a move made before it never applies late.

Unsent drafts are kept by the host in the browser's storage, for each live match and seat, and handed to the frame when it mounts. `useDraft(empty, key, name)` keeps one under that name. `EntryField` and a `useSketchPad` with a `key` keep theirs by default. A draft belongs to its key, so a later round starts empty. The host forgets them when the match ends and bounds how many and how large they are.

## Alternatives

- A move of the game's own for skipping: the rules have no clock, so anyone could skip at once.
- Carrying on automatically when time runs out: a table that is happily waiting would lose a player's work.
- Saving drafts in match state as players type or draw: many more moves, and private work on the server.
- Keeping every `useDraft`: most hold passing choices, and only the game knows which are worth keeping.

## Consequences

- A game with `carryOn` must move on from every position where someone waits. Players can still forfeit themselves.
- Drafts stay on the device they were made on. Practice matches on one device keep none.
- A player who stays away is waited for again each round.

# 0046. Games whose table matches stay on the server

- **Status**: accepted
- **Date**: 2026-12-30

## Context

At casual tables one player's device may run the match and hold its full state ([0029](0029-direct-play-at-casual-tables.md)). That suits card games among friends. In a social deduction game, one player who reads the hidden roles spoils the whole match, and until now the host had to turn direct play off or open a ranked table, which has no bots.

## Decision

A game may declare `serverHosted: true`, which its manifest carries. `allowsDirect()` in `zolvery/runtime` is the one place that answers whether a device may run its matches.

The matches service enforces it when a match is created and whenever one is read, so tables and matches from before a game declared it stay on the server too. Tables report `direct: false` and refuse `direct: true`. The web app leaves out the warning about direct play and the connection settings, and says before the start that Zolvery runs the game.

Mafia declares it.

## Alternatives

- Tying it to `onlineOnly`: that flag decides where a game is offered, and a hidden-role game can still be practiced alone against bots.
- Server-run by default for every game with a `view`: rejected in 0029, since card games are the main use for direct play.
- A default the host may override: the host is the player most likely to hold the secrets.
- Ignoring `direct: true`: refusing it tells the caller what happened.

## Consequences

- Such a game needs a `view` and online tables. Casual tables still take bots and guests, and practice alone still runs on the device.
- Other games are unchanged, and their manifests stay the same.
- A maker's match that started before its game declared this finishes on the version it started with.

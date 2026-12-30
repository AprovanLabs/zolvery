# 0032. A setup screen before a game

- **Status**: accepted
- **Date**: 2026-12-30

## Context

The game page opened a match at once and put a switch between modes above it, with settings in the side panel. Players had to learn what "Practice", "Ranked", and "Online" meant while a game was already running, and changing a setting threw that game away.

## Decision

`/play/:slug` shows a setup screen built from the game's manifest and the sources features offer. It lists unfinished games first, then today's game, then one form for a new game. Players choose local or multiplayer play, set the players, opponent, difficulty, and the game's own settings, and start.

Ranked and unranked solo play share that form behind one switch. A game played only at online tables shows just the multiplayer choices. Any other game with a single way to play and nothing to choose opens directly.

Links that name a mode, such as `?mode=daily`, open the match directly, and so do table invitations and embeds. `?mode=online` opens the setup screen with multiplayer chosen. This replaces the mode switch described in ADR 0008.

Unfinished local games are kept on the device as a seed and a list of moves, for up to eight games. The server reports an unfinished ranked game through `GET /api/games/:slug/unfinished`.

## Alternatives

- Keeping the switch and renaming its modes: the choice would still sit on top of a running game.
- Always resuming an unfinished game on arrival: it would hide today's game and every other choice.

## Consequences

- Starting a game takes one more click. Continuing one also takes one click.
- Features describe where a mode belongs on the screen through `HostSource` and `LobbySource` in `apps/web/src/app/sources.ts`.
- Real-time runs can't be continued.

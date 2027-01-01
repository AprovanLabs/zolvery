# Cooperative games

- **Status**: accepted
- **Date**: 2026-12-31

## Context

A `Result` listed only winners. Several winners or none read as a draw, so a game everyone won or lost together was shared, announced, and previewed as a draw, and nobody was credited with the win. A forfeit between two teammates handed the other a win. Setup called teammates opponents and their skill "Difficulty".

## Decision

A game declares `coop: true`, which its manifest carries. Setup, tables, and previews read it before a match ends and treat every seat, computer players included, as teammates.

Each result of such a match carries `coop`: `won`, `lost`, or `done` for a game with nothing to win. `winners` holds every seat for `won` and none otherwise, and `checkResult` refuses anything else. The engine fills `coop` in from `winners` when a cooperative game leaves it out. Games build results with `coopResult()`, and `togetherResult` and `partyResult` build on it. A result may carry `coop` in a game without the flag, as a party game does when its players choose to play together.

A cooperative game is one side holding every seat, so its helpers sit beside those for [teams](0098-teams.md) in `runtime/teams.ts`. `victors()` decides who is credited with a win, for `Finish.won`, match history, and the page. `coopVerdict()` words the outcome. A forfeit in a cooperative game ends it with no winners. A game declares `coop` or `teams`, never both.

## Alternatives

- Only a flag on the manifest: history, shared results, and chat clients read a result without one, and a party game can be cooperative in some matches only.
- Only a mark on the result: setup and previews need to know before the match ends.
- Reading the `cooperative` tag: listings are optional, and the tag also covers games with traitors.
- A separate path for deciding winners: teams already decide who shares a win.
- Keeping every seat as a winner when there was nothing to win: readers of `winners` alone would count a win.

## Consequences

- Both fields are optional, so other games and stored results are unchanged and `RUNTIME_VERSION` stays.
- Setup opens a cooperative game with its fewest seats, which is one where the game allows it.
- Built-in games that use `togetherResult` or `partyResult` change their compiled rules once.
- Games with traitors or rival teams stay competitive.

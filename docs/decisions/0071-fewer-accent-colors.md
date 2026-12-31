# 0071. Fewer accent colors in games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Games had gathered colors that said little: a purple panel for private information in hidden-role games, a different color for every player in a `Roster`, tinted card tables and panels, and a pale blue for hovers and highlights beside each game's own accent.

## Decision

Color in games is kept for meaning: one accent, seat colors, selection, and outcomes. `--z-soft` is a neutral grey, and card tables, hovers, clues, plain meters, and the hint tool use ink and grey.

Private information keeps its dashed outline and lock ([0056](0056-simpler-hidden-role-views.md)) in grey on white. `--z-hush` and `--z-hush-tint` remain as tokens with neutral values. `Roster` discs are plain, and a game that draws players' pieces in seat colors elsewhere asks for them with `seatColors`.

`DESIGN.md` and the maker guide ask for one accent and recommend `stone` where other colors fill the board.

## Alternatives

- Removing accents: one accent still gives a puzzle its character.
- Keeping seat colors on `Roster` by default: new hidden-role games would stay crowded with color that reads like a side or an outcome.

## Consequences

- The change is in the view alone, so compiled rules and open matches are untouched.
- Games published earlier pick up the new styling and plain `Roster` discs without republishing. Their own colors stay as written.

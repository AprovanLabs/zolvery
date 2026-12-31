# 0077. Reviewed batches of daily puzzles

- **Status**: accepted. Extends [0035](0035-generated-dailies.md) and [0041](0041-game-feedback.md).
- **Date**: 2026-12-31

## Context

Trivia and word games draw on a fixed set of puzzles that ships inside each game. Growing that set means changing the game, and nobody can review or withdraw a single question without a deploy. Generated dailies already store content by date, but they depend on a model and hold whole days.

## Decision

Puzzles made offline arrive in batches of single items. Each item carries the content the game reads, the text a reviewer reads, and links to its sources. Items wait undated in `supply_items` until a moderator approves them.

Approval schedules them. `GENERATE.schedule()` stores each assembled day in `generate_days` on the next free day and marks it `supplied`, so the fallback to built-in content, the recheck on new versions, the archive, and withdrawal all work as they do for generated days. The generator's own panel leaves these days out.

Reviewers work a page at a time: they reject single items and approve the rest together. `pickDay()` mixes groups and levels within a day.

A reported mistake is ordinary feedback with a flag and the day of the match played.

## Alternatives

- Holding whole days for approval, as generated dailies do: one bad question would discard four good ones, and dates would pass while a batch waited.
- A separate store of dated content: it would repeat the recheck, fallback, and withdrawal rules.
- Adding to each game's data files: every addition would change the game and close open matches.

## Consequences

- Batches committed to `apps/server/src/supply/batches` reach production with a deploy and need no setting, but their answers are public. Uploaded batches stay private.
- The reviewer sees the text the batch provides. Whoever writes a batch keeps that text faithful to the content.
- A supplied day that a new version refuses is kept aside and never regenerated.
- Limits live in `BUDGET.supply`.

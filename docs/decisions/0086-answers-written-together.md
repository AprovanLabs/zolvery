# 0086. Answers written together at online tables

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Online party games ask each player to submit something on their own device and then reveal every entry at once. Twins Out is the first, with one-word clues. [0049](0049-hidden-role-games.md) kept free text out of hidden-role games because it needs moderation and computer players can't read it.

## Decision

`packages/kit/src/play/submissions.ts` builds on the `Ballot`s of 0049. `submitEntry` takes one entry per seat and says when all are in, `entriesSeen` decides what each viewer sees, and `groupEntries` gathers entries that match. Entries may be any value, so drawings can use the same path. `togetherResult` in `party.ts` ends a game every seat plays as one team.

`readText` checks what players write: at most 200 characters, ordinary letters and punctuation, no links or phone numbers, and none of the refused words. The screen for display names moved to `packages/kit/src/play/screen.ts` so both use one list. `sameWord`, `sharesRoot`, and `nearWord` compare words.

`EntryField` takes text and `EntryList` shows entries sealed and then revealed. `useRecap` holds a finished round on each screen, so the rules start the next round at once.

Written text stays among the seated players. Tables are reached only by invitation, `entriesSeen` hides entries from spectators by default, and such games keep the text out of summaries, result labels, and leaderboards. Players accept the terms before moving and can report or block one another.

## Alternatives

- Fixed choices only: writing one's own clue is the game.
- A separate "ready" move after each reveal: every round would wait for the slowest reader.
- A second word list for games: the two would drift apart.

## Consequences

- The screen catches common abuse only. Reports cover the rest, and a moderator does not see the text in a report.
- Text lives in the match's moves for as long as the match is kept.
- Twins Out carries its own list of words with clues for computer players, which recognize only clues on that list.

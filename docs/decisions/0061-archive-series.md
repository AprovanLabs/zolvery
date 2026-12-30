# 0061. The archive as a series of entries

- **Status**: accepted
- **Date**: 2026-12-30

## Context

The archive of ADR 0030 keys content, matches, and access by date. Other groups of playable puzzles for one game, ordered some other way, would otherwise need a second copy of all of it.

## Decision

Content, lookup, matches, and access work on an `EntryRef` of game, series, and key. The calendar is the one kind of series: its id is `daily` and its keys are dates. A `SeriesKind` holds everything specific to dates, namely valid keys, when entries open, their order, who may play them, and what a match starts with.

Migrations copy existing content and matches into the `daily` series. Calendar seeds still derive from the game and the day, so no puzzle changes. Other kinds derive theirs from the game, series, and key, and give the rules a fixed day.

Clients read a `locked` flag on each entry and a short access note. The calendar keeps its addresses and still names its keys days over HTTP.

## Alternatives

- A separate feature for each new kind of group: storage, replays, and access checks would be duplicated.
- Passing the entry to game rules now: no game needs it, and a fixed day keeps weekday difficulty working.
- Calling it a collection: discovery already uses that word for groups of games.

## Consequences

- Players see no change, and games need none.
- Authoring, review, and generation still address content by day on top of the shared storage.
- Every kind shares the cap on replays one player keeps.

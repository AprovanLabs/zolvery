# 0063. Specific tags with pages of their own

- **Status**: accepted. Extends [0039](0039-game-discovery.md).
- **Date**: 2026-12-31

## Context

The catalog grew from about 20 games to 146. Four of the ten tags covered most of them, authors put words like "social deduction" in hidden search names, and players never saw a game's tags. Party games built as one seat for a group read "1 player".

## Decision

`TAG_INFO` in `packages/kit/src/platform/tags.ts` lists about 35 specific tags. Each has a name, a sentence, a home category, and search words. A tag works in any category, so Social deduction crosses categories. A game carries up to three, most important first. The five broad tags stay in the same `tags` list as styles, with a limit of their own, and stay off the game screen. Every earlier id remains valid. The server tidies stored details again when it reads them.

`GameMeta.group` records how many people play around one device. `playerRange()` prefers it to the seat count everywhere games are browsed. Rules and tables keep using seats. [In-person groups](2026-12-31-in-person-groups.md) replaced both with a `group` declared in the game.

Tags and categories are links on the setup screen and in Details. They open `/browse/<id>`, which renders the same browse view as the home page. `/?tag=` and `/?category=` keep working. A tag is offered once three games carry it. `useRelated()`, `TagLinks`, and `SimilarGames` in `apps/web/src/discovery/related.tsx` serve any screen that leads from one game to others. History entries remember where they were opened from, so the back arrow returns there.

Search reads filler words, plurals, typos, and phrases such as "daily" and "4 players". Suggestions weigh a shared specific tag above a shared category. Makers' edits still wait for a moderator.

## Alternatives

- A ninth category for social deduction: it would split those games from their card and board relatives.
- A separate field for styles: stored details and listings in progress would need converting.
- Free-form tags: near duplicates would scatter games.

## Consequences

- The order of `tags` now matters.
- A new tag stays out of sight until three games carry it.
- Everything still runs in the browser on the catalog it already loads.

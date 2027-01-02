# Games that publish free player content stay unlisted

- **Status**: accepted. Extends [0075](0075-unlisting-games.md) and [player content](2027-01-01-player-content.md).
- **Date**: 2027-01-01

## Context

Games with vote boards show what players write, draw, or build to people the author didn't choose, and shared entries have public pages. Reports and a word filter catch some abuse, but nothing yet judges each entry before others see it.

## Decision

- The server keeps a first-party game unlisted when it has a vote board and its `playerContent` is freer than `ZOLVERY_PUBLIC_CONTENT` allows. The default is `limited`. `free` lifts the hold and `none` widens it.
- Held games go through the same path as games moderators unlist, so the catalog, boards, shared entries, showcases, and previews all close together.
- The set is worked out from the build at startup and never stored. Lifting the limit brings every held game back with its entries, and games a moderator unlisted stay unlisted.
- Moderators can open held games but can't relist one on its own.
- Development servers default to `free`, so the games can still be worked on and tested.

## Alternatives

- Writing the slugs to `unlisted_games`: a game added later would slip through, and lifting the hold would mean telling those rows apart from moderators' own.
- Pausing entries and judging: the game stays listed, and past entries stay public.
- A release flag: flags are off until created and while their source is missing, and this has to hold by default.
- Holding every game with player content: tables are reached by invitation, and in-person games send nothing.

## Consequences

- Changing the limit takes a restart.
- Maker games declare no player content and are outside this. Each one passes review before it is listed.
- When entries can be checked before they are shown, the limit can be lifted or replaced by that check.

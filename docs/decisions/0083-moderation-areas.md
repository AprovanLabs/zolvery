# 0083. Moderation split into areas

- **Status**: accepted. Extends [0016](0016-ai-budget-and-moderation.md) and [0077](0077-reviewed-puzzle-supply.md).
- **Date**: 2026-12-31

## Context

Every feature with work for moderators added a section to one long page, each with its own cards, confirmations, and forms. Reviewing a quarter of trivia took about 68 pages of 25 items, with no search, shortcuts, or undo.

## Decision

The moderation page is split into six fixed areas, each with its own address: reports, reviews, puzzles, feedback, catalog, and settings. Features declare sections in `Feature.moderation` with an area and an optional `waiting` count. This replaces the `moderation.queue` and `moderation.section` slots. The page adds up the counts for each area and counts again after a moderator acts. `/review` leads to `/moderation/reviews`.

Shared pieces for these pages live in `apps/web/src/app/manage.tsx`, apart from `ui.tsx` so players never download them.

Puzzle review loads a queue into the browser in the background, up to 4,000 items, and searches, filters, and pages there. `GET /api/supply/:slug` takes an optional `limit` of up to 200 for this. Decisions over more than 200 items go out in parts, and undo sends the same items back to their earlier state.

## Alternatives

- Keeping one page with a table of contents: every visit would still load every section.
- Searching and filtering puzzles on the server: more API for queues of a few thousand items.
- A server call that decides a whole filter: simpler requests, but it could cover items the page never loaded.
- A separate endpoint for counts: it would tie the moderation feature to every other one.

## Consequences

- Opening the moderation page makes one small request for each section that counts.
- Undo after approval frees the upcoming days those items filled. Other items from those days return to the spares and are scheduled again.
- When a decision in parts fails midway, the saved parts stay decided and can be undone.

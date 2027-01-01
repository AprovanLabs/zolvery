# 0092. Capped public content and private puzzle supply

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Puzzle content made up most of this public repository. Batches committed under [0077](0077-reviewed-puzzle-supply.md) exposed upcoming answers, and a batch drafted elsewhere could be reproduced, since only its name seeded it. Content that existed only on the server, such as review decisions, generated days, and games made in the editor, had no way out except full backups, which hold player data and expire.

## Decision

- Every first-party game and its built-in content stay in the repository. A game holds at most 512 KB of data files and inline content. Games already larger are frozen at their size, and Fits Both, then in review, has 768 KB. `scripts/content/limits.ts` holds the numbers and a unit test enforces them. The engine's 4 MB limit is unchanged.
- `pnpm puzzles facts batch` writes to a private folder outside the repository and seeds drafts with a secret kept there. Batches reach the server by upload. The `2027-q1` batches and the fact bank stay where they are for now.
- `pnpm export-content` reads a backup archive offline. It writes a full private copy of first-party supply and stored days, from which drafting learns which facts are used.
- The same command appends a capped sample of past days to `datasets/`: at most 90 days or 256 KB a game and 10 MB in all, each day at least a week old. Supplied and generated content is included by default. Hand uploads need explicit approval.
- An editor game is exported only when named by id, and never when it remixes another maker's game.

## Alternatives

- Trimming existing datasets: fixed rotations would reshuffle, open matches would end, and git history would keep the bytes.
- A rolling sample of recent days: every rotation adds to git history.
- An export endpoint on the server: it needs new access to unreleased content. The backup archive already holds everything.

## Consequences

- Games that need more content deliver it through private supply.
- The private folder must be kept. Losing it loses the seed and any drafts not yet uploaded.
- The exporter reads table columns directly. A test builds them from the server's migrations, so a renamed column fails there.
- While the fact bank is public, the pool of possible questions is public too. Which ones a batch takes is not.

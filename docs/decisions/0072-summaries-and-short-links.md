# 0072. Game summaries in previews and short share links

- **Status**: accepted. Amends [0051](0051-link-previews.md) and [0053](0053-sharing-through-a-host.md).
- **Date**: 2026-12-30

## Context

Only a few built-in games had a picture of their own in a shared link, and that picture held no names or scores. The words around it and the link itself took up much of a text message.

## Decision

Any turn-based game may describe a match in `summary.ts` with `defineSummary((view, ctx) => ({ scores, unit, note, board }))`. The compiler bundles that file on its own and appends it to the rules program after a marker. `sandboxRules` splits the two, so the summary runs as a separate program and receives only the spectator's view and what every spectator knows. `carryOver()` compares rules without it.

The server joins that with the table's players, turn, and result into one `MatchSummary`. The preview's title, description, and picture all come from it, and `LinkPreview.summary` returns it. Every table gets a picture drawn on request, with or without a summary from its game. Text is drawn from outlines baked out of the kit's fonts.

Shared links use `/t/:id`, or `/t/:id/:turn` for one move. New table ids are 10 random letters and digits, about 60 bits. The web app rewrites a short link to `/table/:id` before it renders, through a feature's `alias`. Share text and preview titles are a few words.

## Alternatives

- A `summary` hook on the game: it would change compiled rules and close open matches, and it could read hidden state.
- A separate stored file for summaries: every catalog and store of versions would need to carry it.
- A table of short codes beside the ids: a second identifier for each table, to store and expire.
- Redirecting short links on the server: some crawlers would lose the per-turn address.

## Consequences

- Editing a summary makes a new version of the game and leaves open matches running.
- Makers' games can put short text in previews once they are public. The server rebuilds every summary within fixed limits.
- A slow, failing, or rate-limited summary is left out, and the preview still shows players, turn, and result. Matches run between devices have no summary.
- Names in scripts the baked fonts lack appear in the picture as "Player 1".
- `/table/:id` links and older ids keep working. Notifications and the iMessage prototype keep using that form, and the web app hands it to an embedded chat host.
- Notifications about any table now carry a picture.

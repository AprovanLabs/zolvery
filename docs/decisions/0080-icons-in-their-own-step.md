# 0080. Game icons drawn in their own step

- **Status**: accepted
- **Date**: 2026-12-31

## Context

[AI game building](0070-ai-game-building.md) had the model write `icon.svg` along with the code. Those icons were plainer than the built-in ones, and changing one meant a full request about the game. Drafts also showed no icon outside the editor, because a maker's list of games carried only the published version's icon.

## Decision

A separate call draws each new game's icon as SVG after the game passes its checks, with a model that can be chosen on its own. The model sees the game's name and description, a few built-in icons, and one accent color the server chose. The server rebuilds the answer from an allowlist of SVG shapes and holds it to black, white, and that accent.

Redrawing an icon is an ordinary AI request marked `icon`, so budget, credits, reporting, and keeping or discarding are shared with changes to games.

A maker's own list of games shows the draft's icon, served only to that maker. Everyone else sees the published version's icon.

## Alternatives

- Image and vector-generation models: in a comparison they cost more, drew busier pictures or added colors, edited less faithfully, and needed a separate API without a price ceiling.
- Drawing the icon beside the game: it saves a few seconds but can't use the finished game's name, description, or color.
- Filtering SVG with a blocklist: easier to slip past than rebuilding from known parts.

## Consequences

- A new game takes about 8 seconds longer and costs about half a cent more. A failed icon never costs the game.
- A drawn icon replaces an uploaded picture, so a proposal can carry a binary file as the side it replaced.
- Changes to a game leave its icon alone.
- `maker_games.draft_icon` records whether a draft has an icon, so listing drafts doesn't read their files.

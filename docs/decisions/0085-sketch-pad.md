# 0085. A shared sketch pad and compact drawings

- **Status**: accepted
- **Date**: 2026-12-31

## Context

More than one game asks players to draw. In one, drawings stay on a shared device. In another, each player draws on their own device and the drawings travel through the match. A move holds 16 KB, and a match's state and move log hold 256 KB each, so a table of twelve players drawing several times needs small drawings.

## Decision

The kit has one sketch pad, `<SketchPad>`, and one read-only view, `<DrawingView>`. Both use the same ink, two pen widths, undo, and clear.

A `Drawing` is a single string of URL-safe characters. Points lie on a grid whose shorter side is 320 units. Each point after the first of a stroke is a step from the one before, usually two characters. Every drawing has exactly one spelling, and `readDrawing` checks one from a move in a single pass without building its points.

`useSketchPad` holds the drawing in progress. It lasts until its `key` changes, because in games where everyone acts at once other players' moves arrive mid-drawing. A game decides whether to send the drawing or keep it in the view.

Each drawing has a size limit, 4000 characters unless the game sets another up to 12000. The pad drops points that add nothing to a stroke's shape, simplifies further as the limit nears, and then stops taking ink. What the pad returns always passes `readDrawing` with the same limits. Paper is square by default, so a drawing looks the same on every device.

## Alternatives

- Arrays of numbers in JSON: several times larger, and slower to check in the sandbox.
- A raster image: larger, and it can't be checked as cheaply or scaled cleanly.
- Colors and more tools: one ink suits quick guessing games and keeps the format small.

## Consequences

- Games that keep many drawings must choose a limit that fits the match.
- The format is stored in matches, so a later change to it needs a new marker or a new version.
- How drawings pass between players and who may see them is up to each game.

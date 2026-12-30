# 0037. Shared pieces and a guide for one-shot games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Games that AI help built from one prompt worked but looked plain. Built-in games each redrew the same score boxes, meters, badges, tiles, panels, and pieces in their own CSS, and the model was told to keep changes small and read a reference that left out parts of the kit.

## Decision

The kit gains the pieces built-in games repeat: `Heading`, `Stats`, `Stat`, `Meter`, `Badge`, `Row`, `Panel`, `Tile`, `Scorecard`, and `Figure`, along with more looks and cell states for `Grid`. A `Board` takes an `accent` that sets one palette for everything inside. These are opt-in. Styles that change existing pieces apply only under a `Board` with an `accent`, so games already made look the same.

Two fixes apply everywhere. A glyph `Token` uses the color it is given, and a `Grid` in a wrapper that shrinks to fit gets its natural width. The second is measured and kept only when it widens the grid, so working layouts don't move.

AI help reads `packages/kit/src/maker/guide.md`, an example game, and a reference generated from everything the kit exports. The server recognizes an untouched starter, and the model then writes a whole game. The server forgives slightly mistyped edit markers and adds kit imports an answer forgot. The publish checks refuse a game that is over before anyone moves.

`anthropic/claude-sonnet-5.6` stays the default. In testing it passed all 22 requests on the first try and built the most finished games, for about $0.10 each. Cheaper models are known by name, with the effort and answer length each needs.

## Alternatives

- A cheaper default: `openai/gpt-6.1-terra` passed 16 of 16 for about $0.03, with plainer and thinner games. `google/gemini-helium` came close in looks for about $0.06 but needed more repairs. Both are one setting away.
- A cheap model with a stronger one for repairs: the stronger model fixes failed checks and leaves the cheap model's design.
- Caching the prompt for Claude: a write costs a quarter more and lasts minutes, so it pays only when more than about a fifth of requests follow another that soon.
- Moving built-in games onto the new pieces: each has its own look, and changing it gains players nothing.
- Sending `DESIGN.md` to the model: most of it is about the app around games.
- Giving every `Grid` an intrinsic width in CSS: it shifts layouts that already work.

## Consequences

- A new kit export reaches AI help with its doc comment, so that comment is written for makers.
- Every game frame carries the new styles, about 7 KB compressed.
- A small edit costs nearly as much as a new game, since the guide and reference are most of the input.
- Nothing in the publish checks looks at how a game appears.

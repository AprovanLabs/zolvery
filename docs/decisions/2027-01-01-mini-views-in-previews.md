# Mini views in link previews

- **Status**: accepted. Extends [summaries](0072-summaries-and-short-links.md) and [mini mode](2027-01-01-mini-mode.md).
- **Date**: 2027-01-01

## Context

A table's link preview could picture only a grid of cells from `summary.ts`. Card and dice games showed scores alone, and tracks and maps were squeezed into a grid. Most of these games already describe themselves for mini mode.

## Decision

- A card draws one part of the spectators' mini view: a grid, track, scene, table of cards, or dice. Everything meant for playing is left out, so the card stays calm.
- A trial at build time chooses the kind of part for each game and records it in the built index. Fixing the kind keeps a keypad for bids from taking the place of the cards. Games that fail the trial, and moments with nothing to draw, keep the card the summary gives.
- The only per-game setting is `preview: false` in `defineMini()`.
- Words and scores still come from `summary.ts`. A game without one lends the scores of its mini view.
- The summary and the view run together in one sandbox run. If that fails, the summary runs alone.
- The view is the spectators', seen from seat 0 so that a board keeps facing one way. Only built-in games with at most `limited` player content qualify. A view marked `private` is dropped when the game has no `view`, since nothing else hides its state.
- `parts.ts` lays the part out with an `alone` mode, and `draw.ts` takes either a sketch or a mini view.
- Previews ignore the `zolvery-mini-mode` flag. They show a picture and offer no way to play in mini mode.

## Alternatives

- Drawing the whole mini layout: prompts, buttons, and stats crowd a card that already lists the players.
- Choosing the part afresh for each moment: cards would change character from turn to turn.
- Extending `summary.ts` with cards and dice: a second description of what `mini.ts` already says.

## Consequences

- `summary.ts` boards remain the fallback, and the better choice for a few games.
- The build spends some more time on trials. Results are cached with the other checks.
- No rules digest changes, so open matches carry on.

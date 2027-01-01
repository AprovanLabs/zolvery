# Defaults for AI-built games

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Games the AI builder made had no link previews and no catalog listing, and a board cell without a label told screen readers only its coordinates.

## Decision

- When a new AI-built game shows a field of its state as `<Seats scores>`, the server writes a `summary.ts` that shows those scores. The file checks what it reads and returns nothing when that no longer fits.
- The model doesn't see a summary the server wrote. Each later AI change writes it again, and a summary the model or maker wrote is left alone.
- For a new game its owner may publish, the server guesses a category, tags, and length from the kit parts and words the game uses. It stores the guess as a proposal, which a reviewer confirms with the game.
- A `Grid` cell without a `label` describes what it holds in `aria-description`. Its accessible name stays the coordinates.

## Alternatives

- Asking the model for each of these: longer prompts and answers on every request, and more ways for a game to fail its checks.
- Guessing scores on the server for every game without a summary: a field's name alone doesn't say that players see it.
- Putting the contents in the cell's accessible name: tests and voice control find cells by that name.

## Consequences

- Scores the view works out in code get no automatic summary.
- A guess can be wrong. The maker can change it and a reviewer confirms it before players see it.

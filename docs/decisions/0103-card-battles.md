# 0103. Shared pieces for card battles and deck building

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Gate and Gorge is the first game where players build a deck of their own cards, each with a cost and an ability, and play several of them in one turn. The kit's card helpers covered standard playing cards and tiles.

## Decision

Cards and their abilities are plain data. `cardEffects` in `packages/kit/src/play/effects.ts` runs and words each ability from one table the game supplies, so a card's text always matches what it does. The same module picks targets across lanes and settles clashes. `planTurn` in `search.ts` plans a turn of several moves with a bounded beam search.

`deckRules` in `play/decklist.ts` holds the limits of a deck. `DeckBuilder` uses those rules in the view and the move that takes the deck checks it again with `rules.read`. Choosing a deck is the opening phase of a match, because games have no storage of their own between matches.

`packages/kit/src/ui/battle.tsx` draws battle cards, lanes, and the controls beneath them. `Hand` gained `drop` for dragging cards onto targets and `holds` for keeping its size steady. `Figure` takes `layers` so games can draw their own pieces in the house style.

## Alternatives

- A function per card: bots and views would each need their own description of what a card does.
- Saving decks per player: needs a new part of the game contract and server storage.
- A separate drag helper for battle cards: `Hand` already handles layout, motion, and the keyboard.

## Consequences

- Abilities that don't fit the table need a new action in the game's own table.
- A built deck lasts for one match, since each match starts in a fresh view.
- The deck editor scrolls its list inside the view, since a frame that sizes to its content can't hold controls in place.

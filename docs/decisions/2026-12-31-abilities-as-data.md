# Abilities written as data

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Hold the Hollow is a cooperative strategy game with characters, twenty cards, and a threat that advances over a map. Written by hand, each card would need its own checks, its own text, its own scoring for computer players, and its own controls. Those copies drift apart, and the rules grow with every card.

## Decision

`abilities()` in `packages/kit/src/play/effects.ts` describes actions as data: a name, a cost, a range, and a list of effects such as `{ do: 'melt', n: 2 }`. A game implements each kind of effect once. The same set then validates moves, lists targets, writes the card's text, and lets computer players and previews try a move on a copy of the state. The first effect decides which targets suit an ability.

It replaces `cardEffects` from the card battles record, so every game with card effects shares one implementation. Effects may wait for a later moment (`when`) and name whom they touch (`to`), and `pieces` covers cards that put a creature in play. The lane helpers moved to `lanes.ts`.

`play/abilities.ts` holds `Loadout`, a fixed hand whose spent cards come back, `offerSome` and `readChoice` for drafts, `claimOne` for choosing characters, and `roundAt` for turn order over rounds. `routes()` in `flood.ts` measures shortest paths, for walking and for pieces that head toward a goal. `hexMap()` reads a hex board from text.

In `packages/kit/src/ui/abilities.tsx`, `abilityFaces()` draws abilities as cards in a `Hand` and `useTarget()` handles choosing one and then its target. `useCoach()` picks the tip that fits the moment, and `Status` shows it in the one line of guidance. `Beside` sets a hand next to a map on wide screens, and `Controls` takes `toolbar={false}` for solo games that are no puzzle.

Hold the Hollow plays in turns, with one action per move. Computer players join learning a card and ending a turn to a neighboring action in one move, since the host spaces every move alike. A win lists every seat as a winner and a loss lists none.

## Alternatives

- Keeping `cardEffects` beside it: two ways to write the same thing would drift apart.
- A move per card: checks, text, and bot scoring would be written separately for each.
- Simultaneous turns: actions on a shared board conflict, and the host lets a computer player answer only once while others may act.
- One move for a whole turn: other players would wait without seeing anything happen.
- A separate box for tips: it competes with the status line and costs height on phones.

## Consequences

- A new card is usually a few lines of data. An unusual card needs a new kind of effect.
- Effects change state in place, so a game that previews or searches needs a cheap copy of its state.
- Tips last for one match. The kit keeps nothing between matches, so a game offers a setting to turn them off.
- Results have no notion of a shared loss. A lost game has no winners and says what happened in its label.

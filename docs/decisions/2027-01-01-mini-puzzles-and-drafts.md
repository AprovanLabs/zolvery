# Puzzle controls and shared drafts in mini mode

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md) and [kept drafts](0099-carrying-on-and-kept-drafts.md).
- **Date**: 2027-01-01

## Context

Voice control plays through mini views. Several puzzles left out Undo, Clear, Check, and Hint, and games where players arrange something before their first move offered only a preset. A `sheetPuzzle` keeps no history in its state, and the full game keeps arrangements in its own React state, so neither could be added in `mini.ts` alone.

## Decision

- `puzzle` on a mini view, made by `miniSheet()` or `miniSteps()`, adds the controls. It is opt-in, so views written before it play as they did. Controls a view already offers are skipped.
- The fills made in a `sheetPuzzle` travel with the half-made selection, packed and bounded. The history is worked out from the cells seen before and after, so it holds for puzzles whose fills move other cells. A hint starts it over, as in the full game.
- `draft` on a mini view names the draft the full game keeps with `useDraft()`. Taps and `groups` change it, and the view reads it from `ctx.draft`.
- `describeMini()` lists a draft change as an ordinary move with a reserved name. `playMini()` and `miniSession()` apply it, and the rules never see it.
- Drafts of one match are shared on the page. A match without an id shares them in memory, and only once something beside the frame asks for one.

## Alternatives

- Keeping history or arrangements in the rules: every puzzle and setup game would change its rules and their digests.
- Adding controls to every `miniSheet()` caller: views being written alongside this change could gain a second set.
- A new kind of action for drafts: every caller of `describeMini()` would have to learn it.

## Consequences

- Fills made by hand in the full game join the next Undo by voice, and those made before voice was turned on can't be undone by it.
- A widget game close to its token limit drops its Undo history.
- Views with a draft run twice when one is held.

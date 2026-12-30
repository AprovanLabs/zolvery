# 0033. A shared card table

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Hearts, Buck Euchre, Blackjack, and Carryover each built their own table, held finished tricks their own way, and kept keyboard focus with copied code. Thirteen cards in one row left strips too narrow to tap on a phone, and bots that answered in one batch skipped straight past the trick they finished.

## Decision

`Hand`, `Trick`, `CardTable`, and `Piles` in `packages/kit/src/ui` own how cards look, move, and take input. A hand measures its width and splits a crowded fan into two rows, breaking between suits where it can, so each card shows at least 40px on a phone. Cards keep their row through a deal. On wider screens a hand stays in one row, and the playable cards take some room from the rest. A press plays a card, and dragging it up does too. `useTrick` paces tricks in the view: cards that arrive together land one by one, and a finished trick holds and sweeps to its winner before play goes on. It replaces `useLinger`. `useKeepFocus`, `usePick`, and `useReveal` cover the rest of a card view.

`Piles` and `Pile` draw stocks and columns and take their input from `useMove`. `packages/kit/src/play/sets.ts` adds ace-low values, rank order, combinations, and meld finding for rummy, cribbage, and solitaire.

## Alternatives

- Slowing bots on the server: costs more messages and still misses cards a single move plays.
- Tap to select, then tap again to play: halves misplays but doubles the presses in every trick game.
- One fan that magnifies the card under a sliding finger: hides its gesture, slows every play, and makes choosing several cards awkward.
- Bringing playable cards forward: moves cards every turn and does nothing while passing or leading.
- A hand that people arrange card by card: needs its own mode, and sorting by suit, rank, or meld covers the games planned.

## Consequences

- Pacing lives only in the view, so rules and bots are unchanged. A game must keep its latest finished trick in what `view` returns.
- `findMelds` searches exhaustively and is meant for hands of about 14 cards or fewer.
- A pile is one control. Keyboard players move from its top, so `useMove` moves should name piles.

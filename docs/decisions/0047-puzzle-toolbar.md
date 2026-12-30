# 0047. One light toolbar for puzzles

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Every puzzle put Undo, Clear, Check, and Hint in a row of identical chunky buttons. Nothing led, clearing the board weighed as much as asking for help, and several games overrode the spacing to fit a phone.

## Decision

`Controls` becomes a toolbar when it holds a `ToolButton`, a `HintButton`, or an `AutoSwitch`. Each tool names its kind, which picks an icon, a label, and a weight. `Controls` sorts them: editing tools on the left, help and any primary `Button` on the right, and `clear` or `reset` as quiet text. An `AutoSwitch` goes in a row beneath, and clearing joins it there. `tone` marks the guidance line as good news, bad news, or a question.

`SheetControls` uses the same toolbar and keeps its props and button names. Plain buttons passed to it take the toolbar's look. `HintButton` guesses `check` or `reveal` from its label when given no `tool`.

## Alternatives

- Restyling every `Controls`: chess and backgammon use it for moves, where chunky buttons fit.
- Asking before clearing: it slows players down. `useSheet` can undo a clear, and games that can't may still ask.
- Hiding Clear in a menu: one more tap, and harder to find.

## Consequences

- Board games that use `Controls` with plain buttons look as before.
- `Controls` only sorts tools given to it directly or inside fragments. A tool wrapped in another component still works but stays on the left.
- The change is in the view alone, so compiled rules and open matches are untouched.

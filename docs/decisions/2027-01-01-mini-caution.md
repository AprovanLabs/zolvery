# Moves that ask first

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md), [its fuller input](2027-01-01-mini-mode-fuller-input.md), and [voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

Voice control plays a move after a short countdown. A misheard hint can cost a daily leaderboard place, and a misheard restart can wipe a puzzle. The full game warns before a hint, and some mini views ask for a second tap, but neither reached the moves `describeMini()` lists.

## Decision

- `a11y.caution` holds a short reason to confirm a move first. `describeMini()` puts it on `MiniAction.caution`.
- The kit works out a reason when the game gives none, from the move's name, label, facts, and taps. `caution: false` turns that off.
- Hints follow the warning `checkMini()` already gives before the first hint or check of a daily puzzle, including `hints` set on the view.
- `confirm: true` carries through. It is skipped on `'menu'` moves, which always have it, and when the question asks which move to make, because some games use `confirm` to open an ordinary menu.
- A move that ends a daily run asks only while another move remains.
- Voice control holds such moves for a yes and shows the reason. Tapping in widgets is unchanged.

## Alternatives

- A longer list of words inside voice control: games couldn't correct it, and other ways of playing would need their own.
- Marking each game by hand: most games share the same few costly moves.

## Consequences

- Worked-out reasons can miss an unusually named move or catch a harmless one. `caution` fixes either.

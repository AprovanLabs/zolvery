# Fuller input in mini mode

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md).
- **Date**: 2027-01-01

## Context

The first ninety mini views showed the same limits again and again. Games left moves out because a board had no room for buttons, menus held eight entries, or combinations were too many to list. Others drew cards by hand, faked confirmations, and offered a few preset arrangements where the full game lets players arrange freely. `describeMini()` serves voice control too, so whatever a mini view leaves out is missing there as well.

## Decision

- Moves that don't fit beside a board go in a menu opened from the bar (`to: 'menu'`). Menus page, and a board that fills every tap area takes the bar's buttons.
- Picks and ranges can wait behind taps (`after`), so a game lists its common moves and leaves the rest to free input that the rules check.
- Free picks also offer some sets outright in `describeMini()`, given by the game or worked out.
- `groups` covers sorting and ordering with one gesture, swapping two things. Group sizes stay fixed, so every arrangement is complete.
- `describeMini()` keeps its five kinds of action. Arranging is a `pick` whose order matters.
- Named colors join the tones for games where the color itself matters.
- The kit asks before the first hint of a daily puzzle, reading `hints` from the state of a one-player game.

## Alternatives

- A new kind of action for arrangements: every consumer of `describeMini()` would have to learn it.
- Groups of varying size: more gestures and half-valid states, for few games.
- A general local state for mini views: it would run rules on every tap or need a second rules language.

## Consequences

- Games can offer every move of the full game more often, at the cost of an extra tap for rare ones.
- A game with `hints` in its state and a `hint` move that costs nothing in daily play has to set `hints` on its view.

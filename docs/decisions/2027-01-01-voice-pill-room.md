# The voice pill gets its own space

- **Status**: accepted. Supersedes the moving pill in [Highlights for voice moves](2027-01-01-voice-highlights.md).
- **Date**: 2027-01-01

## Context

The voice pill floated in a fixed strip stuck to the bottom of the window. On phones it covered controls whenever a game was taller than the space left, and the "Which one?" list grew over the board in most games, as did the list of things to pick.

## Decision

- While a match runs with the pill under the game, the window is split. The game has the space above and scrolls inside it. The pill's strip is below and grows with the pill.
- A game a little too tall is drawn smaller to fit, down to 72%. Taller games keep their size and scroll.
- While the pill is open, a game that fit is drawn smaller still, down to 55%, so the whole board stays in view. The game itself is told only the resting height (`data-room-keep`), so it doesn't lay itself out again.
- When the game scrolls, highlighted targets are scrolled into view.
- A list in the pill takes at most about a third of the window and scrolls past that.
- After a match the page scrolls as usual and the pill follows the result.

## Alternatives

- An opaque bar over the bottom of the page: it still hides controls until the player scrolls.
- Letting the game lay itself out again for each state of the pill: boards would reflow on every question.
- Moving the pill around targets: it then covers other controls.

## Consequences

- Some games are drawn smaller while voice is on.
- The game's area scrolls instead of the window during a match.

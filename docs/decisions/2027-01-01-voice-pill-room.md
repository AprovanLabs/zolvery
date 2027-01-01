# The voice pill gets its own space

- **Status**: accepted. Supersedes the moving pill in [Highlights for voice moves](2027-01-01-voice-highlights.md).
- **Date**: 2027-01-01

## Context

The voice pill floated in a fixed strip stuck to the bottom of the window. On phones it covered controls whenever a game was taller than the space left, and the "Which one?" list grew over the board in most games, as did the list of things to pick.

## Decision

- While a match runs with the pill under the game, the window is split. The game has the space above and scrolls inside it. The pill's strip is below.
- The strip keeps one height while listening, counting down, confirming, and listing examples, so the board holds still. Longer text in the pill drops what was heard and then runs smaller.
- A game a little too tall is drawn smaller to fit, down to 72%. Taller games keep their size and scroll.
- Choices are drawn compactly: playing cards as small cards, numbered pieces as tiles, the rest as chips. They sit on one row when they fit. When they don't and the board can point out every one, the pill shows a short prompt and the board shows the choices. Only otherwise does the pill open and the strip grow.
- An open pill shrinks the game by at most a tenth more, eased. When that isn't enough the game keeps its size and scrolls. The game itself is told only the resting height (`data-room-keep`), so it doesn't lay itself out again.
- When the game scrolls, highlighted targets are scrolled into view.
- After a match the page scrolls as usual and the pill follows the result.

## Alternatives

- An opaque bar over the bottom of the page: it still hides controls until the player scrolls.
- Letting the strip grow with every state of the pill and shrinking the game to match, down to 55%: boards jumped on most questions and got hard to read.
- Letting the game lay itself out again for each state of the pill: boards would reflow on every question.
- Moving the pill around targets: it then covers other controls.

## Consequences

- Some games are drawn smaller while voice is on.
- Very long labels can be cut short in the pill. Screen readers and spoken replies get them whole.
- The game's area scrolls instead of the window during a match.

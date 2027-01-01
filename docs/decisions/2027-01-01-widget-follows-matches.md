# An untouched iOS widget moves to the player's matches

- **Status**: accepted. Extends [Widgets will play a person's turn-based matches with a key of their own](2027-01-01-matches-in-widgets.md).
- **Date**: 2027-01-01

## Context

An iOS widget added before its player signed in kept the computer game it started with. The grid then opened on that game's page, so the player's own matches were a page back and easy to miss.

## Decision

- **Edit Widget** starts on a separate **Automatic** value. A widget left there moves to the entry that leads the list, once for each widget key. Anything the player chooses stays.
- The grid opens on the first page of entries whenever the list has entries. Only an entry shown from a later page opens there.
- Over a computer game, a quiet line above the board names the first entry marked `strong` and switches to it when tapped. The widget reads the list for this and sends no key with the game itself.

## Alternatives

- Moving every widget off a computer game: it would override a choice the player made.
- A dot on the grid button: it takes two taps and doesn't say which game waits.
- Putting the cue in the middle of the bar: the bar's middle names the game and opens it.

## Consequences

- Widgets placed by earlier builds may hold a game's id as their default. Those stay where they are and get the cue.
- The board is a little smaller while the cue shows.
- While a key is held, a widget on a computer game asks for the list about every half hour and registers for pushes.

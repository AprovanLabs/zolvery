# An untouched iOS widget moves to the player's matches

- **Status**: accepted. Extends [Widgets will play a person's turn-based matches with a key of their own](2027-01-01-matches-in-widgets.md).
- **Date**: 2027-01-01

## Context

An iOS widget added before its player signed in kept the computer game it started with. The grid then opened on that game's page, so the player's own matches were a page back and easy to miss.

## Decision

- **Edit Widget** starts on a separate **Automatic** value. A widget left there moves to the entry that leads the list, once for each widget key. Anything the player chooses stays.
- The grid opens on the first page of entries whenever the list has entries. Only an entry shown from a later page opens there.
- Under a computer game, a pill takes the place of the game's name in the bar. It shows the icon of the first entry marked `strong` with the server's words, and switches to that entry when tapped. The widget reads the list for this and sends no key with the game itself.
- A cross on the pill dismisses the entry until its `turn` changes. The server sends `turn` with each such entry. Dismissal holds for every widget on the device, and the next entry waiting may show.
- Where the pill doesn't fit between the sides, as beside scores, it spans the whole middle of the bar and covers the sides until dismissed. The buttons at both ends stay.
- Words of the game's own, such as a prompt or a result, keep the bar for five minutes after the last move. Then the pill may take their place. A failed tap always keeps it, and so do a stage's words about a move under way.
- A stage that draws its own bar names the room to cover in `spare`. Without it the stage shows no pill.

## Alternatives

- Moving every widget off a computer game: it would override a choice the player made.
- A dot on the grid button: it takes two taps and doesn't say which game waits.
- A line above the board: it balances the layout but makes the board smaller while it shows.
- An icon without words beside scores: it doesn't say that a turn waits.

## Consequences

- Widgets placed by earlier builds may hold a game's id as their default. Those stay where they are and get the cue.
- The board keeps its size. While the pill shows, the middle of the bar doesn't open the game in the app.
- While a key is held, a widget on a computer game asks for the list about every half hour and registers for pushes.

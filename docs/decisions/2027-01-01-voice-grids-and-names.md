# Voice control reads grids on the device

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

A Sudoku board offers about 500 moves, and sending 150 of them with their facts cost ten times the estimate for each command. Moves past that cut were lost when numbers were spelled out. The model also read "Player 2" where the player said "Bot 1", and chose the wrong seat.

## Decision

- The device reads places written as "row 2, column 9" in labels and in speech, and plays a move that such a phrase clearly names. Games opt in only by writing places that way.
- Past 40 choices on a grid, the model gets at most 24 moves on cells that the words point to, with repeated facts removed, and every move off the grid. When the words point nowhere on a board filled with numbers, only those other moves and a few erasures go. On other boards the whole list goes.
- Players' names in what was said are replaced on the device by the seat names the model reads. A one-word name that is also an everyday word or a word of the game is left alone.

## Alternatives

- Asking again with a longer list after a miss: in trials it cost five to eight times the first call and turned vague commands into guesses.
- Sending bot names as they are: that would leave people's names unmatched.

## Consequences

- The usual move on a number grid costs nothing, and other commands there cost about a hundredth of a cent.
- A command that describes a cell in words no label or fact holds may miss on a large grid.

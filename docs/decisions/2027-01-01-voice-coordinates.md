# Coordinates over the board while voice is on

- **Status**: accepted. Extends [Finding voice targets by their labels](2027-01-01-voice-highlights-by-label.md) and narrows when the board stands in for words in [The voice pill gets its own space](2027-01-01-voice-pill-room.md).
- **Date**: 2027-01-01

## Context

Many boards expect players to say "row 3, column 5", "d4", or "13 to 7" without printing those numbers. Newer games also hid moves from highlights in crossword entries, cards inside piles, and things inside a player's area. And numbered options on the board marked only the piece in games such as Checkers, so players couldn't tell where each move went.

## Decision

- While voice is on, boards with four or more rows, columns, or numbered points get quiet labels for them. Labels are copied from `MiniThing.label` and appear only for the kind of coordinate that moves use. Rows and columns are read with `placesIn()`, which also reads [spoken grid moves](2027-01-01-voice-grids-and-names.md), so the board shows the numbers that parsing accepts. While the pill asks what goes in a chosen cell, that cell is outlined. Boards that print their own get none.
- `coordsOf()` in `zolvery/locate` places them with the same pairing highlights use. Rows and columns go beside the board. Points go beside it when they form one or two lines, and otherwise in a free corner of each point.
- A second line of questions on the same bridge reports what lies around the targets and follows the board, so highlights and labels don't disturb each other.
- When a board touches the frame's edge, the frame gives up a narrow margin once. That margin, the kinds of labels, and the sides they sit on are kept for the rest of the match, also between turns and while listening is paused.
- Numbers on the board stand in for the words of options only when each mark shows its whole move. A move with several targets, a target that several moves share, or a move whose words name more than its target keeps its words in the pill.
- Matching also reads runs of cells ("7 Across"), cards inside piles, details after a colon, things inside an owner's area, ordered groups laid out on a grid, boards whose cells carry no coordinates but have the same shape and contents, and puzzle tools.

## Alternatives

- Printing coordinates in every game: it changes how games look for everyone.
- Adding margins inside each game's layout: it fights the kit's own fitting.
- Numbering both ends of every option: several arrows at once are hard to follow.

## Consequences

- On narrow screens some boards are a few pixels narrower while voice is on.
- Questions about moves with a start and an end may open the pill where they used to stay on one row.

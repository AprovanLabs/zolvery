# Tic Tac Toe

Two seats share a board of nine cells, three across and three down. The cells start empty. The first seat marks first. A seat marks one empty cell on its turn, and then the other seat marks.

A line is three cells in a row, a column, or a diagonal, all holding the same seat's mark. The match records a line as soon as one exists. When the mark that just landed completes two lines, the recorded line is the earliest in this order: the top row, the middle row, the bottom row, the left column, the center column, the right column, the diagonal from the top left to the bottom right, then the diagonal from the top right to the bottom left. The seat that owns the recorded line has won. The turn does not pass.

If the board is full and no line exists, the tie setting decides.

- **The match ends**, the default. The result is a draw. The marks stay. The seat that placed the last mark remains the seat of record, because the match is over and the turn does not pass.
- **Clear the board and go on.** The marks disappear at once, the result is cleared, and the next mark belongs to the seat that did not fill the board.

A mark on a cell that already holds one, or any mark after the match has ended, changes nothing. The position, the seat of record, and the result stay as they were.

A new match empties every cell, clears the result and the recorded line, and gives the first mark to the first seat again.

There are always two seats. The other seat may be a person online or at the same device, or the platform. Wins against another person online count on the weekly board, including wins by forfeit. The platform's strength is the one the table chose before the first mark. Easy takes a line that is available immediately and otherwise marks without looking ahead. Medium also blocks a line the opponent would complete on the next turn. Hard does not give away a result that is already forced.

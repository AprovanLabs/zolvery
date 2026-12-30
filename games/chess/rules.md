# Chess

Two players move armies across a board of 64 squares. White moves first, and then the players take turns moving one piece. The first player plays White unless the setup says otherwise. Trap the other king to win.

## How pieces move

- **King.** One square in any direction.
- **Queen.** Any distance along a row, column, or diagonal.
- **Rook.** Any distance along a row or column.
- **Bishop.** Any distance along a diagonal.
- **Knight.** Two squares one way and one to the side. Only the knight jumps over other pieces.
- **Pawn.** One square forward, or two from its starting square. It captures one square diagonally forward.

A piece captures by landing on an enemy piece. No piece may land on one of its own.

## Special moves

- **Castling.** Move the king two squares toward a rook, and the rook hops to the king's other side. Neither piece may have moved before, and the squares between them must be empty. The king can't castle out of check, across an attacked square, or into check.
- **En passant.** When a pawn advances two squares and stops beside an enemy pawn, that pawn may capture it as if it had moved only one. This is allowed only on the very next move.
- **Promotion.** A pawn that reaches the far side becomes a queen, rook, bishop, or knight of its color.

## Check and checkmate

A king under attack is in check. You must get out of check at once, and you may never make a move that leaves your own king in check. If there is no way out, it is checkmate and the game is lost. You may also resign on your turn.

## Draws

The game is drawn at once when:

- the player to move has no legal move and is not in check, which is stalemate;
- neither side can ever checkmate: only kings remain, or kings and a single knight or bishop, or kings and bishops that all stand on squares of one color;
- the same position has come up five times;
- each player has made 75 moves without a capture or a pawn move, unless the last of them is checkmate.

On your turn you may claim a draw when the same position has come up three times, or each player has made 50 moves without a capture or a pawn move. You may also claim when one of your moves would bring that about. Positions count as the same only when the same player is to move and the same castling and en passant moves are possible.

You may offer a draw once on each of your turns. Your opponent accepts it or plays on.

## Opponents

Play a bot, a friend on the same device, or a friend at an online table. Easy looks one move ahead and often slips. Medium looks at your reply. Hard searches further ahead and follows exchanges of pieces. Bots accept a draw when they are clearly behind.

Wins against another person online count on the weekly board, including wins by forfeit.

## Controls

Tap a piece, then a marked square. On a keyboard, use the arrow keys to move around the board, Enter or Space to choose, and Escape to let go.

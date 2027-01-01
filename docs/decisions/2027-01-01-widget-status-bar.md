# The bar under a widget's board shows sides as pieces

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Widgets printed the server's `status` as a line of text under the board. Most of the time it said "Your turn", and longer lines were cut off.

## Decision

The bar is a small scoreboard of fixed height. The player's piece is on the left and the computer's on the right. A ring and full opacity mark the side to move, and a crown marks the winner. Neither side prints a name.

- The middle prints the game's name until there is a note or a result. A finished game with neither a winner nor a note is a draw.
- Restart keeps one slot and fills in when the game is over or has stopped. Android puts its game switcher in a matching slot at the other end.
- Failures use a few fixed words. The full `status` remains for screen readers.
- Clients read optional fields from the server. An answer without `pieces` comes from an older server or a kept game, and clients infer the bar from the fields every answer has.

## Alternatives

- Labels such as "You" and "Computer" beside the pieces: they crowded the middle on small phones and shifted it between turns.
- A "Play again" button with words: it changed the bar's shape at the end of a game.

## Consequences

- The reason a game ended, such as "Checkmate", is only spoken.
- Android widgets can't be resized narrower than 250dp. Narrow ones tighten the bar's gaps and leave scores to screen readers. The app asks for `ACCESS_NETWORK_STATE` to tell being offline from an unreachable server.

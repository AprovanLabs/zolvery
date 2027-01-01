# One line for whose turn it is in a chat

- **Status**: accepted. Extends [0091](0091-names-once.md) and [Profile pictures and game icons in table previews](2026-12-31-avatars-in-table-previews.md).
- **Date**: 2027-01-01

## Context

A table inside a chat had a boxed bar under the game saying whose turn it was. The game's own status line often said the same thing just above it, so a player read "Your turn. Drop a token." and then "Your turn" again. The picture in a chat bubble boxed the same news in a filled pill and tinted player rows, and Messages drew the app's badge over its top left corner.

## Decision

Inside a chat the game's `Status` line is the one place that says whose turn it is. The page passes `whose` to the frame, and the kit folds the turn into the line:

- On the player's turn a dot in their seat color leads the line. "Your turn" is set in bold where the game says it, and is added only when the line holds nothing but news. Before the first move of an invitation it reads "Make the first move".
- While waiting, three soft dots lead "Waiting for their move". A lone opponent already named in `Seats` isn't named again. Among several players the line names who is up.
- A view without a `Status` line gets one beneath it.

Under the game only the Send button remains, with a short note on what became of the bubble. The row keeps its height.

Table cards drop the pill, the boxes, and the tint. The turn or result is a plain headline, players sit in open rows divided by hairlines, and a ring around an avatar marks who is up. The board or large icon moves to the right, and every layout leaves the top left corner empty.

## Alternatives

- Keeping the bar and hiding the game's line: the game's guidance and news would be lost.
- Restyling the bar: the turn would still be said twice.

## Consequences

- Every game that uses `Status` or `Controls` gets the line without edits. Games outside a chat look as before.
- Rules are untouched, so open matches carry over to the new frames.
- Table cards get new addresses. Cards for leaderboard places and shared entries keep their look.

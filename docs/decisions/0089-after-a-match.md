# 0089. The end of a match

- **Status**: accepted. Extends [0063](0063-specific-tags.md).
- **Date**: 2026-12-31

## Context

After a match the result, "Play again", and "Change settings" wrapped loosely under the board. Players who wanted something else had to go back to the list, and games that skip the setup screen never showed similar ones.

## Decision

`Stage` lays out the end of every match the same way, in one narrow column under the board: the result as a headline, then its buttons sharing one row, then whatever features add through `game.result`.

A board that fills the screen leaves no room for that column. When a match ends in front of the player, the page waits a moment for the last move and then scrolls just far enough to show the result. It stays put if the player scrolls or acts first, if a dialog is open, or if the match was already over when opened.

A new slot, `game.next`, closes that column on the game page. Discovery fills it with one similar game the player hasn't played lately, taken from `useRelated`, and quiet links to the game's tags. Online tables, embeds, previews, and offline play leave it out.

## Alternatives

- Two suggestions and a row of tag chips: it competed with the result and repeated the setup screen.
- Shrinking the board to make room: the final position would jump, and games published earlier ignore it.
- A bar floating over the board, or a dialog:: it would hide the final position.
- Reusing `game.result`: tables fill that slot too, and a group there is still together.

## Consequences

- The column takes no room from the board. On a full screen the top of the board scrolls out of view to show the result.
- Nothing shows there while the catalog loads, when it fails, or for games outside the catalog.

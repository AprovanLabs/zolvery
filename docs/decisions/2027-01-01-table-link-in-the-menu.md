# A table's link is shared from its menu

- **Status**: accepted. Supersedes when [0053](0053-sharing-through-a-host.md) offers a per-turn link during a match and the row it kept for that.
- **Date**: 2027-01-01

## Context

After each move at a turn-based table, a prominent **Send your move** button sat under the board. It only shared a link, since the server had already saved the move and passed it on. Players who weren't playing through a chat took it for a step they had to finish, and the row kept for it took room from every turn-based board. [Notifications](2027-01-01-offering-notifications.md) and play inside iMessage now cover much of what the button was for.

## Decision

- Outside a chat, nothing under the board asks a player to send a move, and no row is kept there for it.
- **Share table link**, a quiet button in the table's details, shares the per-turn link at any point of a match with another person, at either pace and whoever is up. `handoff()` in `apps/web/src/table/handoff.ts` still decides what is shared.
- When someone accepts an invitation whose host could move first, the room kept for the invitation goes back to the board.
- The Turn-based card says "Play whenever you like" and uses the hourglass that marks this pace elsewhere.
- Invitations, **Share result**, and sending inside a chat stay as they were.

## Alternatives

- A quieter reminder left under the board: it would still take the row.
- Removing the button altogether: the page would have no way to share a match under way, and the top bar's Share leads to the game's own page.
- Offering it only when the opponent can't be notified: the server would have to tell one player about another's settings.

## Consequences

- A player who is away without notifications hears of a move when they next open Zolvery, unless someone shares the link from the menu.
- The board grows once when an early invitation is accepted.

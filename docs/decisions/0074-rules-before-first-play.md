# 0074. Rules before the first match

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Players open a new game's rules before they play it. The Rules control was a quiet icon that moved into the side panel on phones, and the rules replaced the panel's contents.

## Decision

One dialog in the shared game layout shows a game's `rules.md`, for built-in and makers' games alike. A labeled Rules button leads the top bar at every width. Games without rules show neither.

The dialog opens by itself before a player's first match of each game. The match is created only after the dialog closes, so no clock, real-time run, or daily attempt starts while the player reads. Each match source answers `ahead` with what opening would do, without doing it. A match the player already has resumes at once and counts as known. A match that can't open shows its usual notice.

The device remembers which games the player knows, so guests, accounts, and offline play behave alike. Closing the dialog, however it was opened, marks the game known.

At an online table the dialog opens while the player waits in the lobby or considers an invitation, and closes if the match starts. Spectators and players arriving mid-match see only the button. Embedded games offer the button alone, so a dialog never takes over another site. Inside a chat app the app leads, and the button remains. The editor preview doesn't use this layout.

## Alternatives

- Remembering on the account: it would follow players across devices, but needs a second path for guests and offline play.
- Pausing a match already open: each game and the server would need to support pausing.
- Opening on the setup screen: it would cover the page for anyone just browsing.

## Consequences

- A player on a new device sees the rules again, unless they resume a match there.
- The Playwright config marks every game known in every browser context, so specs written alongside this change keep passing. `newcomers()` in `e2e/returning.ts` turns that off.
- A new match source that resumes matches should implement `ahead`.

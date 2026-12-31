# 0053. Sharing goes through one host

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players who take turns over days need to tell each other in a chat that it's the other's move, and players of daily games want to compare results. A later native app, such as one inside iMessage, will send these its own way.

## Decision

`apps/web/src/app/host.ts` is the one place the web app shares anything. In a browser it opens the share sheet on touch screens and copies elsewhere. A native host replaces parts of it with `setHost` and receives the table, match, and move number beside the link.

While other people hold the turn, the table page offers to send a per-turn link from [0051](0051-link-previews.md). Unhurried tables always offer it, and live tables only while the other player is away. `Table.mover` says who moved last. Browsers send that link alone, because its preview already says whose turn it is and some messengers drop the preview when words come with it.

A finished daily match offers to share its `Result.label` with the score, time, and place on a daily leaderboard, and a link to `/play/:slug?mode=daily`. The words are put together on the device.

## Alternatives

- Sharing a picture of the player's screen: it can show hidden cards or the day's answer.
- Per-game share text: it would change compiled rules and close open matches.

## Consequences

- `Result.label` must never hold a puzzle's answer.
- Unhurried tables keep a row free under the game for this button, so a game that fills the screen ([0055](0055-games-fill-the-screen.md)) keeps its size from turn to turn. Elsewhere that row appears once and stays until the match ends.
- Nothing new is stored on the server.

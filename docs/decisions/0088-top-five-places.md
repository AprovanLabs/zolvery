# 0088. Celebrating and sharing a top five place

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Finishing near the top of a public leaderboard looked like any other result. Players had no picture of it to send to friends.

## Decision

`isTopPlace()` in `packages/kit/src/platform/boards.ts` is the one test for a place worth celebrating: rank 1 to 5 on a public game's leaderboard. Players tied at a rank share it.

Under a match's result, `TopPlace` replaces the usual line for the leaderboard that would be shown there. It stays away after a loss to another player, a forfeit, or a match from an earlier period, and animates only when the match ended on that screen. The same leaderboard, on its page and in the scores dialog, shows one line with a way to share.

Sharing sends a link made by `placePath()`: the leaderboard's own address with the player added. The previews feature of [0051](0051-link-previews.md) reads that player's place through `BOARDS` and draws it with the same canvas, cache, and limits as tables. `ShareButton` opens the native share sheet where there is one, and elsewhere a dialog with the picture, the link, and a download. Someone opening the link sees whose place it is and a way to play.

Nothing new is stored. The server answers from the leaderboard as it stands.

## Alternatives

- Drawing the picture in the browser: a second renderer, and messengers would still show the game's usual preview.
- Storing each achievement: it would survive a fall in rank, at the cost of storage, expiry, and deletion.
- Requiring a minimum number of players: early players of a game would never see it. On boards of five or fewer the words name the place instead of "the top 5".

## Consequences

- A link stops showing the place once its player drops below fifth, the result is hidden, or the account is deleted. It then previews as the game. Messengers may keep an earlier preview.
- Anyone can make such a link for a top place. It shows only what the public leaderboard shows, and is kept out of search results.
- On a board that keeps the best result, a later win celebrates the place the player already holds.
- A top five daily result shares the place link in place of the daily text.

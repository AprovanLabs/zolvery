# 0075. Moderators unlist and relist any game

- **Status**: accepted. Amends [0038](0038-private-games-and-review.md) and [0039](0039-game-discovery.md).
- **Date**: 2026-12-31

## Context

Moderators could hide or delist a maker's game, and taking a first-party game down needed a deploy. Hiding is a sanction, and delisting revokes approval, so bringing a game back meant another review and fresh leaderboards.

## Decision

A moderator can unlist any listed game, first-party or made by a maker, and relist it. `unlisted_games` in the database holds the slugs, so the choice outlives deploys and follows a renamed first-party game through `formerly`. `LISTINGS.setUnlisted()` changes it and `POST /api/games/:slug/unlisted` exposes that to moderators.

An unlisted game is served as a private one. `catalog.list()` leaves it out for everyone, `catalog.get()` returns it marked `private` and `unlisted`, and its files move behind the expiring addresses private games use. Catalog, search, dailies, favorites, history, boards, tables, notifications, embeds, and link previews all follow from that.

The game's listing is left alone. `LISTINGS.onChange` doesn't fire, so approvals, leaderboards, usage, and curation stay as they were and relisting needs no review.

Moderators and the game's maker keep access, as with any private game. Invitations are suspended: `can()` ignores `invited` on an unlisted game and refuses `game.invite` and `game.join`. The invitations themselves are kept. `GET /api/shared` lists unlisted games for those who can reach them.

## Alternatives

- Reusing `PUBLISHING.setHidden`: it exists only for makers' games, leaves files reachable by hash, and means a sanction.
- Clearing `maker_games.listed`: relisting would need a review and clear the leaderboards.
- Showing unlisted games inside moderators' catalog: every consumer of `catalog.list()` would have to filter them.

## Consequences

- Only a listed game can be unlisted. At most `BUDGET.review.unlisted` are unlisted at once.
- The maker can still play, edit, and delete the game and submit updates. Approving an update doesn't relist it. The maker's own Unlist is refused meanwhile. Delisting or deleting the game ends the hold.
- Tables and matches wait. Watchers who lost access are disconnected, and the tables don't count toward their limits. Idle tables and matches still expire as usual.
- Ranked and daily results that moderators or the maker earn while a game is unlisted count, since dailies run only as ranked matches.
- A remix of an unlisted game is shown without its credit until the original is back. The name of an unlisted game stays taken.
- JSON answers are `no-store`, signed files are `private`, and link previews are the same for everyone. Files a browser fetched while the game was public may remain in that browser's cache.
- The offline library drops an unlisted game on the next online visit, and sooner in an open tab.
- Moderators' own history and favorites omit unlisted games until they are relisted.

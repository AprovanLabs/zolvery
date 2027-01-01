# Unlisted games are listed only in moderation

- **Status**: accepted. Amends [0075](0075-unlisting-games.md).
- **Date**: 2026-12-31

## Context

[0075](0075-unlisting-games.md) kept unlisted games out of `catalog.list()` but returned them through `GET /api/shared`. The home page of every moderator therefore carried a shelf of unlisted games, and showed tables and invitations for them. A maker saw the same shelf for their own games. Games a moderator hid through [moderation](0016-ai-budget-and-moderation.md) were already off the home page, but still appeared under **Games made** on their maker's profile for moderators and the maker.

## Decision

No one's home page, moderators included, lists a game that a moderator unlisted or hid. `GET /api/shared` leaves such games out for everyone, so the **Shared with you** shelf and the tables and invitations on the home page follow. `GET /api/unlisted`, for moderators only, supplies the list at `/moderation/catalog`. Each row there opens the game and has a Relist button.

**Games made** on a profile uses `isPublic`, as the home page, search, and suggestions already did.

Access is unchanged. Moderators and the game's maker can still open an unlisted game by its address and play it.

## Alternatives

- Filtering `GET /api/shared` in the browser: every consumer would have to remember to, and each visit to a moderator's home page would load every unlisted game.
- Keeping the shelf for makers: they already find the game, marked as unlisted, among their own games at `/make`.

## Consequences

- Moderators find unlisted games only at `/moderation/catalog`. The dialog that unlists a game says so.
- Tables and invitations for an unlisted game are listed on that game's setup screen and no longer on the home page.
- Turn notifications, the passing notice of a new invitation on other pages, and the table list of the [iOS prototype](0059-ios-prototype.md) still cover tables of an unlisted game for moderators and the maker.
- Match history on a profile can still show moderators and the maker a game hidden through moderation. Unlisted games were already left out of it.

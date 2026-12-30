# 0038. Private games and review before listing

- **Status**: accepted. Amends [0005](0005-invite-only-makers.md), [0010](0010-editor-and-publishing.md), and [0036](0036-guests-at-casual-tables.md).
- **Date**: 2026-12-30

## Context

Publishing put a maker's game in the public catalog at once. The checks never rendered the view, so games with identical pieces or a collapsed board passed. Makers also had no way to try a game with friends before everyone could see it.

## Decision

A maker's game starts private and reaches the public catalog only after a moderator approves one exact version. Makers stay invite-only. First-party games are always listed, and maker games live before this change stay listed.

`can()` refuses every action on a game marked `private` unless the actor made it, moderates, or the game carries `invited`. Only `seenBy()` sets that flag, for one viewer, so a caller that forgets it stays closed. `catalog.list()` holds listed games only.

Files of unlisted versions are served at signed addresses that last 6 to 12 hours, because the frame host gets no session cookie. Private games can't be remixed, embedded, or saved offline.

A maker shares a private game with up to 25 players, through a link they can replace or turn off, or by picking recent opponents. Invitees may join as guests under the rules of [0036](0036-guests-at-casual-tables.md), and guests may report a private game. The game is labeled "Not reviewed".

Submitting freezes one version. A maker may have two waiting. The reviewer plays it at phone and desktop sizes, reads its source and daily content, and approves, requests changes, or declines. Approval needs a checklist covering fun, clarity, phone layout, and fit with thinking, puzzle, card, and board games. Real-time action games aren't listed.

Listing a private game starts its leaderboards fresh. Every update to a listed game is reviewed while the approved version stays live. Returning to an earlier approved version is immediate. Daily content uploaded for a listed game waits for review. A maker may unlist a game and a reviewer may delist one. Listing it again takes another review. Hiding remains for abuse. Listed games stay remixable.

`checkGame` gained warnings and a stricter tier for submission. Only clear failures block: missing listing details, links or hidden characters in the name or description, a copied name, and matches that don't finish. A game without a bot needs one recorded playthrough, which the server replays. Layout is checked by a probe in a separate build of the frame, in the maker's browser as advice and again in the reviewer's.

## Alternatives

- Publish at once and review afterward: poor games reach players first.
- A public area for unreviewed games: it brings harmful content and unmoderated chat to an audience that starts at 13.
- Accounts only for invitees: signing up before trying a friend's game loses testers.
- Rendering games on the server: a headless browser doesn't fit in 200 MB.
- A separate test version of a listed game: every feature would need two live versions.

## Consequences

- Load a game someone asked for with `gameFor()`. Consumers of `MATCHES.onFinish` check `LISTINGS.listedAt()`, since private games have server matches too.
- Clients use the file addresses they are given and never build them from a version.
- An invitee can copy what they play, and a removed player's file addresses work until they expire. A removed guest can return under a new name while the link is on.
- Only the maker and reviewer can play a pending update to a listed game.
- Guests can't start daily or ranked matches, so a private game that needs uploaded content takes an account.
- The probe recognizes only kit pieces. Custom drawings still need a person to look.
- The CLI's `--publish` releases privately, and `--submit` requests review.

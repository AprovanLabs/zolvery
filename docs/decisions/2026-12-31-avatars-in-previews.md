# Profile pictures in link previews

- **Status**: accepted. Extends [0051](0051-link-previews.md), [0081](0081-profile-pictures.md), and [0096](0096-top-five-places.md).
- **Date**: 2026-12-31

## Context

The card for a top five place named its player but didn't show them. Profile pictures were stored with a copy meant for previews, and nothing drew it.

## Decision

`avatar()` in `apps/server/src/previews/draw.ts` is the one way previews draw a player: their round profile picture inside a colored ring, or their initial on that color. `Canvas.paste()` takes a shape to clip to. The web `Avatar` and previews share `initial()`. The top five card shows the player above the five steps, ringed in gold, and moves the game's icon beside its name.

Previews read pictures only through `PICTURES`, which answers for an anonymous visitor. The picture's id is part of the card's key, so replacing, removing, or moderating a picture, or hiding its owner, changes the card at once. A signed-in viewer who blocked the player gets the initial. A card drawn without a picture that couldn't be read isn't kept.

Cards that show a profile picture are sent `private, max-age=600`, the same ten minutes browsers keep the picture itself. Every drawn card carries `noindex`.

## Alternatives

- A key in the link proving its player shared it: it would need a signature and a secret on every server, and the card shows only what the public leaderboard already shows.
- Keeping the one-day public cache: a removed photo would outlive the promise made for profile pictures.
- Filtering PNG rows to shrink photos: a photo adds well under 100 KB, far inside what messengers accept.

## Consequences

- Anyone can make a link whose card shows the public picture of a top five player. The privacy page says so.
- Messengers may keep a card after its picture is removed.
- A card with a photo is about 150 KB, so the 4 MB cache holds fewer cards when many show photos.
- Table previews still draw seat tokens. They can use `avatar()` and `faceOf()` later.

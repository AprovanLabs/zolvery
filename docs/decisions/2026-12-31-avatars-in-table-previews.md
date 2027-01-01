# Profile pictures and game icons in table previews

- **Status**: accepted. Extends [Profile pictures in link previews](2026-12-31-avatars-in-previews.md) and [0072](0072-summaries-and-short-links.md).
- **Date**: 2026-12-31

## Context

The card for an invitation or a move marked players with seat tokens. Most layouts left out the game's icon, so cards for different games looked alike.

## Decision

Every table card draws players with `avatar()`, ringed in their seat's color, and puts the game's icon beside its name with `badge()`. Both live in the shared drawing code, so every game gets them. The layouts stay the same, with larger avatars.

A table link doesn't say who sent it, so the card shows the players at the table. An invitation before the first move shows the host alone. Elsewhere `facesFor()` loads at most four pictures: the likely sender (the host of an invitation, otherwise the last person to move), the host, whoever is up or won, and then the rest in seat order. Others get their initial.

The rules for top five cards apply unchanged: pictures come through `faceOf()` and `PICTURES`, their ids are in the card's key, a viewer who blocked a player gets the initial, and cards with a picture are sent `private, max-age=600`. If looking up a picture fails, the table's preview goes out without it and isn't kept.

## Alternatives

- Naming the sender in the link: every way of sharing a link would have to change, and anyone could still name another player.
- Showing only the likely sender: a reminder sent by someone else would show the wrong person, and the other players would look left out.

## Consequences

- Anyone with a table link can get a card with its players' public profile pictures, which the table page already shows them. Turn notifications carry the same card. The privacy page says so.
- Each table preview costs up to four lookups of profile pictures.
- On boards, the seat color alone ties a player to their pieces, since the seat's emblem is gone from the player's mark.
- A card with four photos can pass 200 KB, so the 4 MB cache holds fewer cards.
- Makers' games have no icon the server can draw, so their cards show the name alone.

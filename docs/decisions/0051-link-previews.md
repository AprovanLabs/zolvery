# 0051. Link previews drawn from the spectator's view

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Messengers build a card for a shared link from the page's HTML without running scripts, so every Zolvery link looked the same. A preview travels further than the link's first reader and can outlive the table it shows. The server has no room for a headless browser.

## Decision

`app.dress()` lets the `previews` feature write Open Graph tags into the app's page. `GET /api/preview?path=` and the `PREVIEWS` service return the same `LinkPreview` for clients that draw their own cards.

Every preview is built for an anonymous visitor, whoever asks. Private, hidden, and missing games get Zolvery's own preview. The build draws one 1200×630 picture per built-in game. For some games a `Sketcher` in `apps/server/src/previews/games/` reduces `observe(record, null)` to cells and pieces, and one small rasterizer draws it on request.

`turnPath()` gives each move its own address, so messengers that cache previews fetch a new one. Every such address opens the live table.

## Alternatives

- Screenshots uploaded by players: they can be forged and can show hidden state.
- A hook in the game contract: it would change compiled rules and close open matches.
- A headless browser or native graphics library on the server: too heavy for the container.

## Consequences

- Previews show players' names and whose turn it is to anyone holding a table link.
- Games by makers, and built-in games without a sketch, get words and a fixed picture.
- Pictures hold no text, which messengers show beside them.
- An old turn link describes the table as it stands now.

# Link previews

What messengers show for a shared link. See decisions [0051](../../../../docs/decisions/0051-link-previews.md), [0072](../../../../docs/decisions/0072-summaries-and-short-links.md), and [0096](../../../../docs/decisions/0096-top-five-places.md).

- `GET /api/preview?path=/t/:id` returns a `LinkPreview`. Other features get the same from `PREVIEWS`.
- `/play/:slug` and `/boards/:slug` describe the game, `/t/:id` and `/table/:id` describe the table, `/browse/:id` describes a category or tag beside Zolvery's picture, and everything else gets Zolvery's own preview.
- `/boards/:slug?board=&player=&day=` describes one player's place in the top five of that leaderboard, read as it stands now. `placePath()` makes the link. Once the place is gone the link describes the game.
- `/e/:link` describes one [shared entry](../showcase/README.md) as anyone with the link sees it. `entry.ts` gathers what is told and `scene.ts` draws its scene or drawing at its last moment, with the geometry in the kit's `play/outline.ts`. These pictures are cached briefly and go when the entry is hidden.
- A table's preview carries a `MatchSummary` in `summary`. Its words and its picture both come from that.
- Pictures live under `/preview/`. A game's picture is named by its version and a digest of its icon, and Zolvery's own by a digest of the picture, so a redrawn one gets a new address. `/preview/icon/` serves a game's square icon as a PNG under the same name. `/preview/tile/` serves the rounded icon tiles that [widgets](../../../../docs/widgets.md#icons) show, named by a digest of the tile. The build draws each game's tile and records its digest in the index, so listing games draws nothing. The server draws stock tiles, and a game's tile when the build left none. `BOARD_ART.tile` gives a tile's address. `/preview/site.png` always serves the current one. Every table and top place gets one drawn on request, named by what it shows. Pictures and summaries are cached and limited within `BUDGET.previews`. Past the limit for pictures the game's usual picture is sent, and a summary that is late or fails is left out. Summaries are kept in the shared `cache` from `core/shared.ts`. When the engine or the database is briefly unavailable, the next request asks for the summary again.

Pictures keep color for meaning, as [decision 0071](../../../../docs/decisions/0071-fewer-accent-colors.md) asks of games: seat colors for players and whose turn it is, and gold for a win, a top place, a winning line, or the last move. Backgrounds, sketched boards, and open seats stay neutral. Mini views keep the colors they have in play.

A table's card says whose turn it is or who won in a plain headline and lists players in open rows. Its top left corner, `BADGE_CORNER` in `draw.ts`, stays empty because Messages draws the app's badge over it. See [the decision](../../../../docs/decisions/2027-01-01-turn-status-in-chat.md).

## Profile pictures

`avatar()` in `draw.ts` draws a player the way the app's `Avatar` does: their round profile picture, or their initial. Every drawn card uses it, and `badge()` puts the game's icon beside its name. See [the decision](../../../../docs/decisions/2026-12-31-avatars-in-previews.md).

Table previews ring each avatar in the player's seat color and keep a question mark for an open seat. An invitation before the first move shows the host. Elsewhere `facesFor()` picks up to four players, starting with whoever likely sent the link: the host of an invitation, or the last person to move. See [the decision on tables](../../../../docs/decisions/2026-12-31-avatars-in-table-previews.md).

To show a picture on another card, get its id from `faceOf()`, put the id in the card's key, load the pixels with `pixelsOf()` inside `draw()`, and set `personal`. Load only the few a card shows. `faceOf()` answers through `PICTURES` from `../pictures/service.ts` for an anonymous visitor and leaves out players the viewer blocked. Cards with a profile picture may be cached for ten minutes. A photo adds up to about 100 KB to a card. See [profile pictures](../pictures/README.md), and keep the privacy page in step.

## Drawings in mini mode

The build turns the kit's figures and the pictures in each game's `art/` folder into pixels (`gameArt()` in `build.ts`). `scene.ts` lays them over mini pictures. A figure, or an SVG that paints with `currentColor`, keeps how much of each pixel takes the chosen color, so one copy serves every color. Pictures stay packed in memory, within `BUDGET.widgets.artBytes`. Resized copies share one reused block of `artSizedBytes`. See [the decision](../../../../docs/decisions/2027-01-01-shared-game-art.md).

## Summarizing a game

Any turn-based game may add `summary.ts` beside `game.tsx`:

```ts
import { defineSummary } from 'zolvery';

export default defineSummary<View>((v, { result }) => ({
  scores: v.scores,
  unit: 'points',
  note: result ? undefined : `Round ${v.round} of 5`,
  board: {
    rows: 3,
    cols: 3,
    cells: v.cells.map((p) => (p === null ? null : { piece: { seat: p } })),
  },
}));
```

`v` is what spectators see. Every field is optional, and [`summary.ts`](../../../../packages/kit/src/summary.ts) in the kit lists them. Without a `board` the picture shows the scores large. Without a summary it shows the players, the turn, and the result.

The compiler carries the summary after the rules and runs it separately. The publish checks run it through a match, `m.summary(fn)` runs it in a test, and `previews.test.ts` draws every built-in game's summary.

## Mini views

A table's card draws one part of the game's [mini view](../../../../docs/mini-mode.md#link-previews) in place of the summary's `board` when the build found that it reads well. The build records the kind of part as `preview` in the index. `MATCHES.preview()` gets the summary and that part from the spectator's view in one run, and asks for the summary alone if that run fails. `layPreview()` lays the part out and `drawMarks()` paints it. The summary's board stands in whenever there is no part to draw. See [the decision](../../../../docs/decisions/2027-01-01-mini-views-in-previews.md).

## Text

`text.ts` draws from outlines in `glyphs.ts`, which `scripts/glyphs.mjs` bakes from the kit's fonts. They cover Latin letters. A name in another script appears in the picture as "Player 1" or "A player" and in the words beside it as written.

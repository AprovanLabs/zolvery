# Link previews

What messengers show for a shared link. See decisions [0051](../../../../docs/decisions/0051-link-previews.md), [0072](../../../../docs/decisions/0072-summaries-and-short-links.md), and [0096](../../../../docs/decisions/0096-top-five-places.md).

- `GET /api/preview?path=/t/:id` returns a `LinkPreview`. Other features get the same from `PREVIEWS`.
- `/play/:slug` and `/boards/:slug` describe the game, `/t/:id` and `/table/:id` describe the table, `/browse/:id` describes a category or tag beside Zolvery's picture, and everything else gets Zolvery's own preview.
- `/boards/:slug?board=&player=&day=` describes one player's place in the top five of that leaderboard, read as it stands now. `placePath()` makes the link. Once the place is gone the link describes the game.
- A table's preview carries a `MatchSummary` in `summary`. Its words and its picture both come from that.
- Pictures live under `/preview/`. A game's picture is named by its version and a digest of its icon, so a redrawn icon gets a new address. Every table and top place gets one drawn on request, named by what it shows. Pictures and summaries are cached and limited within `BUDGET.previews`. Past the limit for pictures the game's usual picture is sent, and a summary that is late or fails is left out. Summaries are kept in the shared `cache` from `core/shared.ts`. When the engine or the database is briefly unavailable, the next request asks for the summary again.

Pictures keep color for meaning, as [decision 0071](../../../../docs/decisions/0071-fewer-accent-colors.md) asks of games: seat colors for players and whose turn it is, and gold for a win, a top place, a winning line, or the last move. Backgrounds, boards, and open seats stay neutral.

## Profile pictures

Previews don't draw players' profile pictures yet. To add them, list `pictures` in `after` and use `PICTURES` from `../pictures/service.ts`. `of(player)` returns the id of the picture the public sees, which belongs in the key of the drawn picture. Each upload stores a 192×192 copy in the same deflated RGB format as `icon.rgb`, about 110 KB decoded. `pixels(id)` returns it at `PIXELS_SIDE`, and `pixels(id, side)` resizes it for `Canvas.paste()`. Load only the few a card shows and draw the seat token when the answer is null. Photos compress worse than flat art, so measure the cache before shipping. See [profile pictures](../pictures/README.md), and mention previews under profile pictures on the privacy page.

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

## Text

`text.ts` draws from outlines in `glyphs.ts`, which `scripts/glyphs.mjs` bakes from the kit's fonts. They cover Latin letters. A name in another script appears in the picture as "Player 1" or "A player" and in the words beside it as written.

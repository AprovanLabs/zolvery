# Link previews

What messengers show for a shared link. See decisions [0051](../../../../docs/decisions/0051-link-previews.md) and [0072](../../../../docs/decisions/0072-summaries-and-short-links.md).

- `GET /api/preview?path=/t/:id` returns a `LinkPreview`. Other features get the same from `PREVIEWS`.
- `/play/:slug` and `/boards/:slug` describe the game, `/t/:id` and `/table/:id` describe the table, and everything else gets Zolvery's own preview.
- A table's preview carries a `MatchSummary` in `summary`. Its words and its picture both come from that.
- Pictures live under `/preview/`. Every table gets one drawn on request, named by what it shows. Pictures and summaries are cached and limited within `BUDGET.previews`. Past the limit for pictures the game's usual picture is sent, and a summary that is late or fails is left out.

Pictures keep color for meaning, as [decision 0071](../../../../docs/decisions/0071-fewer-accent-colors.md) asks of games: seat colors for players and whose turn it is, and gold for a win, a winning line, or the last move. Backgrounds, boards, and open seats stay neutral.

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

`text.ts` draws from outlines in `glyphs.ts`, which `scripts/glyphs.mjs` bakes from the kit's fonts. They cover Latin letters. A name in another script appears in the picture as "Player 1" and in the words beside it as written.

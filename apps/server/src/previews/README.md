# Link previews

What messengers show for a shared link. See [decision 0051](../../../../docs/decisions/0051-link-previews.md).

- `GET /api/preview?path=/table/:id` returns a `LinkPreview`. Other features get the same from `PREVIEWS`.
- `/play/:slug` and `/boards/:slug` describe the game, `/table/:id` describes the table, and everything else gets Zolvery's own preview.
- Pictures live under `/preview/`. Board pictures are cached and rate limited within `BUDGET.previews`. Past the limit the game's usual picture is sent.

## Sketching a game

Add `games/<slug>.ts` with a default export of `defineSketch((view) => ({ rows, cols, cells }))`. The view is what a spectator sees. Only built-in games with online tables can have one. `previews.test.ts` plays each sketched game and draws it.

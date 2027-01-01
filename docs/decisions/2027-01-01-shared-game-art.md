# Share game art between the full game and mini mode

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md).
- **Date**: 2027-01-01

## Context

Mini mode drew its own small set of marks. A game's distinctive art was left out, replaced by a generic mark, or redrawn by hand in `mini.ts` with the few path commands the mini renderer reads.

## Decision

- The `art` field in `mini.ts` also accepts the name of any drawing `<Figure>` knows. Both read the same paths in `packages/kit/src/figures.ts`.
- A game keeps art of its own as `.svg` or `.png` files in `art/`. `game.tsx` shows one with `<Figure art="name" />`, and `mini.ts` names the same file.
- `art` now also works on cells, under the piece, and on stats.
- The build rasterizes every picture once, at 128 pixels with transparency. The server loads them on demand and blends them into the picture it already draws.
- A figure is stored once, with a fifth byte per pixel for how much of it is body. The server adds the body color while blending.
- The compiler embeds the files in the view and gives the mini view only their names. Rules builds ignore them, so rules digests stay the same. Games that neither have a mini view nor use `<Figure art>` are left alone, since older games may keep ordinary images in `art/`.

## Alternatives

- Rendering the full game in a headless browser: several times the CPU per picture, a separate server for the memory, and most games would still need a compact layout.
- Teaching the mini renderer all of SVG: games draw with arbitrary SVG and CSS, and the work would run on every tap.
- One stored copy of each figure per color: many times the memory.

## Consequences

- Installed widgets show the new art without an update, because they still receive one PNG.
- Only built-in games get pictures in mini mode, since the pixels come from the build.
- Files keep fixed colors. Art that changes color per seat needs one file per color for now.
- Memory is bounded by `BUDGET.widgets.artBytes` and `artSizedBytes`.

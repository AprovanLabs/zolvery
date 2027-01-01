# Recolor a game's own art and draw it in more places

- **Status**: accepted. Extends [shared game art](2027-01-01-shared-game-art.md) and replaces its limit of fixed colors.
- **Date**: 2027-01-01

## Context

Moving more games to shared art showed gaps. Creatures and pieces take a different color per kind or seat, several mini views draw everything in a `scene`, and numbers sit on top of drawings. With many games played in turn, the cache of unpacked pictures kept replacing its entries, and the dropped buffers waited for garbage collection.

## Decision

- An SVG in `art/` that paints with `currentColor` can be recolored. `color` on its root is its usual color.
- The server stores such a picture the way it stores a figure, with one extra byte per pixel, and adds the color while blending.
- The compiler reads such an SVG into plain shapes, and `<Figure art>` draws them inline so `seat` and `color` apply. Only an allowlist of shapes and attributes passes, so the file can't bring in scripts, styles, or links.
- `art` also works as a scene shape and on moves shown in a menu. A drawing's `tone` and a scene's paints accept exact hex colors.
- `<Figure>` takes `at` to sit inside another `<svg>` and `still` to stay out of piece motion.
- A game may hold 64 pictures. The 128 KB total is unchanged. `.svg` and `.png` files in `art/` no longer count toward the 40 files of `SOURCE_LIMITS.files`, so a game with many pictures can still be remixed.
- The server keeps pictures packed, a few KB each, and unpacks one only when it lacks that size. Resized copies fill one fixed block in turn and write over the oldest.

## Alternatives

- One file per color: repeats the same drawing and uses up the file limit.
- A larger cache of unpacked pictures: costs more memory and still churns once more games use art.
- Inlining every SVG in the view: needs a far wider allowlist or a sanitizer for all of SVG.

## Consequences

- Art that changes in one color needs one file. Art that turns, such as an animal facing four ways, still needs a file for each way.
- A recolorable SVG can't use gradients, text, or style sheets.
- The first drawing of a picture at a new size also unpacks it. `BUDGET.widgets.artBytes` now counts packed bytes.

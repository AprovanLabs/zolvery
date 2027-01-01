# App motion and selection

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Most app controls changed state without motion, and the few that moved each had their own timing. Tapping, holding, or dragging also selected labels and flashed the browser's blue tap highlight, because only a handful of components turned those off. In games, only buttons hid the highlight and only some kit components blocked selection.

## Decision

Timing and easing for the app live in tokens at the top of `apps/web/src/app/app.css`. Every control takes `var(--shift)` and a small press by default. A layer arrives with `var(--appear)` and says where it comes from with `--away`, `--away-scale`, and `--away-opacity`. Reduced motion sets all of these to nothing.

Layers leave through `apps/web/src/app/motion.ts`. `Dialog`, `Pick`, and `Toast` unmount at once, and a copy of the element plays the same movement backward in an inert, closed shadow root.

Selection and the tap highlight have one default each. The app turns the highlight off everywhere and blocks selection on controls, bars, and decoration, restoring it for fields, code, errors, and dialog bodies. The kit blocks both across the whole game and restores selection for fields, links, code, and `z-selectable`.

## Alternatives

- Keeping a closing layer mounted until its animation ends: every caller would have to wait, and focus would return late.
- CSS `transition-behavior: allow-discrete` on dialogs: it needs the element to stay mounted and is uneven across browsers.
- Leaving the copy in the page itself: anything that looks for the layer would find it twice.
- Blocking selection on the whole app: descriptions, results, and links should stay copyable.

## Consequences

- New controls and layers get the same motion and selection behavior without code of their own.
- A copy loses styles that depend on its ancestors, apart from the font, color, and box it carries over.
- A game picks this up the next time it is built, since the kit's styles travel with each build.

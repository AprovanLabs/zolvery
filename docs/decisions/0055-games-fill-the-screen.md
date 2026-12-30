# 0055. Games fill the screen

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Game frames are as tall as their content, and every size in a game was fixed. On most screens the board and cards stayed small above an empty strip. The frame itself can't see how much room the page has.

## Decision

A `Board` with `fill` grows its play area into the height the host has spare. `fill` is on by default for a `Board` with an `accent`, which is what AI-generated games use, and built-in games with a board or a hand turn it on.

The view asks for the height over the `room` bridge call. `GameFrame` measures it inside the nearest box marked `data-room` and sends later changes through the frame's `reveal` channel. Layout scans give a fixed height.

`packages/kit/src/ui/filling.tsx` tries sizes on the real layout and keeps the largest that fits, between 1 and 1.5. It widens grids of every shape, cards, tiles on a rack, dice, and choice tiles. Hand-drawn play areas join with the class `z-grow` or by multiplying sizes by `--z-grow`. Spare height left over goes to card tables and gaps. Under such a game the host drops the strip kept for refusals and floats them over the frame.

## Alternatives

- Scaling the whole frame: enlarges text and buttons along with the board and blurs the kit's outlines.
- A frame as tall as the window: every existing game would need a new layout, and the result could no longer sit directly beneath the game.
- Growing every `Board`: changes games already made when they are rebuilt.

## Consequences

- Growth never goes below 1, so a game that was already too tall is unchanged.
- The size is chosen when a game opens, its space changes, or its board asks for another width. During play it only shrinks, so the board holds still.
- Hands keep their rows and keep each card's corner readable. Tiles on a rack stay side by side.
- Pieces in a `Spread` keep their size, since discards and melds pile up during play. The spare height given to their table holds them.
- Frames published before this keep their old layout until they are rebuilt.

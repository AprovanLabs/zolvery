# Fewer games on watches

- **Status**: accepted. Extends [mini mode in widgets](2027-01-01-mini-mode-in-widgets.md).
- **Date**: 2027-01-01

## Context

The build offered a game on watches whenever its layout fit for 12 moves. That let in 33 games, many with cramped targets, hands that page on every turn, or buttons in place of the board. The list followed the phone's order, so the games that play best on a watch came late.

## Decision

- `tryWatch()` plays up to 30 turns against computers in the watch's room and judges what a player would meet: target sizes, crowding, paging, whether the board stays in view, how many places the crown steps through, taps per turn, and cut-off prompts. The limits are in `WATCH_FIT`.
- The trial decides for every game. `watch` now takes a number, the game's place in the watch's list, or `false`. Neither `true` nor a number admits a game the trial turns down.
- Watches sort by that number and then by `order`, so the phone's list keeps its order.
- Sizes are judged in the 176 by 160 room. The limits leave some margin for 40 mm watches, which scale that room to about 85%.
- Long prompts wrap to two lines inside the bar, and a view may give a `brief` form. Spoken words stay whole.
- The frame shown while computers answer carries the frame before it, and the layout reuses its places.
- Covers leave out scores counted in `material`, such as the worth of chess pieces, unless the game's own view shows them.

## Alternatives

- A hand-kept list: games added later would need someone to review each one.
- Reordering with `order`: that would reshuffle phone widgets.
- Laying out for 150 by 137 directly: several good games don't fit there, and the watch app already scales.

## Consequences

- About a dozen games are offered. A few that pass the trial narrowly, or miss it narrowly, set `watch: false` so the list stays steady.
- The build spends a little longer on games that might suit a watch. Clearly unfit games stop after 10 turns.

# 0044. Tiles and hands of sets and a pair

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Mahjong needs what card games have: a hand that lays itself out, takes touch and keyboard input, and moves pieces to the table. `Hand` drew only playing cards, overlapped them, and played on the first press. `findMelds` fits rummy, where sets grow, and can't say how far a hand is from four sets and a pair.

## Decision

`Hand` takes `faces`, a `CardFaces` with `draw` and `name`, so any string can be a card or tile. `layout="rack"` stands pieces side by side in as few rows as keep them readable, breaking between groups. `confirm` lifts a piece on the first press and plays it on the second, and `onLift` lets the game say what that play would do. Dragging up still plays at once. `Spread` lays pieces or groups of them face up on the table and shares the motion of hands. `usePace` shows a growing list of plays one by one, as `useTrick` does for tricks.

`setsAndPair` in `packages/kit/src/play/shapes.ts` reads hands made of sets of three and one pair: whether a hand is complete, every way to split it, what it waits on, how far away it is, and its best arrangement. `MAHJONG` applies it to the standard tiles, which are two-character strings such as `'5d'`, and `MAHJONG_FACES` draws them with a large numeral over one emblem per suit.

## Alternatives

- A separate tile hand: would copy the input, focus, and motion of `Hand`.
- Traditional faces with a small index: the index is too small to read on a phone.
- Extending `findMelds`: its exhaustive search for the least deadwood is too slow for a bot that weighs every draw.
- Keeping mahjong tiles inside the game: many variants share the same tiles and the same winning shape.

## Consequences

- Existing card games are unchanged, and their compiled rules stay the same.
- `setsAndPair` covers up to five sets. Jokers and special hands such as seven pairs are left to the game.
- A game that uses `usePace` keeps its list of plays in what `view` returns.

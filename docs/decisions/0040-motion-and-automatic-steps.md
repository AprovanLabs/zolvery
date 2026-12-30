# 0040. Shared motion and automatic steps

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Cards moved through shared code, while board and dice games each wrote their own keyframes or had none. Games also decided for everyone whether dice roll by themselves. The Royal Game of Ur and Backgammon roll inside their rules, and changing compiled rules closes open matches.

## Decision

`Grid` animates the pieces in its cells with the same helpers cards use in `packages/kit/src/ui/motion.ts`. It compares what stood in each cell before and after a render and works out moves, captures, and placements. A game may pass `paths` for the latest move when pieces follow a track or jump. `useBoardMotion` does the same for boards drawn by hand. `Dice` and `Die` tumble, `Seats` marks turns, scores, and winners, and `Status` marks turns, errors, and results. Everything is short, never blocks input, and is off under reduced motion.

One player preference says whether steps that need no decision happen automatically. Until a player chooses, each game keeps its own default. `GameFrame` stores the choice on the device, hands it to the frame beside the match, and takes changes over the `prefer` bridge call. `useRoll` applies it to race games and `useAuto` with `AutoSwitch` to anything else.

## Alternatives

- A setting in each game's rules: splits one choice across games, ties it to whoever opened the table, and closes open matches.
- Sending automatic moves from the host: the host can't tell which moves need no decision.
- A switch in the app around the game: shows up for games that have no such step, or needs a new manifest field.

## Consequences

- Where rules roll by themselves, manual play holds the throw back in the view until the player presses Roll. A dead throw that hands play to another player can't be held, so it shows at once.
- Where rules wait, automatic play sends the move from the view once per position and leaves a refused one to the player. Frames mounted only to be measured send nothing.
- Guessed moves can be wrong when unrelated pieces of one kind leave and arrive together. `paths` and `motion="place"` cover that.
- The storage helpers moved from `apps/web/src/play/memory.ts` to `apps/web/src/app/memory.ts`.

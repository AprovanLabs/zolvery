# 0048. Deterministic physics for turn-based games

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Pool, and games like it such as mini golf and shuffleboard, are played in turns. A player aims once and watches bodies roll, collide, and stop. The rules must decide the outcome on the server, and every device must show the same motion.

## Decision

`arena()` in `packages/kit/src/play/physics.ts` simulates equal round bodies on a flat table with walls, posts, holes, and zones of different ground. A shot is a few whole numbers. `roll()` plays it out in fixed steps of 1/60 s, finds the exact moment of each contact so nothing passes through, and stops within 14 simulated seconds.

The simulation uses only addition, subtraction, multiplication, division, and `Math.sqrt`, which IEEE 754 rounds identically everywhere. Rules keep the latest shots and the places they started from in `Replays`. A view runs the same simulation with `record` and draws it, so no positions in flight travel over the network.

`useReplay()` shows new plays one after another, including the several a computer opponent makes in a row. `useShots()` does that for an arena. `<ShotTable>` draws the table and takes aim by touch, mouse, or keyboard, with a power bar and a fine adjustment. On portrait screens a wide table turns a quarter to stand upright. The host says whether its window is portrait, since a side panel can leave a tall space in a wide window. The table is sized to the height the host reports, and its controls move beside it when that makes it larger.

The catalog gains a Sports category for these games.

## Alternatives

- Storing recorded paths in state: far larger state and messages.
- A real-time game: real time is for one player, and these games take turns.
- An existing physics library: most are too slow in the sandbox or depend on inexact math.

## Consequences

- Rules that build an arena must avoid inexact `Math` functions in its geometry.
- Bodies are circles of one size and mass. Nothing flies or spins sideways.
- Bots bound their trials with the `cost` each roll reports.
- The module has no top-level work, so the compiled rules of existing games are unchanged.

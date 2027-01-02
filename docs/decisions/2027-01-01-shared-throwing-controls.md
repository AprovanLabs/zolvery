# Shared controls for throwing and grabbing

- **Status**: accepted
- **Date**: 2027-01-01

## Context

The parlor games Sling Puck, Bowling, Foosball, Clatterhoop, and Cornhole were built side by side, each keeping new code in its own folder. Their physics and gestures differ, but the plumbing around the gestures was written several times, and Darts, American Football, and `ShotTable` already had the same plumbing.

## Decision

`useThrow()` in `packages/kit/src/ui/throwing.tsx` is the shared part of throwing by hand. It follows one pointer at a time, hears keys, remembers whether the player aims by keyboard, and skips a play being shown while ignoring a second press right after a throw. `ShotTable`, Darts, and Clatterhoop now use it, and so do Bowling and Cornhole through `ShotTable`. `useDrift()` and `<Drifting>` hold the unsteady aim of Darts and Cornhole, each with its own path and clock.

`Playfield` gains `grab`, which hands pointers over the field to controls of a game's own, with the place on the field even past its edge. `onInput` also receives the input already read, with presses marked. `padSender()` paces what Foosball's view sends and is the same code `Playfield` uses. Sling Puck, Foosball, and American Football now use these in place of a layer laid over the field through `hud`.

Each game keeps its own gesture, timings, and art, so play feels and looks as before.

## Alternatives

- Sharing the rest of what the games proposed: multi-body sliding in real time, sling inputs and their pacing, bodies of varied size and mass, side spin, a per-round `sportClock`, overlapping replays, the sweeping power meter, and `tosser()` each serve one game. Foosball reads a flick during the stroke and Clatterhoop on release, so one flick reader would not fit both.

## Consequences

- Only view code moved, so compiled rules are unchanged and open matches carry on.
- `hud` stays on `Playfield` for menus and readouts, though no built-in game uses it now.

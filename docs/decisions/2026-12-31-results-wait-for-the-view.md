# Results wait for the view

- **Status**: accepted
- **Date**: 2026-12-31

## Context

The rules decide the end of a match at once, but views often take a moment to show it: cards turn over, a trick is swept away, a shot rolls, or a beat tells what happened ([0033](0033-card-table-kit.md), [0048](0048-deterministic-physics.md), [0078](0078-steady-layouts-and-paced-turns.md)). The result under the game appeared straight away and gave the ending away.

## Decision

`useReveal`, `useTrick`, `usePace`, `useBeat`, and `useReplay` register with one internal hook, `useHold`, while they are still showing something. When a match ends in front of the player, `Stage` keeps the result back until none of them is busy.

Only the last moves hold the result. A recap of the whole match, such as the review in Late Orders, passes `recap: true` to `useReplay` and plays alongside the result. The other hooks take no such option, since they pace moves as they arrive.

The view says so over the `hold` bridge call. It calls once when such a hook first mounts, so the host knows to expect an answer, and again when the match ends. `endingFor` in `packages/kit/src/runtime/ending.ts` keeps the host's side. The match itself, its record, and every other device are untouched.

## Alternatives

- A fixed delay for every game: too long for most and too short for some.
- Delaying the last move in the view: other players and bots move too, and a closed tab would lose the move.
- Waiting for an answer from every view: frames published earlier would never answer.

## Consequences

- Games that pace play with the kit's hooks gain this without changes. A hook should be given only what the view really shows.
- Results of matches opened after they ended, forfeits, and views without these hooks show at once.
- The host waits at most one second for an answer and ten seconds in all, which leaves room for the longest ordinary endings at the slowest speed. A longer ending keeps playing while the result shows.
- Real-time games keep `holdMs`, which delays handing in the run.

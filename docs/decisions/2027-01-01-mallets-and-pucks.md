# Mallets and pucks

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Air Hockey needs a mallet that follows a finger or pointer and strikes a puck. Other table games strike pucks and discs the same way. `Playfield` sends the pointer every 40 ms, so a mallet that jumps to each update moves in bursts, and strikes from one steady swing come out uneven. A fast mallet and puck can also cross in a single step.

## Decision

`malletTable()` in `packages/kit/src/play/mallet.ts` builds on `court`, `arena().fly()`, and `sweep`.

- A mallet glides across the gap between pointer updates. Its swing is measured over that gap and evened out while it stays steady, so the same swing gives the same strike.
- A finger set down far from the mallet brings it over quickly with a gentle swing, so touching the screen doesn't fire the puck.
- Contacts are found at their exact moment within the step, with both bodies moving. A mallet never moves faster than the puck can, so it can't overtake it.
- The puck leaves along the line between the two middles. `power` scales the mallet's swing and `bounce` the puck's own rebound, so a hard strike stays lively while a block soaks up some speed.
- A puck pressed into a rail squirts out sideways and the mallet gives way.
- `toward`, `crossing`, `bank`, `canStrike`, and `offRail` serve computer players.

Air Hockey keeps its own rules in `games/air-hockey/table.ts`. A crawling puck drifts off the rails and the middle line. A puck kept in one half for 7 seconds passes over, with a countdown for the last 3. With keys, Space lunges, since keys alone strike softly.

## Alternatives

- Sending pointer updates from `Playfield` more often: it costs every real-time game more inputs and still leaves gaps online.
- One coefficient of restitution for both swing and rebound: lively strikes then made every block a fast rebound.

## Consequences

- A mallet trails the pointer by up to one update.
- Changing `malletTable()` changes every game built on it.

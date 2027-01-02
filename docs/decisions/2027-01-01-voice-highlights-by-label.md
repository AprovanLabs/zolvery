# Finding voice targets by their labels

- **Status**: accepted. Extends [Highlights for voice moves](2027-01-01-voice-highlights.md).
- **Date**: 2027-01-01

## Context

Many games draw their own boards or buttons, so the kit's marks don't say which control stands for a mini target.

## Decision

- `zolvery/locate` tries looser evidence after shared identity: coordinates written in labels, then names and distinctive words, then position.
- Coordinates in two notations, such as "row 1, column 2" and "b6", are matched only when both boards have the same size and their contents or playable cells agree.
- A match by words needs one clear winner. A loose one also needs other targets of the same part found nearby. A button in mini mode matches only a control.
- Things to arrange in a `groups` part, and keys, are matched by their short faces, numbers included, only when most of the set is on screen.
- Position settles look-alikes only after enough other targets show how the drawing maps onto the screen.
- `pnpm voice-survey` plays each game in its real frame and reports how many moves are found.

## Alternatives

- An attribute on each game's elements naming the mini target: exact, but it needs work in every game. It remains open for the few games left.
- Asking the model where a target is: slower, costlier, and harder to keep from guessing.

## Consequences

- Rewording a game's labels can lose its highlights. The survey shows which.
- Games whose mini view offers something the board doesn't show as one control, such as bids chosen with steppers, still show no highlight for those moves.

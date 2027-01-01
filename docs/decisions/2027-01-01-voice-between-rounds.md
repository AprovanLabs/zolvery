# Moving on between rounds by voice

- **Status**: accepted. Extends [voice control](2027-01-01-voice-control.md) and [shared drafts](2027-01-01-mini-puzzles-and-drafts.md).
- **Date**: 2027-01-01

## Context

Some games begin the next round in the rules at once and hold the finished round on screen until the player presses "Next round". That screen lived only in the view's React state. Voice control offered the moves of the round behind it, so a spoken move could be played unseen, and "next" did nothing.

## Decision

- `useRecap()` is the one way to hold a finished round. It tells the host which round it holds and what its button says, through a reserved draft.
- While a recap is held, `recapSession()`, a wrapper around `miniSession()`, replaces the view with a single move that leaves it. Other moves are refused until then.
- The reserved draft is never stored and ends with its frame. In a match without an id, a recap opens the shared drafts only once something beside the frame listens.
- Common ways of saying "next" are aliases of that move, so they are understood on the device.
- New turn-based games are expected to include a mini view or a one-line reason they have none.

## Alternatives

- A helper in `mini.ts` built on the view's draft: each game would repeat the work, the view's one draft would be taken, and the mini view couldn't know whether a reloaded frame shows a recap.
- Pressing whatever button on screen says "Next": guessing from labels could press a control that makes a real move.
- Adding a "next" move to the rules: it would change rules digests and make every seat wait.

## Consequences

- `mini.ts` needs nothing for recaps, and widgets play as before.
- As with every spoken move, "next" waits for the player's turn. Computers take theirs quickly.
- Games that hold rounds in state of their own get this once they move to `useRecap()`.

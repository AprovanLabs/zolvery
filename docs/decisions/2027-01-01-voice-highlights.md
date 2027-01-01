# Highlights for voice moves

- **Status**: accepted. Extends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

While a spoken move waits to play, or while the pill asks which move was meant, players should see those moves on the board. Games should need no code for it.

## Decision

- `zolvery/locate` finds the targets of a mini view's moves on the full board. The frame lists what it shows, with the marks the kit already puts on cells, cards, dice, and keys. The page matches targets to that list and asks the frame to follow the few it chose.
- Matching runs on the page as plain code over data. That keeps the frame small and lets matching be tested and measured without a browser.
- The page asks over the frame's `reveal` channel and the frame answers over the bridge, as screenshots do. The page accepts only bounded lists and numbers, and only for its latest question.
- Highlights are drawn on the page above the frame, in neutral ink, so the shadow can pass the frame's edge. The pill moves up when it would cover one.
- When the evidence is weak or conflicting, nothing is drawn and the pill works alone. Indexes of a board are trusted only after both sides agree on what the cells hold and which can be played.

## Alternatives

- Matching inside the frame: it would ship more code with every game and could be tested only in a browser.
- Pressing controls out of sight to learn which move they send: presses change the game's own state, and many games combine several taps into one move.
- Drawing inside the frame: the frame clips the shadow, and each game's styles could interfere.
- Selectors written for each game: they don't scale.

## Consequences

- Every game frame carries a few kilobytes that stay idle until voice asks.
- Frames built before this change never answer, and the pill works as before.
- Games whose boards share no marks with their mini view show no highlights yet.

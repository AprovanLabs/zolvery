# Games can describe their moves for voice control alone

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Voice control learns a game's moves from its `mini.ts`. Games with typed answers, large numbers, long paths, or boards too big for a widget had no mini view, so they had no voice control.

## Decision

- `voiceOnly: true` marks a mini view that only voice control reads. It reuses the same parts, moves, drafts, and descriptions, with wider limits. `miniListing()` marks it so widgets and watches leave it out, and trials skip layout checks.
- `answer` moves take free text, numbers, spans, and letters. They are parsed on the device, so an answer costs no model call.
- `resolve` lets a game turn an answer into moves in the sandbox, after the player speaks. Moves that would give away a solution are never listed beforehand.
- Free input can fill a draft, so a long move can be built in steps.
- Readers for particular kinds of play plug in through per-area files and read `cues` from the view.

## Consequences

- The request to resolve an answer travels with the draft argument of `Rules.mini()`, so every wrapper of `Rules` carries it unchanged.
- Ordinary mini views keep their limits and behavior.

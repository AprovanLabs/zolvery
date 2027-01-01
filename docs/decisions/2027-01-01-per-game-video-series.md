# One fixed shape for single-game videos

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Every game gets a short vertical video, and how each performs will help decide which games to advertise. The pilot videos each chose their own length, format, music, and closing line, so those choices would have blurred the comparison. Several people or agents will also write specs at the same time.

## Decision

`marketing/kit/series.mjs` fixes the shape of every single-game video: 12 seconds of play before the shared 2.6 second end card, one layout, the same transitions, and the same closing copy. The game's category decides the format and the mood of the music, and some listing tags choose a closer mood within a category. A spec may ask for another mood only from those its category allows. A spec in `marketing/specs/games/<slug>.ts` supplies only footage and words about the game, and holds its own searches for good moments.

The toolkit checks footage, copy, and the finished file, and `pnpm marketing deliver` hands over only videos that passed.

## Alternatives

- One format for every game: a countdown suits puzzles and wastes time in sports.
- Keep per-video choices with guidelines: length and pacing would drift between authors.

## Consequences

- Specs can't set `format`, `music`, `dur`, or `end`.
- Changing the length or the ending means rerendering the whole series.

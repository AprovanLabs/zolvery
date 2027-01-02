# Games download ahead of their match

- **Status**: accepted. Extends [0074](0074-rules-before-first-play.md).
- **Date**: 2027-01-01

## Context

Opening a game waited through one download after another: the session, the game's details, its rules, the rules worker, and last the frame. A newcomer reading the rules waited through all of it after tapping "Start playing".

## Decision

Downloads that don't depend on each other now run together. The match, its clock, and any record of play still begin only when they did before.

- A route may name the API path it `reads` first. When the app opens there, that read starts beside the session. The page takes the answer once. It asks again after a write, after ten seconds, when the session changes which catalog a phone app reads, or when the answer and the session disagree about being offline.
- `fetchRules` starts the rules worker while the rules download. An unused worker stops after the same idle time as a used one.
- `GameFrame` accepts a null `host`. It loads the frame out of sight and holds back the frame's greeting, so no game code runs. When the match arrives, the same frame starts with it. Later matches get a new frame as before.
- While a newcomer reads the rules, the frame loads and the match source's `prepare` downloads what `open` will need.
- The sound mixer loads once the board is ready, or sooner if the game plays a sound.

A failure ahead of the match stays silent. The match tries again and reports its own.

## Alternatives

- A deferred start in Patchwork: cleaner, but it needs a release of the shared library and might not reach frames already published or saved offline. If Patchwork gains one, `mountHeld` in `apps/web/src/app/frames.ts` is the one place to change.
- Preloading the frame with a `<link>`: the browser wouldn't parse it early, and saved offline frames would need another path.
- `<link rel="preload" as="fetch">` hints in the page for the session and the game: they saved about a tenth of a second in Chromium, and WebKit, which the iOS app uses, fetched each one twice.
- Starting the match early and pausing it: rejected before, since every game and the server would need to support it.

## Consequences

- A player who leaves from the rules has downloaded a game they didn't play. The setup screen downloads nothing ahead.
- A frame that waits longer than 30 minutes is let go, and the match loads a new one.
- Tables, the editor, and review mount frames once they have a match, as before.
- A new match source that downloads files should implement `prepare`.

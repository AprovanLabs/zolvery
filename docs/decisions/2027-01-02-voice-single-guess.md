# Voice control plays a single guess after a longer countdown

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md) and [Large boards and ciphers describe their moves compactly for voice](2027-01-01-voice-large-boards.md).
- **Date**: 2027-01-02

## Context

When voice control was unsure and had only one candidate, it asked "Did you mean this?" and waited for a tap or a yes. That candidate is usually right: in trials with the current model, 15 of 17 such guesses were. Confirming each one by hand is tiring for people playing hands-free.

## Decision

- A single uncertain candidate, from the model or from a reader on the device, goes ahead after twice the usual countdown: 3 seconds by default, or 6 seconds when moves wait 3.
- The pill shows it as a question. "Cancel" and its button stop it, and "yes", its name, or the Play button take it at once. Steps toward a move wait the same way.
- A candidate with a `caution` still needs a yes. It goes straight to the prompt that gives the reason.
- The old question remains when the player chose "Ask me", in a noisy room, and for a fixed word such as "stop", "yes", or "undo" that has nothing else to do.
- This lives in `offer()` in `apps/web/src/voice/control.ts`, so games, casual tables, and voice navigation share it.

## Alternatives

- A fixed wait for everyone: it would ignore the wait the player chose.
- A second threshold on the model's scores: it needs a change to what the server answers and leaves out guesses made on the device.

## Consequences

- A wrong guess plays unless the player cancels it.
- Games that have a costly move should give it a `caution`, since a guess at any other move now plays by itself.

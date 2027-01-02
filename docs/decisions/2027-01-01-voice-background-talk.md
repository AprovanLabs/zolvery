# Voice control lets background talk pass

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

Speech recognizers transcribe any voice they hear, such as a television across the room. Voice control treated every phrase as a command: each cost a model call, ended in an error, discarded a waiting move, and kept the idle pause away.

## Decision

- `gate()` marks a miss `aside` when the model gives "none" 0.9 or more. If the words also mention nothing in the game, the page lets them pass without an answer. Impossible moves often score as high, so the score alone isn't enough.
- Other speech heard while a move or a question waits is weighed with that move still up. A confident move replaces it. A doubtful one replaces it only outside a noisy room and only when it mentions the game. Speech holds one countdown for four seconds at most.
- Four off-topic phrases within two minutes, with no move between, make the room noisy. Firm misses that mention the game count half. In a noisy room only phrases that mention the game reach the model, plus one other every 30 seconds. Misses and off-turn talk pass quietly, only moves, questions about them, and fixed commands put off the idle pause, and entries that could be stray talk ask first. The next move ends it.
- None of this applies to Tap to talk or typed commands, where every phrase is meant.

## Alternatives

- Filtering by words all the time: it drops some real commands.
- A wake word before every move: tiring over a whole game.
- Telling speakers apart by their voices: browsers on phones give no access to the audio, and hosted services cost far more than the model calls.

## Consequences

- An unusually worded command that the model firmly rejects now gets no answer.
- Older pages ignore `aside`. Pages talking to an older server keep reporting every miss.

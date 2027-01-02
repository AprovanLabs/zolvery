# Spoken words and routes become paths

- **Status**: accepted. Extends [voice-only views](2027-01-01-voice-only-views.md).
- **Date**: 2027-01-01

## Context

Cloverknot, Gemcount, Join the Pairs, and Spellfoot had no voice control. Their moves are paths or placements too many to list, and listing the valid words would give the answers away. Drawing one cell per command is too slow.

## Decision

- These games have voice-only views with `custom` answers read by the `path` area. The device reads the words, and the game's `resolve` turns them into a move only after the player speaks. Nothing is listed beforehand.
- `miniWordAnswer()` takes one word, said or spelled out, with an optional place such as "down in column 5". `miniRouteAnswer()` takes a whole route, such as "3 right 2, down 1". `miniLettersAnswer()` takes letters of a rack to swap.
- The reader adds common homophones and reads digits as words. The word as heard wins whenever it works.
- Gemcount and Spellfoot reuse the `trace` that typed words already use, so speaking gives the same paths as typing.
- Cloverknot finds every legal placement in reading order. Join the Pairs draws exactly the stretches said and never routes around anything.
- When several places fit, the player chooses. A word that fits more than three is held in a draft until the player names a row or column.
- A word that is also a command, such as "clear" or "stop", needs a lead-in: "spell clear".
- `cues.path` pairs the board's cells with the full game's by index, outlines straight stretches whole, and shows row and column labels.

## Alternatives

- Listing valid words as moves: the help list and the model would see the answers.
- Choosing the best placement for the player: voice would play part of the game.
- Offering only the first three of many placements: the rest could not be reached without repeating the word.

## Consequences

- The rules and their digests are unchanged.
- Each word game's mini program carries its word list, about 160 KB at most.
- A single word said alone counts as a guess, and one that doesn't fit is refused aloud. Longer phrases pass on to the other readers.

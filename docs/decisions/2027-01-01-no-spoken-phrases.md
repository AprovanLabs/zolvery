# Spoken phrases never become moves

- **Status**: accepted. Supersedes the free text in [voice-only views](2027-01-01-voice-only-views.md).
- **Date**: 2027-01-01

## Context

`answer` moves took any spoken phrase. A server keeps the moves of daily and online matches, so a phrase given as an answer, or overheard talk taken for one, was stored word for word. Voice control promises players that what they say isn't stored.

## Decision

- A `text` answer needs a `known` list, and only a name from that list reaches the game.
- Without a list, `words: 1` takes a single word of up to 16 lowercase letters, the same limit `enter` has.
- A `custom` value may hold numbers and short single words. A spoken `enter` can't join several keys of more than one letter.
- `loose` and `verbatim` are gone. Writing in sentences is typed. A game whose only input is such writing has no voice control.
- `checkMini()` leaves out text answers that break these rules, so views built earlier are covered too, and trials fail on them.

## Alternatives

- A placeholder for unlisted answers: mini views can't see answers kept in server content, and games show the miss back to the player.
- Refusing every unlisted word: `enter` has long taken single words, and the shared word list stops at seven letters.

## Consequences

- A single unlisted word can still be kept as a move where a game's rules accept it. Prefer `known` or a word list.

# 0014. Voting rounds, examples, and structured entries

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Poetry Slam offers three haiku at a time, opens each rating at 3, lets only entrants vote, and fills short rounds with example haiku. Other voting games need the same choices, and entries that are more than one line of text.

## Decision

`VoteRules` gains `batch`, `start`, and `entrantsOnly`. With `start`, or with more than ten values, voters pick a value and confirm it. Otherwise one tap votes.

`examples(ctx)` on a vote board returns entries from the game itself. They travel with the first entry of a finished match and are stored under reserved ids, so they share caps, tallies, and moderation with players' entries. Ballots list unrated entries first, players' before examples, and entries short of `minimum` ahead of the rest.

The app draws any entry from its shape. `format` chooses how text and lists are laid out, and a few well-known object keys select titles, captions, tags, swatches, and pixel drawings. Voting opens under the result of a ranked match.

## Alternatives

- Letting games draw their own entries in a frame: one frame per entry is costly, and the frame would need ballot data.
- A separate engine call for examples: every host would have to make it.
- Loading images from URLs in entries: they would expose voters to other servers.

## Consequences

- Examples exist only after the period's first entry. With `entrantsOnly`, nobody sees that gap.
- A `Standing` with `example` has a `player` that is no account.
- Moderators can hide an entry by its id with `POST .../hide { entry }`.

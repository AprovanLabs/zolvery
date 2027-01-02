# Games declare what players make for others to see

- **Status**: accepted. Extends [the native iOS app](2026-12-31-native-ios-app.md).
- **Date**: 2027-01-01

## Context

Some games let players write, spell, draw, or build things other players see. Features that bring people together, above all people who don't know each other, need to know which games those are. The only sign was the missing `app` field of `listing.json`, which also leaves out gambling and says nothing about words spelled from tiles or things built from pieces.

## Decision

- `playerContent` in `listing.json` declares `words` and `images`, each `limited` or `free`, or `"none"`. [Player content](../game-tags.md#player-content) explains how to choose.
- The build requires it in every first-party game for several players and in every game with a vote board.
- The catalog carries it on `GameSummary`. `playerContentWithin()` is false for any game that hasn't declared it, maker games included.
- The build refuses `app` for a game that sends `free` content between devices, which was already the rule for admitting games.

## Alternatives

- A field in `defineGame`: adding it would change every game's rules and close open matches, and makers would vouch for their own games.
- A tag: tags are for browsing, are capped at three, and a missing one means nothing.
- A plain yes or no: the phone apps and play with strangers draw the line in different places.
- Finding it in the source: code shows that a game takes text, but not who sees it or what counts as a build.

## Consequences

- A new multiplayer game doesn't build until someone declares this.
- The declaration is a judgment made by hand. A test catches only the kit's own text fields and sketch pad.
- Games that need players to talk out loud declare `"none"`, so a feature without voice still checks the `clue-giving` tag.

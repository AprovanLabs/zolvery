# Shared words, more figures, and mini mode for AI-built games

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Games the AI builder made shipped a hundred or so words of their own, drew animals badly by hand, and couldn't have a mini view. The part of the reference every request carries had grown to about 71 KB.

## Decision

- `sharedWords()` gives any game about 10,000 English words of three to seven letters, built from the lists built-in games use. Only games that call it carry the words. The license notice travels inside the data.
- The shared figures gain animals, food, and everyday objects. The guide sends the model to them before drawing its own, and still lets it draw an animal the maker asked for when no figure shows one. Forbidding that put turtles in place of snails.
- AI help writes `mini.ts` when a maker asks for mini mode. Its topic carries a short hand-written reference, since the whole mini API is far larger than the rest of a request.
- The editor previews a draft's mini view with the server renderer widgets use. The rules are kept beside the preview frame and run behind live moves. Only the draft's owner can play it. Widgets and voice control keep offering first-party games alone.
- Members of shared types that one kind of game needs, such as `carryOn`, move to that kind's topic.
- A new game whose only remaining fault is its `mini.ts` or `summary.ts` is kept without that file.

## Alternatives

- Sending the whole mini API: it would add tens of kilobytes to each such request.
- Offering makers' games in widgets now: widgets run on the server for anyone, and makers' pictures in `art/` aren't drawn there.
- A browser renderer for mini views in the editor: a second renderer would drift from the one widgets use.
- A larger dictionary: every word game would carry it in its rules.

## Consequences

- Words of six and seven letters are limited to familiar ones.
- `packages/kit/src/maker/mini.txt` has to follow changes to the mini API by hand.
- A preview with a mini view takes two places among the previews kept.

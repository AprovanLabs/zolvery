# One compiler words the moves on offer

- **Status**: accepted. Amends [Voice control reads worked-out facts in races](2027-01-02-voice-race-facts.md).
- **Date**: 2027-01-02

## Context

Decision models subtract and rank poorly, so helpers worked out comparisons for them. Races had their own code for that in `miniRaceFacts()`, and trick-taking games wrote their facts by hand. A move's single `value` could rank only one measure.

## Decision

- `miniOffer()` in `packages/kit/src/mini/offer.ts` takes the things in play and the actions on offer, each with its measures and effects, and returns `a11y` for each action.
- Costs and risks are effects. Numbers in `has` are compared, and anything else there is a trait.
- `say` keeps the author's own wording for an action or an effect. The structure adds comparisons beside it.
- For voice control it adds comparisons and drops facts every action shares. Otherwise it states what each action does.
- `miniRace()`, `miniCourse()`, and `miniTrick()` describe their moves this way. `miniRaceFacts()` is removed.

## Alternatives

- Generated wording alone: keeping the author's wording did slightly better in tests.
- Replacing `about` everywhere: free text stays valid, and helpers can move over one at a time.
- Fields for an action's purpose and for open input: left out for now.

## Consequences

- Screen readers no longer call a piece entering a race the rearmost, and hear the game's own name for a piece.
- On held-out commands across four decision models, accuracy stayed level with the earlier helpers.
- `miniBid()`, `miniTable()`, and other helpers can move to the same compiler.

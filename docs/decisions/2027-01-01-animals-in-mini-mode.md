# Draw the shared animals in mini mode

- **Status**: accepted. Extends [shared animal drawings](2027-01-01-shared-animals.md) and [shared game art](2027-01-01-shared-game-art.md).
- **Date**: 2027-01-01

## Context

The animals `<Animal>` draws lived inside a React component, so mini mode couldn't show them. Least Pleased, their first user, had no mini view.

## Decision

- The drawings live in `packages/kit/src/animals.ts`, beside `figures.ts`. `<Animal>` and mini mode both read them.
- The `art` field in `mini.ts` accepts an animal's name, such as `'fox'`, and a mood in front of it, such as `'happy-fox'` or `'sad-fox'`.
- Each animal and mood is baked and drawn the way figures are, so `tone` and a piece's `seat` repaint the fur. Lighter fur is the fur color laid thinly over paper.
- A game's own drawing of the same name still comes first.
- An entry in `things` named for an animal describes it in every mood.

## Alternatives

- A `mood` field on `{ name, tone }`: closer to the component's props, but it would need a second form of `art` wherever a plain name works today. `'happy-fox'` also reads well aloud without extra words.
- Copying the animals into each game's `art/` folder: eighteen files for Least Pleased alone, and the copies would drift from the kit's.

## Consequences

- The build bakes 24 more pictures. The server still loads them only when a view draws one.
- `<Figure>` doesn't take animal names. Full games use `<Animal>`.

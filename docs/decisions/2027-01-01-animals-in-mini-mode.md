# One drawing for each animal

- **Status**: accepted. Extends [shared animal drawings](2027-01-01-shared-animals.md), [shared game art](2027-01-01-shared-game-art.md), and [the AI builder's kit](2027-01-01-ai-builder-kit.md).
- **Date**: 2027-01-01

## Context

The animals `<Animal>` draws lived inside a React component, so mini mode couldn't show them. Least Pleased, their first user, had no mini view. The kit's figures also had simpler drawings of six of the same animals: the bear, fox, mouse, owl, rabbit, and turtle.

## Decision

- The drawings live in `packages/kit/src/animals.ts`, beside `figures.ts`. `<Animal>`, `<Figure>`, and mini mode all read them.
- Each animal's name is also a figure name, and it means the one drawing everywhere. The six simpler figures are gone, and the duck and goat join the figure names.
- The `art` field in `mini.ts` accepts an animal's name, such as `'fox'`, and a mood in front of it, such as `'happy-fox'` or `'sad-fox'`.
- Each animal and mood is baked and drawn the way figures are, so `tone` and a piece's `seat` repaint the fur. Lighter fur is the fur color laid thinly over paper.
- A game's own drawing of the same name still comes first.
- An entry in `things` named for an animal describes it in every mood.

## Alternatives

- A namespace for animals, such as `'animal-fox'`: it would keep two drawings of each animal, and players and screen readers would have to tell them apart.
- Preferring the animals in mini mode only: a game that used `<Figure name="fox" />` would show another fox in its mini view.
- A `mood` field on `{ name, tone }`: closer to the component's props, but it would need a second form of `art` wherever a plain name works today. `'happy-fox'` also reads well aloud without extra words.
- Copying the animals into each game's `art/` folder: eighteen files for Least Pleased alone, and the copies would drift from the kit's.

## Consequences

- The build bakes 24 pictures of animals. The server still loads them only when a view draws one.
- A game that uses `<Figure>` carries the animal drawings in its view.
- A new figure can't take an animal's name. A test fails when one does.

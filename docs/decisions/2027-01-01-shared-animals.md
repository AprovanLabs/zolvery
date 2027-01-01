# Shared animal drawings in the kit

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Several games drew their own foxes, rabbits, and bears from `Figure` layers. The results varied in quality, and the same animals were drawn again and again.

## Decision

`packages/kit/src/ui/animal.tsx` holds one set of animal drawings behind `<Animal name mood>`. It takes the same props as `Figure` for color, size, and labeling, and renders with the `z-figure` class, so it sizes and moves like any other figure.

Each animal has its own colors by default. `seat` and `color` repaint the fur for games where color tells players or pieces apart. Every animal has a `calm`, `happy`, and `sad` expression.

Least Pleased is the first user.

## Alternatives

- More names in `Figure`: its layers all carry an outline and it has no expressions, which made faces muddy at small sizes.
- Seat colors by default: a blue fox or a green bear is harder to recognize.

## Consequences

- Games that already draw their own animals keep them until they switch.

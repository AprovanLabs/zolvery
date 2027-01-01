# Statues for spare coins in Scrambleford

- **Status**: accepted. Extends [Fog of war and a fuller Scrambleford](2027-01-01-scrambleford-fog.md).
- **Date**: 2027-01-01

## Context

In bot playtests of Scrambleford, players ended a match with 30 to 50 unspent coins. Once every town was fully grown and the useful crafts were learned, income had nowhere to go.

## Decision

A fully grown town can raise any number of statues. Each costs 10 coins and adds 1 point to the town. Statues earn nothing and stay with the town when a rival takes it. A statue is one more choice in the existing `grow` purchase, and it takes the place of Grow in the shop.

## Alternatives

- More town levels: extra income would feed itself, and each level would need rewards.
- Points kept by the player: scoring would live in two places, and late points would be safe from attack.
- A price that rises with each statue: playtests showed little difference, for one more rule.

## Consequences

- Markets and Trade stay useful late in the match.
- Open Scrambleford matches close once.

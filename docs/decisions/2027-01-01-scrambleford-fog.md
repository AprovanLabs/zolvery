# Fog of war and a fuller Scrambleford

- **Status**: accepted. Extends [Generated tile terrain in the kit](2027-01-01-generated-terrain.md).
- **Date**: 2027-01-01

## Context

Scrambleford showed the whole map from the first turn and had a flat list of crafts. Without exploration or discovery it played as a skirmish and missed much of what makes a small empire game.

## Decision

`packages/kit/src/play/fog.ts` holds fog of war as a string per player, with helpers for sight, exploring, masking cells, and trimming paths.

Scrambleford adds:

- Fog of war. Explored ground stays visible, and units walk only onto explored ground. `view` removes hidden ground, towns, units, stash contents, rival coins and crafts, and unseen news. Scores and town counts stay public. Spectators see only what every remaining player has explored. The map opens when the match ends.
- Stashes that give coins, a craft, a rider, or a map, and a small reward for meeting a rival.
- A choice of two rewards each time a town grows, one of which is a heavy unit that can't be hired.
- A tree of six crafts in three branches. Crafts unlock slingers, riders, and boats.
- Boats that any unit boards at the shore once Sails is known. Hills extend sight.
- Counters between riders, slingers, and guards.

Maps grow by one row and column, the default length is 12 rounds, and later seats start with extra coins.

## Alternatives

- Fog that hides rival units again once out of sight: needs remembered towns and more to explain.
- Harvesting resources tile by tile to grow towns: many more taps and marks on a phone-sized map.
- Ports and separate warships: a second army to manage.
- A conquest mode: in playtests, four-player matches rarely ended with one survivor within 20 to 25 rounds.
- Tribes with their own strengths, veterans, diplomacy, and roads: more rules than a short game carries.

## Consequences

- Computer players receive only their own view, so they explore before they fight.
- Several people can no longer share one device for Scrambleford, as with other games that have a `view`.
- Open Scrambleford matches close once.
- At a casual table run on a player's device, that device holds the full match, as it does for every game with a `view`. Other devices receive only their view.

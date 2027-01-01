# Darts is tuned so trebles and the bull take skill

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Darts was too easy. Its treble and double rings were twice as wide as on a real board and the bullseye had more than three times the area. The aim also drifted slowly over a small patch, so the mark sat in treble 20 for about a quarter of the time and stayed there over a third of a second on each pass. A player who timed the release hit nearly every treble and beat every bot.

## Decision

The rings are close to real proportions, a little wider so they stay readable on a phone. The aim wanders further and twice as fast, so a good pass comes about every second or two and crosses a treble quickly. The dart still lands exactly where the mark was let go. Touch, mouse, and keys all release the same mark.

Bots throw with a tighter spread to suit the thinner rings. Medium plays near a typical player and hard near a good one. `scripts/game-tests/darts.test.ts` holds these rates with a simulated player.

## Alternatives

- Scattering each dart at random in the rules: this caps the best players, but a well-timed release could still miss and the gap between careful and careless players narrows.
- Only widening the wander: the mark then passes the target too rarely, and each dart takes several seconds.

## Consequences

- A leg of 301 takes a typical player about twice as many darts.
- The compiled rules of Darts change, which closes its open matches.

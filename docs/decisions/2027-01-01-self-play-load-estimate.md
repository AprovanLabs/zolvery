# Estimate loading cost from the rules alone

- **Status**: accepted. Extends [charging publish checks only for a game's own work](2027-01-01-fair-check-budget.md).
- **Date**: 2027-01-01

## Context

Self-play in the publish checks sizes each batch of moves after taking off the cost of loading the program, estimated as the quickest run so far. A game's summary runs as a separate, much smaller program. Once it had run, the estimate fell to that cost, and games with large rules played one move a batch, paying to load the rules every time.

## Decision

`Meter.least(program)` keeps the quickest run of each program apart, and self-play asks for the rules' own.

## Consequences

- Games with a summary and large rules play more moves in each batch. A batch may now last about twice the cost of loading the rules, as was intended.

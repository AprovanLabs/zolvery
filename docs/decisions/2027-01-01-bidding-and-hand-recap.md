# Bidding and the scores of a hand

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Each card game with bids built its own grid of numbers, and each game of several hands laid out the scores between hands in its own way.

## Decision

- `play/bidding.ts` lists and checks bids and runs an auction where each bid beats the last.
- `<BidPicker>` in `ui/bidding.tsx` chooses a bid, with an optional suit and pass. It confirms by default, since a stray bid costs a whole hand, and keeps its size while others bid.
- `<HandRecap>` in `ui/recap.tsx` shows one row per player or side: a few facts, the points of this hand, and the total.
- `miniBid` and `miniRecap` in `mini/bidding.ts` give mini views and voice control the same two steps.

## Alternatives

- Extending `<Scorecard>`: it colors every value in a row and has no heading or button. A summary of one hand colors only the change.
- Moving existing games over now: adding kit imports to their rules would change rules digests.

## Consequences

- New games use these pieces. Existing games keep their own until they change for another reason.

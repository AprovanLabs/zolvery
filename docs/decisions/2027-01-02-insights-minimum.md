# One minimum for small groups in server totals

- **Status**: accepted. Extends [product analytics](2027-01-01-product-analytics.md).
- **Date**: 2027-01-02

## Context

`/privacy` promised that figures for a group wait for five players, but each report checked that for itself. Groups of matches, matches by hour, hourly counts, and several figures inside larger groups had no check, so one could describe a single match.

## Decision

- `apps/server/src/insights/minimum.ts` is the one place that decides whether enough players are behind a figure. Every event the feature sends passes through it.
- Groups too small join broader ones. Hourly counts wait up to a day for more players before giving up their labels and sums.
- Totals whose players aren't known, such as visits through shared links, are sent only across all games.
- Plain totals across all of Zolvery are sent whatever their size, and `/privacy` says so. Cohort rates and splits of what players chose wait for five players even there.

## Alternatives

- Applying the minimum to overall totals too: the first weeks after launch would show nothing, and these totals describe no group.
- Hiding a second group beside each small remainder: it costs more figures than counts of matches are worth.

## Consequences

- Sums over groups of matches can fall short of the overall count.
- Hourly detail can arrive up to a day late while traffic is low, and is lost on a crash.

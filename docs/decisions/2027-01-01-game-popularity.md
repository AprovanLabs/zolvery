# Asking for ratings and showing what is popular

- **Status**: accepted. Amends [0034](0034-usage-ranking-and-ratings.md) and [0057](0057-favorite-games.md).
- **Date**: 2027-01-01

## Context

The rating prompt came at most once a day and went quiet for 30 days after one skip, so few games gathered ratings. Ratings only nudged the catalog's order, and nobody could compare games. [0057](0057-favorite-games.md) kept favorites out of popularity.

## Decision

- Signed-in players are asked once per game, after the first match they finish. Three skips in a row rest the prompt for a week. The page learns during the match whether it will ask, and the prompt keeps its height while the player answers. Players without an account still see only the offer to sign up.
- Ratings are weighed by account age and loyalty to one maker, and discounted for bursts and for accounts that dislike nearly everything. The weighed share is drawn toward the catalog's average, so a few ratings move little.
- The share of a game's players who keep it as a favorite now adjusts its score modestly. Only totals are used or shown, and makers don't see them.
- A game trends when its last week clearly beats the week before, after allowing for growth across the catalog. Held and poorly liked games don't trend. A category or tag trends when several of its games do.
- The catalog carries places among trending and top rated games. `zolvery/browse` turns them into shelves, sorts, a filter, search words, and small lifts in search and suggestions, for the website and the apps alike.
- While data is sparse nothing is marked, the new choices stay hidden, and the hand-set order stands in.
- Moderators see rates for every game at `/moderation/catalog`. Other features read the same figures through `USAGE`.

## Alternatives

- Ratings from players without an account: easy to inflate, and they would crowd the sign-up offer.
- Counting anonymous play of first-party games: it can be inflated and would widen what the apps collect.
- A separate popularity feature: it would repeat what `usage` already records.
- Publishing scores: players need only the order.

## Consequences

- Existing favorites count toward popularity from now on. The privacy page says so.
- No new data is stored.

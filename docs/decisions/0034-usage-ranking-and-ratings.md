# 0034. Usage ranking and thumbs ratings

- **Status**: accepted
- **Date**: 2026-12-30

## Context

The catalog listed first-party games alphabetically and then maker games by their latest release, so republishing moved a game up. Most solo play happens on the device, where only anonymous counts existed, and those can be inflated.

## Decision

The catalog is ordered by player-days: one account finishing one game on one day. Both server matches and signed-in play on a device count. Recording the second is new personal data, so the privacy page describes it and rows last 90 days.

Recent days weigh more, each player is capped, and the sum is taken on a log scale, adjusted modestly for returning players and for a conservative lower bound on ratings. Makers, guests, anonymous counts, forfeits, and very short matches don't count. New accounts and accounts loyal to a single maker weigh less. Play on devices and one-day surges are capped. A sudden spike holds a game's score for a moderator, who can exclude accounts. Reports and browser-reported errors are ignored because rivals could fake them.

Two rotating places go to new games, one maker holds at most two of the top ten, and a hand-set order is blended in while traffic is small. Players see only the order.

Ratings are an optional thumbs up or down after a finished game, with fixed reasons for a thumbs down. Each player has one changeable rating per game. The share who liked a game is public from 20 ratings. Makers see totals and reasons only. Ratings from private testing stay separate.

## Alternatives

- Counting matches: favors short games and rewards replaying.
- Counting only server matches: misses most solo play.
- Stars or written reviews: harder to read with few ratings, and text needs moderation.

## Consequences

- Players who quit early are never asked, so ratings read best beside completion.
- Local play is still reported by browsers. Replaying a sample of move logs on the server could check it later.

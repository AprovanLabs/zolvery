# 0009. Leaderboards come only from server-run matches

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Leaderboards should reflect games that were really played, and daily games need one shared puzzle with a limited number of tries.

## Decision

The server runs every ranked match. Clients send moves with the sequence number they answer, and the server derives scores from the result in the same transaction that finishes the match. No endpoint accepts a score.

Daily seeds derive from a server secret. An attempt is spent when a daily match starts, everyone plays it with default settings, and it may finish up to 15 minutes after its day ends. Private content lives in the database and locks once someone has started that day. A daily game that omits `content` shares only the seed, and one that depends on uploaded content declares `content: 'authored'`.

Boards are keyed by game and board id, so they survive republishing. A reset starts a new epoch. On vote boards each player's first entry per period counts and each voter has one changeable vote per entry.

## Alternatives

- Accepting scores from devices: easy to forge.
- Spending an attempt at the end: players could abandon bad starts.
- Hiding the rules of daily games: generated puzzles stay secret through the seed, and authored ones are never in the rules.

## Consequences

- Play on a device is always practice: a new seed each time and `daily: false`. A game that is only daily still generates content for it. A game that needs private content can't be practiced.
- A generated puzzle derived from the date alone can be computed by anyone, so authors should use `random`.
- Move logs last 90 days and results stay. Finished results are public on profiles.

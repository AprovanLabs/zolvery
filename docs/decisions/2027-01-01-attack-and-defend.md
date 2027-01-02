# Attacks, defenses, and going out

- **Status**: accepted
- **Date**: 2027-01-01

## Context

In games such as Durak, one player attacks with a card and another beats it or picks cards up. Players leave as their hands empty, and the last one holding cards loses. Several games share this, and `Trick` ([0033](0033-card-table-kit.md)) has no way to pair a card with its answer.

## Decision

`packages/kit/src/play/bouts.ts` holds the rules side. A `Bout` is one attack and the card that beat it. `beatsAttack` applies the usual rule of a higher card or a trump, and `coverAttacks` finds an answer to every attack for bots. The seats that went out are a plain list in order, which `markOut`, `nextInPlay`, and `shedResult` work on.

`Bouts` lays each defense over, beside, or under its attack, or before the attack that answered it, and keeps room for a fixed number, so the table holds still. `BoutActions` keeps the status and its buttons in a steady place. `useBoutPick` sends a card straight to the only attack it beats and asks which one otherwise. `useBoutRound` reuses the pacing of tricks to land cards one by one and hold a finished round. `shedSeats`, `ShedRecap`, and `useShedEnd` show who got out. `miniBouts`, `miniShed`, and `miniShedRecap` do the same in mini mode.

`shedResult` names the first seat out as the winner.

## Alternatives

- Naming everyone who got out as winners: the platform treats several winners as a draw in history, leaderboards, and mini mode. `all` is there for games that want it.
- Wrapping `Seats` in a component of its own: returning its props keeps one seat row.

## Consequences

- The view still shows the full order out and who was left holding cards.
- Games where cards come back into hands need a limit of their own, which `fewestWins` settles.

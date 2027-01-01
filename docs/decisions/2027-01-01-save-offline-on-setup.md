# Save offline on the setup screen

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Save offline sat under About in the Scores dialog, below the leaderboards, where few players would look for it.

## Decision

Save offline is a labeled button beside the player count in the header of a game's setup screen, through the `setup.actions` slot. It works as before. A game with no setup screen shows the same slot in its top bar, ahead of Favorite and Share, and folds it into More on phones with them. Tables leave it out.

## Alternatives

- The top bar for every game: it matches Favorite and Share, but phones and tablets show only an icon there, and a download arrow or a check mark alone doesn't say what it does.
- Below the start button: it falls out of view on long setup screens and sits oddly under multiplayer setup.

## Consequences

- During a match of a game with a setup screen, Back leads to the control.
- The control appears once the service worker is ready, so on a first visit the header can grow slightly.

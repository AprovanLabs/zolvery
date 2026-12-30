# 0057. Private favorites for every player

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players want to mark games they like and find them again. Many play without an account. The catalog already has search, filters, shelves, and suggestions ([0039](0039-game-discovery.md)).

## Decision

A heart beside each game on the home page and beside Rules and Share on game pages marks it as a favorite. On a phone it stays in the top bar until a match control such as Restart takes that room, and then moves to the side panel. Favorites lead the home page as a shelf of their own. They are also a filter in the address, `/?favorites=1`, offered in the row of categories and in the Filter control, so search, filters, and sorting work within them. Suggestions weigh favorites ahead of recently played games and leave out games already favorited. Rows stay where they are while the player changes favorites on the same view.

An account's favorites live on the server, so they follow the player across devices. Without an account, including for guests at tables, they live in the browser. On the next sign-in the browser hands them to that account. Each change names the account the page expects, so a stale tab can't write to another.

Favorites are private to their player and have no effect on popularity or ratings. Only public games can be favorites, up to 200. Private games already have their own place.

Favorites are kept by slug. Maker games keep theirs for life. A first-party game whose folder is renamed lists the old names in `formerly` in `listing.json`.

## Alternatives

- Favorites only on the device: lost with the browser and absent elsewhere.
- Accounts only: shuts out most new players.
- A page and navigation item of their own: adds a second list to maintain and a bottom bar on phones.
- Counting favorites toward popularity: turns a private bookmark into a public vote.

## Consequences

- Renaming a first-party folder needs an entry in `formerly`.
- The home page waits for an account's favorites before drawing shelves.
- Offline, the controls are hidden with the other features.
- A favorite of a game that leaves the catalog without being deleted stays stored out of sight.

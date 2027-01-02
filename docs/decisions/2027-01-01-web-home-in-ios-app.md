# The iOS app shows the website's home

- **Status**: accepted. Amends [Native apps search and filter on the server](2027-01-01-server-search-for-apps.md).
- **Date**: 2027-01-01

## Context

The website's home has a carousel of featured tags, shelves, and suggestions. The native iOS catalog had none of the carousel, and each addition to home waited for a store release.

## Decision

From 1.1 the Games tab of the iOS app shows the website's home in one long-lived web view marked `root: true`. That page keeps the catalog's own paths, draws its own back button and search field, and hands every other path to the app through `openApp`. Two events and one call add pull to refresh and a search shortcut. See [the contract](../app-contract.md#root-web-view).

On screens wider than 700 points that page lays the catalog out in two or three columns. `arrange()` and `overview()` take the number of columns and fill whole rows.

## Alternatives

- Building the carousel in SwiftUI: it would trail the website again with the next change.
- Widening the catalog everywhere: [DESIGN.md](../../DESIGN.md) keeps the website's list in one column, so the wider layout stays with the root web view for now.
- A new `surface`: older pages refuse a surface they don't know, while an added field is ignored.

## Consequences

- Changes to home reach the app with a deploy.
- Web views without `root`, including those of 1.0, behave as before. `GET /api/app/catalog` and `GET /api/app/browse` stay for them.
- The native long-press menu and the tip about Messages are left out. Their actions are on a game's setup page and under the account tab.
- Favorites kept without an account show on home.

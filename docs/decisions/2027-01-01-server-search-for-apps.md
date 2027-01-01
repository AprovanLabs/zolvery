# Native apps search and filter on the server

- **Status**: accepted
- **Date**: 2027-01-01

## Context

The website's catalog search understands other names for games, synonyms, typos, and phrases such as "4 players", and its Filter control offers players, play time, tags, styles, ways to play, favorites, and sorting ([0039](0039-game-discovery.md), [0063](0063-specific-tags.md)). That code ran only in the browser. The native iPhone catalog matched plain substrings and filtered by category alone.

## Decision

Search, filtering, sorting, and suggestions live in `zolvery/browse`. The website keeps running them in the browser. `GET /api/app/browse` runs the same code for native apps.

`filters.ts` there describes every group in the Filter control, and both the website and the server read that description. Native code draws the groups it is given. Each choice carries the whole set of filters it leads to, which the app sends back unread. The catalog advertises the address and includes the first answer. See [the contract](../app-contract.md#search-and-filters).

## Alternatives

- Porting search to Swift: every improvement would wait for a store release.
- Sending filter membership and search words with the catalog: filtering would work offline, but ranking, typos, and phrases would still need native logic.
- Adding parameters to `GET /api/app/catalog`: its `players` already means an exact number, and each keystroke would resend every game.
- Replacing the native catalog with the website: native screens stay for now.

## Consequences

- A new filter or better matching reaches installed apps with a deploy. Only a new kind of control needs a release.
- Searching needs a connection, as playing in the app already does. Builds from before this keep their own matching.
- Apps leave out "Works offline", since their games need a connection. Remixes don't apply to first-party games.
- Links from a page to a tag, a category, similar games, or favorites open the native list. The catalog names the pages that are lists, so the website's addresses stay as they are for older builds.
- The favorites filter covers accounts. Favorites kept without an account stay in the web view's storage.
- The server limits searches per client and keeps a few recent answers to filters (`BUDGET.discovery`). It doesn't hold on to what people type.

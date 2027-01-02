# Favorites

Games a player keeps close. See [ADR 0057](../../../../docs/decisions/0057-favorite-games.md).

## Storage

- Accounts keep up to `FAVORITES_MAX` favorites in the `favorites` table, ordered by when they were added. Only that account can read its list. Changes to one account's list are guarded, so two at once can't pass the limit.
- Everyone else, guests at tables included, keeps them in `localStorage` under `zolvery.favorites`. After sign-in the browser sends them to `POST /api/favorites` and clears them once the server has them.
- Only public games can be favorites. The `game.favorite` action in `can()` decides.

## Renamed and removed games

Favorites hold slugs, and pages show each game's current name from the catalog. A maker game keeps its slug for life. When a first-party folder is renamed, list the old name under `formerly` in its `listing.json`. The server moves stored favorites in batches at startup, the browser follows the same list, and no maker game can take the old slug.

Deleting a maker game or an account deletes its favorites. The transaction that deletes a game clears one batch. When more remain, it notes the game in `favorites_retired` and the rest go in batches after the commit, or at the next start. A favorite of a game that is hidden, unlisted, withdrawn, or by a blocked maker stays stored but isn't returned, and gives way when the list is full.

## API

Types are in `packages/kit/src/platform/favorites.ts`. Every answer is `Favorites`. Changes name the account the page expects and get 409 when another is signed in.

- `GET /api/favorites`
- `POST /api/favorites` with `AdoptFavorites`
- `POST /api/favorites/:slug` with `SetFavorite`

Other features read an actor's favorites through `FAVORITES` in `service.ts`. `FAVORITES.all` serves [usage](../usage/README.md), which counts them toward popularity and shows moderators totals only. [Insights](../insights/README.md#popularity) may send those totals on.

## Web

`apps/web/src/favorites` holds the controls, in the `game.tools` and `home.actions` slots. Other features read favorites with `useFavorites()`. `/?favorites=1` filters the catalog to them.

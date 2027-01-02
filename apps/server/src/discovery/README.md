# Discovery

Helps players find games. See [ADR 0039](../../../../docs/decisions/0039-game-discovery.md), [ADR 0063](../../../../docs/decisions/0063-specific-tags.md), and [ADR 0064](../../../../docs/decisions/0064-browse-home.md).

## Details

`GameMeta` in `packages/kit/src/platform/discovery.ts` holds one category, up to three tags and three styles from the fixed list in `tags.ts`, a typical length, and other names for search. Every field is optional. Player count and in-person play (`playersOf()`), daily play, computer opponents, offline play, real-time play, and pass and play come from the manifest. [Tagging a game](../../../../docs/game-tags.md) explains how to choose.

- First-party games keep details in an optional `games/<slug>/listing.json`, which may also set `featured`, `collections`, `formerly` (the folder names the game had before), `app` ([the phone apps](../../../../docs/app-contract.md#admitting-a-game)), and `playerContent` ([what players make](../../../../docs/game-tags.md#player-content)). The build leaves that file out of the game's source, so editing it changes no version.
- Maker games keep details in `discovery_games`, by draft id. Makers describe a game when they submit it for review, or in the editor. An edit is a proposal until a reviewer approves the game or a moderator confirms it. Approval confirms only the proposal the reviewer saw. Proposals for games already listed also wait at `/moderation/reviews`.
- Moderators choose which games may be featured, which remixes stand apart, and which collections hold a game. Collections appear under All categories.

The catalog adds `meta`, `listedAt`, `featured`, `standalone`, `collections`, and `also` to public games only. Unlisting a game drops it from every `also`. `also` names games that at least ten of the same accounts played, worked out daily.

What the catalog shows is kept in memory and changes only after the transaction that wrote it commits. Listing dates for the whole catalog come from one call to `USAGE.sinceAll`.

## Services and API

`DISCOVERY` in `service.ts` reads and confirms a maker's details for [review](../review/README.md). [AI help](../assist/README.md) uses it to propose details for a new draft that has none.

- `GET /api/discovery/games/:id` (maker or moderator), `POST` to propose (maker)
- `GET /api/discovery/proposals`, `POST /api/discovery/curate/:id` (moderators)

## Finding games

`zolvery/browse` (`packages/kit/src/browse`) filters, sorts, searches, and shelves the catalog. `filters.ts` describes what the Filter control offers. The website runs this in the browser, and `GET /api/app/browse` in `../mobile/browse.ts` runs it for native apps, so a filter added there reaches both.

`standing.ts` reads `trending` and `topRated`, which [usage](../usage/README.md) adds once enough people play and rate. They bring Trending and Top rated shelves, sorts, and a filter, lift trending categories and tags, and break ties in search and suggestions. Searches such as "best card games" or "trending" order their results. Without those marks everything falls back to the usual order.

`apps/web/src/home` draws it and keeps filters in the address. `/?all=1` lists every game with search and filters. `/browse` lists every category, and each category and tag has a page at `/browse/<id>`. `apps/web/src/discovery` links a game's tags, suggests similar games and picks games from the player's [favorites](../favorites/README.md) and those played on the device. Dismissed picks stay on the device. Both offer only games for which `isPublic` holds.

Screens that lead from one game to others use `apps/web/src/discovery/related.tsx`: `useRelated(game, { most, fresh })` for the data, or `TagLinks` and `SimilarGames` to draw it.

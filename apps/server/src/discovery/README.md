# Discovery

Helps players find games. See [ADR 0039](../../../../docs/decisions/0039-game-discovery.md).

## Details

`GameMeta` in `packages/kit/src/platform/discovery.ts` holds one category, up to three tags from a fixed list, a typical length, and other names for search. Every field is optional. Player count, daily play, computer opponents, and offline play come from the manifest.

- First-party games keep details in an optional `games/<slug>/listing.json`, which may also set `featured`, `collections`, and `formerly`, the folder names the game had before. The build leaves that file out of the game's source, so editing it changes no version.
- Maker games keep details in `discovery_games`, by draft id. Makers describe a game when they submit it for review, or in the editor. An edit is a proposal until a reviewer approves the game or a moderator confirms it. Approval confirms only the proposal the reviewer saw. Proposals for games already listed also wait at `/moderation/reviews`.
- Moderators choose which games may be featured, which remixes stand apart, and which collections hold a game.

The catalog adds `meta`, `listedAt`, `featured`, `standalone`, `collections`, and `also` to public games only. Unlisting a game drops it from every `also`. `also` names games that at least ten of the same accounts played, worked out daily.

## Services and API

`DISCOVERY` in `service.ts` reads and confirms a maker's details for [review](../review/README.md).

- `GET /api/discovery/games/:id` (maker or moderator), `POST` to propose (maker)
- `GET /api/discovery/proposals`, `POST /api/discovery/curate/:id` (moderators)

## In the browser

`apps/web/src/home` filters, sorts, and shelves the catalog, keeping filters in the address. `apps/web/src/discovery` suggests similar games and picks games from the player's [favorites](../favorites/README.md) and those played on the device. Dismissed picks stay on the device. Both offer only games for which `isPublic` holds.

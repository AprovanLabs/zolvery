# 0064. A home page built around categories

- **Status**: accepted. Supersedes the home layout in [0039](0039-game-discovery.md).
- **Date**: 2026-12-31

## Context

With about 150 games, the home page ran to a dozen shelves, and half the categories sat off screen in a scrolling row.

## Decision

A long catalog with categories shows Favorites, Today, Recently played, For you, a grid of every category, one featured tag, Popular, New, and a link to every game. `CATEGORY_INFO` names the built-in game whose icon stands for each category. The category a player returns to most leads the grid.

Featured opens on one specific tag a day, and players can turn through the others in the same order. The choice comes from the platform day alone, so everyone sees the same one, and every tag has its turn before any repeats.

Search, filters, and sorting share one view at `/?all=1`, which lists every game until narrowed. Filter sits beside the search field and now includes categories. Older addresses such as `/?category=` open the same view.

`/browse` lists every category with its tags, then collections and styles. A category with more than 15 games opens with one game to start with and a shelf per tag. Each `/browse/<id>` page can be shared, and its link preview carries the title and description.

The "Five-minute games" and "Ancient games" collections are retired. The Under 5 min filter and the Historical tag cover them.

## Alternatives

- Keeping Filter on the home page: it would compete with the grid and need a second way into the same list.
- A weekly spotlight chosen by moderators: it needs upkeep and changes slowly.

## Consequences

- Games without a category are reached through Popular, New, search, and the full list.
- Catalogs of ten games or fewer, and those with fewer than two categories, keep their earlier shelves.

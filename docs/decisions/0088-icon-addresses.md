# 0088. Icon addresses named by their contents

- **Status**: accepted
- **Date**: 2026-12-31

## Context

A built-in game's version covers its rules, view, and data. Its icon was served at `/g/<version>/icon` and cached as immutable for a year, so players who had seen an icon kept seeing it after it was redrawn. The game's link preview picture had the same problem.

## Decision

At startup the server hashes each built-in icon and hands out `/g/<version>/icon/<digest>`. Link preview pictures carry the same digest. Only an address with the current digest is cached as immutable. An outdated or bare address serves the current picture with `no-cache`. The offline library fetches a saved game's new icon on its next sync.

Makers' games keep `/g/<version>/icon`, because each published version has an id of its own.

## Alternatives

- Counting the icon toward the version: every redrawn icon would move the game to a new version, and open matches and saved copies would have to follow.
- Shorter caching on the old address: browsers already holding a copy would keep it, and every icon would be fetched more often.
- A query parameter: the service worker leaves addresses with one alone.

## Consequences

- Redrawing a built-in icon reaches every player on their next visit.
- A worker from before this change drops the icon of a game it saves, and the new worker restores it.

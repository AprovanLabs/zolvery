# 0073. A size limit for games and data loaded on demand

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Trivia, geography, and puzzle games carry banks of content. Inline, that content travels with every download and is parsed on every rules call. The compiler allowed 2 MB of source, though the 512 KB limit on source in the publish checks was the real cap. Of 96 games, the median compiled rules were 72 KB and the largest 260 KB.

## Decision

Compiled rules and the compiled view with its styles are each limited to 384 KB, checked wherever a game is compiled. The compiler's source cap drops to 1 MB.

First-party games may keep JSON files in `games/<slug>/data/`, outside the bundle. One primitive covers both uses: a keyed chunk. A chunk keyed `daily/YYYY-MM-DD` belongs to that day's daily match.

Rules are synchronous, so a game's `data` names the chunks a match needs before it starts. The engine answers the first `start` with those keys, and the host loads them and starts again with them as `content`. Every path that carries content then carries data unchanged, and uploaded private content still takes precedence. A view loads chunks through `useData`, one more call on the existing bridge, so frames stay without network access.

The build writes chunks beside the version's other files and the server serves them under `/g/<version>/`. Chunks count toward the version, which keeps those addresses immutable. Dated chunks are served only from their day on and are used only by their own daily match. Devices keep one file of all undated chunks with a saved game.

## Alternatives

- A separate `ctx.data`: a second kind of per-match content, and private uploads would need handling in each game.
- Storing only keys on a match: less storage, but every rules call, replay, and device handoff would have to load data again.
- Object storage: new infrastructure for a few megabytes per game.
- Treating dated files as secret: the repository is public. Uploaded content remains the private path.

## Consequences

- Each match stores up to 64 KB of data, and starting one takes a second rules call.
- A game uses either `data` or `daily.content`.
- Makers' games have no data files, and games with them can't be remixed.
- Adding or removing a data file ends open matches of that game. Editing one leaves them running with the copy they loaded.

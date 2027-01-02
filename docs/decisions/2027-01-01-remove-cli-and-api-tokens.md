# Games are made in the browser editor only

- **Status**: accepted. Supersedes the command line and API token parts of [0010](0010-editor-and-publishing.md), [0015](0015-realtime-replays.md), [0021](0021-terms-before-sharing.md), [0038](0038-private-games-and-review.md), and [0070](0070-ai-game-building.md).
- **Date**: 2027-01-01

## Context

The `zolvery` command line tool let makers work on a game in a local folder and reach the server with an API token. It was never packaged, so using it meant building this repository. Makers now start from a description and build with AI in the browser, and nothing else used the tool or its tokens. Keeping them meant a second credential, a second copy of the maker API for `zolvery dev`, and upkeep with each change to accounts and publishing.

## Decision

The command line tool, API tokens, their scopes, and the pages for managing them are removed. The browser editor is the one way to make games on Zolvery. The maker routes and publish checks stay as they were, open to signed-in sessions.

A migration drops the `api_tokens` table. `/make/tokens` leads to `/make`.

## Alternatives

- Keeping the tool and packaging it: needs a release process, support for older clients, and a safer way to run remixed real-time code on a maker's machine.
- Hiding it behind a flag or limiting it to staff: keeps the upkeep for no known user.

## Consequences

- Tokens issued before this change stop working.
- The editor uploads files but has no download for a whole game. Operators can copy one out of a backup with `pnpm export-content --game`.
- A script holding a session cookie can still call the maker routes, so limits per maker remain necessary before publishing opens more widely.
- If makers later need access from their own tools, a narrower form can return with its own decision.

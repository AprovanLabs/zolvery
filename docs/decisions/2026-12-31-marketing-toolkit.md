# One toolkit for marketing media

- **Status**: accepted.
- **Date**: 2026-12-31

## Context

Promo videos and images for Zolvery were made by several separate sets of scripts, each with its own capture harness, compositor, end card, and music code. Shared copy and the store badges had to be carried into each by hand.

## Decision

`marketing/` holds one toolkit: a capture harness, a compositor with a single end card, a music and mix engine, and the `pnpm marketing` command. Each video or image is a spec under `marketing/specs/`. The catalog count, the store badge switch, and shared copy live in `marketing/kit/brand.mjs`. An agent skill in `.agents/skills/marketing-media/` describes the workflow and the style.

Takes are recorded on demand from a built checkout and cached in `.data/marketing/`. Instrument samples are downloaded there too. No rendered media is committed.

The toolkit stays outside `pnpm check` and the build. Lint, type checking, and tests skip it, the container build excludes it, and changes to it run no browser tests.

## Alternatives

- Keep the scripts outside the repository: they drift from the games they film.
- Check the toolkit in CI: recording needs a browser, FFmpeg, and downloads, and a change to one game would fail on a promo script.
- Commit takes or finished videos: they are large and go stale.

## Consequences

- A change to a game or the app can break a spec unnoticed. Preview before rerendering.
- New videos should extend the shared harness and compositor.

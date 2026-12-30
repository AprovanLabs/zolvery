# 0027. Patchwork's frame and offline games on a frame origin

- **Status**: accepted. Amends [0003](0003-isolated-frame.md), [0011](0011-offline-app-and-android.md), and [0020](0020-aprovan-operates-hosting.md).
- **Date**: 2026-12-30

## Context

`@aprovan/patchwork` 0.4.0 ships the isolated frame that `packages/frame` stood in for. Browsers also skip service workers when a sandboxed iframe loads, so offline play in Zolvery worked only while the browser's HTTP cache still held the frame. Patchwork's offline cache fixes that with a trusted page on a separate frame origin, which shows a stored frame in a nested sandboxed iframe.

## Decision

`@aprovan/patchwork/frame` and `/host` replace `packages/frame`, consumed as a vendored tarball ([0025](0025-shared-rules-sandbox.md)). The bridge, the sandbox, and the policy are unchanged, and frames stored by earlier builds keep working.

With `FRAME_ORIGIN` set, which in production is `https://frames.zolvery.com`, the server also serves the cache page at `/f/cache` on that origin. The service worker keeps the list of saved games and their rules, and asks the open page to store each frame. The page removes frames the list no longer names and fetches again those the browser evicted.

Online play loads frames directly. Only offline practice uses the cache, because WebKit doesn't let a page move keyboard focus into a nested frame without a gesture.

Without `FRAME_ORIGIN`, frames and offline play work as before on one origin.

The server answers 404 for every unknown path under `/f/`, refuses a `FRAME_ORIGIN` on the host of `ORIGIN`, and rebuilds each frame's headers with `frameHeaders()`, which accepts only the policy of a sandboxed frame.

A game's version still covers its frame. The server records a digest of each version's rules and, at startup, moves matches from a version that is gone to the current one when the rules are identical.

## Alternatives

- Showing every frame through the cache: one path, but keyboard games would need a click first in Safari.
- Leaving frame scripts out of the version: frames would need addresses of their own, and changes to the kit would still end open matches.
- Dropping offline play on one origin: simpler, but it would take offline play away from installs without a second hostname and from a rollback.

## Consequences

- Durable offline play needs a second hostname. A subdomain keeps the cache in first-party storage in Safari.
- In Safari, a keyboard game opened offline takes input after the first click or tap.
- Changing `FRAME_ORIGIN` needs no new build. Saved games move to the new origin on the next online visit.
- Embeds and editor previews always load frames directly.
- A rebuild that changes only views, the kit's components, or frame scripts keeps open matches.

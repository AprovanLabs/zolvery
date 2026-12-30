# 0011. Offline app and an Android wrapper

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players should be able to install Zolvery and keep playing without a connection. An Android package, `com.aprovan.zolvery`, already exists from the Capacitor app.

## Decision

The build generates a service worker that stores the app and recently played games. It stores only copies fetched without cookies, and offline play is local practice as a guest. An online match that can't open for lack of a connection falls back to practice, and games that disallow local play are never stored. Pages load from the network first, and open pages are offered an update.

The Android app is a Trusted Web Activity generated with Bubblewrap and committed to `apps/android`. It reuses the package with a higher version code. The server publishes asset links from `ANDROID_CERT_SHA256`. iOS uses the installable web app.

## Alternatives

- Capacitor: a second copy of the app per release, with its own sign-in and storage.
- Caching API responses per player: more works offline, but a mistake exposes one player's data to the next.
- Serving pages from the cache first: faster starts, but every visitor sees a deploy one visit late.

## Consequences

- Leaderboards, accounts, and online matches need a connection.
- Offline play requires frames served from the app's origin.
- Store releases are needed only for changes to the wrapper.

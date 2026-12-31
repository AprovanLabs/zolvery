# 0059. Web app first on iOS, with a native prototype

- **Status**: accepted. Amends [0011](0011-offline-app-and-android.md).
- **Date**: 2026-12-30

## Context

[Decision 0011](0011-offline-app-and-android.md) serves iOS with the installable web app. Shared links, slower tables, and turn alerts may make that enough for playing from a chat. A web app can't put a playable board inside Messages, and an installed web app on iOS doesn't capture links.

## Decision

The web app remains the default way to play Zolvery on iOS. Whether to build a full native app depends on comparing the web app's chat experience with a native prototype on real phones.

The prototype in `apps/ios` is a thin Swift app with an iMessage extension. Both load the live site in a `WKWebView`, so games and fixes arrive with each deploy and matches stay on the server. A bubble carries only a table link. The app and the extension share one session through the keychain. A script injected into the site's main frame watches the traffic the site already sends, so the prototype changes no shared web or server code. GitHub Actions builds and tests it.

## Alternatives

- Capacitor: the iMessage extension would still be Swift, and loading the live site is outside what Capacitor supports in production. Bundling the site would need a second sign-in path and its own update channel.
- Native Swift games: every game would be written twice.
- Committing to a native app now: spends the effort before knowing whether the web app is good enough.

## Consequences

- The Android app stays a Trusted Web Activity.
- `e2e/ios-bridge.spec.ts` fails when a change to the site breaks what the injected script watches.
- The prototype lists a fixed handful of games and needs a connection.
- If the comparison favors a native app, a supported bridge in the web app replaces the injected script. If not, `apps/ios` can be deleted.

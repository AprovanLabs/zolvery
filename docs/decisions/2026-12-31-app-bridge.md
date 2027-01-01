# The site adapts itself to phone apps

- **Status**: accepted. Extends [A native iPhone app goes ahead](2026-12-31-native-ios-app.md).
- **Date**: 2026-12-31

## Context

The iOS prototype watched the page with an injected script and patched its behavior from outside. That tied a released app to the site's markup. The Android app, a Trusted Web Activity, has no way to inject anything and needs the same limits on content.

## Decision

The site knows when it runs inside a phone app and adapts itself. [The contract](../app-contract.md) has the details.

- One module, `apps/web/src/app/shell.ts`, decides which app this is. The bridge marks an embedded web view, and the mark that already hid purchases marks the Android app.
- The API client narrows catalog reads to the app's games. Features, routes, and slots the apps leave out are marked `webOnly`. A link to something left out offers only a way back.
- Bridge v2 is a versioned set of calls and events with negotiated capabilities. It sits behind the existing `host` interface, so features don't know which platform they run on.
- The `chat` surface gets a compact table layout with its own Send button. The page decides when a turn is done and writes the bubble's words from what every player may see.
- In the app, native navigation replaces the site's back button and top-level links.

## Alternatives

- Keeping the injected script: any change to the site could break installed apps.
- Separate pages or a separate build for the apps: two copies of every screen.
- Letting native code build bubbles from game state: hidden information could leak, and each game would need native work.

## Consequences

- New features that list games should read `/games`, and new features for makers or moderators need `webOnly`.
- The limits curate what the apps show. They are no access control.
- Installed Android test builds get the limits without an update.
- The prototype's v1 host object still works, without the limits, until the v2 app replaces it.

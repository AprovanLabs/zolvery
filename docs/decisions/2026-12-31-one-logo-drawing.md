# One drawing for Zolvery's logo

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Zolvery's logo was a placeholder kept as separate pictures: one for the header and favicon, several for the installable app, Android, and iOS, and hand-copied shapes in the link preview and Android's notification icon. The pictures kept the same addresses when redrawn, so browsers, installed apps, and messengers could go on showing an old one.

## Decision

`apps/web/src/app/logo.svg` is the only drawing. The build gives the favicon an address named by its contents, and `Logo` in `apps/web/src/app/ui.tsx` shows the same file in the app.

`pnpm icons` draws every other icon from it and updates the manifests. The installable app's icons carry a digest of the drawing in their names, and `APP_ICONS` in `zolvery/platform` holds those addresses for the server and the service worker. A unit test fails when the drawing changed and the icons weren't redrawn.

The build draws Zolvery's link preview from the same file, as the mark alone on `brand`. The server names that picture by a digest of its contents, as [0093](0093-icon-addresses.md) does for games' icons. `/preview/site.png` keeps serving the current picture with `no-cache`.

## Alternatives

- Keeping the old addresses with shorter caching: browsers and installed apps hold on to icons, and messengers cache preview pictures by address.
- Drawing the installable app's icons during every build: the server and the Android project need their addresses beforehand.

## Consequences

- A changed logo reaches browsers, installed web apps, and link previews at new addresses.
- Android and iOS apps show a changed icon once a new build of the app is installed.
- The old addresses `/logo.png` and `/pwa/icon-*.png` are gone.

# The iPhone app ships the game widget

- **Status**: accepted. Supersedes the line in [home screen widgets](2027-01-01-game-widgets.md) that kept the iOS widget in a separate demo project. Extends [the bar under a widget's board](2027-01-01-widget-status-bar.md).
- **Date**: 2027-01-01

## Context

The iOS widget was a demo in `apps/ios-widgets`, meant to join the app after 1.0. The owner asked for it in the first release and found the line of text under the board unpolished. Shipping in 1.0 also means the widget is no later significant change under [consent revocation](2027-01-01-consent-revocation.md).

## Decision

The widget is an extension of the iPhone app, `app.aprovan.zolvery.widget`. See [the app's README](../../apps/ios/README.md#home-screen-widget).

- The server sends what the bar needs as optional fields of version 1: a trimmed, transparent picture of one piece per side, whose turn it is, the winner, scores, and the note. Games may name their pieces and opt in to scores, since some summaries score things players don't count, such as material in chess. `status` keeps its wording, scores included, for screen readers and older widgets.
- The widget follows the age check the Messages extension falls back on. It can't show Apple's sheet, so where the check applies it shows **Tap to play** and waits until the app has let the player through. Both use the same mark in the shared keychain. The app writes that mark whenever a widget is installed, and the widget obeys a mark even when Apple gives it no answer.
- The extension shares the app's entitlements and needs no App Group. Its intents run in the extension, which keeps the games in its own storage.
- The extension leaves out the web view and decodes pictures at the size shown, to stay within WidgetKit's memory limit.

## Alternatives

- Drawing pieces in native code: each new game's pieces would need an app release.
- An App Group for the games: nothing in the app reads them, and it adds provisioning.
- Asking Apple for the age range inside the widget: the request needs a view controller.
- Keeping every widget locked until the app has been opened once: it would hold up players the check doesn't apply to.

## Consequences

- The first export after this change registers the new bundle id and its profile.
- Whether Apple answers `isEligibleForAgeFeatures` inside a widget is unconfirmed on a device. If it doesn't, a widget added before the app's first launch shows a game until the app is opened.
- The gallery preview is a bundled picture of a chess game, `apps/ios/Board/sample.json`.

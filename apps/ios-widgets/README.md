# iOS widget demo

A WidgetKit version of the [home screen widget](../../docs/widgets.md), inside a separate app with the bundle id `app.aprovan.zolvery.widgetdemo`. Nothing in `apps/ios` or its release uses this folder.

This code was written without a Mac. Only `Shared/Board.swift` has been compiled and run.

- `Shared/Board.swift` calls the server and keeps one game for each slug.
- `Shared/BoardView.swift` draws the board, the tap targets, and the status line.
- `Widget/GameWidget.swift` holds the widget, its App Intents, and the choice of game. The intents belong only to the extension, so they run there and need no App Group.
- `App/DemoApp.swift` shows the same board inside the demo app.

## Run it

On a Mac with Xcode 16 or later, Node 24, and pnpm:

```sh
pnpm install && pnpm build
apps/ios-widgets/scripts/run.sh
```

The script starts a local server, runs the unit tests, and opens the demo in a simulator. Add the widget from the Home Screen: hold an empty spot, tap **Edit**, then **Add Widget**, and search for Zolvery Widgets. Hold the widget and choose **Edit Widget** to change the game.

## What to check on a Mac

1. Fix any build errors in `BoardView.swift`, `GameWidget.swift`, and `DemoApp.swift`.
2. Confirm that the clear buttons over the board take taps. If a tap opens the app, give the cell a fill with an opacity of 0.001.
3. Confirm that the player's move shows briefly before the computer's. WidgetKit may merge timeline entries that close together. If it delays or drops the answer, return only the last entry in `Provider.entries`.
4. Check that the board fits the large widget on a small and a large iPhone, and that it stays readable with tinted and clear Home Screens.
5. Record a few moves with `xcrun simctl io booted recordVideo`.

## Move it into the iPhone app

Do this only after 1.0 has shipped.

1. Copy `Shared/` and `Widget/` into `apps/ios/Widget/`, rename `Listing`, `Catalog`, `Look`, and `Target` if they clash, and add an `app-extension` target with the id `$(ZOLVERY_BUNDLE_ID).widget`.
2. Point `widgetURL` at the app's own link to `game.path`.
3. Put the widget behind the app's age check. A widget can't show the system's sheet, so the app has to tell the extension, through an App Group or the shared keychain, that the player passed. Until then the widget asks the player to open the app.
4. Mention the widget in the App Review notes.

A native Mac widget can reuse `Shared/` and `Widget/`. Replace `UIImage` in `BoardView.swift` and add a macOS target.

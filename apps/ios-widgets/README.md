# iOS widget demo

A WidgetKit version of the [home screen widget](../../docs/widgets.md), inside a separate app with the bundle id `app.aprovan.zolvery.widgetdemo`. Nothing in `apps/ios` or its release uses this folder.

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

`scripts/run.sh test` only runs the tests, and `SIMULATOR=<udid>` picks the simulator. `xcrun simctl io booted recordVideo moves.mov` records a few moves.

## How it behaves

Checked in the iOS 26.5 simulator on an iPhone SE, an iPhone 17, and an iPhone 17 Pro Max.

- Taps on the board play without opening the app. A tap on the status line opens it.
- The player's move shows for one to two seconds before the computer's answer. WidgetKit moves to the next timeline entry at about the next whole second.
- The game choice is a plain string. The simulator drops App Entities in builds signed without a team, so a chosen game never arrived.
- Tinted and clear Home Screens keep the board in full color. They paint other shapes in one color, so filled capsules become outlines there.

## Move it into the iPhone app

Do this only after 1.0 has shipped.

1. Copy `Shared/` and `Widget/` into `apps/ios/Widget/`, rename `Listing`, `Catalog`, `Look`, and `Target` if they clash, and add an `app-extension` target with the id `$(ZOLVERY_BUNDLE_ID).widget`.
2. Point `widgetURL` at the app's own link to `game.path`.
3. Put the widget behind the app's age check. A widget can't show the system's sheet, so the app has to tell the extension, through an App Group or the shared keychain, that the player passed. Until then the widget asks the player to open the app.
4. Mention the widget in the App Review notes.

A native Mac widget can reuse `Shared/` and `Widget/`. Replace `UIImage` in `BoardView.swift` and add a macOS target.

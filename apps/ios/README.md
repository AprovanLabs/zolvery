# iOS app

The Zolvery app for iPhone and iPad (iOS 18 and later) and its iMessage and widget extensions. Native screens cover the list of turns, settings, and the game picker in Messages. The catalog and the games load from the live site. See [the decision](../../docs/decisions/2026-12-31-native-ios-app.md).

The app talks to the site through [the app contract](../../docs/app-contract.md): `GET /api/app/catalog` lists the games for native screens, and bridge v2 carries messages between a page and native code. A new game or a changed rule needs no app release.

| Folder               | Holds                                                                 |
| -------------------- | --------------------------------------------------------------------- |
| `App/`               | Tabs, settings, push, voice, and a debug-only stand-in for Messages   |
| `Messages/`          | The extension's view controller                                       |
| `Widget/`            | The Home Screen widget and its App Intents                            |
| `Board/`             | The widget's board, games, and gallery preview, shared with the tests |
| `Chat/`              | The game picker, the board screen, sending, and shared controls       |
| `Shared/`            | The web view, the bridge, the shared session, and the API client      |
| `Config/`            | Info.plist files, entitlements, and the privacy manifest              |
| `Watch/`             | The Apple Watch app, its link to the iPhone, and its tests            |
| `Tests/`, `UITests/` | Unit tests and simulator tests                                        |

## How it works

- **Games** shows the website's home, with its search, categories, and featured carousel, so changes to it need no app release. **Your turn** lists tables and invitations. **You** holds the account, notifications, haptics (iPhone only), help, the game index, and deletion.
- `App/Home.swift` keeps one web view at the root of **Games** for the whole launch. Home, search, and categories stay in it. Any other page it links to opens natively, and a link back into the catalog from such a page closes it and shows that link at the root. Pulling down refreshes, and tapping the selected tab returns to the top. See [the contract](../../docs/app-contract.md#root-web-view) and [this decision](../../docs/decisions/2027-01-01-web-home-in-ios-app.md).
- A game or table opens in a web view over the tab. The native back button closes an open dialog or goes back inside the page first.
- Only the site's main frame can call the bridge, so games in their sandboxed frames can't reach native code. Other sites open in Safari.
- The app and the Messages extension share one session through the keychain, out of the widget's reach. Sign-in happens in the app.
- `zolvery.com` links to tables and games open in the app. Notifications are off until the player turns them on.
- The page's own question comes before tilt controls. The web view then grants motion access to the site's main frame only.
- Voice control listens natively. The page asks with the `listen` bridge call and gets phrases back as `heard` events. `App/Listener.swift` splits speech into phrases and `App/SpeechEars.swift` runs Apple's recognition, on the device where it can. iOS asks for permission the first time a player turns voice on. Listening stops when the page is covered or closed or the app leaves the screen, and audio and transcripts are never stored or logged. The web view itself gets no microphone, and the extensions have no voice control.
- On iOS 26.2 and later, where Apple says age rules apply, the app and the Messages extension each ask for a declared age range before showing anything. A range under 13 blocks play, and a failed check offers another try. The range stays in memory. Only if the extension can't run the check does it send the player to the app and remember that the app let them through. The widget always relies on that. Older systems skip the check.
- Once a session exists, native code and the page (through the `appTransaction` bridge call) send Apple's signed app transaction to `/api/app/transaction`, so the server can act when a parent withdraws consent. A server without that route is left alone.
- When the server turns on sign-in with Apple or Google, it sends the web view to `/api/auth/handoff`. The app opens that in a private `ASWebAuthenticationSession` and loads the result in the same web view. Confirming an account deletion, including the visit to Apple that revokes Sign in with Apple, takes the same path. The app never opens Apple's or Google's sign-in pages in Safari, and `scripts/archive.sh` refuses a build without the handoff.
- On iPhone the app stays in portrait, except while a game that also plays sideways is open.

## On iPad

The same app and extensions run natively on iPad. See [this decision](../../docs/decisions/2027-01-01-ipad.md).

- The app turns to every orientation and resizes in Split View, Stage Manager, and iPadOS windows. It keeps one window.
- Pages load at one CSS pixel to the point and fill the width, so the site shows its wide layout.
- `Chat/Room.swift` lays out native screens by the width they have. Above 600 points the picker in Messages adds columns and lists keep to a centered column. Narrower windows use the iPhone layout.
- The share sheet opens as a popover. Command-F searches and Command-[ goes back.
- The widget keeps its large size. An Apple Watch pairs only with an iPhone.

## In Messages

The picker shows favorites first, marked with a star, then recently played games, then the most popular. The server chooses that order and its headings. Signed-in players mark a favorite in the board's menu.

Choosing a game opens a table with that game's chat preset, sized for the conversation when it can be. A newcomer gives a name first.

When the page reports a finished turn, the extension sends a bubble and collapses. If Messages refuses, the page offers **Send**, and as a last resort the bubble waits in the compose field. After the final move the board stays open. In the simulator, Messages accepts a send but holds the bubble in the compose field until the player sends it.

A bubble holds only a table link such as `https://zolvery.com/table/:id?turn=abcd1234.7`. Its picture is the server's link preview, drawn from what a spectator sees, or the game's icon.

## Home Screen widget

A large widget plays a board game against the computer. The server runs and draws the game, as [widgets](../../docs/widgets.md) describes, and [this decision](../../docs/decisions/2027-01-01-ios-widget.md) covers the iOS side.

- Taps on the board play in place. The bar under it opens the game in the app. The grid button at its left end opens pages of games to choose from, and **Edit Widget** changes the game too.
- Until the player chooses, **Edit Widget** holds **Automatic**. That widget shows the first item in the list and moves to the leading entry once a widget key arrives. A game chosen in the grid or in **Edit Widget** stays.
- The grid opens on the first page of entries when the list has any. Under a game against the computer, a pill in place of the game's name leads to the first entry the server marks `strong`. Its cross dismisses that entry until its next turn. The widget looks for one when the app is left, after a push, and about every half hour.
- WidgetKit gives a placed widget no identity of its own and reuses a hidden default for several widgets, so `Board/WidgetPick.swift` keeps a choice made in the widget under the value set in **Edit Widget**. Widgets with the same value there switch together. A later change in **Edit Widget** wins.
- **Edit Widget** holds an App Entity so that it shows the game's name. iOS keeps the name it saw when the game was chosen there. On iOS 26 simulators, builds signed without a team drop App Entities and **Edit Widget** has no effect. Try it on an iOS 18 simulator, in a build re-signed with a development certificate, or on a device.
- Requests carry no session. The extension keeps one game for each slug in its own storage.
- The extension follows [level 2 of the widget contract](../../docs/widget-contract.md), so the server can later show a player's matches without an app release. `Shared/WidgetKeys.swift` gets a widget key with the session and deletes it when the session changes. The extension reads only its own keychain group, which holds that key and the age check's mark. On iOS 26 and later it also takes WidgetKit pushes. `Board/WidgetStage.swift` reads the stages of level 3, which place tap areas freely over the picture.
- A failed tap leaves the board up and says why in the bar. Without a board, the widget offers another try and retries by itself later or when the app comes back.
- Where the age check applies, the widget shows **Tap to play** until the app has let the player through.
- Tinted and clear Home Screens keep the board, pieces, and crown in full color.
- `Board/sample.json` is the gallery preview. Replace it with a saved answer from `POST /api/widgets/chess`, without `token` contents, `taps`, or `before`.
- WidgetKit allows about 30 MB. The extension leaves out the web view, and `WidgetArt` decodes pictures no larger than shown.

## Apple Watch

A companion app for watchOS 11 and later plays the same games as the widget, through the same client in `Board/`. It is left out of builds unless asked for. See [this decision](../../docs/decisions/2027-01-01-apple-watch.md).

- The list shows each game's icon and name, with the player's matches first. A game fills the screen, and **New game** sits in the corner.
- A tap plays. Turning the Digital Crown highlights one move after another, and a tap anywhere or a double tap plays it. Haptics mark moves, turns, and results.
- Requests add `surface: "watch"` and the room available. A small watch asks for at least 176 by 160 points, the size the server tries games in, and scales the picture down.
- The server chooses the games and marks the list `"surface": "watch"`, and the app shows it as given. With an older server, `Watch/Core/WatchFit.swift` keeps Four in a Row and Tic Tac Toe, and sends dense boards in matches to the iPhone.
- The iPhone app passes its widget key and the outcome of the age check over WatchConnectivity. The session stays on the iPhone. Signing out there clears matches from the watch.
- A step the watch can't do offers **Continue on iPhone**, which opens that page the next time the iPhone app comes forward. Tapping a turn notification on the watch opens its match.
- While a match on screen waits for someone else, the app looks again every 20 seconds, or as often as the server's `live` says, for up to 3 minutes.

`ZOLVERY_WATCH=1 scripts/project.sh` generates the project with the watch app from `watch.yml`. With a watchOS simulator installed:

```sh
apps/ios/scripts/watch.sh           # unit and simulator tests
apps/ios/scripts/watch.sh capture   # screenshots and clips in out/watch
apps/ios/scripts/watch.sh record drop four-in-a-row "wait:1 aim wait:0.5 play wait:2" win
```

`scripts/watch.sh` turns on matches and mini mode. `scripts/watch-stub.mjs` prepares games for those runs and sets up matches with made-up friends. `Watch/Views/WatchLaunch.swift` lists the steps a recording can take. [The marketing toolkit](../../marketing/README.md#apple-watch-demos) turns the clips into demos. The **Apple Watch** workflow runs the same commands.

## Build and test

The **iOS** workflow does this for pull requests that touch this folder and keeps screenshots as an artifact. Run it by hand to include the Messages run. On a Mac with Xcode 26:

```sh
pnpm build --skip-checks   # at the repository root
apps/ios/scripts/test.sh   # unit and simulator tests against a local server
apps/ios/scripts/test.sh ipad       # turns, searches, shares, and plays on an iPad simulator
apps/ios/scripts/test.sh messages   # an exploratory run in the simulator's Messages app
apps/ios/scripts/test.sh widget     # adds the widget to the Home Screen and plays it
```

`scripts/handoff-proxy.mjs` stands in for the server's side of the sign-in handoff during those tests.

`scripts/project.sh` generates `Zolvery.xcodeproj` from `project.yml`. `pnpm icons` redraws the icons from the logo. Messages crops the small icons on bubbles (32×24 and 27×20) to a fixed pill, so those draw the rounded square tile on a light ground.

## TestFlight

The app is `app.aprovan.zolvery`, with the extensions `app.aprovan.zolvery.messages` and `app.aprovan.zolvery.widget`, under team `L372MAKSL2`. All three are registered, and App Store Connect has the app. `Config/PrivacyInfo.xcprivacy` declares what the server collects, and `Widget/PrivacyInfo.xcprivacy` declares the user ID, device ID, and gameplay content that come with playing matches in the widget, through its key, push token, and moves. Games against the computer there stay anonymous and unstored. `Watch/Config/PrivacyInfo.xcprivacy` declares the user ID and gameplay content that moves in matches send. Keep them in step with `/privacy` and the App Privacy answers in App Store Connect.

On a Mac where Xcode is signed in to that team:

```sh
apps/ios/scripts/release.sh --xcode --yes
```

`VERSION` defaults to 1.1. Version 1.0 shipped for iPhone only, so the script refuses it. `--internal` keeps a build to internal testers, so it can never go to App Review, and marks it for [release flags limited to internal builds](../server/src/flags/README.md#internal-builds). It writes `ZolveryChannel` into the archived app's `Info.plist`, and the app then adds `ZolveryChannel/internal` to its user agents. It works only with an upload, so `--export` refuses it. The workflow's **internal** option does the same. `--watch` includes the Apple Watch app. `--export <folder>` signs the same way and saves the `.ipa` there without uploading it. Exporting registers a new extension's bundle id and profile.

To upload from GitHub, create a Team key with Admin access under [Integrations](https://appstoreconnect.apple.com/access/integrations/api). Admin access lets Xcode sign in Apple's cloud. In GitHub, create an environment named `ios-release`, limit it to `main`, and add these secrets:

| Secret            | Value                                      |
| ----------------- | ------------------------------------------ |
| `ASC_KEY_ID`      | The key's ID                               |
| `ASC_ISSUER_ID`   | The Issuer ID shown above the keys         |
| `ASC_PRIVATE_KEY` | The full text of the downloaded `.p8` file |

Then run the **iOS** workflow on `main` with **Upload a signed build to TestFlight** checked. `scripts/release.sh` only checks its settings unless given `--yes`.

Turn notifications and universal links also need `APPLE_TEAM_ID`, `APNS_KEY_ID`, and `APNS_PRIVATE_KEY` on the server. See [`deploy/README.md`](../../deploy/README.md).

## What to check on two iPhones

Open the app once, then find Zolvery under **+** in a conversation. Timings and errors go to the device log under the subsystem `app.aprovan.zolvery`.

- Play a full match in Messages, including a rematch.
- A cold open from a bubble reaches a playable board in about 3 seconds.
- A guest who joins in Messages appears in the app, and signing in through the app carries into Messages.
- With notifications on, a move made outside Messages at a turn-based table brings an alert that opens the table.
- A shared table link opens in the app.
- The widget appears in the gallery, plays several moves, changes games, and opens the game in the app.
- Choosing a profile picture and deleting an account both work.
- On an iPad, the app turns, resizes beside another app, and shares a link.

# iOS prototype

A Swift app and iMessage extension for trying Zolvery inside Messages on iPhone (iOS 18 and later). The web app stays the default on iOS; see [decision 0059](../../docs/decisions/0059-ios-prototype.md).

Both load the live site. A bubble holds only a table link such as `https://zolvery.com/table/:id?turn=abcd1234.7`.

| Folder               | Holds                                                               |
| -------------------- | ------------------------------------------------------------------- |
| `App/`               | The home screen, test notes, and a debug-only stand-in for Messages |
| `Messages/`          | The extension's view controller                                     |
| `Chat/`              | The game picker, the board screen, and the rules for when to send   |
| `Shared/`            | The web view, the shared session, the API client, and `bridge.js`   |
| `Tests/`, `UITests/` | Unit tests and simulator tests                                      |

`Shared/bridge.js` runs only in the site's main frame. It reports where a table stands and never passes on game state. `e2e/ios-bridge.spec.ts` checks it against the site. The site also reads `window.__zolveryHost` in `apps/web/src/app/host.ts`. Inside a chat it opens only casual turn-based invitations and hides its own send buttons and notification offers. The app stays in portrait, except while the page shows a game with `orientation: 'any'`, which `bridge.js` reports.

Choosing a game opens an [invitation](../../docs/decisions/0066-chat-invitations.md) for two. Where the host has the first turn, the board opens at once and the first move sends the invitation. The other player taps **Accept invite** and plays from there.

After a move passes the turn, the extension sends the bubble. If Messages refuses, the **Send move** button does it. The sheet then collapses. In the iOS 26 and 27 simulators, Messages accepts that send but holds the bubble in the compose field until the player sends it. Bubbles use the server's link preview when there is one. Otherwise games with nothing hidden show a snapshot of the board, and the rest show their icon.

## Build and test

The **iOS** workflow does this for pull requests that touch this folder and keeps screenshots as an artifact. Run it by hand to include the Messages run. On a Mac with Xcode 26:

```sh
pnpm build                 # at the repository root
apps/ios/scripts/test.sh   # unit and chat tests against a local server
apps/ios/scripts/test.sh messages   # an exploratory run in the simulator's Messages app
```

`scripts/project.sh` generates `Zolvery.xcodeproj` from `project.yml`.

## TestFlight

The app is `app.aprovan.zolvery` and its extension `app.aprovan.zolvery.messages`, under team `L372MAKSL2`. Both are registered, and App Store Connect has the app. `Config/PrivacyInfo.xcprivacy` declares what the server collects. Keep it in step with `/privacy` and the App Privacy answers.

On a Mac where Xcode is signed in to that team:

```sh
apps/ios/scripts/release.sh --xcode --yes
```

`--internal` keeps a build to internal testers, so it can never go to App Review.

To upload from GitHub, create a Team key with Admin access under [Integrations](https://appstoreconnect.apple.com/access/integrations/api). Admin access lets Xcode sign in Apple's cloud. In GitHub, create an environment named `ios-release`, limit it to `main`, and add these secrets:

| Secret            | Value                                      |
| ----------------- | ------------------------------------------ |
| `ASC_KEY_ID`      | The key's ID                               |
| `ASC_ISSUER_ID`   | The Issuer ID shown above the keys         |
| `ASC_PRIVATE_KEY` | The full text of the downloaded `.p8` file |

Then run the **iOS** workflow on `main` with **Upload a signed build to TestFlight** checked. `scripts/release.sh` only checks its settings unless given `--yes`.

## What to check on two iPhones

Open the app once, then find Zolvery under **+** in a conversation. **Test notes** on the app's home screen shares timings and errors.

- Play 20 exchanges of Four in a Row and of Chess without the extension closing.
- A cold open from a bubble reaches a playable board in about 3 seconds.
- The bubble sends by itself after a move, or one tap on **Send move** is acceptable.
- A guest who joins in Messages appears in the app, and signing in through the app carries into Messages.
- Dragging ships in Naval Battle doesn't collapse the sheet.
- Note what happens in a chat with an Android phone.

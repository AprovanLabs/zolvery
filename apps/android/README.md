# Android app

A Trusted Web Activity generated with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) 1.28. It opens https://zolvery.com in Chrome, so sign-in, game frames, and offline play behave as on the web, and site updates need no store release.

Its application id is `app.aprovan.zolvery`, for test builds and Google Play alike. The Capacitor app at the `legacy-final` tag used `com.aprovan.zolvery`.

## What it shows

`LauncherActivity` adds `shell=android` to every address it opens. The site then offers only the [phone apps' catalog](../../docs/app-contract.md#admitting-a-game) and sells nothing, for that visit and for later windows the app opens from a notification. Signed-in moderators also get [moderation and unlisting](../../docs/app-contract.md#inside-the-apps). The app has no native bridge: Chrome supplies sharing and haptics.

When a page can't load, such as on a first start without a connection, the player sees Chrome's error page and can try again.

## Age check

Before `LauncherActivity` opens the site, `AgeCheck` asks Google Play's [Play Age Signals API](https://developer.android.com/google/play/age-signals/overview) whether sharing an age range is mandatory for the player. That happens on every launch and for every link the app opens. [This decision](../../docs/decisions/2027-01-01-android-age-check.md) explains why.

| Google Play's answer                                              | What the app does                                                       |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Sharing isn't mandatory, or Play can't say within 8 seconds       | Opens the site                                                          |
| The range starts at 13 or later, or nothing is shared             | Opens the site                                                          |
| The range starts under 13                                         | Says Zolvery is for ages 13 and up                                      |
| Verification is required                                          | Sends the player to the Play Store                                      |
| A parent's approval of a significant change is pending or refused | Waits for approval                                                      |
| A required check fails after brief retries                        | Offers **Try again**, and the Play Store when something needs an update |
| Play didn't install the app, or doesn't support the device        | Opens the site                                                          |

Coming back to one of these screens checks again, except after a range under 13. The range stays in memory while the check runs. The app doesn't store, log, or send it, and never reads the install id.

Enter a significant change on the **Age signals** page in Play Console before it takes effect. Google asks parents for approval, and this check holds back players who don't have it yet. Leave custom age ranges unset there, or include 13: a custom range such as 0 to 14 would block 13 and 14 year olds.

Play answers only for apps it installed, so a test APK opens as usual. A license tester's account gets real answers even in a test APK. A debug build takes a fixed answer instead:

```sh
adb shell am start -n app.aprovan.zolvery/.LauncherActivity -e age 10   # or 15, verify, pending, declined, unshared, fail
```

`./gradlew testDebugUnitTest` runs the tests, and `ci-build.sh` runs them before every build. Set `ANDROID_SHOTS` to a folder to have them draw each screen there.

The manifest removes the library's shortcut activities, which would open the site without the check. Any new way into the site has to go through `LauncherActivity`.

## Home screen widget

**Zolvery game** in the widget picker puts a game on the home screen. It starts with the first game the server offers. The bar under the board shows each side's piece and lights the one whose turn it is. The button at its left end chooses another game, the one at its right end starts over, and the rest of the bar opens the full game through `LauncherActivity`.

`GameWidget` shows the picture the server draws and sends back the cell tapped, as [widgets](../../docs/widgets.md) describes. `WidgetBar` works out what the bar shows, also for answers and kept games from before servers sent `pieces`. The widget needs a connection. A game against the computer doesn't refresh on its own, except to recover as described below. Each widget's game stays in a file on the device.

Before its first request the widget asks Google Play whether the age check applies. Where it does, the widget says **Tap to play** and `WidgetSetupActivity` runs the full check. A pass lasts 30 minutes in memory.

The same screen chooses a game by showing the site's `/widget/pick` page in a WebView (`WidgetPicker`). Each choice there is a link to `/widget/pick/<id>`, which the app catches. The page can't navigate anywhere else, and Back leaves the game as it was. When the page can't load, the app says so and offers another try. The WebView has no session. [Widgets](../../docs/widgets.md#choosing-a-game) describes the page.

Battery Saver cuts off the network of an app that only a broadcast woke. So on Android 12 and later the widget asks for an expedited job (`WidgetJob`) alongside its work. The work doesn't wait for the job unless a request fails, and then waits up to three seconds for it before trying again. `WidgetApi` tries once more after a network failure or a 5xx other than 503. [This decision](../../docs/decisions/2027-01-01-widget-expedited-job.md) has the reasons.

When the phone is online but Android still keeps the network from the app, the widget names the cause when it can: Data Saver, restricted battery use, or Battery Saver. Whenever that happens, and when offline, an ordinary job waits for the network and then loads the board or clears the message under it. A tap that failed isn't repeated. `adb logcat -s ZolveryWidget ZolveryAge` shows failures and what the app knew of the network.

### Matches in the widget

The widget follows [level 2 of the widget contract](../../docs/widget-contract.md), so players the `zolvery-widget-matches` flag includes can play their turn-based matches in it. [This decision](../../docs/decisions/2027-01-01-android-widget-pairing.md) explains the choices.

The app can't read the session in Chrome. Choosing **Latest game** in the picker, tapping a card that asks to sign in, or **Connect your widget** on the account page opens `/widget/connect` through `LauncherActivity`. The player approves there, and the page returns through `app.aprovan.zolvery://widget`. `LauncherActivity` reads only that address and hands it to `WidgetSetupActivity`, which runs the age check and collects the key. `WidgetKey` keeps the key in a file excluded from backups. Signing out in the app ends the key.

`WidgetPicker` answers the page's one request for the list natively, at the widget's level and with the key when there is one. The player's matches appear there and the key never enters the WebView.

A widget showing a match refreshes when a notification arrives, when the server wakes it through FCM, when the player leaves the site, when they tap an idle cell, and on a timer that `WidgetJob` keeps at the server's interval, at least 15 minutes apart. Where the age check applies, these refreshes run only within 30 minutes of a pass in the app or the widget. Otherwise the board stays as it was until the next tap.

### Mini mode in the widget

The widget also follows [level 3](../../docs/widget-contract.md#level-3-stages), so once the `zolvery-mini-mode` flag is on for everyone it offers every game with a [mini view](../../docs/mini-mode.md#in-widgets). Accounts the flag includes one by one see those games only in their matches. While the flag is off the widget behaves as before, and a kept mini game gives way to the first game offered. [This decision](../../docs/decisions/2027-01-01-android-mini-widget.md) explains the choices.

`WidgetStage` reads a stage and lays its spots over the picture. Each length is set by the shape of a clear picture, so spots stay on their targets at any size on every Android version. The widget asks for a layout shaped like its upright size, at least as large as, and in shape at least as tall as, the 320 by 340 every mini view is tried in, and asks again after a resize.

To try it against a local server from an emulator, build with `ANDROID_WIDGET_ORIGIN=http://10.0.2.2:3700`. `ANDROID_WIDGET_SERVER=http://127.0.0.1:3700 ANDROID_SHOTS=/tmp/shots ./gradlew testDebugUnitTest` plays a real game in the tests and draws each step. Start that server with `ZOLVERY_FLAGS=zolvery-mini-mode` to check mini games too.

## Install a test build

Every push to `main` builds a signed APK. Open the newest run of the [Android workflow](https://github.com/AprovanLabs/zolvery/actions/workflows/android.yml?query=branch%3Amain+event%3Apush) on an Android phone, signed in to GitHub, and tap **Download** at the top of its summary. Open the file and allow installs from that browser when Android asks. Builds are kept for 30 days.

Each build is signed with the same key and has a higher version code, so a newer one installs over the one you have. The app shows the live site, so a new APK is needed only when this folder changes.

Google Play signs its installs with a key of its own. Uninstall a test APK before installing from Play, and the other way round.

## Build

The **Android** workflow builds the signed APK and a signed release bundle (`.aab`) on pushes to `main`, and a debug APK for pull requests that touch this folder. Run it by hand for either signed build or a debug APK. It only uploads workflow artifacts and never publishes to a store. Each run's summary shows the certificate fingerprint. `ci-build.sh` holds the steps.

Locally, with JDK 21 and `ANDROID_HOME` set:

```sh
./gradlew assembleDebug                          # app/build/outputs/apk/debug/app-debug.apk
KEYSTORE_FILE=/path/release.jks KEYSTORE_PASSWORD=... KEY_ALIAS=... KEY_PASSWORD=... \
  ./gradlew assembleRelease bundleRelease        # app/build/outputs/apk/release/app-release.apk
                                                 # app/build/outputs/bundle/release/app-release.aab
```

`twa-manifest.json` holds the application id, host (`zolvery.com`), version, and whether notifications are delegated. A debug build can open another host for testing when `ANDROID_HOST` is set. Don't run `bubblewrap update` here: it would overwrite the signing and version settings in `app/build.gradle` and the age check in `LauncherActivity`. `pnpm icons` redraws the launcher, splash, and notification icons from the site's logo. The launcher icon's vector also serves as its themed icon.

Signed builds add the workflow's run number to `appVersionCode`, so every run can be uploaded to Play. Raise `appVersionName` when players should see a new version, or pass a version to the workflow. Lowering `appVersionCode` or renaming the workflow file, which restarts that number, can stop updates from installing.

To change the application id, edit `packageId` in `twa-manifest.json`, `namespace` in `app/build.gradle`, `package` in `AndroidManifest.xml`, the Java package and its folder, and `ANDROID_PACKAGE` in `packages/kit/src/platform/billing.ts`. A unit test checks that they agree. Android treats the result as a separate app.

### Internal test builds

Run the workflow by hand with `build_type` set to `internal`, or `ci-build.sh internal`, for a signed bundle that gets [release flags limited to internal builds](../server/src/flags/README.md#internal-builds). Only the `internal` build type in `app/build.gradle` sets `internalChannel`, so pushes to `main` and every other build type leave it off. Those builds also drop a `channel` parameter from links they open. The version name and file name end in `-internal`, which Play Console shows.

Upload that bundle to the internal testing track alone. Google Play has no way to lock a bundle to that track, so **never promote it** and never reuse it from the library for another track. Cut a `release` bundle for the store. Should an internal bundle get out, remove `android-internal` from the flags' `flag_platform` conditions.

## Signing

Signed builds read these repository secrets, the same names the Capacitor workflow used:

| Secret                            | Value                         |
| --------------------------------- | ----------------------------- |
| `RELEASE_KEYSTORE`                | Base64 of the upload keystore |
| `RELEASE_KEYSTORE_PASSWORD`       | Keystore password             |
| `RELEASE_KEYSTORE_ALIAS`          | Key alias                     |
| `RELEASE_KEYSTORE_ALIAS_PASSWORD` | Key password                  |

The older names `RELEASE_KEYSTORE_BASE64`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` also work. A signed build fails when one is missing. The workflow doesn't pass them to pull requests or debug builds.

Keep this key. Replacing it means everyone with a test APK has to uninstall it first, `ANDROID_CERT_SHA256` has to change, and Google has to reset the upload key. To create one:

```sh
keytool -genkeypair -keystore release.jks -alias aprovan -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks | gh secret set RELEASE_KEYSTORE
```

## Asset links

Chrome hides its address bar only when `https://zolvery.com/.well-known/assetlinks.json` lists the app's id and the certificate that signed the installed app. Set `ANDROID_CERT_SHA256` on the server to a comma-separated list of SHA-256 fingerprints, with or without colons:

- the **signing key** shown in the summary of each signed build, for test APKs and builds signed locally;
- the **app signing key** from Play Console, under Protected with Play, Play Store protection, Manage Play app signing (App integrity in older consoles), for installs from Play.

The server lists them for `app.aprovan.zolvery`. `ANDROID_PACKAGE` replaces that with one or more comma-separated ids, each trusted with every fingerprint.

Keep debug keys off `zolvery.com`. A debug build there opens with a browser bar.

The file must be served over HTTPS without redirects or sign-in. Without it the app still works, with a browser bar.

### Links that open the app

With asset links in place, the app opens the links every phone app claims: `APP_LINKS` in `zolvery/platform`, which covers tables, short table links, and games. `AppLinks` repeats them, and `scripts/app-links.test.ts` checks that both agree.

The manifest claims every page on the host, because Chrome hands notifications to the app only for addresses claimed there. `LauncherActivity` sends links to other pages, such as the home page, embeds, and the editor, on to the browser before the age check. The manifest leaves out `/api/`, so sign-in callbacks go straight to the browser. The app keeps the page of a widget pairing under way and any page a notification opens. See [this decision](../../docs/decisions/2027-01-01-android-whole-host-links.md).

## Notifications

When the server offers [FCM](../server/src/notifications/README.md#fcm), the app receives and shows [notifications](../server/src/notifications/README.md) itself. The build holds no Firebase configuration. The server supplies it, so nothing here changes to turn FCM on or off.

- `Push` keeps a random secret in storage left out of backups and adds its digest to each page as `push`. The site's switch approves that digest and hands the approval to `PushActivity`, which runs the age check, asks Android for permission, and links the device. [The app contract](../../docs/app-contract.md#linking-the-android-app) has the steps.
- `Courier` starts Firebase only after the player opts in. `FirebaseInitProvider` is removed and automatic registration is off. The app registers by Firebase installation ID.
- On launch and when the player leaves the site, `Push` checks with the server. A device that already may show notifications moves over from web push without asking. Turning notifications off unregisters the device and deletes the installation. After sign-out the registration waits up to 30 days, so signing in again needs no tap.
- `PushService` decrypts each alert with `Seal` and `Alerts` shows it on the app's own channel. A tap opens `LauncherActivity`, through the age check.
- While notifications are on, widget requests carry the installation ID so the server can wake widgets.

Devices without Google Play services, servers without FCM, and a device where linking failed in the last day use web push through Chrome. `enableNotifications` in `twa-manifest.json` has the app show the site's [notifications](../server/src/notifications/README.md) under Zolvery's name and icon. Android asks for permission only when a player turns them on. This needs the asset links above, and a new build of the app for players who installed an earlier one.

## Before a store listing

Upload the bundle by hand in Play Console. A public listing also needs these:

- **Privacy policy:** `/privacy` on the site. Set `PRIVACY_CONTACT` on the server to give it a private contact.
- **Account deletion URL:** `/account`, where players delete their account. The page explains the steps before sign-in, and the privacy page describes what remains.
- **Terms of use:** `/terms`. Players accept them before sharing anything.
- **Data safety:** the privacy page lists what the server keeps. Backups hold the same data. Firebase Cloud Messaging collects an installation ID, the app's version, and basic device details only for players who turn notifications on.
- **User content:** players share display names, profile pictures, scores, and things they build from fixed pieces. Signed-in players can report and block other players. Moderators review reports at `/moderation`, on the web or in the app. Players never see those pages in the app.
- **Age assurance:** the [age check](#age-check) runs on the device and adds nothing to Data safety.
- **Content rating:** it covers the games admitted to the phone apps. Check it before admitting a game with gambling, violence, or content players write or draw.

## Paid plans

The app sells nothing. `LauncherActivity` adds `shell=android` to every address it opens, and the site then hides prices, purchase buttons, and upgrade links for that visit and for later windows the app opens from a notification. Subscribers who paid on the web keep their plan and can cancel it. Before turning on the `zolvery-billing` flag, release a build with this change and update the Play Console answers about purchases and data safety.

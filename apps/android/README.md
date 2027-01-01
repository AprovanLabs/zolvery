# Android app

A Trusted Web Activity generated with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) 1.28. It opens https://zolvery.com in Chrome, so sign-in, game frames, and offline play behave as on the web, and site updates need no store release.

Its application id is `app.aprovan.zolvery` while there is no Google Play account. The Capacitor app at the `legacy-final` tag used `com.aprovan.zolvery`.

## Install a test build

Every push to `main` builds a signed APK. Open the newest run of the [Android workflow](https://github.com/AprovanLabs/zolvery/actions/workflows/android.yml?query=branch%3Amain+event%3Apush) on an Android phone, signed in to GitHub, and tap **Download** at the top of its summary. Open the file and allow installs from that browser when Android asks. Builds are kept for 30 days.

Each build is signed with the same key and has a higher version code, so a newer one installs over the one you have. The app shows the live site, so a new APK is needed only when this folder changes.

## Build

The **Android** workflow builds the signed APK on pushes to `main` and a debug APK for pull requests that touch this folder. Run it by hand for another signed APK, a signed release bundle (`.aab`), or a debug APK. It only uploads a workflow artifact and never publishes to a store. Each run's summary shows the certificate fingerprint. `ci-build.sh` holds the steps.

Locally, with JDK 17 or 21 and `ANDROID_HOME` set:

```sh
./gradlew assembleDebug                          # app/build/outputs/apk/debug/app-debug.apk
KEYSTORE_FILE=/path/release.jks KEYSTORE_PASSWORD=... KEY_ALIAS=... KEY_PASSWORD=... \
  ./gradlew assembleRelease bundleRelease        # app/build/outputs/apk/release/app-release.apk
                                                 # app/build/outputs/bundle/release/app-release.aab
```

`twa-manifest.json` holds the application id, host (`zolvery.com`), version, and whether notifications are delegated. A debug build can open another host for testing when `ANDROID_HOST` is set. Don't run `bubblewrap update` here: it would overwrite the signing and version settings in `app/build.gradle`. `pnpm icons` redraws the launcher, splash, and notification icons from the site's logo.

Test APKs add the workflow's run number to `appVersionCode` and are named like `1.1.1-test.40`. Lowering `appVersionCode` or renaming the workflow file, which restarts that number, can stop updates from installing. Release bundles use `appVersionCode` and `appVersionName` as they are. Raise both for each store upload, or pass them to the workflow.

To change the application id, edit `packageId` in `twa-manifest.json`, `namespace` in `app/build.gradle`, `package` in `AndroidManifest.xml`, the Java package and its folder, and `ANDROID_PACKAGE` in `packages/kit/src/platform/billing.ts`. A unit test checks that they agree. Android treats the result as a separate app.

## Signing

Signed builds read these repository secrets, the same names the Capacitor workflow used:

| Secret                            | Value                         |
| --------------------------------- | ----------------------------- |
| `RELEASE_KEYSTORE`                | Base64 of the upload keystore |
| `RELEASE_KEYSTORE_PASSWORD`       | Keystore password             |
| `RELEASE_KEYSTORE_ALIAS`          | Key alias                     |
| `RELEASE_KEYSTORE_ALIAS_PASSWORD` | Key password                  |

The older names `RELEASE_KEYSTORE_BASE64`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` also work. A signed build fails when one is missing. The workflow doesn't pass them to pull requests or debug builds.

Keep this key. Replacing it means everyone with a test APK has to uninstall it first, and `ANDROID_CERT_SHA256` has to change. To create one:

```sh
keytool -genkeypair -keystore release.jks -alias aprovan -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks | gh secret set RELEASE_KEYSTORE
```

## Asset links

Chrome hides its address bar only when `https://zolvery.com/.well-known/assetlinks.json` lists the app's id and the certificate that signed the installed app. Set `ANDROID_CERT_SHA256` on the server to a comma-separated list of SHA-256 fingerprints, with or without colons:

- the **signing key** shown in the summary of each signed build, for test APKs and builds signed locally;
- the **app signing key** from Play Console, under Test and release, App integrity, for installs from Play.

The server lists them for `app.aprovan.zolvery`. `ANDROID_PACKAGE` replaces that with one or more comma-separated ids, each trusted with every fingerprint.

Keep debug keys off `zolvery.com`. A debug build there opens with a browser bar.

The file must be served over HTTPS without redirects or sign-in. Without it the app still works, with a browser bar.

## Notifications

`enableNotifications` in `twa-manifest.json` has the app show the site's [turn notifications](../server/src/notifications/README.md) under Zolvery's name and icon. Android asks for permission only when a player turns them on. This needs the asset links above, and a new build of the app for players who installed an earlier one.

## Before a store listing

The first bundle is uploaded by hand in Play Console. A public listing also needs these:

- **Privacy policy:** `/privacy` on the site. Set `PRIVACY_CONTACT` on the server to give it a private contact.
- **Account deletion URL:** `/account`, where players delete their account. The page explains the steps before sign-in, and the privacy page describes what remains.
- **Terms of use:** `/terms`. Players accept them before sharing anything.
- **Data safety:** the privacy page lists what the server keeps. Backups hold the same data.
- **User content:** players share text and drawings in voting games, and each entry can have a public link. Signed-in players can report games, entries, and players and block players. Makers can report offensive AI suggestions. Entry text is screened before anyone sees it. A reported entry disappears for the reporter, and enough reports hide it from everyone until a moderator decides. Players can block an anonymous author and withdraw their own entries. Moderators review reports at `/moderation` and approve entries before a game shows them off at `/moderation/entries`.

## Paid plans

The app sells nothing. `LauncherActivity` adds `shell=android` to every address it opens, and the site then hides prices, purchase buttons, and upgrade links for that visit and for later windows the app opens from a notification. Subscribers who paid on the web keep their plan and can cancel it. Before turning on the `zolvery-billing` flag, release a build with this change and update the Play Console answers about purchases and data safety.

# Android app

A Trusted Web Activity generated with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) 1.28. It opens https://zolvery.com in Chrome, so sign-in, game frames, and offline play behave as on the web, and site updates need no store release.

It keeps the package `com.aprovan.zolvery` of the Capacitor app at the `legacy-final` tag, which ended at version code 8 (0.0.8).

## Build

The **Android** workflow builds a debug APK for pull requests that touch this folder. Run it by hand for a debug APK or a signed release bundle (`.aab`). It only uploads a workflow artifact and never publishes to a store. Each run's summary shows the certificate fingerprint.

Locally, with JDK 17 or 21 and `ANDROID_HOME` set:

```sh
./gradlew assembleDebug                          # app/build/outputs/apk/debug/app-debug.apk
KEYSTORE_FILE=/path/release.jks KEYSTORE_PASSWORD=... KEY_ALIAS=... KEY_PASSWORD=... \
  ./gradlew bundleRelease                        # app/build/outputs/bundle/release/app-release.aab
```

`twa-manifest.json` holds the package, host (`zolvery.com`), version, and whether notifications are delegated. A debug build can open another host for testing when `ANDROID_HOST` is set. Raise `appVersionCode` and `appVersionName` there for each store upload, or pass them to the workflow. Don't run `bubblewrap update` here: it would overwrite the signing and version settings in `app/build.gradle`.

## Signing

Release builds read these repository secrets, the same names the Capacitor workflow used:

| Secret                            | Value                         |
| --------------------------------- | ----------------------------- |
| `RELEASE_KEYSTORE`                | Base64 of the upload keystore |
| `RELEASE_KEYSTORE_PASSWORD`       | Keystore password             |
| `RELEASE_KEYSTORE_ALIAS`          | Key alias                     |
| `RELEASE_KEYSTORE_ALIAS_PASSWORD` | Key password                  |

The older names `RELEASE_KEYSTORE_BASE64`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` also work.

If `com.aprovan.zolvery` was ever uploaded to Google Play, reuse that upload key, or ask Play to reset it. Otherwise create one:

```sh
keytool -genkeypair -keystore release.jks -alias aprovan -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks | gh secret set RELEASE_KEYSTORE
```

## Asset links

Chrome hides its address bar only when `https://zolvery.com/.well-known/assetlinks.json` lists the certificate that signed the installed app. Set `ANDROID_CERT_SHA256` on the server to a comma-separated list of SHA-256 fingerprints:

- the **app signing key** from Play Console, under Test and release, App integrity, for installs from Play;
- the **upload key**, printed by the release workflow, for builds signed locally.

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
- **User content:** signed-in players can report games, entries, and players and block players. Makers can report offensive AI suggestions. Moderators review reports at `/moderation`.

## Paid plans

The app sells nothing. `LauncherActivity` adds `shell=android` to every address it opens, and the site then hides prices, purchase buttons, and upgrade links for that visit and for later windows the app opens from a notification. Subscribers who paid on the web keep their plan and can cancel it. Before turning on `ZOLVERY_BILLING`, release a build with this change and update the Play Console answers about purchases and data safety.

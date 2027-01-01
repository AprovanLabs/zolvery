# The Android app goes to Google Play as a Trusted Web Activity

- **Status**: accepted. Amends [0067](0067-android-test-builds.md).
- **Date**: 2026-12-31

## Context

Zolvery is going to Google Play alongside an iPhone app. Both apps should offer the same games and open the same links. The iPhone app hosts the site in its own web view and talks to it through a native bridge. The Android app is a [Trusted Web Activity](0011-offline-app-and-android.md), which can't host that bridge. [0067](0067-android-test-builds.md) left its application id open and built store bundles only by hand.

## Decision

The Android app stays a Trusted Web Activity and ships as `app.aprovan.zolvery`. It uses the [phone apps' contract](../app-contract.md) without the bridge. The site recognizes the app by the `shell=android` mark it already adds and applies the same catalog and limits, in the site's own layout.

The manifest claims exactly the paths in `APP_LINKS`, and a unit test keeps the two equal. Before, it claimed every path on the site.

Every push to `main` builds a signed bundle for Play beside the test APK. Both take their version code from the workflow's run number.

A page that fails to load shows the browser's error page. The library's default was to crash the app.

## Alternatives

- A WebView with the bridge: turn notifications would need Firebase and another server transport, and sharing, haptics, and direct play between devices would need native work. Google Play accepts Trusted Web Activities.
- The Capacitor app's id, `com.aprovan.zolvery`: Google Play never gives an id to a second developer account.
- Building bundles only by hand: agents can't start a workflow, and the extra bundle costs seconds.

## Consequences

- Installed test builds get the filtered catalog without an update.
- Changing `APP_LINKS` needs a new Android build to take effect there.
- Other links to the site, such as the home page and leaderboards, open in the browser.
- A test APK and a Play install can't update each other, because Play signs with its own key.

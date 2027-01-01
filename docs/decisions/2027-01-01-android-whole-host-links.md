# The Android manifest claims every page on the host

- **Status**: accepted. Amends [The Android app goes to Google Play as a Trusted Web Activity](2026-12-31-android-store-release.md).
- **Date**: 2027-01-01

## Context

Chrome hands a site's notifications to its Trusted Web Activity only for addresses the app's manifest claims. It looks up the first page loaded, the page asking for permission, and the service worker's scope. The manifest claimed only `APP_LINKS`, while the app starts at `/`, the scope is `/`, and the notification switch is on `/account`.

On emulators with Android 14, 16, and 17, notifications showed under Chrome and never reached `DelegationService`. Once the app had been opened from a link, the switch on `/account` was refused without a dialog, on every try and after Chrome restarted.

## Decision

The manifest claims every page on the host and leaves out `/api/`. `AppLinks` holds `APP_LINKS`, and `LauncherActivity` sends links to any other page on to the browser before the age check. It keeps the page of a widget pairing under way and pages a notification opens.

When the browser itself hands over a link, as when a shortened link opened in another app redirects to the site, `LauncherActivity` waits for its opening animation before returning it. Chrome steps back after such a handoff, and Android 14 applied that step late enough to hide a link returned at once.

Android before 15 can't exclude a path from a filter, so the manifest lists `/` and the prefixes pages start with.

## Alternatives

- Claiming the whole host, `/api/` included: Chrome sends the request while it decides whether to hand a link to an app. A sign-in started in the browser then reached `/api/auth/callback` twice and ended on an expired-link error.
- Claiming only the pages the app starts on, with a second whole-host filter that isn't browsable: this worked on Android 16 with Chrome 133 and failed on Android 14 with Chrome 113.
- Native push through Firebase: another transport and credential, and no way for native code to read the session.

## Consequences

- Players see the same links open in the app as before.
- Android passes links to other pages through the app for a moment. Without a browser, the app opens them.
- After a sign-in in the browser, Chrome may hand the page it returns to through the app and open it in a new tab.
- Pages whose path starts with `/ap`, a capital letter, or a digit aren't claimed. A unit test checks the site's routes.

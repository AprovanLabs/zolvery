# The Android app checks age on the device

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

The state app store laws behind the iPhone app's age check also cover Google Play. Google's [Play Age Signals API](https://developer.android.com/google/play/age-signals/overview) says whether sharing an age range is mandatory for a player, gives that range, and reports whether a parent approved a significant change. Google doesn't require the API. The [iPhone app's answer](2027-01-01-consent-revocation.md) to withdrawn consent relies on an id every install has and on a server notification. Google gives an install id only to supervised minors and reports withdrawals in a CSV in Play Console.

## Decision

`LauncherActivity` runs `AgeCheck` before it opens the site, on every launch and for every link. The check asks Google Play whether mandatory sharing applies and goes further only when it does.

- A range that starts under 13 gets a screen saying Zolvery is for ages 13 and up.
- A player Google asks to verify their age is sent to the Play Store.
- A supervised player waits while a parent hasn't approved a significant change, or has refused it.
- The range stays in memory for the length of the check. Nothing stores, logs, or sends it.
- The app never reads the install id, and withdrawn consent suspends no account. Google itself stops the player from using the app.

Where Google's API allows, the check behaves as the iPhone app's does. It compares lower bounds, lets through a player who shares nothing, and offers another try when a required check fails. [The app's README](../../apps/android/README.md#age-check) has the details.

## Alternatives

- Keeping install ids and suspending accounts from Google's CSV: the stored id would reveal that a player is a minor, and the app has no bridge to carry it.
- Asking every player for an age range: outside regulated states Google would show its sharing prompt, and the iPhone app doesn't ask there either.
- Targeting only adults: that shuts out teenagers.
- Holding everyone back when Play can't say whether the check applies: an outage or a missing connection would then stop players the check was never meant for.

## Consequences

- When Play fails to say whether the check applies, or takes more than 8 seconds, the app opens. The iPhone app does the same.
- A test APK installed outside Play opens when Play refuses to answer. License testers still get real answers.
- Significant changes have to be entered in Play Console before they take effect. The app holds back the whole site while approval is missing.
- The app's Data safety answers stay as they are. The library collects no data, and the range never leaves the device.
- Google calls the API a beta. If it retires this library version where the check applies, players are asked to update the app.

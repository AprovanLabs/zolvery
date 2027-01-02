# Release flags can reach internal test builds of the apps

- **Status**: accepted. Extends [Release flags can reach the website alone](2027-01-01-web-only-flags.md).
- **Date**: 2027-01-01

## Context

Friends lists and finding players needed trying inside the iOS and Android apps before the app stores reviewed them. The test builds and the store builds share a release number, so a condition such as `ios@1.1` would have reached both.

## Decision

An app build can carry one build channel, `internal`, and a flag can reach that channel alone with `ios-internal` or `android-internal` in `flag_platform`. [Flags](../../apps/server/src/flags/README.md#internal-builds) describes it.

- The channel is absent unless a build is cut for internal testing. No checked-in setting or environment variable turns it on.
- On iOS the one option that sets it, `release.sh --internal`, also locks the upload to internal TestFlight testing. The server reads the channel from the app's user agent.
- On Android a separate build type sets it, run only by hand. Its version and file are named `-internal`, and other builds drop the mark from links.
- `ios` and `android` still cover every build.
- Adding internal builds leaves the privacy policy's public wording as it is. Readers inside those builds don't see the lines saying the features are on the website alone.

## Alternatives

- A release number of its own for test builds: the next store release would inherit the features.
- Recognizing every TestFlight install: builds on their way to App Review run there too.
- A separate Android application id: it needs another Play listing, asset links, and Firebase setup.
- Reserved high version codes on Android: testers could never move back to a store build without reinstalling.
- Offering the features in the apps to moderators alone: it ties a release step to an account's role and shuts out other testers.

## Consequences

- Google Play can't lock a bundle to internal testing. Promoting an internal bundle would release the features, and removing `android-internal` from the flags takes them back within about a minute.
- Anyone can claim the channel, as with any client. It protects nothing secret.
- A server from before this change refuses the new values and keeps the rule it had.

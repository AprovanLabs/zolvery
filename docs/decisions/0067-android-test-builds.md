# 0067. Signed Android test builds from CI

- **Status**: accepted. Amends [0011](0011-offline-app-and-android.md).
- **Date**: 2026-12-30

## Context

[Decision 0011](0011-offline-app-and-android.md) kept the Capacitor app's package, `com.aprovan.zolvery`, for a Google Play listing. The developer account behind it is closed, and people still want to try the app on a phone. CI built only debug APKs, each signed with a new key, so none could update another. Only people can start a workflow by hand.

## Decision

The app's id is `app.aprovan.zolvery` for now. Every push to `main` builds a signed APK with the existing release key and uploads it unarchived as a workflow artifact. Its version code is the one in `twa-manifest.json` plus the workflow's run number. The same build and the Play bundle remain available by hand. Pull requests still get a debug APK.

The server publishes asset links for the same id. `ANDROID_PACKAGE` can name others, so a later id can be trusted beside this one without a new server build.

## Alternatives

- Building only when `apps/android` changes: fewer runs, but the newest artifact expires after 30 quiet days and agents can't ask for another.
- A GitHub release with a fixed address: anyone could download it without signing in, but it publishes a test build and needs write access in the workflow.
- A separate test key: it would spare the upload key, but someone would have to create and store it.
- Falling back to a debug key without secrets: the build would pass and its APK couldn't update installed ones.

## Consequences

- Each push to `main` costs about a minute of a runner. Runs that pile up collapse into the newest.
- Downloading needs a GitHub sign-in.
- Installed test builds depend on the key staying the same.
- Moving to another id for a store listing leaves test builds installed as a separate app.

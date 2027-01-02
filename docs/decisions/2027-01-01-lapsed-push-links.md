# The server remembers lapsed notification links

- **Status**: accepted. Extends [native Android notifications](2027-01-01-native-android-notifications.md).
- **Date**: 2027-01-01

## Context

The Android app learns that its notifications were turned off the next time the player opens or leaves it, and then deletes its keys and Firebase installation. After signing out it keeps them for up to 30 days. The server told the two apart by remembering an opt-out in memory for a day. After a restart, or once that day had passed, the app treated an opt-out as a sign-out.

## Decision

- Turning notifications off stores nothing. When a linked device goes away for another reason, such as signing out or an expired session, the server stores its challenge and player for 30 days in the same transaction.
- An app that has neither a device nor such a record hears `ended`, unless web push is waiting to move over to it.
- The 30 days count from when the link lapsed. Deleting the account removes the records, so the app cleans up then too.

## Alternatives

- Storing opt-outs: any time limit brings the gap back for a player who returns later, and keeping them without one holds a device's identifier indefinitely.
- Having the page tell the app directly: it needs a new app build and another handoff from the browser.

## Consequences

A lost or evicted record costs the player one tap to turn notifications on again. The app build already released needs no change. `/privacy` says what is kept.

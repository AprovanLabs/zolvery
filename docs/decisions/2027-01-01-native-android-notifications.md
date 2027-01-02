# The Android app gets notifications through FCM

- **Status**: accepted. Extends [0054](0054-turn-notifications.md).
- **Date**: 2027-01-01

## Context

The Android app shows the site in a Trusted Web Activity and received notifications through the browser. Tapping one could open the browser in place of the app, and delivery depended on the browser handing notifications over. Native code can't read the session cookie, and each device registration belongs to a session.

## Decision

- A third transport, `fcm`, sends through Firebase Cloud Messaging's HTTP v1 API to a Firebase installation ID. It uses `node:crypto` and `fetch`.
- Alerts are data messages encrypted with the RFC 8291 code web push already uses, for keys the app makes. Google sees that a message was sent and when, and can't read it. The app shows the notification itself, so a tap always opens the app through its age check.
- The app is linked to a session with the PKCE exchange widget pairing uses, started from the ordinary switch. The app puts the challenge in each address it opens, so one tap is enough. The verifier manages that device's notifications and nothing more.
- Players who already chose notifications move over, and come back after signing in, without a tap. Such an approval needs no code, so it holds only for a session with web push or for the player the device served last.
- A session still has one device. Linking replaces web push in the same transaction, so nobody gets an alert twice and web push lasts until the switch succeeds.
- All configuration is on the server, which gives the app Firebase's public client values. Without it the transport and its routes don't exist. Browsers, older builds, and phones without Google Play services keep web push.
- The same transport wakes widgets with an empty message at normal priority.

## Alternatives

- TWA postMessage: it needs another asset links relation and access to a browser session the library keeps private.
- Plain FCM notifications: Google could read them, and the system would show them outside the app's control.
- A `google-services.json` in the build: every change would need a release, and Firebase would be set up in the app before the server offered it.
- Keeping web push: taps and delivery stay in the browser's hands.

## Consequences

Approvals live in memory, so a restart drops those under way and the player or the page tries again. Someone who learned a device's challenge and has web push on in a session of their own could have that device show their alerts. The challenge appears only in addresses the app opens.

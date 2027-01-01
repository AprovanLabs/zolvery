# Android widgets get their key through the browser

- **Status**: accepted. Extends [Widgets will play a person's turn-based matches with a key of their own](2027-01-01-matches-in-widgets.md).
- **Date**: 2027-01-01

## Context

The Android app shows the site in Chrome, so its native code can't read the session to ask for a widget key.

## Decision

- The app keeps a random verifier and opens an approval page with its hash. The player approves with a tap, the page returns a one-time code, and the app exchanges the code and verifier for a key. See [pairing](../widget-contract.md#pairing-through-the-browser).
- The code returns on a custom scheme, addressed to this app's package. Another app that caught it couldn't use it without the verifier. `LauncherActivity` stays the only exported activity and forwards the address to `WidgetSetupActivity`, which runs the age check.
- The app marks the addresses it opens with `pair=1`, so the site offers pairing only to builds that can do it. While the flag is on for only some accounts, the signed-out picker can't tell who they are, so the account page offers pairing too.
- The picker gets the player's matches because the app answers its `GET /api/widgets` natively. The key never enters the WebView.
- Refreshes follow turn notifications, leaving the site, and a one-shot `JobScheduler` job. Android has no widget push of its own here.
- A refresh nobody asked for never hides a board. Where the age check applies, it runs only while a pass lasts, and a pass in `LauncherActivity` counts. The pass still lives only in memory.

## Alternatives

- A verified `https` callback: Chrome may keep a navigation on the same site inside the tab.
- Polling the server until the player approves: anyone could start a pairing and send its approval link to someone else.
- Giving the picker the key or a ticket, or adding a JavaScript bridge: more exposure than answering one request.
- WorkManager: [the existing jobs](2027-01-01-widget-expedited-job.md) already cover this.
- Storing the age check's pass: the [age check](2027-01-01-android-age-check.md) keeps nothing.

## Consequences

- Players connect once per sign-in, and again after a key expires.
- Without turn notifications, a new turn can take 15 minutes or more to appear.
- Where the age check applies, the board can be out of date after 30 minutes. A tap brings it up to date.

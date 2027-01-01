# Android widgets fetch their boards alongside an expedited job

- **Status**: accepted. Extends [Home screen widgets play games the server runs and draws](2027-01-01-game-widgets.md).
- **Date**: 2027-01-01

## Context

`GameWidget` made its requests while holding open the broadcast that woke it. That works in ordinary use. With Battery Saver on, Android denies the network to an app in that state, so every request failed at once and the widget said it couldn't reach Zolvery. The age check could also use up the eight seconds the broadcast was held. Nothing was logged, so a report gave no clue to the cause.

## Decision

- On Android 12 and later, one expedited `JobService` with a network constraint keeps the app running while widgets work. Android lets such a job through Battery Saver, Doze, and app standby. The constraint is what grants that.
- The work stays in memory. The job only holds the app up, so the checks that drop duplicate and stale taps are unchanged.
- Work starts at once under the broadcast and the job joins it. Only a failed request waits for the job, for up to three seconds, and is then tried again. On emulators a job took from a few milliseconds to over 300 to start, and didn't start at all just after boot or while background use was restricted. After one such miss, requests stop waiting for a minute.
- No job is asked for on older Android, without a validated network, or under Data Saver on a metered network. When the quota for expedited jobs is spent, the work goes on without one.
- If the phone is online and Android still withholds the network, the widget says why when it can: Data Saver, restricted battery use, or Battery Saver. For other causes, such as app standby for an app that hasn't been opened, it keeps the usual wording. `getActiveNetwork()` alone can't tell this from being offline, so the app looks at all of the phone's networks.
- After such a failure, or one while offline, an ordinary job with a network constraint waits until the app may use the network. It then loads the board, or redraws the kept one without the message. It never repeats a tap. Either job can start a moment before the network opens to the app, so a request under a job allows two seconds for that.
- A network failure, or a 5xx other than 503, is tried once more. The server stores nothing about these games, so repeating a request can't play a move twice. 429 and 503 mean the server is busy and wait for the next tap.
- Failures go to the device log with what the app knew of the network. The log leaves out tokens and the outcome of the age check.

## Alternatives

- Only telling the player that Battery Saver is on: the widget can work under it.
- Waiting for the job before every request: it delays every tap, by seconds when Android holds jobs back.
- Asking for a job only when the network looks blocked: `getActiveNetwork()` is sometimes null for a moment as a broadcast arrives, and slow requests would be left outside any hold.
- A user-initiated job or a foreground screen for each tap: either would also pass Data Saver, at the cost of a notification and another permission, or a screen flashing over the home screen.
- WorkManager: a dependency for two jobs, and its in-process scheduling has hit the same restriction.
- Putting each request in a job's extras: taps could run long after the player made them.

## Consequences

- Under Data Saver on a metered network, and under Battery Saver before Android 12, the widget waits until the restriction lifts.
- Android decides when the waiting job runs, so recovery can lag behind the restriction lifting. Tapping still retries at once.
- A request that times out twice can take about eleven seconds to fail.
- A client for [level 2](../widget-contract.md) must not retry reloads at once, and may resend a tap only with the same token.

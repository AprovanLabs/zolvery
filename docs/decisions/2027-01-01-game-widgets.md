# Home screen widgets play games the server runs and draws

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Neither WidgetKit nor Android app widgets can run a web view or live code. Both show a snapshot and wake the app briefly after a tap. Refreshes nobody tapped for are scarce: WidgetKit typically allows 40 to 70 a day, and Android schedules them at most every 30 minutes. Redraws that follow a tap are dependable on both.

## Decision

A widget is one player against the computer. The server runs the game's rules and bot and answers each tap with a picture of the board and a grid of tap targets. See [widgets](../widgets.md).

- A game opts in with `defineWidget` in `summary.ts`, reusing the sketch and renderer of link previews. The shared `pickCell` decides what a tap means in both `Grid` and widgets.
- Native widgets know nothing about any game, so a new game needs no app release.
- The device keeps the match as a token sealed with AES-256-GCM. The server stores nothing and asks for no account. The client can't read the match or its seed.
- The computer's answer comes in the same response, after a picture of the player's own move.
- Only games admitted to the phone apps are offered.
- On Android the widget runs the first step of the [age check](2027-01-01-android-age-check.md) without a screen. Where the check applies, the widget shows **Tap to play**, which opens a screen that finishes the check. A pass lasts 30 minutes in memory and is never stored. The full game still opens through `LauncherActivity`.
- The iOS widget lives in a separate demo project until the iPhone app has shipped.

## Alternatives

- Native games in each app: instant and offline, but each game would be rewritten for every platform.
- Running the rules on the device: offline play, at the cost of a JavaScript engine and a second renderer inside each widget's tight limits.
- Games against friends: they need sign-in inside the widget and timely refreshes the platforms don't promise.
- Storing widget matches on the server: rows and cleanup for games that count for nothing.

## Consequences

- Every tap, including picking up a piece, is a round trip. Widgets don't work offline, and pieces don't animate.
- Only board games played by tapping fit.
- Widget games are separate from matches in the app. A player who resends an old token can take back a move, which affects nobody else.
- Taps use the shared rules worker. `BUDGET.widgets` caps how many run at once and per minute.
- The Android app now asks for the `INTERNET` permission.

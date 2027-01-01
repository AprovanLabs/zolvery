# An Apple Watch app plays widget games

- **Status**: accepted. Extends [The iPhone app ships the game widget](2027-01-01-ios-widget.md), [Widgets will play a person's turn-based matches with a key of their own](2027-01-01-matches-in-widgets.md), and [Mini mode reaches widgets as stages behind a flag](2027-01-01-mini-mode-in-widgets.md).
- **Date**: 2027-01-01

## Context

The owner asked for a watch version of Zolvery for short games and for taking a turn in a match. watchOS has no web view to run games in, and some boards are too dense for a wrist.

## Decision

A companion watch app, `app.aprovan.zolvery.watchkitapp`, is one more client of the [widget contract](../widget-contract.md). See [the app's README](../../apps/ios/README.md#apple-watch).

- It compiles the widget's client from `apps/ios/Board` and holds no game rules. Requests name `surface: "watch"`, so the server can choose games and lay them out for a watch.
- The server chooses the games and draws them for a watch. With an older server that doesn't, the app offers only Four in a Row and Tic Tac Toe. On an 8 by 8 board each square is under 4 mm wide, and in Reversi most legal moves touch another, so it leaves out Chess and Reversi.
- A small watch asks for a layout at least as large as the one the server tries games in and scales it down, so every listed game plays on every watch.
- The Digital Crown moves a highlight through the available moves, and a tap confirms. This works for any board without game-specific code. The highlight is a dark outline with a soft shadow, like the one for voice play, because games use color for their sides. It turns white on dark surroundings.
- The iPhone hands over the widget key it already holds. The watch sends no push address, so the iPhone keeps its own.
- watchOS has no declared age range. The watch shows nothing until the iPhone app says the age check passed or doesn't apply, and remembers that answer.
- Steps that need a larger screen go to the iPhone app.
- Builds leave the watch app out unless `scripts/release.sh --watch` asks for it in a version after 1.0.

## Alternatives

- Running games on the watch: each game would need a native port.
- A separate key for the watch: the server keeps one key per session, and the shared one already ends at sign-out.
- An independent watch app: it would have no way to run the age check or to sign in.

## Consequences

- Every move needs a connection.
- The first launch on a watch needs the paired iPhone nearby.
- Games come and go on the server without a new build. The client reads the optional fields for [watches](../widget-contract.md#watches) and does without each of them.

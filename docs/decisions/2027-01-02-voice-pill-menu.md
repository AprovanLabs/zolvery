# Holding the voice pill offers to turn voice off

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md) and [Voice navigation around the app](2027-01-02-voice-navigation.md).
- **Date**: 2027-01-02

## Context

A tap on the voice pill only pauses listening. Turning voice control off took the top bar or a match's preferences, and turning voice navigation off took the account page.

## Decision

- Holding the pill for half a second opens an option to turn voice off. A right-click and the keyboard's menu key open it too.
- The option appears inside the pill, so it fits the pill's strip under a game and works inside dialogs.
- Listening stops and any waiting move is dropped while the option shows. Closing it carries on listening if the pill was listening before.
- It does what the matching switch does. Where one pill serves both voice control and voice navigation, it offers to turn off either or both.

## Alternatives

- A double tap: every single tap would have to wait to learn whether a second follows, or pause and resume first.
- A button always on the pill: it crowds the pill and invites stray taps.
- The app's floating menu: on phones it opens a sheet, which is a new layer for voice navigation to follow.

## Consequences

- The gesture is hidden. The consent dialogs mention it, and the switches stay where they were.

# Voice navigation around the app

- **Status**: accepted. Extends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-02

## Context

Voice control worked only inside a match. The app's pages already carry the labels that screen readers and system voice tools use, and many players will keep using those tools. Others want one way to get from the home page into a game and out again by speaking.

## Decision

- Voice navigation is an optional switch on the account page, separate from voice control in games. It is off until the player turns it on and agrees on that device. The choice and that consent stay on the device, tied to the account and to the provider that reads commands.
- It reads the controls of the page from their accessible names and presses them as a tap would, so pages need no code for it. `menuAt()` in `apps/web/src/app/menus.ts` lets it choose from a closed menu.
- It runs on the same `createControl()`, pill, highlights, recognizer, and decision client as voice control. A moment can carry its own area (`Moment.own`), which then reads every command in place of the readers for games.
- The device settles nearly every command: names of controls, scrolling, going back, settings, numbered controls, and games and categories from the catalog. Only short commands that sound meant for the app and match nothing reach the model, with at most 30 choices and no question about icons.
- The model reads only labels that are the same for everyone: those marked `data-replay="show"`, names of first-party games, and a fixed list of common controls. Other labels are matched on the device alone.
- A spoken search becomes words from the catalog (`catalogWords()`), because searches go into the address. Free text fields can't be filled by voice.
- Deleting, paying, publishing, and accepting terms need a tap. Signing out, leaving a table, and similar steps wait for a yes.
- One microphone serves both. While a match's voice control listens, it passes on unmistakable commands for the app, such as "show rules" and "go home", and lends the microphone while a dialog is open.
- `POST /api/voice/decide` takes `game: null` for these commands. They share the limits, the daily ceiling, and the counts of voice control. The flag `zolvery-voice-navigation` releases it to players who have `zolvery-voice`, [on the website alone](2027-01-01-web-only-flags.md) until its rule names the apps.

## Alternatives

- A controller of its own: it would repeat the countdown, questions, spoken replies, and handling of background talk.
- Sending every command to the model, as games do: an open microphone on every page would cost more and send more talk from the room.
- Keeping the choice with the account: an open microphone on every page is a choice about one device.
- Releasing it under `zolvery-voice`: that flag is on for everyone, and this widens where the app listens.

## Consequences

- Only signed-in players have it, so signing in needs another tool.
- Controls without an accessible name can't be reached by name.
- The iOS app needs work before the flag can reach it. Its Games tab can't listen, and a screen covered by another stops listening and waits for a tap on return.

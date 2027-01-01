# Voice control stays on for the account

- **Status**: accepted. Extends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

Voice control lasted only until the page was left, and only the microphone in the top bar turned it on. Players who rely on it had to turn it on again at every visit.

## Decision

- Whether voice control is on is one choice kept with the account. A switch before a game, the same switch under Preferences during a match, and the microphone in the top bar all change it.
- The `game.preferences` slot holds rows for choices that cover every game, in both of those places. It replaces `match.settings`, and the choices about how to listen open under the switch during a match. `synced()` in `apps/web/src/app` shares such a choice across a page and its tabs and asks again when the page is looked at.
- The `voice_on` table holds one row for each account that has it on. The voice feature owns it, behind the same flag and permission as the rest of voice.
- Consent stays on each device. A device that hasn't agreed shows voice as off and asks before it listens. Choices about how to listen, such as typing commands, also stay on the device.
- A change takes effect at once. Turning voice off mid-match stops listening and drops a move still waiting. A match that opens with voice on starts listening. When voice comes on from another tab or device during a match, or a failed save brings it back, the microphone waits for a tap.

## Alternatives

- Keeping the choice on the device: it wouldn't follow the player.
- Keeping consent with the account: a new device would start listening without having shown where the words go.
- A general store of account settings on the server: there is one such setting so far.
- Pushing changes to open devices: it needs a connection for every player. Asking on return is what favorites do.

## Consequences

- A game with no setup screen offers the switch only during a match.
- Two devices in use side by side can disagree until one is looked at again or opens its menu.

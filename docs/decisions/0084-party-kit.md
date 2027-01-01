# 0084. Shared pieces for in-person party games

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Several party games are played by people in one room sharing one device, with spoken clues. Above Your Eyes was the first and carried its own decks, clock, scoring, and recap. Later games need the same pieces, along with a way to show one player a secret and prompts that come in pairs.

## Decision

The kit holds these pieces. A party game keeps one seat and tracks the people at the table inside its state.

- `promptBank` reads decks from a text file in the game. A prompt may be a pair and may have a level. State stores prompt numbers, and a prompt in two decks has one number, so it is dealt once.
- `PartyRoster` holds names and scores for players, teams, or everyone together. `readRoster` checks what players chose, and `partyResult` words the outcome. [In-person groups](2026-12-31-in-person-groups.md) moved choosing players to the platform.
- `Handoff` passes the device to one player or around the table. It builds on `useCover` and `Private`. `Roster` takes `names` so it can list these players.
- `HideButton` and `Covered` let a player cover a secret for a moment, as when setting the phone down. `Handoff` and `TimedTurn` include them. The covered content stays mounted out of sight, so the layout holds and the round and its clock carry on.
- `useCountdown` and `TimedTurn` keep time in the view. `Countdown` is the one way a clock is shown, always with the time left and a line for the share left. A turn's answers reach the rules as one move, with one character per prompt.
- `partyGame` and `PartyView` assemble a whole game of timed turns. Games with another flow compose the pieces.
- `useCue` plays short synthesized sounds, with one remembered switch. `useAwake` asks the host over the `tilt` bridge ([0082](0082-tilt-gestures.md)) to keep the screen on for up to ten minutes.
- `scripts/puzzles/party/` holds one tagged supply of everyday prompts for first-party generators.

## Alternatives

- One seat per player: each person would need a device, and the game would need bots and chat.
- A clock in the rules: every answer would be a move, and nothing is at stake that the rules must enforce.
- Prompts in `data` files: players choose decks during a match, and makers could not remix the banks.

## Consequences

- Secrecy rests on the cover in the view, since the whole state is on the device.
- Banks stay inline and count toward the bundle limit. Banks over 40,000 characters should come from `writePrompts`, which marks repeats ahead of time.
- Above Your Eyes moves onto these pieces in a later change.

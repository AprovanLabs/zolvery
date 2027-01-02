# Swapping between touch and voice on a bar

- **Status**: accepted. Amends [Voice control stays on for the account](2027-01-01-voice-account-setting.md).
- **Date**: 2027-01-01

## Context

Turning voice control on looked like any other setting in the list, though it changes how the whole game is played.

## Decision

- Before and during a game, players swap between Touch and Voice on a full-width bar with an icon and a few words for each. The marker slides between them or follows a drag, and fills with ink on Voice, like the pill under the game.
- The bar is `ModeBar` in `apps/web/src/app/ui.tsx`, for any choice between a few ways of playing.
- The setting, consent, and the microphone in the top bar work as before. Touch stays available while Voice is chosen.

## Alternatives

- Reusing the segmented `Tabs`: the same screen already uses them for Local and Multiplayer, and a second copy would read as more of the same.
- An accent color for Voice: the app keeps its few colors for other meanings.

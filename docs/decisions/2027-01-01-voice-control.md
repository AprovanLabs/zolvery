# Voice control

- **Status**: accepted. Amends [0068](0068-release-flags.md).
- **Date**: 2027-01-01

## Context

Players should be able to play by speaking. A decision model can pick one of a game's legal moves from casual speech for about a hundredth of a cent. Later that model may be self-hosted or run on the device.

## Decision

- One interface, `DecisionModel` in `zolvery/voice`, scores the choices on offer. Shared code decides whether to play, ask, or drop the command, wherever the model runs.
- The device turns speech into text and builds the choices from the player's own observation. The server only scores them, so hidden information can't reach the model and the rules worker does no extra work.
- Choices come from the game's [mini view](../mini-mode.md), so games need no code for voice. The device describes the view from the observation with `observedMini()` and plays through the match's usual host. Voice doesn't depend on whether mini mode is released.
- Native apps recognize speech themselves through the `listen` [bridge call](../app-contract.md#listening), because their web views have no microphone.
- OpenRouter serves Gemini Decision 2 by default through the existing key, with zero data retention. `ZOLVERY_VOICE_URL` swaps in a self-hosted server.
- Every signed-in account may use it in first-party games, on any plan. Limits per player and a daily ceiling of $5 guard against abuse. Moderators watch and change the ceiling.
- Counting happens in memory with one saved row per account and day. A row per command would grow too fast for calls this cheap.
- The flag `zolvery-voice` ships off. A person enables it.
- With `POSTHOG_PROJECT_TOKEN`, the server sends PostHog anonymous totals of use and spend every five minutes. This is the one kind of event Zolvery sends. It carries nothing about any player.

## Alternatives

- Building choices on the server: it would load the single rules worker on every command and tie voice to how each kind of match is hosted.
- A paid allowance: accessibility behind a paywall serves fewer of the players who need it.

## Consequences

- A caller can send made-up choices. Limits bound what that costs, and the model returns only numbers.
- Only games with a mini view or widget offer voice, and only in matches on the game page. Online tables don't offer it yet.
- A crash forgets up to 30 seconds of counted spending.

# 0031. Games played only at online tables

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Any game with a bot was offered as practice on one device. A game meant for several people, each on their own device, could avoid that only by having no bot, which also kept bots from filling seats at casual tables.

## Decision

A game may declare `onlineOnly: true`, which its manifest carries. `matchKinds()` then gives only `online`, so its boards count only at ranked tables. `localBlock()` keeps it out of practice, embeds, and offline storage, and `POST /api/matches` refuses it. Casual tables still fill seats with its bots.

## Alternatives

- Inferring it from hidden information: most card games hide hands and are fine to practice alone.
- A separate bot for tables: two ways to declare one thing.

## Consequences

- Such a game needs at least two seats, has no daily match, and can't share a device.
- The editor's preview still runs it with bots, so makers can try it.
- Its rules stay downloadable like any other game's. The flag decides where the platform offers play.

# 0008. Shell slots, modes, and embeds

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Accounts, boards, the editor, and tables all need room on the home and game pages. Games should also be playable inside other sites.

## Decision

The shell owns the layout and exposes typed slots, navigation items, and modes in `apps/web/src/app/features.ts`. Each `HostSource` a feature offers becomes a mode above the game, with local play last. `/play/:slug?mode=<id>` opens one directly, and slots can switch modes. `GameLayout`, `Stage`, and `SettingsForm` in `apps/web/src/play` are reusable by other pages.

`/embed/:slug` runs local play only and fills no slots. Browsers check `frame-ancestors` against every ancestor, so the embed loads its frame as `/f/:hash?embed=1`, which admits any ancestor.

## Alternatives

- Features editing the game page directly: conflicts between parallel work.
- Admitting any ancestor on every frame: wider than needed.

## Consequences

- Anyone can frame a game's view document. It is sandboxed, holds no secrets, and does nothing without a host.
- Embeds are never ranked and link to the full site in a new tab.

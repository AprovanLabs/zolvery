# 0088. Settings that explain themselves

- **Status**: accepted. Extends [0032](0032-setup-before-a-game.md).
- **Date**: 2026-12-31

## Context

The setup screen mixed large cards, segmented controls of uneven widths, menus, and pills. Settings such as "Crossed stones" or "Guard and Mimic" meant nothing to a newcomer unless the explanation was squeezed into the label.

## Decision

Every `Setting` takes an optional `description` of at most 160 characters. `checkSetting` validates it in the engine and again on the host, so it reaches the manifest of any game, built in or made by a player. Manifests without one are unchanged.

The setup screen draws every setting as one kind of row: the label and its description on the left, the value on the right. Choices open a menu from anywhere on the row, toggles are switches, and numbers are fields. `SelectRow`, `SwitchRow`, `NumberRow`, and `Detail` in `apps/web/src/app/ui.tsx` all take that line as `hint`. One segmented control switches between local and multiplayer play, and the pace of a table is a row like the others. The game's own settings come before computer speed.

## Alternatives

- Reading descriptions from the source at build time: it would spare open matches once, but it would add a second path beside the engine and miss settings built by helpers.
- A description for each option: more to write, and the row would change height as the choice changed.
- Keeping segmented controls for short choices: one tap fewer, at the cost of a busier form and less room for descriptions.

## Consequences

- Changing a choice takes two taps.
- The engine's compiled rules changed, so open matches of built-in games close once when this ships. Daily attempts they used come back.
- Games published before this carry no descriptions until they are published again.

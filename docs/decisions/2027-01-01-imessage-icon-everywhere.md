# A rounded square in every wide iMessage icon

- **Status**: accepted. Supersedes the line in [a rounded square inside the iMessage badge](2027-01-01-imessage-badge.md) that kept the other iMessage icons full bleed. The rest of that record stands.
- **Date**: 2027-01-01

## Context

Only the two small icons on bubbles drew the rounded square. The 60×45, 67×50, 74×55, and 1024×768 icons stayed full bleed, and Apple crops those to a pill too, so the list under **+** in Messages and App Store Connect still showed a blue pill. Apple's guidelines say the system applies the mask, and its own downloadable iMessage apps get the same shape.

## Decision

`pnpm icons` draws every icon wider than it is tall the way the bubble icons are drawn: the rounded square tile centered on an opaque light gray. Square icons stay full bleed.

## Alternatives

- A square or round icon for the list under **+**: the icon set has only wide slots for Messages, and round icons there belong to Apple's built-in features.
- Other proportions for the larger icons: one drawing keeps the icon the same wherever it appears.

## Consequences

- In dark mode the light ground shows around the tile in the list under **+** and in the App Store for iMessage.
- The tile is smaller than the pill it sits in.
- The change reaches players with a new app build.

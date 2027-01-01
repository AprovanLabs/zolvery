# A rounded square inside the iMessage badge

- **Status**: accepted. Extends [one drawing for Zolvery's logo](2026-12-31-one-logo-drawing.md).
- **Date**: 2027-01-01

## Context

Messages draws the extension's 32×24 point icon in the corner of every bubble, and the 27×20 one beside the line an older bubble leaves. It crops that icon to a pill and outlines it, so a full-bleed blue icon looked like a blue pill. The Messages framework has no setting for the badge's shape or for hiding it.

## Decision

`pnpm icons` draws those two sizes as the logo's rounded square tile, centered on an opaque light gray that matches the ground of link previews. The other iMessage icons stay full bleed, since the list under **+** uses the 60×45 size.

## Alternatives

- A transparent ground: App Store validation refuses transparent iMessage icons (ITMS-90647).
- A separate dark ground for dark mode: Xcode drops appearance variants from this icon set. Link previews stay light in dark mode anyway.
- A live layout (`MSMessageLiveLayout`): Messages draws the same badge there.

## Consequences

- A faint outline of the pill remains around the tile.
- The 32×24 icon also appears where Messages lists its apps for managing, and there the light ground shows in dark mode.
- The mark is smaller than before, and a changed badge needs a new app build.

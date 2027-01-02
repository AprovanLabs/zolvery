# The tip link reads "Buy me a coffee" and shows the logo

- **Status**: accepted. Amends [a tip link on the website only](2027-01-01-tip-link.md).
- **Date**: 2027-01-01

## Context

The tip link read **Buy Aprovan a coffee** in the home page's footer and had its own wording in the README. Neither showed whose service takes the tip.

## Decision

Both places now read **Buy me a coffee** beside Buy Me a Coffee's official logo, from its brand kit. The destination and the rule that keeps the link out of the apps stay the same.

- The footer shows the cup from `apps/web/src/tips/coffee.svg` before the label, in the style of the other footer links.
- The README shows the official yellow button from `docs/media/buy-me-a-coffee.svg`, which carries the same logo and label.

The repository holds both drawings, so the site still loads nothing from Buy Me a Coffee.

## Alternatives

- The yellow button in the footer: it would stand out among the quiet footer links.
- The bare cup in the README: its black outline disappears on GitHub's dark theme, and the brand kit has no light version of it.

## Consequences

- The drawings belong to Buy Me a Coffee, and the README's license section says so.

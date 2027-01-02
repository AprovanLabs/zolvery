# High contrast through the shared tokens

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Zolvery's greys and pastel fills are gentle. Some players need darker text and lines, and the green and red of outcomes look nearly alike with deuteranopia. Most games pair color with a mark, but not every cue has one.

## Decision

- One switch, High contrast, covers the app and every game. It sits under Preferences in the details of each game page and table, and on the account page. The device keeps it with the other preferences in `apps/web/src/app/prefer.ts`, and it starts off.
- The `game.display` slot holds that row in a game's details. Unlike `game.preferences`, it shows offline, before a match, and at ranked tables, and it stays off the setup form.
- The app and each frame mark their root with `data-contrast`. `app.css` and `packages/kit/src/ui/tokens.css` swap in stronger values there, and `pieces.css` does the same for each accent. Games that use the tokens follow without changes.
- Fills keep their hue, since rules may name colors, and move apart in lightness and along the blue-yellow axis. Each still carries ink text at 6:1 or better. A test checks that the closest pair of seat colors and of outcome colors is further apart than before for typical vision and for protanopia, deuteranopia, and tritanopia.
- `--z-bold` moves faded marks and pale seat tints toward full strength. It and a few other tokens exist only in high contrast and are read with a fallback, so the usual look is unchanged.
- Views that draw on a canvas read colors with `readTokens` and hear changes with `watchTokens`.

## Alternatives

- A CSS or SVG filter over the page: it would reach fixed colors too, but it shifts every color at once, costs frames in real-time games, and can't darken grey text while keeping fills distinct.
- Separate modes for each kind of color blindness: more to choose from, and one palette improved all three.
- Turning it on from `prefers-contrast`: the stronger palette changes how games look, so players choose it.
- Keeping the choice with the account: it would leave out players who haven't signed in.

## Consequences

- Fixed colors in a game's own code or art, scenes, widgets, and link previews keep their colors. A game can adjust its own CSS under `[data-contrast]`.
- Games published earlier keep their usual look until they are published again, because each frame carries its own kit.
- Compiled rules are unchanged.

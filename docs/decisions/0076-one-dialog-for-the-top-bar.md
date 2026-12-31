# 0076. One dialog for the top bar

- **Status**: accepted
- **Date**: 2026-12-31

## Context

The game page's top bar opened content in several ways. Rules and feedback used dialogs of different shapes. Scores and details sat in a side panel on wide screens and scrolled into view under the game on narrow ones. Share and Favorite moved into that panel on phones. The guest menu was a popover. Dialog titles repeated the game's name.

## Decision

Every top bar action that opens content uses the shared `Dialog`, which has one style: a title and close button that stay in view, content that scrolls, optional actions below it, and a sheet from the bottom on phones. Scores and details open there at every width, and the side panel is gone. Every action stays in the top bar at every width. The guest menu uses the same dialog.

The Rules button shows only its book icon, with a label for assistive technology and a tooltip. This replaces the labeled button of [0074](0074-rules-before-first-play.md).

A dialog opened from a game's own page names what it is for, such as "How to play". Dialogs opened from a list of games keep the name, since nothing else says which game they concern.

## Alternatives

- Keeping the side panel on wide screens: it leaves two layouts to maintain and takes room from the game.
- Moving scores to their own page: the full leaderboard page already exists, and a dialog keeps the match in place.

## Consequences

- Details load when opened. The leaderboard last picked there is remembered for the visit.
- Following a link inside a dialog closes it. Links to full leaderboards are unchanged.
- The editor's workspace panels and the home page's search field stay inline, because they work on the content beside them.

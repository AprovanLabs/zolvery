# 0088. Sideways play by choice

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Every game is laid out for a phone held upright. Above Your Eyes is often played with the phone sideways. Browsers, the installed web app, and the Android app already turned, but the top bar and page padding took much of a short screen, and the iOS app was fixed upright. Game frames grow to fit their content, so a media query on `orientation` inside one describes the content and says nothing about the phone.

## Decision

A game may declare `orientation: 'any'`, which its manifest carries. The default is `portrait`, and any other value is refused, so every game still plays upright.

On the page of such a game, a touch screen wider than tall and at most 540px tall counts as sideways. The top bar becomes a rail of icons at the left and the game gets the whole height. A keyboard that only shortens the window doesn't count.

The host sends this with the frame's inputs, so the first drawing knows it and no view has to ask. `useRoom().landscape` reports it, and the frame's root carries `data-landscape` for CSS. The editor's preview offers the same layout.

The iOS app allows sideways only while the page shows such a game. Its injected script reports that from the page. The web manifest and the Android app stay unrestricted.

## Alternatives

- Locking every other game upright: browsers can't do it in a tab, and it would take away a way people already play in the installed app.
- Covering other games with a request to turn the phone: it blocks play that works today.
- Sending it over the `room` call: asking for room changes the page around the frame, and CSS alone couldn't use it.

## Consequences

- Games that don't opt in behave as before.
- Computers and tablets keep the usual page.
- Pages now keep clear of a notch at the side of the screen.

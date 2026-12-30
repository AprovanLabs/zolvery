# 0041. Feedback with a screenshot

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players should be able to tell us what is wrong with a game while it is on screen. The game runs in a sandboxed frame the page can't read, and many players are on phones.

## Decision

**Feedback** sits in the top bar of game pages and tables, through the `game.bar` slot, so a phone doesn't have to scroll away from the game to reach it. The `game.feedback` action in `can()` alone decides which games take feedback. For now that is first-party games. Anyone who can play may send it, signed in or not.

The screenshot is drawn from the page itself. `zolvery/capture` copies the document and its stylesheets into an SVG image and paints that on a canvas. The frame's runtime does the same inside the frame. The host asks through Patchwork's `reveal` channel, and the frame answers in parts through the bridge. The host accepts an answer only while it waits for one, and only as base64 within a size limit. If the frame can't answer, the form goes on without a screenshot. The player sees a preview and can remove it before anything is sent.

The server stores the text, the game, the version on screen, the viewport, and the sender when there is one. Screenshots are JPEGs in a folder of their own under the data directory. `BUDGET.feedback` limits how much one address, one player, and everyone together may send, with a smaller share for people without an account, and how much is kept. Feedback expires after 90 days and goes with its sender's account. Only moderators read it, at `/moderation`.

## Alternatives

- The browser's screen capture: phones don't offer it, and it asks for permission each time.
- A library that copies computed styles: larger in every frame, and less faithful to pseudo-elements.
- Feedback as a kind of report: reports are about abuse and end in hiding something.
- Accounts only: most people trying a game haven't signed in.

## Consequences

- Every frame carries the drawing code. Adding it changed versions without closing matches.
- A frame built before this, such as one stored for a maker game, can't answer, so after a wait the form offers text alone.
- The picture approximates the page. WebGL canvases and cross-origin images may come out blank, and WebKit draws at most one pixel per CSS pixel.
- A flood from people without accounts can use up their shared daily share.
- Widening feedback to maker games means changing `takesFeedback` in `can.ts` and deciding who reads it.

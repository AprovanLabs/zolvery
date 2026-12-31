# 0082. Tilt gestures read by the host

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Above Your Eyes is played with a phone held to the forehead, tipped down for a right answer and up to pass. Game frames have no access to motion sensors, and iOS asks for permission only from a press in the page that reads them.

## Decision

The host reads the sensor and passes on gestures. A view calls `useTilt(onTilt)`, which asks over the `tilt` bridge call. `GameFrame` recognizes `down` and `up` and sends them through the frame's `reveal` channel, as it does for `room` ([0055](0055-games-fill-the-screen.md)).

A gesture depends only on how far the screen faces up, so it works with the device held either way. The device must be upright before each one. The host also says when the device is held sideways, so a view can turn its content on a screen locked upright.

The hook reports a status. Where the browser needs permission, the view offers a button and the host opens its own dialog, whose button asks the browser. Only touch devices are probed. While gestures are on, the host keeps the screen awake and vibrates on each gesture where it can.

`useRoom()` gives a view the height and shape the host already reports, for a layout that must fit the screen exactly, such as one large card.

## Alternatives

- Granting frames the motion sensors: raw readings reveal more than a game needs, and iOS would still refuse the request from inside a frame.
- A separate channel for gestures: `reveal` already carries notices from the host.

## Consequences

- Every game that uses tilt also needs buttons, since computers and some phones have none.
- Any game may ask. The player is asked by the host, and a dismissed question can't reopen at once.
- Above Your Eyes keeps its cards inline, about 80 KB, because players choose decks during a match and `data` is fixed when one starts.

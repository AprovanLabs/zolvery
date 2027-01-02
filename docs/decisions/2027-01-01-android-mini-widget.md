# The Android widget plays mini mode

- **Status**: accepted. Extends [Mini mode reaches widgets as stages behind a flag](2027-01-01-mini-mode-in-widgets.md).
- **Date**: 2027-01-01

## Context

The iPhone widget shows every game with a mini view through level 3 of the [widget contract](../widget-contract.md#level-3-stages). The Android widget stopped at level 2. Before Android 12 a widget can't give a view an arbitrary position or size, and launchers don't always report a widget's exact size.

## Decision

- The widget asks at level 3. The server's `zolvery-mini-mode` flag alone decides whether stages arrive.
- Spots are placed by proportion. Each length is the free side of an `ImageView` holding a small clear bitmap of the right shape, so spots follow the picture at whatever size the launcher gives it. Spots that share a top and bottom share a row.
- The app always answers the picker's `GET /api/widgets`, because the page asks at level 1 inside apps.
- `room` comes from the widget's upright size, so turning the phone changes nothing. It is scaled up to at least 320 wide and kept at least as tall in shape as 320 by 340, the size every mini view is tested in. Smaller and wider rooms left many games unplayable. After a resize the widget asks for the same game in the new room.
- A game that answers 404 gives way to the first other game offered, as entries already did. Turning the flag off would otherwise strand every kept mini game.

## Alternatives

- Fixed positions from the reported size: fewer views, but misplaced wherever the launcher's numbers are off.
- `RemoteViews` sizing from Android 12: a second path beside one for older phones.

## Consequences

- Players need a new Android build.
- A `round` spot shows a round press but takes taps in its whole rectangle.
- `private` needs nothing, since the widget is offered only on the home screen.

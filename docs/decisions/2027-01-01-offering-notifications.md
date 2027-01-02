# Offering notifications where they help

- **Status**: accepted. Replaces when the web app asks in [0054](0054-turn-notifications.md).
- **Date**: 2027-01-01

## Context

The only offer of notifications was a faint button under the board of a turn-based table, shown after a move and gone when the opponent answered. The switch was called "Turn notifications" and sat low on the account page. Neither mentioned invitations. A browser that had notifications on lost them for good when its sign-in ended, and the server kept no record of refused registrations or of news dropped for lack of a device.

## Decision

- Notifications stay opt-in. One short card asks "Get notified about invites and your turn" with **Turn on** and **Not now**.
- The card appears under the board of a turn-based game with another person, in a lobby the player joined, after a game with another person at any pace, after the player sends or copies an invite, and under the player's invitations and tables. It stays while turns change. Live games are left alone during play.
- Each device offers it at one table for playing together and one for inviting. **Not now**, or turning notifications off, rests every offer for 30 days. An ignored offer may appear at another table after the same time.
- The card moves nothing around it. Its room under the board is kept from the start, answers replace the question in place, and an offer that comes due in an open lobby joins the bar at the foot of the screen. The last known state is kept so the card is drawn with the page. A card shown as a lobby opens takes the place of the switch there.
- The switch is called "Notifications" and sits above the links on the account page, in the `account.choices` slot.
- A browser remembers which players turned notifications on there and registers again when one of them signs back in, as the iPhone app does. The registration itself still ends with the session. Checks and changes run one at a time across tabs.
- The server writes anonymous counts of registrations, refusals, deliveries, and news missed for lack of a device to its log.
- A refusal that comes back faster than anyone could answer is treated as a failure. The player sees an error.

## Alternatives

- Asking during live games: it takes room from the board of a game played together.
- Asking on every table: players who ignore the card would keep losing room for it.
- Keeping registrations across sessions on the server: a shared device would go on receiving them after sign-out.
- Having devices report failures that happen before they reach the server: it would likely need a Diagnostics disclosure in the app stores.
- Sending outcomes to an analytics service: [voice totals](2027-01-01-voice-control.md) are the one event Zolvery sends.

## Consequences

- The first turn-based board a player shares with someone has a little less height while the card is there.
- A player who clears the browser's data, or whose browser withdraws permission, has to turn notifications on again.
- Counts cover only what reached the server. A refusal or failure on the device shows up nowhere in them.

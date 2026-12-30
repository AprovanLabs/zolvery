# 0054. Turn notifications belong to a session

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Players at [unhurried tables](0050-unhurried-tables.md) leave between turns and need to learn when it's their move. Many are [guests](0052-guests-host-tables.md). A later native app will need the same notifications over another transport.

## Decision

The `notifications` feature listens to the tables service and sends one kind of alert through pluggable transports. Web push is the first. It is implemented with `node:crypto`, posts only to known push services, and signs with a key the server creates and keeps in the database.

Each device's subscription belongs to the session that made it, through a `SESSIONS` service. It ends with that session and follows a guest into an account. `account.notify` allows it for accounts and guests.

Alerts cover play at unhurried tables and invitations at any table. They wait a few seconds and are checked again before sending. Clients tell the server over the table's socket when the page is out of sight. A chat app that passes a move along itself can hold alerts and then cancel them.

Web push uses the declarative format, so Safari can show it without the service worker. Other browsers show it through the worker. The web app asks after a player's first move, through the `alerts` part of the [host](0053-sharing-through-a-host.md).

## Alternatives

- Alerts for every turn at live tables: those are played together, and each turn would buzz.
- A signing key in an environment variable: one more secret to set up and keep.
- Subscriptions tied only to the player: a shared device would keep receiving them after sign-out.
- The `web-push` package: the server ships no runtime dependencies.

## Consequences

- Losing the database's signing key turns notifications off everywhere until players turn them on again.
- Browsers with other push services can't subscribe until those are listed.
- Waiting alerts are in memory and are lost on restart.
- On iPhone and iPad, web notifications need the app on the Home Screen.

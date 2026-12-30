# 0052. Guests host unhurried tables

- **Status**: accepted. Amends [0036](0036-guests-at-casual-tables.md).
- **Date**: 2026-12-30

## Context

[0036](0036-guests-at-casual-tables.md) let guests join casual tables but kept hosting for accounts, ended every guest after seven days, and closed tables where only guests remained. People starting a game from a chat, in a browser or a later iMessage app, expect to play before signing up, and games played over days outlast a week.

## Decision

Guests may open and host casual, unhurried tables, whose matches always run on the server. This holds on every platform. Live and ranked tables, invitations to past opponents, and running a direct match stay with accounts, under their own actions in `can()`.

`POST /api/tables/guest` creates a guest and their table in one request. Pressing the button accepts the terms, as joining does. The terms describe the change, so their version rose.

A guest still starts with seven days. Each move they make extends that to 30 days later, up to 90 days after the guest began. The cookie lasts the full 90 days and the server enforces the real end.

When a host leaves a casual unhurried table and no account holder remains, the next guest hosts. A guest host who signs in to an existing account keeps hosting there.

`BUDGET.guests` allows more guests, tables, matches, and sockets, and adds limits on hosting: tables guests host in all, tables opened per guest and per address, matches started with only guests, and a share of new guests kept for those joining someone else's table.

## Alternatives

- Guest hosting only in a native app: the server can't reliably tell an app from a browser.
- Every kind of casual table: live tables with direct play expose IP addresses to strangers without accounts.
- A fixed 30 days: guests who never play would fill the limit.

## Consequences

- Anyone can now create a guest without an invitation. Name screening and the limits per address are the first defense.
- A guest host may remove other guests, which closes that table to further guests.
- Everyone is asked to accept the terms again.

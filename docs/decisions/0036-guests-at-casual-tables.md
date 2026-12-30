# 0036. Guests at casual tables

- **Status**: accepted. Amends [0021](0021-terms-before-sharing.md) and [0029](0029-direct-play-at-casual-tables.md).
- **Date**: 2026-12-30

## Context

[0029](0029-direct-play-at-casual-tables.md) asked every invitee for an account, because joining puts a name in front of others and can expose an IP address. Signing up before the first move loses many of the friends players invite.

## Decision

Someone invited to a casual table may join by choosing a name. Ranked tables, opening tables, sending invitations, and running a direct match stay with accounts.

A guest is a row in `players` with an expiry time and one session. Seats, moves, reports, blocks, hiding, and deletion work on guests unchanged. `GUESTS` in `can.ts` lists everything a guest may do, so a new action is closed to guests until someone adds it. `table.open` separates hosting from joining.

Pressing Join accepts the terms and confirms an age of 13 or over. The notice sits beside the button, and the server records the version as it does for accounts. The terms cover guests, so their version rose.

Guest names pass the same checks as account names. The server also refuses offensive words, links, and phone numbers in every new display name. Guest names aren't unique across Zolvery, so nobody can hold names back from accounts, but a guest can't take the name of someone at the same table. Tables mark guests, and guests can't rename themselves.

A guest lasts seven days from joining and is then deleted through the same hooks as an account. A guest may delete their data sooner, at once. They can't sign out, since nothing would bring them back.

A new account takes over the guest's row, keeping its id, seats, results, reports, blocks, accepted terms, and any hiding. When an account already holds the name, the player chooses another. Signing in to an existing account moves casual results, seats that account can take, and reports the guest made, then deletes the guest. Blocks stay behind, because moving them could forfeit that account's matches.

Casual results appear on the player's own account page and nowhere else.

The host may remove a guest. After that, or after a guest at the table is hidden or blocked, the table admits no more guests. Only account holders host a table, and one without any closes.

`BUDGET.guests` bounds how many guests exist and join, per address and in all, and how many tables, matches, sockets, reports, and blocks they use.

## Alternatives

- A separate guest identity at tables: every feature that knows players would need a second path.
- A checkbox for the terms: it adds a step to joining with only a name.
- Globally unique guest names: anonymous visitors could take names others want.
- Barring only the removed guest: clearing a cookie would undo it.
- Expiry that moves with activity: a fixed end is simpler to explain.
- Moving blocks into an existing account: signing in would have side effects the player didn't ask for.

## Consequences

- Code that means "has an account" asks `hasAccount(actor)` or `can()`. An `actor.id` alone may be a guest's.
- A removed or hidden guest can still join another table under a new name, within the limits per address.
- Reports about a guest go when the guest does.
- Per-address limits live in memory, reset on restart, and depend on the proxy forwarding real addresses.
- Clearing cookies loses a guest's identity.

# Withdrawn consent suspends the linked players

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

State app store laws, starting with Texas SB 2420, have app stores verify ages and collect a parent's consent for minors. Apple's [age assurance guidance](https://developer.apple.com/support/age-assurance/) asks developers to check the declared age range and to restrict access at once when a parent withdraws consent, which arrives as a `RESCIND_CONSENT` App Store Server Notification. Apple blocks the app, but a Zolvery account keeps working on the web. Texas law also requires deleting the age data after verification.

## Decision

The age check stays on the device. The server stores no age and no sign that a player is a minor.

Every install of the iPhone app links its `appTransactionId` to the players who use it. On `RESCIND_CONSENT` the server suspends each linked player. Suspension is a second bit in `players.hidden`, so the existing `onHide` hooks remove push registrations, empty tables, and hide results, and a moderator's hiding stays independent.

A suspension lasts until its owner deletes the account or a moderator restores access. Details are in the [feature's README](../../apps/server/src/consent/README.md).

## Alternatives

- Linking only minors: the link itself would then reveal age.
- Deleting accounts on withdrawal, at once or after a delay: the law doesn't ask for it, Apple sends nothing when consent returns, and one install can be linked to a sibling's or parent's account.
- Remembering withdrawn installs and refusing them later: that keeps an identifier after the player is gone and blocks a child whose parent consented again. Apple already keeps the app from launching.
- Apple's App Store Server Library: its dependencies are large for a 200 MB server. `apple.ts` makes the same checks with `node:crypto`.

## Consequences

- The privacy page and the User ID row of the App Store privacy label cover the stored id.
- Consent for significant changes through PermissionKit is designed in the README and still to be built before the first such change.
- Restoring a backup from before a suspension undoes it, because suspensions aren't in `deletions.jsonl`.

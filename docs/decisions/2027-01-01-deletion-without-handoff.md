# Deletion in app builds without the sign-in handoff

- **Status**: accepted. Amends [Apple and Google sign-in](2027-01-01-apple-and-google-sign-in.md).
- **Date**: 2027-01-01

## Context

App builds without `ZolveryHandoff/1` open `appleid.apple.com` in Safari, where the flow cookie is missing. A player who linked Apple on the web and signed in there with a password couldn't delete their account, even after the providers were turned off. Apple's revocation endpoint needs a token, and Cognito keeps its tokens to itself. The privacy text about Apple and Google also disappeared with the providers, in those builds, and offline.

## Decision

A web view without the handoff always takes a flow that stays with Cognito. When such a player deletes an account connected to Apple, the fresh password sign-in confirms it, the server deletes the account and the Cognito user, and the page afterwards explains how to end the connection in Apple's settings. This follows Apple's TN3194 for deletions without a token. Browsers and builds with the handoff still revoke through Apple.

The privacy text about Apple and Google is part of the bundled policy and always shows.

The linking stack carries a CloudWatch alarm on unexpected trigger failures, and `provision.ts --detach-trigger` detaches the trigger on rollback.

## Alternatives

- Allowing `appleid.apple.com` in the web view: can't reach builds already installed.
- Storing an Apple token from an earlier sign-in: needs a direct integration and secrets at rest.
- Alarming on Lambda's `Errors`: counts deliberate refusals.
- Remembering on the device that providers were once on: misses a first offline visit.

## Consequences

- After such a deletion the Apple connection stays until the player ends it.
- The privacy page describes Apple and Google sign-in before they are turned on.

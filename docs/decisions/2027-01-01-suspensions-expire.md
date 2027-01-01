# Suspended accounts are deleted after 30 days

- **Status**: accepted. Supersedes the indefinite suspension of [withdrawn consent](2027-01-01-consent-revocation.md). Extends [0022](0022-deletions-that-finish.md).
- **Date**: 2027-01-01

## Context

When a parent withdraws consent for the iPhone app, the server suspends the linked players. It kept them until their owner deleted the account or a moderator restored access, so a child's data could stay indefinitely. The server removed a Cognito user only with a token from a fresh sign-in, and revokes Sign in with Apple only after a second authorization.

## Decision

An account still suspended 30 days later is deleted through the usual deletion path. Restoring access before then cancels it. The suspension screen and the moderators' list show the date.

Such a deletion records the Cognito user as still to be removed, like any removal that didn't finish. With the opt-in `COGNITO_ADMIN_DELETE`, the server removes every such user itself, using the AWS key it already holds for storage and two IAM actions on the one pool. Without it the user waits for its owner or an operator, and `/privacy` says so.

Apple revokes a connection only with a token, and Cognito shares none. Following [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple), the account is deleted anyway and the suspension screen and `/privacy` point to Apple's steps for ending the connection by hand. An owner who deletes the account within the 30 days gets the usual revocation.

## Alternatives

- Deleting at once: one install can be linked to a sibling's or parent's account, and 30 days leaves time to correct that.
- Leaving Cognito users for an operator in every case: a child's email would outlive the account unnoticed.
- Keeping Apple-linked Cognito users so that a later sign-in can revoke: trades certain retention of the email for an unlikely revocation.
- Collecting and storing Apple tokens at sign-in: needs a direct integration and secrets at rest, which [Apple and Google sign-in](2027-01-01-apple-and-google-sign-in.md) ruled out.

## Consequences

- With `COGNITO_ADMIN_DELETE`, whoever holds the server's AWS key can list and delete the pool's users.
- With it, a failed self-service removal also finishes on its own, without another chance to revoke Apple.
- After an automatic deletion the same email or Apple account can sign up again as a new account.
- Nobody is notified of the coming deletion outside the suspension screen and `/privacy`.

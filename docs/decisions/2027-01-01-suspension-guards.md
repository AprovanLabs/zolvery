# Guards around suspensions and their deletion

- **Status**: accepted. Extends [suspended accounts are deleted after 30 days](2027-01-01-suspensions-expire.md) and narrows which Cognito users the server removes on its own.
- **Date**: 2027-01-01

## Context

Deleting suspended accounts automatically can destroy the wrong ones. Sandbox notifications act on production accounts, one withdrawal catches everyone who used a shared device, an older backup can revive a suspension that was lifted, and a fault could suspend many players at once. Removing every owed Cognito user also took away the retry that revokes Sign in with Apple after a failed self-service deletion.

## Decision

- Moderators are never suspended or deleted automatically.
- Each suspension sends a count to `ZOLVERY_REPORT_EMAIL` through the report alerts, paced separately from reports.
- Lifting a suspension is recorded in `deletions.jsonl` and repeated at startup.
- More than five automatic deletions in 24 hours stops all of them until a moderator approves, and sends an alert.
- `COGNITO_ADMIN_DELETE` removes only the Cognito users left by automatic deletions.

## Alternatives

- Exempting moderators from deletion alone: a suspended sole moderator still couldn't sign in to restore anyone.
- A grace period after restoring a backup: the server doesn't reliably know that a restore happened, and a grace period only delays the mistake.
- Deleting up to the limit each day: a faulty batch would still be deleted, only more slowly.
- A setting to raise the limit: releasing one batch would need a deploy.

## Consequences

- Without report alerts, a hold shows only in the log and at `/moderation`.
- A suspension made after a backup is still lost when that backup is restored.
- Lifts made before this change aren't recorded.

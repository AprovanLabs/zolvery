# 0066. Google sign-in linked to existing accounts

- **Status**: accepted. Extends [0007](0007-accounts.md).
- **Date**: 2026-12-30

## Context

Players want to sign in with Google. Zolvery knows a player by their Cognito `sub`, and Cognito gives a first Google sign-in a new `sub` even when a password user has the same email. That would strand existing players, moderators included, in empty accounts. The server holds no AWS credentials.

## Decision

`provision.ts --google <file>` adds Google as a provider of the existing pool, asking only for `openid email`. Managed login shows the button. Later runs keep Google on, and `--no-google` takes it off the client.

The same command first installs a pre sign-up trigger, `auth/linking.cjs`, as a small CloudFormation stack. On a first Google sign-in it links the Google identity to the one enabled, confirmed password user with that email when both sides verified it. The `sub` doesn't change, so accounts and roles carry over. When the only password users with that email are unconfirmed, it ignores them, because anyone can start a sign-up for any address and an unconfirmed user owns no Zolvery account. When another password user exists but can't be linked safely, the trigger refuses the sign-in. It also refuses a second Google account for an already linked user and any Google account without a verified email. Otherwise Cognito creates a Google-only user.

A password sign-up for an email held by a Google-only user is refused with a pointer to Google. The trigger fails closed.

The callback retries once, straight through Google and with the same purpose, when Cognito answers "Already found an entry for username" after linking. It maps the trigger's refusals to fixed messages.

## Alternatives

- Merging accounts by email on the server: a second identity model beside `sub`, and deletions recorded per `sub` (0022) would miss the other identity.
- Refusing Google while an unconfirmed sign-up exists: lets a stranger block Google sign-in for any address.
- Deleting unconfirmed users in the trigger: needs delete permission and can race with a player who is confirming.
- Creating a local user for every Google sign-in: more permissions and more ways to leave half-made users.
- Asking the player to confirm the link with their password: needs a new flow and server state.
- Installing the trigger with separate CLI calls: partial failures would leave stray roles and functions.

## Consequences

- The server needs no new setting or credential.
- Linking trusts Google's `email_verified`. Google vouches fully only for Gmail and Workspace addresses. For other domains it checked the address when the Google account was made.
- An ignored unconfirmed sign-up stays in Cognito. Confirming it after the Google sign-in creates a second, separate account for that email.
- A broken trigger stops new sign-ups. Existing sign-ins continue.
- Refusing a password sign-up reveals that the email has an account, as Cognito already does for password users.
- Cognito overwrites a linked user's email with Google's at each Google sign-in.
- Deletion is unchanged. `DeleteUser` accepts any access token with `aws.cognito.signin.user.admin`. `prompt=login` bypasses Cognito's session, but Google doesn't document that value and may reuse its own session. Operators removing a user by hand look up the username by `sub`.
- The iOS prototype's web view can't complete Google sign-in.

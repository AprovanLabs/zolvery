# Apple and Google sign-in linked to existing accounts

- **Status**: accepted. Extends [0007](0007-accounts.md) and [0022](0022-deletions-that-finish.md). Supersedes the email-only sign-in of [the native iOS app](2026-12-31-native-ios-app.md).
- **Date**: 2027-01-01

## Context

Players want to sign in with Google and Apple. Zolvery knows a player by their Cognito `sub`, and Cognito gives a first outside sign-in a new `sub` even when a user has the same email. The server holds no AWS credentials. On iOS, App Store guideline 4.8 asks for an equivalent private login beside Google, Apple asks apps to revoke Sign in with Apple tokens when an account is deleted, and Google refuses embedded web views.

## Decision

`provision.ts --apple` and `--google` add the providers to the existing pool, asking only for an email. Google is refused without Apple. The providers go on a second client, `zolvery-social`, and `zolvery-web` stays email-only. The server uses the second client only with `SIGN_IN_PROVIDERS`, so provisioning and turning on are separate steps.

A pre sign-up trigger, `auth/linking.cjs`, links a first outside sign-in to the one user with the same verified email, whether that user began with a password or with the other provider. The `sub` doesn't change. Unconfirmed password sign-ups are ignored. When the existing user can't be linked safely, the trigger refuses. A password sign-up for an email held by an outside user is refused. The trigger fails closed. The callback retries once when Cognito answers "Already found an entry for username" after linking.

Cognito doesn't expose Apple's tokens. When a user with an Apple identity deletes their account, the server asks Apple for a token of its own in a second authorization, checks that it is the same Apple account, deletes the account, revokes that token, and then deletes the Cognito user. The request has no scope, so Apple answers on the usual callback.

A phone app announces support with `ZolveryHandoff/1` in its user agent and intercepts `/api/auth/handoff`. The trip runs in an ephemeral system browser sheet. The result returns through a single-use code bound to the app's PKCE challenge and to the web view's session cookie, and then takes the same path as any other sign-in. App web views without that token use `zolvery-web`.

## Alternatives

- Merging accounts by email on the server: a second identity model beside `sub`.
- Creating a local user for every outside sign-in: more permissions and more half-made users.
- Native Sign in with Apple and a direct Google integration: two more issuers and a migration.
- Storing Apple tokens from every sign-in: needs a direct integration and secrets at rest.
- `identity_provider=COGNITO` to hide buttons from older apps: Cognito doesn't promise that it hides them.
- A bridge call for the handoff: navigation covers sign-in, deletion, and finishing a deletion with one path.

## Consequences

- Linking trusts the provider's `email_verified`. Google vouches fully only for Gmail and Workspace addresses.
- Apple's Hide My Email leads to a separate account.
- A broken trigger stops new sign-ups. Existing sign-ins continue.
- Cognito overwrites a linked user's email with the provider's at each such sign-in.
- Deleting an Apple-linked account takes one more confirmation. If the player abandons a partial deletion, the Apple connection remains.
- Results in transit live in the memory of one server process. A restart makes those players try again.
- A player without a password can't sign in on an app build that lacks the handoff.

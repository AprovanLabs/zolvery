# 0007. A dedicated Cognito pool and server-held sessions

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Anyone may sign in to play, only invited makers publish, and the server holds no AWS credentials for accounts.

## Decision

Players sign in with a verified email through a Cognito user pool used only by Zolvery, created by `apps/server/src/auth/provision.ts` with deletion protection. The server completes OIDC with PKCE, checks the ID token, discards Cognito's tokens, and issues an `HttpOnly`, `SameSite=Lax` session cookie whose hash is stored in SQLite.

Roles live in Zolvery's database. `ZOLVERY_MODERATOR` names the email that becomes the first moderator and maker while no moderator exists. Moderators invite makers with single-use links. Display names are chosen by players and unique regardless of case.

Deleting an account requires a fresh sign-in. Features clean up through `onDelete` hooks inside the same transaction, and the server then removes the Cognito user with that sign-in's token.

The fake issuer runs only with `ZOLVERY_DEV=1` on a loopback address, without Cognito settings, and refuses proxied requests.

## Alternatives

- A shared pool with internal apps: mixes public players with staff.
- Keeping Cognito tokens in the browser: exposes them to scripts and delays role changes.
- Deleting Cognito users with IAM credentials: puts an AWS key on the server.

## Consequences

- The server needs no secret for sign-in. The app client is public and relies on PKCE.
- Every feature that stores player data must register a hook or cascade from `players(id)`.
- Cognito's built-in email is limited per day. Growth needs Amazon SES.

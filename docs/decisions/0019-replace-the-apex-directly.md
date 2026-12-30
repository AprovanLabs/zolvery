# 0019. Replace the previous site on zolvery.com directly

- **Status**: accepted
- **Date**: 2026-12-30

## Context

`zolvery.com` served the previous app from GitHub Pages. That app has no active users.

## Decision

The rebuild takes over `https://zolvery.com` directly. Hosting examples, sign-in provisioning, and the Android app all target that origin. The server is checked before DNS moves, and `deploy/README.md` lists what the move needs.

## Alternatives

- A separate preview subdomain first: allows a public trial, but adds a second origin to sign-in, routing, and certificates for an audience that doesn't exist.

## Consequences

- Sign-in returns only to `https://zolvery.com/api/auth/callback` and signs out to `https://zolvery.com/`.
- The previous service worker cached nothing and used the same `/sw.js` path, so visitors move to the new app without a migration step.
- Going back to the previous site means restoring its DNS records while GitHub Pages still holds it.

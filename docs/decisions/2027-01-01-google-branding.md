# A sign-in domain of our own and prerendered pages

- **Status**: accepted. Extends [Apple and Google sign-in](2027-01-01-apple-and-google-sign-in.md) and [0051](0051-link-previews.md).
- **Date**: 2027-01-01

## Context

Google names the app on its sign-in screen only after brand verification. That needs every redirect URI on a verified domain, a home page that says what the app does and links to its privacy policy, and a policy that explains how Google data is used and shared. Cognito's default address belongs to AWS. The server sent the same empty page for every address, and checkers that run no scripts found nothing there.

## Decision

`provision.ts --domain` adds a custom Cognito domain beside the default one. The operator switches by deploying `COGNITO_DOMAIN`. On a custom domain, apps that support the sign-in handoff always use it, also with `SIGN_IN_PROVIDERS` unset, since older iOS builds open only `*.amazoncognito.com` in their web view.

The website's home page footer says what Zolvery is and why players sign in. The apps leave that line out.

A route may name a `prerender` component. The build renders it with the app's real components and slots for each combination of facts a server tells a signed-out reader, and writes `dist/prerendered.json`. The `prerender` feature reads `/api/session` and `/api/privacy` as a signed-out visitor, picks the version that fits, fills in the contact, and puts it hidden inside `#root`. The app removes it before it draws. `app.dress()` accepts several rewrites and lets each read a GET route that way.

## Alternatives

- Handling Google sign-in without Cognito: a second identity model and a migration.
- Rendering React on the server: more memory and work per request in a small container.
- A separate copy of the text for crawlers: two policies that drift apart.
- Showing the prerendered text until the app loads: it would flash and move.

## Consequences

- The build finds new on-or-off fields of `PrivacyContact` by itself. Anything else a prerendered page depends on, such as a release flag, must be added to `packages/kit/src/platform/prerender.ts`. A browser test compares the two versions of the policy.
- The build loads every web feature outside a browser, so modules must tolerate that as they load.
- `pnpm dev` serves no prerendered pages.
- `/privacy` sends about 30 KB more HTML.

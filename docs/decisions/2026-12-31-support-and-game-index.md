# A support page, a game index, and a named operator

- **Status**: accepted. Amends [0021](0021-terms-before-sharing.md) and extends [the native iPhone app](2026-12-31-native-ios-app.md).
- **Date**: 2026-12-31

## Context

App stores ask for a public support page and a privacy policy that covers the app. App Review guideline 4.7.4 asks for an index of the software an app offers, with a universal link to each. The terms named no one, and the privacy page named Aprovan Labs, while the app is published by an individual.

## Decision

`OPERATOR` in `packages/kit/src/platform/terms.ts` names who runs Zolvery for both the terms and the privacy page. The terms now cover the app, so their version rose to 5. Governing law and warranty, liability, and dispute clauses stay out.

`/support` reuses the contact from `PRIVACY_CONTACT` and the component that shows it. The home page's footer and the account page link there, which also serves the Android app, since it has no native menu.

`/games` reads `GET /api/app/catalog` everywhere, the open web included, so anyone checking the index sees exactly what the apps offer. Each entry links to the game's `path` under `/play/`, which `APP_LINKS` claims, and shows that address.

The privacy page describes the app, play inside a chat, and push tokens. APNs payloads aren't encrypted end to end, so the page separates them from web push.

## Alternatives

- A separate support contact setting: one person answers both, and two settings can drift apart.
- Listing the whole website catalog at `/games`: it would send app players to games the app leaves out.
- Wording per platform: one neutral text needs no detection and can't show the wrong platform's name.

## Consequences

- Everyone is asked to accept the terms again.
- A production site needs `PRIVACY_CONTACT` before its `/support` page goes into a store listing.
- A new kind of data collected in the app needs a change to the privacy page and to the store's privacy answers.

# Website analytics through PostHog

- **Status**: accepted. Amends [0068](0068-release-flags.md) and [voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

[0068](0068-release-flags.md) kept browsers from contacting PostHog, and [voice control](2027-01-01-voice-control.md) allowed only anonymous server totals. Neither shows how visitors find and use the website or what breaks in their browsers. Zolvery is for ages 13 and up, and its phone apps make store privacy declarations that don't cover this.

## Decision

Operators may turn on PostHog analytics, replay, and front-end monitoring for the website with `ZOLVERY_ANALYTICS`. The setting also chooses the consent model. See [the README](../../apps/server/src/analytics/README.md).

- It needs its own setting. `POSTHOG_PROJECT_TOKEN` is already used for voice totals, so deploying this code changes nothing.
- It never runs in phone apps, embeds, or pages opened from widgets. Detection errs toward staying off.
- Visitors stay anonymous. Release flags remain server-side, and flag ids never meet analytics ids.
- Addresses, events, and recorded content are allowed explicitly. Everything else is masked or dropped.
- The SDK is bundled, loaded late, and loads no remote code. The content security policy gains only `connect-src` for PostHog.

## Alternatives

- Turning on whenever the token exists: it would start collection as a side effect of voice monitoring.
- A release flag: this is a lasting setting, and the privacy page and content security policy must agree with it for every visitor.
- Identifying signed-in players: it costs more, ties behavior to accounts, and would require deletion on request.
- Proxying through our server: the server is small, and a proxy mainly defeats blockers.
- Recording inside game frames: frames are sandboxed on an opaque origin, and games show names and hidden information.

## Consequences

- New pages belong in `PAGES` in `apps/web/src/analytics/scrub.ts`. Until then they are counted as `/other`.
- Text added to the interface is masked in recordings until someone marks it `data-replay="show"`.
- Recordings show games as empty boxes.
- PostHog's toolbar is unavailable, since it loads remote code.
- Bringing analytics to the phone apps needs a new decision and updated store declarations.

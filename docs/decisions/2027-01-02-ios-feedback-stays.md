# Feedback from the iOS app stays out of the webhook

- **Status**: accepted. Amends [New feedback can go to a webhook](2027-01-02-feedback-webhook.md).
- **Date**: 2027-01-02

## Context

[The feedback webhook](2027-01-02-feedback-webhook.md) sent every new piece of feedback to an automated receiver. The operator wants feedback from the iOS app left out of that.

## Decision

- The server forwards feedback only from the website and the Android app, as `clientOf()` tells them apart for [release flags](2027-01-01-web-only-flags.md). Everything else stays with moderators. See [the README](../../apps/server/src/feedback/README.md#what-is-sent).
- Doubt keeps feedback back. iMessage and other surfaces the page can't place report `other`, and a request without a client is treated the same. Any user agent that names Zolvery or Apple's networking is refused whatever the client claims.
- One check on the server decides both delivery and the form's wording, so the iOS form says "Only moderators see this." There is no consent step.
- The privacy page describes the webhook to every reader and says that feedback from the iOS app isn't passed on.

## Alternatives

- Asking for consent in the iOS app: the operator chose to leave that feedback out.
- Refusing only clients known to be iOS: iMessage reports `other` and would have slipped through.
- Deciding in the web app: the server delivers, and pages already open would keep the old behavior.

## Consequences

- Feedback from a page that can't tell where it runs, such as one built before pages named their client, isn't forwarded. It remains at `/moderation`.
- Safari and other browsers on an iPhone count as the website.
- A caller who hides every sign of the app and claims to be a browser is treated as one.

# 0068. Release flags managed in PostHog

- **Status**: accepted. Amends [0060](0060-paid-plans.md) and [0065](0065-device-run-matches.md).
- **Date**: 2026-12-30

## Context

[0060](0060-paid-plans.md) turned paid plans on with `ZOLVERY_BILLING`, which needs a redeploy, applies to everyone at once, and stops looking after subscriptions when turned off. Aprovan has since set a [standard for feature flags](https://github.com/AprovanLabs/aprovan/blob/main/docs/feature-flags.md) across its apps.

## Decision

Release flags are declared in `apps/server/src/flags/contract.ts` and managed in PostHog. The server reads their definitions every minute and reduces each to off, some accounts and groups, or everyone. It saves the result in SQLite and answers from memory. A definition it can't follow leaves the last accepted rule in force. Without `POSTHOG_SECRET_KEY` every flag is off.

PostHog knows an account only by a random flag id that Zolvery makes when a moderator asks for one. Deleting the account deletes the mapping. Groups are worked out on the server. Browsers never contact PostHog and no events are sent. Moderators see the state of each flag on `/moderation` and can't change it there.

`zolvery-billing` replaces `ZOLVERY_BILLING`. The billing feature always loads. Webhooks, reconciliation, refunds, expiry, and cancellation on account deletion run whatever the flag says, and anyone with a live subscription can see and cancel it.

- `actor.plan` still says whether paid plans apply to an actor, so the flag isn't sent to the browser.
- While only some accounts have paid plans, their actors also carry `preview`. Rules for tables, which several players share, wait until paid plans are on for everyone. So does everything in 0065.
- Replacing offered archive days ([0062](0062-archive-backfill.md)) stops once paid plans are on for anyone.
- The privacy text about paid plans shows to those who have them, and to everyone once they are on for all or anyone has a live subscription.
- Outside development, paid plans open to everyone only with live Stripe settings and final subscription terms. Real payments are taken only then.

## Alternatives

- Switches on `/moderation`: every Aprovan app would build and secure its own.
- PostHog's SDK and per-user evaluation: it sends identifiers and events, and adds weight to a small server.

## Consequences

- A change in PostHog takes up to a minute. An open page learns of it when it next loads the session.
- A PostHog outage keeps the saved rules. Removing the key and redeploying turns every flag off.
- Turning paid plans off after selling them still leaves subscriptions charging at Stripe.
- The flag is temporary. Once paid plans have launched, it and the code path without them are removed.

# 0060. Paid plans behind a flag

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Zolvery is to stay free and without ads, with optional subscriptions paying for the parts that cost the most to run. No seller or payment account exists yet, so the code has to ship without changing the live site.

## Decision

`ZOLVERY_BILLING=1` turns paid plans on. It is off by default, and while off nothing is held back or sold.

There are two paid plans: Pro at $5 a month or $50 a year, and Max at $10 a month or $100 a year. Only Pro is sold at first. It includes every past day of the archive, where free accounts get the latest 7, and tables run on Zolvery's server with players' IP addresses kept private. Max waits for the AI features it pays for, and paid game making waits for quotas and screening. A daily limit on ranked solo matches and replays, 100 for free accounts and 300 for subscribers, guards against abuse. Today's dailies don't count. There is no free trial. Buyers may ask for a full refund within 14 days of their first payment.

One table of grants records who has which plan, whether bought or given by a moderator. Every actor carries their plan, and `can()` decides each entitlement like any other permission. An actor without a plan means billing is off.

`archive.full` replaces the placeholder access policy of [0030](0030-archive-of-daily-games.md). The free days are counted back from the latest settled day, so seven stay open in the minutes after midnight. Makers keep full access to their own games. One counter per player holds today's use of each allowance, because old replays are deleted.

Payments go through a small provider interface. The real provider is Stripe Managed Payments, where Stripe is the merchant of record and handles sales tax. Checkout and payment settings are pages Stripe hosts, which the browser navigates to, so the content security policy stays unchanged. Development servers use a pretend provider.

Webhooks are verified, handled once, and treated only as a prompt to read the subscription again from the provider. The server compares every subscription with the provider's when it starts, which covers restoring a backup, and every six hours. A plan outlasts its paid period by three days while a renewal is confirmed or retried.

Buyers see the renewal terms and agree to them before checkout. They cancel on the same page, effective at the end of the paid period. A full refund or a dispute ends the subscription at once, and so does deleting the account. Cancellations the provider refuses are kept and retried.

The Android app is consumption-only. It marks every address it opens, and the site then shows no prices or ways to buy. The iOS prototype ([0059](0059-ios-prototype.md)) is treated the same, recognized by its user agent. Embeds show nothing about plans.

## Alternatives

- Plain Stripe with Stripe Tax: cheaper, but Zolvery would register for and file sales tax itself. It remains the fallback if Managed Payments declines.
- Embedded checkout: it would loosen the content security policy.
- Applying webhook contents in order: events arrive late, twice, and out of order.
- Google Play Billing now: it costs more and needs native work for few expected buyers.

## Consequences

- Features check entitlements without knowing about payments. Later store purchases write to the same grants.
- Subscription records outlive a deleted account, detached from it. Stripe keeps the payment records.
- A subscription found for an unknown account, as after restoring an old backup, is left running and logged.
- The server refuses live Stripe keys while the subscription terms are a draft.
- Turning billing off after selling plans stops gating but leaves subscriptions charging at Stripe.
- Refunds are issued by hand in Stripe.

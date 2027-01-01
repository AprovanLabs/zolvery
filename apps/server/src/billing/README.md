# Billing

Paid plans. The [flag](../flags/README.md) `zolvery-billing` turns them on. For anyone it is off for, nothing is held back and billing routes answer 404.

- **Some accounts:** their actors carry `preview`. Table rules (`SHARED` in `billing.ts`) wait, and real payments aren't taken. Moderators can give these accounts a plan.
- **Everyone:** outside development this needs live Stripe settings and final subscription terms. Until then the flag refuses it.
- **Off again:** webhooks, reconciliation, refunds, and expiry go on. An actor with a live subscription carries `subscribed` and can still see and cancel it.

## Entitlements

`packages/kit/src/platform/billing.ts` lists the plans, `ENTITLEMENTS`, and daily `ALLOWANCES`.

- While billing is on for an actor, it carries `plan`: in routes, upgrades, `PLAYERS.get`, and `GUEST_PLAYERS.admit`. `billingOn(actor, what?)` tells whether it is on, or whether one entitlement or allowance applies.
- Ask `can(actor, 'archive.full')` or `ctx.require(...)`. With billing off these are true for everyone. With it on they need an account in good standing whose plan includes the entitlement. Makers also have `archive.full` for their own games. A refusal is a 403 with `code: 'plan'`, and `needsPlan()` tells the UI to offer an upgrade.
- `allowance(actor, kind)` is a daily limit, or null while billing is off. `billing(app).spend(actor, kind, work, refusal)` counts against it and refuses with a 429 and `code: 'limit'`. `serverMatches` covers ranked solo matches and replays. `billing(app).left(actor, kind)` says what remains. [Tables](../tables/README.md#device-run-matches) count `tableMatches`.
- `ai.credits` costs money to use, so ask `paysForAi(actor)`, which is false while billing is off. [AI help](../assist/README.md#credits) keeps the credits.
- Read an actor again with `PLAYERS.get` before relying on one held for a while.

## Grants

`billing(app)` from `core/app.ts` returns the `Billing` service, or a stand-in that is off when this feature isn't loaded. Look it up at request time or in `onStart`, and read `enabled` (on for everyone) and `anyone` each time. `grant` gives an account a plan, optionally until a time, and replaces any grant with the same `source` and `ref`. The best grant in force decides the plan. `onChange` hears changes, including grants that ran out. `holders(plan)` counts accounts. `sell(plan)` puts a plan outside `SOLD` on sale, as AI help does for Max.

The server remembers the grants of up to `BUDGET.billing.cached` players, and whether each has a live subscription, so a returning player's plan costs no query. Granting, revoking, deleting an account, and every change to a subscription forget what was remembered, and a grant past its end stops counting at once. Grants are written in transactions, and `onChange` hears of them after the commit. A test that edits these rows directly uses `rewrite()` from `auth/testing.ts`.

## Payments

`provider.ts` is what billing needs from a payment provider. `stripe.ts` implements it and `fake.ts` stands in on development servers without Stripe settings. Elsewhere, billing without Stripe settings sells nothing and only grants work, for the accounts the flag names.

- `POST /api/billing/checkout` opens a hosted checkout. Each account has one customer and at most one open checkout. The time and version of the terms the buyer agreed to are stored.
- `POST /api/billing/webhook` verifies the signature, skips events already handled, and reads the subscription again from the provider. Reconciliation forgets old events in batches.
- `POST /api/billing/confirm` does the same when the buyer returns, and `reconcile` does it for everyone at start and every six hours.
- `POST /api/billing/renew` cancels at the end of the period or resumes. `POST /api/billing/portal` opens the provider's page for payment methods and receipts.
- A full refund or a dispute ends the customer's subscription at once. So does a second live subscription for one account; refund that payment by hand.
- Deleting an account detaches its records and owes a cancellation, retried every ten minutes. Keep the Stripe settings in place even after turning billing off.
- Moderators give plans with `/api/billing/gifts/:player`.

### Setting up Stripe

1. Activate Managed Payments and create a product with an eligible tax code.
2. Add USD prices matching `OFFERS` in `packages/kit/src/platform/billing.ts`, and list `max-month` and `max-year` in `STRIPE_PRICES` to sell Max. Checkout refuses a price that differs.
3. Turn on the customer portal with payment methods, invoices, and cancellation at period end.
4. Add a webhook endpoint at `/api/billing/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.*`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, and `charge.dispute.created`.
5. Turn on emails for upcoming renewals and failed payments.
6. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICES`, and `PRIVACY_CONTACT`. A restricted key needs write access to customers, checkout sessions, subscriptions, and the portal, and read access to prices and charges.

To refund a buyer, refund the charge in full and cancel the subscription in Stripe.

### Before live payments

The subscription terms in `apps/web/src/billing/terms.tsx` are a draft. While `BILLING_TERMS_DRAFT` is true the server refuses live keys. To launch, name the seller, replace the draft with reviewed terms, fold them and the privacy text into the site's terms with a higher `TERMS_VERSION`, clear the draft flag, and release an Android build that marks its launch address.

## Web

`/plans` sells and manages plans. `<Slot name="upgrade" props={{ action }} />` explains that something comes with a paid plan and links there. `<Slot name="plan.link" props={{ action }} />` sits beside something a plan gives. It offers the least plan in `plansOnSale()` that includes `action`, or else a link to manage the plan. A `HostSource` can pass an entitlement as the last argument of `Unavailable`.

`sells()` in `apps/web/src/billing/shell.ts` decides whether purchasing may be shown. Inside the Android app and the iOS prototype, players see their plan and can cancel, with no prices or links to buy. Embeds show nothing.

## Tests

`testing.ts` has `BILLING_ON`, `billingPreview`, `billingSwitch`, and `subscribe`. Load its `flags` beside `billing`. `ZOLVERY_FLAGS=zolvery-billing` turns billing on in development. In development, `POST /api/dev/plan` with `{ plan }` sets the caller's plan. Browser tests use `billingServer()` from `e2e/billing-server.ts` or `boardsServer({ billing: true })`.

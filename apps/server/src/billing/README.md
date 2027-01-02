# Billing

Paid plans. The [flag](../flags/README.md) `zolvery-billing` turns them on. For anyone it is off for, nothing is held back and billing routes answer 404.

- **Some accounts:** their actors carry `preview`. Table rules (entitlements marked `shared`) wait, and real payments aren't taken. Moderators can give these accounts a plan.
- **Everyone:** outside development this needs live Stripe settings and final subscription terms. Until then the flag refuses it.
- **Off again:** webhooks, reconciliation, refunds, and expiry go on. An actor with a live subscription carries `subscribed` and can still see and cancel it.

## Entitlements

`ENTITLEMENTS` in `packages/kit/src/platform/entitlements.ts` is the one list of what plans give. Each entry is a `feature`, which a plan has or lacks, or an `allowance` of some amount. An entry holds its defaults for free, pro, and max, the bounds settings must keep, and the words players see. `plans.ts` beside it reads settings and answers questions about an actor.

| Entitlement                                      | Default for free, pro, max       |
| ------------------------------------------------ | -------------------------------- |
| `games.daily`                                    | No limit                         |
| `archive.days`                                   | 7, no limit, no limit            |
| `game.offline`, `game.saved`                     | Everyone, 20                     |
| `voice.play`, `voice.commands`, `voice.navigate` | Everyone, 1,500 a day, everyone  |
| `table.seek`, `table.matched`                    | Everyone, no limit               |
| `table.private`                                  | Paid plans                       |
| `table.matches`                                  | 20, 100, 100 a day               |
| `table.unhurried`                                | 20 at once                       |
| `match.ranked`                                   | 100, 300, 300 a day              |
| `game.favorites`                                 | 200                              |
| `account.photo`                                  | Everyone                         |
| `ai.credits`, `ai.daily`, `ai.drafts`            | 0, 0, 500 a month; 150 a day; 20 |

## Plan settings

The [remote setting](../flags/README.md#remote-settings) `zolvery-plans` bundles entitlements into tiers without a deploy. `readPlanConfig()` lays it over `DEFAULT_PLANS`, so name only what differs. A mistake refuses the whole value and the last good one stays.

```json
{
  "where": ["web", "ios-internal", "android-internal"],
  "featured": "pro",
  "tiers": {
    "free": {
      "grants": {
        "games.daily": 10,
        "archive.days": 7,
        "game.offline": false,
        "voice.commands": 100
      }
    },
    "pro": {
      "pitch": "For players who want more.",
      "grants": { "games.daily": null, "ai.credits": 100 }
    },
    "max": { "status": "soon", "grants": { "ai.credits": 800 } }
  },
  "dailiesCount": false,
  "upsells": { "result": false, "game.offline": "Take your games anywhere with {plan}." }
}
```

- `grants` gives `true` or `false` for a feature and a whole number for an allowance, or `null` for no limit where allowed. A higher plan can't give less. One left out gets at least what the plan below was given. `ai.credits` needs a paid plan.
- `status` is `on`, `soon` for a plan shown as coming later, or `off`. Holders keep a plan taken off sale. `pitch` is the line under its name. Prices stay in `OFFERS`, because checkout checks them against Stripe.
- `upsells` takes an entitlement or `result`. `false` keeps quiet the offers a player didn't run into. Text replaces an entitlement's offer, with `{plan}`, `{amount}`, `{count}`, `{n}`, and `{had}`.
- `where` says where optional offers and every entitlement not marked `everywhere` apply. It takes the website and internal test builds. App store builds are refused until in-app purchase exists, and there those entitlements hold nothing back.
- On the server, actors carry the settings in `plans` when they differ from the defaults. Read them with `plansOf()`.

## For clients

`GET /api/entitlements` is all a client needs. It always answers, with `on: false` while billing is off for the caller. It holds the caller's `plan` and `grants`, `usage` of the allowances that limit them, the plan in `upgrades` that gives more of each, every tier with its grants and whether the caller can `buy` it, `upsells`, and `absent` entitlements this server doesn't provide. `/api/session` carries only `plan`.

Refusals name the `entitlement` beside `code`: 403 `plan` for something missing, and 429 or 409 `limit` for an allowance used up.

## Checks

- While billing is on for an actor, it carries `plan`: in routes, upgrades, `PLAYERS.get`, and `GUEST_PLAYERS.admit`. `inForce(actor, e)` tells whether plans decide an entitlement, and `billingOn(actor, e?)` whether it holds anything back.
- Ask `can(actor, 'table.seek')` or `ctx.require(...)`. With billing off, or with the entitlement given to `free`, these are true for everyone. With it on they need an account in good standing whose plan includes the entitlement. For an allowance, `can()` asks whether the actor has any. `needsPlan()` tells the UI to offer an upgrade.
- `allowance(actor, e)` is an amount, or null for none. `allowanceFor(actor, e, game)` also heeds `makers`. `billing(app).spend(actor, e, work)` counts a daily allowance and `left(actor, e)` says what remains. A feature that counts for itself refuses with `usedUp()` or `noRoom()` from `core/http.ts`.
- `games.daily` caps the different games started in a day. `withinAllowance()` counts server-run matches, and the web app counts local ones through `POST /api/entitlements/games/:slug`, or on the device for visitors. Today's dailies count only with `dailiesCount`. Online tables and private games don't count. Local play can be had without asking, so this and `game.saved` are nudges and no protection.
- `ai.credits` costs money to use, so ask `paysForAi(actor)`, which is false while billing is off. [AI help](../assist/README.md#credits) keeps the credits.
- Read an actor again with `PLAYERS.get` before relying on one held for a while.

### Adding an entitlement

1. Add an entry to `ENTITLEMENTS`. Leave it open to everyone by default, and give a bound that exists without billing a `usual` value.
2. Enforce it on the server with `ctx.require()`, `spend()`, or `allowance()`.
3. In `onStart`, call `billing(app).provide(e, how)` with `counted` for `spend()`, `used` for a count of your own, and `on` when a flag releases it.
4. In the web app, ask `can()` or `allowance()` and use the `upgrade` slot. Refusals shown in `Problem` or an alert `Toast` offer more by themselves.

The plans page, settings, and offers follow from the entry.

## Grants

`billing(app)` from `core/app.ts` returns the `Billing` service, or a stand-in that is off when this feature isn't loaded. Look it up at request time or in `onStart`, and read `enabled` (on for everyone) and `anyone` each time. `grant` gives an account a plan, optionally until a time, and replaces any grant with the same `source` and `ref`. The best grant in force decides the plan. `onChange` hears changes, including grants that ran out. `holders(plan)` counts accounts. `provide(e, how)` says the server provides an entitlement and how its use is counted. A plan outside `SOLD` goes on sale once it gives more of a provided entitlement than the plan below, as Max does with `ai.credits`.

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

`entitle()` in `apps/web/src/app/entitlements.ts` reads `/api/entitlements` with each session that has a plan and puts the settings on the actor. `useUsage()` reads usage.

`<Slot name="upgrade" props={{ action }} />` is the one offer of a plan. Its words come from `upgradeOffer()`, which follows the settings in force. `as` picks `line`, `after` a refusal, `card`, `dialog`, `page`, or `meter`, which shows what is left of an allowance. `optional` lets settings keep it quiet. `useGate()` gives a control that opens a dialog instead, and `offersUpgrade()` tells whether to show such a control. A `HostSource` can pass an entitlement as the last argument of `Unavailable`.

`/plans` compares, sells, and manages plans and shows usage. `perks.ts` there picks the entitlements that differ between plans. `offers.tsx` holds the offers around games; the one under a result shows at most once a week. `<Slot name="plan.link" props={{ action }} />` sits beside something a plan gives. It offers a higher plan the player can buy now, or else a link to manage the plan.

`sells()` in `apps/web/src/app/shell.ts` decides whether purchasing may be shown. Inside the Android and iOS apps, players see their plan and can cancel, with no prices or links to buy. Internal test builds preview the plans without selling. Embeds show nothing.

## Tests

`testing.ts` has `BILLING_ON`, `billingWith(settings)`, `billingPreview`, `billingSwitch`, and `subscribe`. Load its `flags` beside `billing`. `ZOLVERY_FLAGS=zolvery-billing` turns billing on in development. In development, `POST /api/dev/plan` with `{ plan }` sets the caller's plan. Browser tests use `billingServer()` from `e2e/billing-server.ts` or `boardsServer({ billing: true })`.

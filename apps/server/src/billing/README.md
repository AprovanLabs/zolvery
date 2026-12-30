# Billing

Paid plans. `ZOLVERY_BILLING=1` turns them on. While it is off, nothing is held back and the site behaves as if this feature weren't there.

## Entitlements

`packages/kit/src/platform/billing.ts` lists the plans, `ENTITLEMENTS`, and daily `ALLOWANCES`.

- While billing is on, every actor carries `plan`: in routes, upgrades, `PLAYERS.get`, and `GUEST_PLAYERS.admit`. `billingOn(actor)` tells whether it is on.
- Ask `can(actor, 'archive.full')` or `ctx.require(...)`. With billing off these are true for everyone. With it on they need an account in good standing whose plan includes the entitlement. A refusal is a 403 with `code: 'plan'`, and `needsPlan()` tells the UI to offer an upgrade.
- `allowance(actor, kind)` is a daily limit, or null while billing is off. The feature that owns the limit counts against it.
- Read an actor again with `PLAYERS.get` before relying on one held for a while.

## Grants

`billing(app)` from `core/app.ts` returns the `Billing` service, or a stand-in that is off when this feature isn't loaded. Look it up at request time or in `onStart`. `grant` gives an account a plan, optionally until a time, and replaces any grant with the same `source` and `ref`. The best grant in force decides the plan. `onChange` hears changes, including grants that ran out.

## Web

`<Slot name="upgrade" props={{ action }} />` explains that something comes with a paid plan. A `HostSource` can pass an entitlement as the last argument of `Unavailable`.

## Tests

`testing.ts` has `BILLING_ON` and `subscribe`. In development, `POST /api/dev/plan` with `{ plan }` sets the caller's plan. Browser tests use `billingServer()` from `e2e/billing-server.ts` or `boardsServer({ billing: true })`.

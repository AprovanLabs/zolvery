# What paid plans include is remote config

- **Status**: accepted. Extends [0060](0060-paid-plans.md) and [0068](0068-release-flags.md).
- **Date**: 2027-01-01

## Context

Which features belong in each paid plan, and how much free players get, will change as people use Zolvery. Those choices were constants, so each change needed a deploy.

## Decision

One config, `PlanConfig` in `packages/kit/src/platform/plans.ts`, says which plans are offered, the least plan with each entitlement, and each plan's limits. The server reads it from the PostHog remote config `zolvery-plans` in the same poll as release flags. `zolvery-billing` still turns paid plans on. [Billing](../../apps/server/src/billing/README.md#plan-settings) describes the fields.

- An entitlement given to `free` is open to everyone. New gates start that way: offline play, finding players, and a daily cap on different games.
- The server attaches the config to each actor beside `plan`, so `can()` stays synchronous and the browser and server agree.
- The new gates and the quieter offers of a plan apply only on the website and in internal test builds. App store builds can't be named until in-app purchase exists. The archive, table, and AI rules that came before keep their reach.
- Prices and the set of plans stay in code, because each needs a matching price at the payment provider.
- A config with any mistake is refused whole.

## Alternatives

- A payload on `zolvery-billing`: editing plans and switching billing would be one risky edit, and plans outlive that flag.
- Settings edited by moderators in Zolvery: a second place to manage releases, with its own editor and history.
- Keeping all of paid plans out of store builds: tables are shared across platforms, and 0060 already settled how the apps treat them.

## Consequences

- The draft subscription terms point to the plans page for what a plan includes.
- The daily cap and offline gate are enforced partly in the browser, where local play happens.
- Removing a field from the config makes a saved value that uses it fall back to the defaults after a deploy.

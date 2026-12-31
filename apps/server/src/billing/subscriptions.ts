// Keeps grants in step with the subscriptions a payment provider holds.
import {
  BILLING_TERMS,
  type BillingState,
  hasAccount,
  type Interval,
  OFFERS,
  type Offer,
  type PaidPlan,
  plansPath,
  SOLD,
  type Subscription,
} from 'zolvery/platform';
import type { Players } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';
import { serializer } from '../matches/shared';
import type { Grants } from './grants';
import type { PaymentEvent, PaymentProvider, Remote } from './provider';

export const SUBSCRIPTIONS_SQL = `
CREATE TABLE billing_customers (
  customer TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  player TEXT UNIQUE,
  checkout TEXT,
  agreed INTEGER,
  terms INTEGER
);
CREATE TABLE billing_subscriptions (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  customer TEXT NOT NULL,
  player TEXT,
  plan TEXT NOT NULL,
  interval TEXT NOT NULL,
  cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  until INTEGER NOT NULL,
  paid INTEGER NOT NULL,
  renews INTEGER NOT NULL,
  agreed INTEGER,
  terms INTEGER,
  ended INTEGER,
  why TEXT
);
CREATE INDEX billing_subscriptions_player ON billing_subscriptions (player);
CREATE INDEX billing_subscriptions_customer ON billing_subscriptions (customer);
CREATE TABLE billing_owed (
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  provider TEXT NOT NULL,
  why TEXT NOT NULL,
  PRIMARY KEY (kind, ref)
);
CREATE TABLE billing_events (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
`;

interface Customer {
  customer: string;
  provider: string;
  player: string | null;
  checkout: string | null;
  agreed: number | null;
  terms: number | null;
}

interface Row {
  id: string;
  provider: string;
  customer: string;
  player: string | null;
  plan: PaidPlan;
  interval: Interval;
  cents: number;
  status: 'active' | 'late' | 'ended';
  created: number;
  until: number;
  /** The end of the last period known to be paid. */
  paid: number;
  renews: number;
}

const LIVE = "status IN ('active', 'late')";

/** What is owed to the provider: ending a subscription, or everything a customer has. */
type Owed = 'subscription' | 'customer' | 'checkout';

export const owe = (store: Store, provider: string, kind: Owed, ref: string, why: string) =>
  void store.run(
    'INSERT INTO billing_owed (kind, ref, provider, why) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    kind,
    ref,
    provider,
    why,
  );

/**
 * Detaches a deleted account from its billing records and owes the end of
 * whatever it pays for. Runs inside the deleting transaction.
 */
export function detach(store: Store, player: string) {
  const c = store.get<Customer>('SELECT * FROM billing_customers WHERE player = ?', player);
  if (c) {
    if (c.checkout) owe(store, c.provider, 'checkout', c.checkout, 'deleted');
    owe(store, c.provider, 'customer', c.customer, 'deleted');
    store.run(
      'UPDATE billing_customers SET player = NULL, checkout = NULL WHERE player = ?',
      player,
    );
  }
  store.run('UPDATE billing_subscriptions SET player = NULL WHERE player = ?', player);
}

const view = (r: Row): Subscription => ({
  plan: r.plan,
  interval: r.interval,
  cents: r.cents,
  status: r.status as Subscription['status'],
  until: r.status === 'late' ? r.paid : r.until,
  renews: !!r.renews,
});

export function createSubscriptions({
  store,
  players,
  grants,
  provider,
  origin,
  now = () => Date.now(),
  sold = (plan) => SOLD.includes(plan),
}: {
  store: Store;
  players: Players;
  grants: Grants;
  provider: PaymentProvider;
  origin: string;
  now?: () => number;
  /** Whether a plan is on sale. */
  sold?: (plan: PaidPlan) => boolean;
}) {
  const source = provider.name;
  const one = serializer();
  let closed = false;
  // Asked on every request while paid plans are off, so kept in memory.
  const count = () =>
    !!store.get(
      `SELECT 1 FROM billing_subscriptions WHERE provider = ? AND player IS NOT NULL AND ${LIVE} LIMIT 1`,
      source,
    );
  let any = count();
  const recount = () => {
    any = count();
  };

  const customerOf = (player: string) =>
    store.get<Customer>(
      'SELECT * FROM billing_customers WHERE player = ? AND provider = ?',
      player,
      source,
    );
  const customer = (id: string) =>
    store.get<Customer>('SELECT * FROM billing_customers WHERE customer = ?', id);
  const row = (id: string) =>
    store.get<Row>('SELECT * FROM billing_subscriptions WHERE id = ?', id);
  const current = (player: string) =>
    store.get<Row>(
      `SELECT * FROM billing_subscriptions WHERE player = ? AND provider = ? AND ${LIVE}
       ORDER BY created, id LIMIT 1`,
      player,
      source,
    );
  const offers = () => OFFERS.filter((o) => sold(o.plan) && provider.sells(o));

  function finish(id: string, why: string | null) {
    store.run(
      "UPDATE billing_subscriptions SET status = 'ended', renews = 0, ended = coalesce(ended, ?), why = coalesce(why, ?) WHERE id = ?",
      now(),
      why,
      id,
    );
    grants.end(source, id);
  }

  /** Records what the provider says about one subscription. */
  function apply(s: Remote) {
    if (closed || s.status === 'pending') return;
    store.tx(() => {
      const before = row(s.id);
      if (s.status === 'ended') {
        if (before && before.status !== 'ended') finish(s.id, null);
        return;
      }
      if (!s.offer) return;
      let c = customer(s.customer);
      if (!c) {
        const who = s.player ? players.get(s.player) : null;
        if (!who || !hasAccount(who)) {
          // Perhaps bought after the backup this server was restored from.
          console.warn(`Billing: subscription ${s.id} belongs to no known account`);
          return;
        }
        if (store.get('SELECT 1 FROM billing_customers WHERE player = ?', who.id)) {
          console.warn(`Billing: subscription ${s.id} has a second customer`);
          return;
        }
        store.run(
          'INSERT INTO billing_customers (customer, provider, player) VALUES (?, ?, ?)',
          s.customer,
          source,
          who.id,
        );
        c = customer(s.customer)!;
      }
      if (c.player === null) {
        owe(store, source, 'subscription', s.id, 'deleted');
        return;
      }
      const paid = s.status === 'active' ? s.until : (before?.paid ?? s.from);
      store.run(
        `INSERT INTO billing_subscriptions
           (id, provider, customer, player, plan, interval, cents, status, created, until, paid, renews, agreed, terms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET plan = excluded.plan, interval = excluded.interval,
           cents = excluded.cents, status = excluded.status, until = excluded.until,
           paid = excluded.paid, renews = excluded.renews, ended = NULL, why = NULL`,
        s.id,
        source,
        s.customer,
        c.player,
        s.offer.plan,
        s.offer.interval,
        s.offer.cents,
        s.status,
        s.created,
        s.until,
        paid,
        s.renews ? 1 : 0,
        c.agreed,
        c.terms,
      );
      // The oldest subscription stays.
      const extra = store
        .all<{ id: string }>(
          `SELECT id FROM billing_subscriptions WHERE player = ? AND provider = ? AND ${LIVE}
           ORDER BY created, id`,
          c.player,
          source,
        )
        .slice(1);
      for (const { id } of extra) {
        console.error(`Billing: ending duplicate subscription ${id}. Refund its payment.`);
        owe(store, source, 'subscription', id, 'duplicate');
        finish(id, 'duplicate');
      }
      if (store.get("SELECT 1 FROM billing_owed WHERE kind = 'subscription' AND ref = ?", s.id)) {
        finish(s.id, null);
        return;
      }
      const until = s.renews || s.status === 'late' ? paid + BUDGET.billing.graceMs : paid;
      if (until > now())
        grants.service.grant({ player: c.player, plan: s.offer.plan, source, ref: s.id, until });
      else grants.end(source, s.id);
    });
    recount();
  }

  /** Reads a subscription afresh, so the order of events doesn't matter. */
  const sync = (id: string) =>
    one(`s:${id}`, async () => {
      const s = await provider.get(id);
      if (closed) return;
      if (s) apply(s);
      else if (row(id)) {
        store.tx(() => finish(id, 'missing'));
        recount();
      }
    });

  async function settle({ kind, ref, why }: { kind: Owed; ref: string; why: string }) {
    if (kind === 'checkout') {
      const made = await provider.close(ref);
      if (made) owe(store, source, 'subscription', made, why);
    } else if (kind === 'customer') {
      for await (const s of provider.live(ref)) owe(store, source, 'subscription', s.id, why);
    } else {
      await one(`s:${ref}`, async () => {
        await provider.end(ref);
        store.tx(() => finish(ref, why));
        recount();
      });
    }
    store.run('DELETE FROM billing_owed WHERE kind = ? AND ref = ?', kind, ref);
  }

  async function payOwed() {
    // Checkouts and customers come first, since they lead to subscriptions.
    for (const kind of ['checkout', 'customer', 'subscription']) {
      const owed = store.all<{ kind: Owed; ref: string; why: string }>(
        'SELECT kind, ref, why FROM billing_owed WHERE provider = ? AND kind = ? LIMIT 200',
        source,
        kind,
      );
      for (const o of owed) {
        if (closed) return;
        try {
          await settle(o);
        } catch (e) {
          console.error(`Billing: couldn't end ${o.ref} yet`, e);
          return;
        }
      }
    }
  }
  let paying: Promise<void> | null = null;
  let again = false;
  /** Ends what is owed. Failures wait for the next try. */
  function pay(): Promise<void> {
    if (paying) {
      again = true;
      return paying;
    }
    paying = (async () => {
      do {
        again = false;
        await payOwed();
      } while (again && !closed);
    })()
      .catch((e) => console.error(e))
      .finally(() => {
        paying = null;
      });
    return paying;
  }

  /** Closes the customer's checkout and takes in any subscription it made. */
  async function closeCheckout(c: Customer) {
    if (!c.checkout) return;
    const made = await provider.close(c.checkout);
    if (made) await sync(made);
    store.run('UPDATE billing_customers SET checkout = NULL WHERE customer = ?', c.customer);
  }

  const need = (player: string) => {
    const r = current(player);
    if (!r) throw new HttpError(404, "You don't have a subscription");
    return r;
  };

  let reconciling: Promise<void> | null = null;
  async function compare() {
    await pay();
    const seen = new Set<string>();
    for await (const s of provider.live()) {
      if (closed) return;
      seen.add(s.id);
      // A listed copy may be older than what an event just applied.
      const r = row(s.id);
      const same =
        r &&
        r.status === s.status &&
        r.until === s.until &&
        !!r.renews === s.renews &&
        r.plan === s.offer?.plan &&
        r.cents === s.offer?.cents &&
        grants.has(source, s.id);
      if (!same) await sync(s.id);
    }
    const unseen = store.all<{ id: string }>(
      `SELECT id FROM billing_subscriptions WHERE provider = ? AND ${LIVE}`,
      source,
    );
    for (const { id } of unseen) {
      if (closed) return;
      if (!seen.has(id)) await sync(id);
    }
    await pay();
    store.run('DELETE FROM billing_events WHERE at < ?', now() - BUDGET.billing.eventsMs);
  }

  return {
    offers,
    sync,
    pay,
    /** Whether anyone has a live subscription. */
    any: () => any,
    recount,
    /** Whether this player has one. */
    has: (player: string) => any && !!current(player),
    state(player: string | null): Omit<BillingState, 'plan' | 'gift'> {
      const r = player ? current(player) : undefined;
      return {
        offers: offers(),
        subscription: r ? view(r) : null,
        portal: !provider.pretend && !!player && !!customerOf(player),
        ...(provider.pretend ? { pretend: true as const } : {}),
      };
    },

    checkout: (player: string, offer: Offer, next?: string) =>
      one(`p:${player}`, async () => {
        let c = customerOf(player);
        if (c) await closeCheckout(c);
        if (current(player)) throw new HttpError(409, 'You already have a subscription');
        if (!c) {
          const id = await provider.customer(player);
          if (!players.get(player)) throw new HttpError(404, 'That account was not found');
          store.run('DELETE FROM billing_customers WHERE player = ?', player);
          store.run(
            'INSERT INTO billing_customers (customer, provider, player) VALUES (?, ?, ?)',
            id,
            source,
            player,
          );
          c = customer(id)!;
        }
        const made = await provider.checkout({
          player,
          customer: c.customer,
          offer,
          done: origin + plansPath(next, { done: '1' }),
          back: origin + plansPath(next),
          expires: now() + BUDGET.billing.checkoutMs,
        });
        const kept = store.run(
          'UPDATE billing_customers SET checkout = ?, agreed = ?, terms = ? WHERE customer = ? AND player = ?',
          made.id,
          now(),
          BILLING_TERMS,
          c.customer,
          player,
        );
        if (!kept.changes) {
          // The account was deleted meanwhile.
          owe(store, source, 'checkout', made.id, 'deleted');
          void pay();
          throw new HttpError(404, 'That account was not found');
        }
        return made.to;
      }),

    /** Takes in a payment the buyer just returned from. */
    confirm: (player: string) =>
      one(`p:${player}`, async () => {
        const c = customerOf(player);
        if (!c) return;
        const ids = new Set<string>();
        const had = current(player);
        if (had) ids.add(had.id);
        for await (const s of provider.live(c.customer)) ids.add(s.id);
        for (const id of ids) await sync(id);
        if (current(player))
          store.run('UPDATE billing_customers SET checkout = NULL WHERE customer = ?', c.customer);
      }),

    async portal(player: string, next?: string) {
      const c = customerOf(player);
      if (!c) throw new HttpError(404, "You don't have a subscription");
      return provider.portal(c.customer, origin + plansPath(next, { back: '1' }));
    },

    renew: (player: string, renews: boolean) =>
      one(`p:${player}`, async () => {
        const { id } = need(player);
        await one(`s:${id}`, async () => apply(await provider.renew(id, renews)));
      }),

    async handle({ id, news }: PaymentEvent) {
      if (news.kind === 'other') return;
      if (store.get('SELECT 1 FROM billing_events WHERE id = ?', id)) return;
      if (news.kind === 'subscription') await sync(news.id);
      else {
        const charge = await provider.charge(news.charge);
        if (charge?.customer && customer(charge.customer))
          // A charge from before this subscription began paid for an earlier one.
          for await (const s of provider.live(charge.customer))
            if (s.offer && s.created <= charge.at + 60_000)
              owe(store, source, 'subscription', s.id, news.why);
      }
      store.run(
        'INSERT INTO billing_events (id, at) VALUES (?, ?) ON CONFLICT DO NOTHING',
        id,
        now(),
      );
      await pay();
    },

    /** Compares every subscription with the provider's. */
    reconcile() {
      reconciling ??= compare().finally(() => {
        reconciling = null;
      });
      return reconciling;
    },

    async close() {
      closed = true;
      await Promise.allSettled([paying, reconciling]);
    },
  };
}
export type Subscriptions = ReturnType<typeof createSubscriptions>;

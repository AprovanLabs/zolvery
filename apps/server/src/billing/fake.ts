// Pretend payments for development and tests. Nothing leaves this machine.
import { randomUUID } from 'node:crypto';
import { offerOf, PLANS_PATH } from 'zolvery/platform';
import type { Store } from '../core/store';
import {
  type CheckoutRequest,
  type News,
  type PaymentProvider,
  type Remote,
  sign,
  verified,
} from './provider';

export const FAKE_SQL = `
CREATE TABLE billing_fake (id TEXT PRIMARY KEY, data TEXT NOT NULL);
`;

export const FAKE_PATH = `${PLANS_PATH}/test`;

interface FakeCheckout extends CheckoutRequest {
  state: 'open' | 'closed' | 'paid';
  subscription: string | null;
}

const local = (url: string) => {
  const u = new URL(url);
  return u.pathname + u.search;
};

export function fakeProvider(store: Store, now = () => Date.now()) {
  const secret = randomUUID();
  const id = (kind: string) => `${kind}_${randomUUID()}`;
  const read = async <T>(key: string): Promise<T | null> => {
    const r = await store.get<{ data: string }>('SELECT data FROM billing_fake WHERE id = ?', key);
    return r ? JSON.parse(r.data) : null;
  };
  const write = async (key: string, data: unknown) => {
    await store.run(
      'INSERT INTO billing_fake (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data',
      key,
      JSON.stringify(data),
    );
  };
  const change = async (key: string, more: Partial<Remote>) => {
    const s = { ...(await read<Remote>(key))!, ...more };
    await write(key, s);
    return s;
  };

  const provider: PaymentProvider = {
    name: 'fake',
    pretend: true,
    sells: () => true,
    customer: async (player) => `cus_${player}`,
    async checkout(r) {
      const key = id('cs');
      await write(key, { ...r, state: 'open', subscription: null } satisfies FakeCheckout);
      return { id: key, to: `${FAKE_PATH}/${key}` };
    },
    async close(key) {
      const c = await read<FakeCheckout>(key);
      if (c?.state === 'open') await write(key, { ...c, state: 'closed' });
      return c?.subscription ?? null;
    },
    portal: async (_, back) => local(back),
    get: async (key) => (key.startsWith('sub_') ? await read<Remote>(key) : null),
    async *live(customer) {
      const rows = await store.all<{ data: string }>(
        "SELECT data FROM billing_fake WHERE substr(id, 1, 4) = 'sub_'",
      );
      for (const r of rows) {
        const s: Remote = JSON.parse(r.data);
        if (s.status !== 'ended' && (!customer || s.customer === customer)) yield s;
      }
    },
    renew: async (key, renews) => change(key, { renews }),
    end: async (key) => {
      if (await read(key)) await change(key, { status: 'ended' });
    },
    charge: async (key) => read(key),
    event: (raw, headers) => verified(secret, raw, headers),
  };

  return Object.assign(provider, {
    change,
    /** An open checkout of this player. */
    async opened(key: string, player: string) {
      const c = key.startsWith('cs_') ? await read<FakeCheckout>(key) : null;
      return c?.state === 'open' && c.player === player && c.expires > now()
        ? { offer: c.offer, back: local(c.back) }
        : null;
    },
    /** Pays for a checkout and returns the subscription and where to go next. */
    async pay(key: string) {
      const c = (await read<FakeCheckout>(key))!;
      const sub = id('sub');
      const from = now();
      const end = new Date(from);
      if (c.offer.interval === 'year') end.setUTCFullYear(end.getUTCFullYear() + 1);
      else end.setUTCMonth(end.getUTCMonth() + 1);
      const s: Remote = {
        id: sub,
        customer: c.customer,
        player: c.player,
        offer: offerOf(c.offer.id)!,
        status: 'active',
        created: from,
        from,
        until: end.getTime(),
        renews: true,
      };
      await write(sub, s);
      await write(key, { ...c, state: 'paid', subscription: sub });
      return { id: sub, to: local(c.done) };
    },
    /** Records a charge and returns its id. */
    async charged(customer: string, at = now()) {
      const key = id('ch');
      await write(key, { customer, at });
      return key;
    },
    /** A signed webhook. */
    webhook(news: News, event = id('evt')) {
      const raw = JSON.stringify({ id: event, news });
      return { raw, headers: { 'stripe-signature': sign(secret, raw) } };
    },
  });
}
export type FakeProvider = ReturnType<typeof fakeProvider>;

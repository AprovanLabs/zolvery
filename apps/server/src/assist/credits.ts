// AI credits for each paying account. The balance is the sum of entries that
// are only ever added. A ledger of its own caps what all accounts cost together.
import { type Credits, DEFAULT_PLANS, grantedBy } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { HttpError, usedUp } from '../core/http';
import { createLedger, ledgerSql, type Shortfall, type Wallet } from '../core/ledger';
import * as sequential from '../core/seq';
import type { Store } from '../core/store';

/** Micro-dollars in one credit. */
export const CREDIT = 5000;
export const toCredits = (micros: number) => Math.ceil(micros / CREDIT);

export const CREDITS_SQL = `
CREATE TABLE assist_accounts (
  player TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  since INTEGER NOT NULL,
  adult INTEGER
);
CREATE TABLE assist_credits (
  id INTEGER PRIMARY KEY,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  period INTEGER NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('grant', 'spend', 'refund', 'expire')),
  amount INTEGER NOT NULL,
  ref TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX assist_credits_player ON assist_credits (player, period);
CREATE INDEX assist_credits_ref ON assist_credits (ref);
${ledgerSql('assistpaid')}`;

/** The same day `n` months after `from`, or that month's last day. */
function monthsAfter(from: number, n: number) {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/** The month of credits `t` falls in, counted from `since`. */
export function periodOf(since: number, t: number) {
  const [a, b] = [new Date(since), new Date(t)];
  let n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  n = Math.max(0, n);
  if (n > 0 && monthsAfter(since, n) > t) n--;
  return { start: monthsAfter(since, n), end: monthsAfter(since, n + 1) };
}

/** The ref of a later step of request `ref`, whose credits can come back on their own. */
export const stepOf = (ref: string, step: string) => `${ref}/${step}`;

/** Why credits for a request may come back. */
export type Outcome = 'ok' | 'failed' | 'broken';

/** Credits an account gets each month and may spend each day. */
export interface CreditPlan {
  month: number;
  day: number;
}
const USUAL: CreditPlan = {
  month: grantedBy(DEFAULT_PLANS, 'max', 'ai.credits')!,
  day: grantedBy(DEFAULT_PLANS, 'max', 'ai.daily')!,
};

/** Refuses work an account's credits can't pay for. */
export async function shortOfCredits(
  short: Shortfall,
  refusal: Record<Shortfall, string>,
  credits: () => Promise<Credits>,
) {
  if (short === 'all') return new HttpError(429, refusal.all, 'limit');
  if (short === 'balance') return usedUp('ai.credits', 0, refusal.balance);
  return usedUp('ai.daily', (await credits()).day);
}

export async function createCredits(
  store: Store,
  o: {
    cap: () => Promise<number>;
    refunds: number;
    now?: () => number;
    /** What the account's plan gives. A change to `month` applies from the next grant. */
    plan?: (player: string) => Promise<CreditPlan>;
  },
) {
  const now = o.now ?? Date.now;
  // Calls in progress. Their number is bounded by the requests running at once.
  const holds = new Map<number, { owner: string; most: number; typical: number; ref: string }>();
  const ledger = await createLedger(store, now, {
    name: 'assistpaid',
    cap: o.cap,
    owner: 'account',
    ownerValue: '?',
    allows: async () => true,
    // Charged in the transaction that settles the call, so a retry charges once.
    async settled(id, cost) {
      const h = holds.get(id);
      if (!h) return;
      store.afterCommit(() => holds.delete(id));
      await guard(h.owner);
      if (!(await store.get('SELECT 1 FROM players WHERE id = ?', h.owner))) return;
      const b = await balance(h.owner);
      // Nobody is charged past their balance or the day's limit.
      const charge = Math.min(cost ?? Math.ceil(h.typical), b.today);
      if (charge > 0) await add(h.owner, b.start, 'spend', -charge, h.ref);
    },
  });
  /** Every entry for one account is written under this. */
  const guard = (player: string) => store.guard(`credits:${player}`);

  const account = async (player: string) => {
    await store.run(
      'INSERT INTO assist_accounts (player, since) VALUES (?, ?) ON CONFLICT DO NOTHING',
      player,
      now(),
    );
    return (await store.get<{ since: number; adult: number | null }>(
      'SELECT since, adult FROM assist_accounts WHERE player = ?',
      player,
    ))!;
  };
  const add = async (player: string, period: number, kind: string, amount: number, ref?: string) =>
    store.run(
      'INSERT INTO assist_credits (player, period, day, kind, amount, ref, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      player,
      period,
      platformDay(now()),
      kind,
      amount,
      ref ?? null,
      now(),
    );
  const sum = async (where: string, ...p: (string | number)[]) =>
    (await store.get<{ n: number }>(
      `SELECT coalesce(sum(amount), 0) AS n FROM assist_credits WHERE ${where}`,
      ...p,
    ))!.n;

  /** This month's balance in micro-dollars, granting it the first time it is asked for. */
  const balance = async (player: string) =>
    store.tx(async () => {
      await guard(player);
      const gives = (await o.plan?.(player)) ?? USUAL;
      const day = gives.day * CREDIT;
      const t = now();
      const { start, end } = periodOf((await account(player)).since, t);
      if (
        !(await store.get(
          'SELECT 1 FROM assist_credits WHERE player = ? AND period = ?',
          player,
          start,
        ))
      ) {
        const old = await store.get<{ period: number }>(
          'SELECT period FROM assist_credits WHERE player = ? ORDER BY period DESC LIMIT 1',
          player,
        );
        const left = old && (await sum('player = ? AND period = ?', player, old.period));
        if (old && left) await add(player, old.period, 'expire', -left);
        await add(player, start, 'grant', gives.month * CREDIT);
      }
      const used = -(await sum(
        "player = ? AND period = ? AND day = ? AND kind IN ('spend', 'refund')",
        player,
        start,
        platformDay(t),
      ));
      const left = Math.max(0, await sum('player = ? AND period = ?', player, start));
      const month = await sum("player = ? AND period = ? AND kind = 'grant'", player, start);
      return {
        start,
        end,
        left,
        used: Math.max(0, used),
        today: Math.max(0, Math.min(left, day - used)),
        month: Math.floor(month / CREDIT),
        day: gives.day,
      };
    });

  async function short(owner: string, most: number, typical = most): Promise<Shortfall | null> {
    const b = await balance(owner);
    const need = Math.max(typical, CREDIT);
    if (b.left < need) return 'balance';
    if (b.today < need) return 'share';
    return ledger.short(owner, most);
  }

  const wallet: Wallet = {
    async short(owner, most, typical) {
      await ledger.flush();
      return short(owner, most, typical);
    },
    async reserve(owner, most, typical = most, ref = '') {
      await ledger.prepare();
      return store.tx(async () => {
        await guard(owner);
        // A repair or a later step belongs to a request already begun, so only the shared cap can stop it.
        const begun = !!ref && (await sum("ref = ? AND kind = 'spend'", ref.split('/')[0])) < 0;
        if (!begun && (await short(owner, most, typical))) return null;
        const id = await ledger.reserve(owner, most);
        if (id !== null) store.afterCommit(() => holds.set(id, { owner, most, typical, ref }));
        return id;
      });
    },
    async settle(id, cost) {
      await ledger.settle(id, cost);
      holds.delete(id);
    },
  };

  const spentOn = async (ref: string) => 0 - (await sum('ref = ?', ref));
  const refund = async (ref: string) => {
    const r = await store.get<{ player: string; period: number }>(
      'SELECT player, period FROM assist_credits WHERE ref = ? LIMIT 1',
      ref,
    );
    const back = await spentOn(ref);
    if (r && back > 0) await add(r.player, r.period, 'refund', back, ref);
  };

  return {
    ...wallet,
    spend: async () => ledger.spend(),
    /** Detaches a deleted account from the shared ledger. Its credits go with the account. */
    forget: async (player: string) => {
      await store.run("UPDATE assistpaid_spend SET account = '' WHERE account = ?", player);
    },
    async credits(player: string): Promise<Credits> {
      await ledger.flush();
      const b = await balance(player);
      return {
        left: Math.floor(b.left / CREDIT),
        month: b.month,
        today: Math.floor(b.today / CREDIT),
        day: b.day,
        renewsAt: b.end,
      };
    },
    /** Credits spent today. */
    async spentToday(player: string) {
      await ledger.flush();
      return toCredits((await balance(player)).used);
    },
    adult: async (player: string) =>
      !!(await store.get(
        'SELECT 1 FROM assist_accounts WHERE player = ? AND adult IS NOT NULL',
        player,
      )),
    async confirm(player: string) {
      await account(player);
      await store.run(
        'UPDATE assist_accounts SET adult = coalesce(adult, ?) WHERE player = ?',
        now(),
        player,
      );
    },
    /**
     * Ends a request and returns the credits it cost. Failures on Zolvery's
     * side are always refunded, and unusable answers a few times a day.
     */
    async finish(player: string, ref: string, outcome: Outcome): Promise<number> {
      await ledger.flush();
      return store.tx(async () => {
        await guard(player);
        if (outcome === 'broken') await refund(ref);
        else if (outcome === 'failed') {
          const { n } = (await store.get<{ n: number }>(
            "SELECT count(*) AS n FROM assist_credits WHERE player = ? AND day = ? AND kind = 'refund'",
            player,
            platformDay(now()),
          ))!;
          if (n < o.refunds) await refund(ref);
        }
        return toCredits(await spentOn(ref));
      });
    },
    /** Credits several refs cost together. */
    async cost(...refs: string[]) {
      await ledger.flush();
      return toCredits(await sequential.reduce(refs, async (n, r) => n + (await spentOn(r)), 0));
    },
  };
}

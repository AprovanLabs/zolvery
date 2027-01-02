// What the player's plan gives, as `/api/entitlements` tells it. Ask `can()` and
// `allowance()` about the session's actor, and offer more through the `upgrade` slot.
import { useState, useSyncExternalStore } from 'react';
import {
  type Actor,
  type Allowance,
  type AllowanceUsage,
  type Entitlement,
  type Entitlements,
  isEntitlement,
  moreWithPlan,
  needsPlan,
  plansFrom,
  type Session,
  type Upsell,
  upgradeOffer,
  upsellOn,
} from 'zolvery/platform';
import { api, onRefusal, useSession } from './api';
import { previews } from './shell';

const FRESH_MS = 3000;

let held: { who: string | null; at: number; e: Entitlements } | null = null;
let asking: Promise<Entitlements | null> | null = null;
const listeners = new Set<() => void>();

function keep(who: string | null, e: Entitlements) {
  held = { who, at: Date.now(), e };
  for (const l of listeners) l();
}

const valid = (e: Entitlements | null | undefined): e is Entitlements =>
  !!e && Array.isArray(e.tiers) && Array.isArray(e.absent) && !!e.usage;

/** Reads the session with the plans in force on its actor. */
export async function entitle(s: Session): Promise<Session> {
  const { actor } = s;
  if (s.offline) return s;
  if (actor.plan === undefined) {
    held = null;
    return s;
  }
  let e = await api<Entitlements>('/entitlements').catch(() => null);
  // The last answer serves until the next one arrives.
  if (!valid(e)) e = held?.who === actor.id ? held.e : null;
  if (!e?.on) {
    held = null;
    return s;
  }
  keep(actor.id, e);
  return { ...s, actor: { ...actor, plans: plansFrom(e) } };
}

/** The entitlements last heard, or null while paid plans are off. */
export const entitlements = () => held?.e ?? null;

/** Asks again, unless the last answer is fresh. */
export function renewEntitlements(): Promise<Entitlements | null> {
  if (!held || Date.now() - held.at < FRESH_MS) return Promise.resolve(entitlements());
  const who = held.who;
  asking ??= api<Entitlements>('/entitlements')
    .then(
      (e) => {
        if (held?.who === who && valid(e) && e.on) keep(who, e);
        return entitlements();
      },
      () => entitlements(),
    )
    .finally(() => {
      asking = null;
    });
  return asking;
}

/** Records newer use of one allowance. */
export function noteUsage(a: Allowance, u: AllowanceUsage) {
  if (held) keep(held.who, { ...held.e, usage: { ...held.e.usage, [a]: u } });
}

const watch = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useEntitlements = () => useSyncExternalStore(watch, entitlements, () => null);

/** How much of an allowance is used, when the server counts it for this player. */
export const useUsage = (a: Allowance): AllowanceUsage | null =>
  useEntitlements()?.usage[a] ?? null;

/**
 * Whether an optional offer of more of `e` shows here. Use it to decide whether to
 * show a way into something the player's plan lacks.
 */
export const offersUpgrade = (actor: Actor, e: Entitlement, at: Upsell = e) =>
  isEntitlement(e) &&
  previews() &&
  moreWithPlan(actor, e) &&
  upsellOn(actor, at) &&
  upsellOn(actor, upgradeOffer(actor, e).what) &&
  !!upgradeOffer(actor, e).plan;

/** A way into something the player's plan lacks, which opens an offer instead. */
export function useGate(e: Entitlement) {
  const { actor } = useSession();
  const [asking, setAsking] = useState(false);
  const locked = needsPlan(actor, e);
  return {
    locked,
    /** Whether the way in shows at all. */
    shown: !locked || offersUpgrade(actor, e),
    ask: () => setAsking(true),
    /** Props for the `upgrade` slot while the offer is open. */
    offer:
      locked && asking
        ? { action: e, as: 'dialog' as const, optional: true, onClose: () => setAsking(false) }
        : null,
  };
}

const refusals = new Map<string, Entitlement>();
/** Remembers that these words refuse for want of `e`, so `Problem` and `Toast` offer more. */
export function noteRefusal(words: string, e: Entitlement) {
  refusals.delete(words);
  refusals.set(words, e);
  if (refusals.size > 20) refusals.delete(refusals.keys().next().value!);
  return words;
}
export const refusedFor = (words: unknown) =>
  typeof words === 'string' ? refusals.get(words) : undefined;

for (const code of ['plan', 'limit'] as const)
  onRefusal(code, async (f) => {
    if (f.entitlement) noteRefusal(f.message, f.entitlement);
    return false;
  });

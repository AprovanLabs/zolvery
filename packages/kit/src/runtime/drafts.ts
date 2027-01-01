// Work a player has begun but not sent, such as a drawing. Frames have no
// storage, so the host keeps it on the device until the match ends.
import type { Json, Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';
import { isObject, isText } from './check';
import type { MatchHost } from './host';

export const DRAFTS = 'drafts';

/** Most drafts kept for one seat, characters in one and in all, and in a name or key. */
export const DRAFT_LIMITS = { count: 8, chars: 14_000, total: 32_000, name: 120 } as const;

/** One unsent draft. `key` says which round or position it belongs to. */
export interface Draft {
  name: string;
  key: string | number;
  value: Json;
}

const sizeOf = (d: Draft) => JSON.stringify(d).length;

/** A draft as given, or null when it isn't one or is too large. */
export function readDraft(given: unknown): Draft | null {
  if (!isObject(given)) return null;
  const { name, key, value } = given;
  if (!isText(name, DRAFT_LIMITS.name) || value === undefined || value === null) return null;
  if (!(typeof key === 'number' && Number.isFinite(key)) && typeof key !== 'string') return null;
  if (String(key).length > DRAFT_LIMITS.name) return null;
  const draft = { name, key, value } as Draft;
  try {
    return sizeOf(draft) <= DRAFT_LIMITS.chars ? draft : null;
  } catch {
    return null;
  }
}

/** `drafts` with the one named `name` replaced, or dropped when `draft` is null. The oldest give way. */
export function putDraft(drafts: readonly Draft[], name: string, draft: Draft | null): Draft[] {
  const rest = drafts.filter((d) => d.name !== name);
  if (!draft) return rest;
  const out = [draft, ...rest].slice(0, DRAFT_LIMITS.count);
  let used = 0;
  return out.filter((d) => {
    used += sizeOf(d);
    return used <= DRAFT_LIMITS.total;
  });
}

/** Only the valid drafts of a stored list. */
export function draftsOf(given: unknown): Draft[] {
  if (!Array.isArray(given)) return [];
  let out: Draft[] = [];
  for (const g of given.slice(0, DRAFT_LIMITS.count).reverse()) {
    const d = readDraft(g);
    if (d) out = putDraft(out, d.name, d);
  }
  return out;
}

/** Where a host keeps drafts between visits. */
export interface DraftStore {
  read(id: string): unknown;
  /** An empty list forgets them. */
  write(id: string, drafts: Draft[]): void;
}

/**
 * Keeps the drafts of one frame. Hosts without an `id` and spectators keep
 * none. `inputs` adds them for the frame, `bridge` answers its changes, and
 * `follow` forgets them once the match is over.
 */
export function draftsFor(host: MatchHost, store: DraftStore) {
  const { me, result, run } = host.get();
  const id = host.id && me !== null && !result && !run ? `${host.id}.${me}` : null;
  let held = id ? draftsOf(store.read(id)) : [];
  let open = !!id;
  return {
    inputs: (inputs: Record<string, unknown>) => (id ? { ...inputs, [DRAFTS]: held } : inputs),
    bridge:
      (next: BridgeCall): BridgeCall =>
      (namespace, operation, args) => {
        if (namespace !== BRIDGE_NAMESPACE || operation !== DRAFTS)
          return next(namespace, operation, args);
        if (!id || !open) return { ok: false, reason: 'No drafts are kept here' } satisfies Outcome;
        const name = args?.name;
        if (!isText(name, DRAFT_LIMITS.name))
          return { ok: false, reason: 'Invalid draft' } satisfies Outcome;
        const draft = args.value === null ? null : readDraft(args);
        if (!draft && args.value !== null)
          return { ok: false, reason: 'Invalid draft' } satisfies Outcome;
        if (!draft && !held.some((d) => d.name === name)) return { ok: true } satisfies Outcome;
        held = putDraft(held, name, draft);
        store.write(id, held);
        return { ok: true } satisfies Outcome;
      },
    follow() {
      if (!id || !open || !host.get().result) return;
      open = false;
      held = [];
      store.write(id, []);
    },
  };
}

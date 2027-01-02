// Work a player has begun but not sent, such as a drawing. Frames have no
// storage, so the host keeps it on the device until the match ends.
import type { Json, Outcome } from '../api';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';
import { isObject, isText } from './check';
import type { MatchHost } from './host';

export const DRAFTS = 'drafts';

/**
 * The draft through which a frame tells what plays beside it that it holds a
 * finished round on screen. It lives only as long as that frame.
 */
export const RECAP = '~recap';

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

/** The drafts of one match on this page, shared by its frame and whatever else plays it. */
interface Shared {
  id: string | null;
  store: DraftStore;
  held: Draft[];
  open: boolean;
  /** Whether anything beside the frame uses them. */
  shared: boolean;
  /** Whether something beside the frame listens for a recap. */
  listens: boolean;
  /** Whether the frame offered a recap before anything listened. */
  offered: boolean;
  /** The revision of each draft last changed from outside the frame. */
  sent: Map<string, number>;
  n: number;
  watchers: Set<(outside: boolean) => void>;
}
const sharing = new WeakMap<MatchHost, Shared | { of: MatchHost }>();

/** Lets a host that wraps another share its drafts. */
export function shareDrafts<H extends MatchHost>(wrapper: H, host: MatchHost): H {
  sharing.set(wrapper, { of: host });
  return wrapper;
}

function sharedBy(host: MatchHost, store: DraftStore): Shared | null {
  let at = sharing.get(host);
  while (at && 'of' in at) {
    host = at.of;
    at = sharing.get(host);
  }
  if (at) return at;
  const { me, result, run } = host.get();
  if (me === null || result || run) return null;
  const id = host.id ? `${host.id}.${me}` : null;
  const made: Shared = {
    id,
    store,
    held: id ? draftsOf(store.read(id)) : [],
    open: true,
    shared: false,
    listens: false,
    offered: false,
    sent: new Map(),
    n: 0,
    watchers: new Set(),
  };
  sharing.set(host, made);
  return made;
}

function share(s: Shared) {
  if (s.shared) return;
  s.shared = true;
  if (!s.id) for (const w of [...s.watchers]) w(true);
}

function change(s: Shared, name: string, d: Draft | null, outside: boolean) {
  s.held = putDraft(s.held, name, d);
  if (outside) s.sent.set(name, ++s.n);
  else s.sent.delete(name);
  if (s.id && name !== RECAP)
    s.store.write(
      s.id,
      s.held.filter((x) => x.name !== RECAP),
    );
  for (const w of [...s.watchers]) w(outside);
}

const watch = (s: Shared, w: (outside: boolean) => void) => {
  s.watchers.add(w);
  return () => void s.watchers.delete(w);
};

/** Drafts as something beside the frame, such as voice control, reads and changes them. */
export interface SharedDrafts {
  all(): readonly Draft[];
  put(d: Draft): void;
  /** Hears each change the frame makes. */
  watch(fn: () => void): () => void;
  /** The recap the frame holds on screen, if any. Asking for it lets the frame tell of one. */
  recap?(): Draft | undefined;
}

/** Shares a match's drafts with its frame. Matches without an `id` share them in memory. */
export function sharedDrafts(host: MatchHost, store: DraftStore): SharedDrafts | null {
  const s = sharedBy(host, store);
  if (!s?.open) return null;
  return {
    all() {
      share(s);
      return s.held;
    },
    put(given) {
      const d = readDraft(given);
      if (d && s.open) change(s, d.name, d, true);
    },
    watch: (fn) =>
      watch(s, (outside) => {
        if (!outside) fn();
      }),
    recap() {
      s.listens = true;
      if (s.offered && s.open) share(s);
      return s.held.find((d) => d.name === RECAP);
    },
  };
}

/**
 * Keeps the drafts of one frame. Spectators keep none, and hosts without an
 * `id` only while something shares them. `inputs` adds them for the frame,
 * `bridge` answers its changes, `watch` hears changes from outside, and
 * `follow` forgets them once the match is over.
 */
export function draftsFor(host: MatchHost, store: DraftStore) {
  const found = host.get().result ? null : sharedBy(host, store);
  // A frame mounted again starts from what was kept.
  if (found?.held.some((d) => d.name === RECAP)) change(found, RECAP, null, false);
  if (found?.id && found.open) found.held = draftsOf(store.read(found.id));
  found?.sent.clear();
  if (found) found.offered = false;
  const live = () => (found && (found.id || found.shared) ? found : null);
  return {
    inputs(inputs: Record<string, unknown>) {
      const s = live();
      if (!s) return inputs;
      const list = s.held.map((d) => (s.sent.has(d.name) ? { ...d, sent: s.sent.get(d.name) } : d));
      return { ...inputs, [DRAFTS]: list };
    },
    bridge:
      (next: BridgeCall): BridgeCall =>
      (namespace, operation, args) => {
        if (namespace !== BRIDGE_NAMESPACE || operation !== DRAFTS)
          return next(namespace, operation, args);
        // A recap opens the drafts of a match without an id once something listens.
        if (args?.name === RECAP && found?.open && !live()) {
          found.offered = args.value !== null;
          if (found.offered && found.listens) share(found);
        }
        const s = live();
        if (!s?.open) return { ok: false, reason: 'No drafts are kept here' } satisfies Outcome;
        const name = args?.name;
        if (!isText(name, DRAFT_LIMITS.name))
          return { ok: false, reason: 'Invalid draft' } satisfies Outcome;
        const draft = args.value === null ? null : readDraft(args);
        if (!draft && args.value !== null)
          return { ok: false, reason: 'Invalid draft' } satisfies Outcome;
        if (!draft && !s.held.some((d) => d.name === name)) return { ok: true } satisfies Outcome;
        change(s, name, draft, false);
        return { ok: true } satisfies Outcome;
      },
    watch: (fn: () => void) =>
      found
        ? watch(found, (outside) => {
            if (outside) fn();
          })
        : () => {},
    follow() {
      if (!found?.open || !host.get().result) return;
      found.open = false;
      found.held = [];
      found.sent.clear();
      if (found.id) found.store.write(found.id, []);
    },
  };
}

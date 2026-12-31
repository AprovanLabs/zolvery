// The favorites of whoever is using this page. Without an account they stay on
// the device. With one they live on the server, which takes over any the
// device held.
import {
  currentSlugs,
  FAVORITES_FULL,
  FAVORITES_MAX,
  type Favorites,
  formerSlugs,
  isSlug,
} from 'zolvery/platform';

export interface Kept {
  /** The account these belong to, null for this device, undefined before `open`. */
  who: string | null | undefined;
  /** Slugs, most recently added first. */
  games: readonly string[];
  /** False until the first answer from the server. */
  ready: boolean;
  /** True when the server couldn't be asked. */
  failed: boolean;
  /** Why the last change didn't hold. */
  problem: string | null;
}

export interface Deps {
  read(): unknown;
  write(games: readonly string[]): void;
  get(): Promise<Favorites>;
  adopt(account: string, games: readonly string[]): Promise<Favorites>;
  set(account: string, slug: string, on: boolean): Promise<Favorites>;
  explain(e: unknown): string;
}

const NONE: readonly string[] = [];

/** `list` with `slug` added at the front or taken out. */
export const toggled = (list: readonly string[], slug: string, on: boolean): readonly string[] =>
  on ? (list.includes(slug) ? list : [slug, ...list]) : list.filter((s) => s !== slug);

export function createFavorites(deps: Deps) {
  const listeners = new Set<() => void>();
  let state: Kept = { who: undefined, games: NONE, ready: false, failed: false, problem: null };
  // What is known to be kept, and changes on their way to the server.
  let confirmed = NONE;
  let pending: { slug: string; on: boolean }[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  let turn = 0;
  const former = new Map<string, string>();
  // Stands in when the browser refuses storage.
  let spare: readonly string[] | null = null;

  const show = (next: Partial<Kept> = {}) => {
    const games = pending.reduce((list, p) => toggled(list, p.slug, p.on), confirmed);
    state = { ...state, ...next, games };
    for (const l of listeners) l();
  };

  const local = (): readonly string[] => {
    if (spare) return spare;
    const raw = deps.read();
    return Array.isArray(raw) ? [...new Set(raw.filter(isSlug))].slice(0, FAVORITES_MAX) : NONE;
  };
  const store = (games: readonly string[]) => {
    deps.write(games);
    const back = deps.read();
    const kept = Array.isArray(back) ? back.join() : '';
    spare = kept === games.join() ? null : games;
  };

  const inTurn = (work: () => Promise<void>) => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };

  const mine = (account: string, got: Favorites) => {
    if (got.account !== account)
      throw new Error('You signed in to another account. Reload the page.');
    return got.games;
  };

  /** Hands the device's favorites to the account. Null when there are none. */
  async function carry(account: string) {
    const games = local();
    if (!games.length) return null;
    const got = mine(account, await deps.adopt(account, games));
    store(local().filter((s) => !games.includes(s)));
    return got;
  }

  function load(): Promise<void> {
    const account = state.who;
    if (!account) return Promise.resolve();
    const at = turn;
    return inTurn(async () => {
      if (at !== turn) return;
      try {
        const got = (await carry(account)) ?? mine(account, await deps.get());
        if (at !== turn) return;
        confirmed = got;
        show({ ready: true, failed: false });
      } catch {
        // What was known stays. Favorites not yet carried over go next time.
        if (at === turn) show({ ready: true, failed: !state.ready || state.failed });
      }
    });
  }

  return {
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    get: () => state,

    /** Switches to an account, or to this device with null. */
    open(who: string | null) {
      if (who === state.who) return;
      turn++;
      pending = [];
      queue = Promise.resolve();
      confirmed = currentSlugs(local(), former);
      show({ who, ready: !who, failed: false, problem: null });
      void load();
    },
    load,
    /** Rereads what another tab stored. */
    reread() {
      if (state.who !== null) return;
      confirmed = currentSlugs(local(), former);
      show();
    },
    /** Learns the earlier slugs of games now in view. */
    learn(games: readonly { slug: string; formerly?: readonly string[] }[]) {
      if (!games.some((g) => g.formerly?.length)) return;
      for (const [old, slug] of formerSlugs(games)) former.set(old, slug);
      const next = currentSlugs(confirmed, former);
      if (next.join() === confirmed.join()) return;
      confirmed = next;
      if (state.who === null) store(next);
      show();
    },

    set(slug: string, on: boolean) {
      const account = state.who;
      if (account === undefined) return;
      if (on && !state.games.includes(slug) && state.games.length >= FAVORITES_MAX)
        return show({ problem: FAVORITES_FULL });
      if (account === null) {
        confirmed = toggled(currentSlugs(local(), former), slug, on);
        store(confirmed);
        return show({ problem: null });
      }
      const at = turn;
      const change = { slug, on };
      pending = [...pending, change];
      show({ problem: null });
      void inTurn(async () => {
        if (at !== turn) return;
        const done = () => {
          pending = pending.filter((p) => p !== change);
        };
        try {
          const carried = await carry(account);
          if (at !== turn) return;
          if (carried) confirmed = carried;
          const got = mine(account, await deps.set(account, slug, on));
          if (at !== turn) return;
          confirmed = got;
          done();
          show({ ready: true, failed: false });
        } catch (e) {
          if (at !== turn) return;
          done();
          show({ problem: deps.explain(e) });
        }
      });
    },
    dismiss: () => show({ problem: null }),
  };
}

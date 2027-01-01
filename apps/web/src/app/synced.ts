// One choice kept with an account on the server. Every control on the page
// shares it, a change shows at once, and changes made elsewhere arrive when
// the page is looked at again or another tab saves one.
import { useEffect, useSyncExternalStore } from 'react';
import { host } from './host';

/** A value and the account it belongs to. */
export interface Owned<T> {
  account: string;
  value: T;
}

export interface Synced<T> {
  /** Undefined before the first `open`. */
  account: string | undefined;
  /** Undefined until the server first answers. */
  value: T | undefined;
  /** True when the value changed elsewhere or went back after a failed save. */
  arrived: boolean;
  /** Why the last change didn't hold. */
  problem: string | null;
}

export interface SyncedDeps<T> {
  get(): Promise<Owned<T>>;
  save(next: Owned<T>): Promise<Owned<T>>;
  explain(e: unknown): string;
  /** Names the channel on which tabs of this browser tell each other of changes. */
  channel?: string;
}

export function synced<T>(deps: SyncedDeps<T>) {
  const listeners = new Set<() => void>();
  let state: Synced<T> = { account: undefined, value: undefined, arrived: false, problem: null };
  let confirmed: T | undefined;
  let pending: { value: T } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let loading: Promise<void> | null = null;
  let turn = 0;
  let channel: BroadcastChannel | null = null;
  let users = 0;
  let stop = () => {};

  const show = (next: Partial<Synced<T>>, arrived = false) => {
    const value = pending ? pending.value : confirmed;
    state = { ...state, ...next, value, arrived: value === state.value ? state.arrived : arrived };
    for (const l of listeners) l();
  };
  const inTurn = (work: () => Promise<void>) => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };
  const mine = (account: string, got: Owned<T>) => {
    if (got.account !== account)
      throw new Error('You signed in to another account. Reload the page.');
    return got.value;
  };

  /** Asks the server again. What was known stays when it can't be reached. */
  function load(): Promise<void> {
    const account = state.account;
    if (account === undefined) return Promise.resolve();
    if (loading) return loading;
    const at = turn;
    const run: Promise<void> = inTurn(async () => {
      if (at !== turn) return;
      try {
        const got = mine(account, await deps.get());
        if (at !== turn) return;
        const known = confirmed !== undefined;
        confirmed = got;
        show({}, known);
      } catch {
      } finally {
        if (loading === run) loading = null;
      }
    });
    loading = run;
    return run;
  }

  function open(account: string) {
    if (account === state.account) return;
    turn++;
    confirmed = undefined;
    pending = null;
    loading = null;
    queue = Promise.resolve();
    state = { account, value: undefined, arrived: false, problem: null };
    show({});
  }

  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  const get = () => state;

  /** Keeps the value current while anything shows it. */
  function watch(account: string) {
    open(account);
    if (users++ === 0) {
      const again = () => {
        if (!document.hidden) void load();
      };
      if (deps.channel && typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(`zolvery.${deps.channel}`);
        channel.onmessage = (e) => {
          if (e.data === state.account) void load();
        };
      }
      document.addEventListener('visibilitychange', again);
      addEventListener('focus', again);
      const unwake = host.onWake?.(again);
      stop = () => {
        document.removeEventListener('visibilitychange', again);
        removeEventListener('focus', again);
        unwake?.();
        channel?.close();
        channel = null;
      };
    }
    void load();
    return () => {
      if (--users === 0) stop();
    };
  }

  const none: Synced<T> = { account: undefined, value: undefined, arrived: false, problem: null };

  return {
    /** The value for `account`, asked for again whenever something starts showing it. */
    use(account: string): Synced<T> {
      const now = useSyncExternalStore(subscribe, get, get);
      useEffect(() => watch(account), [account]);
      return now.account === account ? now : none;
    },
    subscribe,
    get,
    open,
    load,
    /** Takes a value that came with another answer, when none is known yet. */
    learn(got: Owned<T>) {
      if (got.account !== state.account || confirmed !== undefined || pending) return;
      confirmed = got.value;
      show({});
    },
    set(value: T) {
      const account = state.account;
      if (account === undefined) return;
      const at = turn;
      const change = { value };
      pending = change;
      // A load asked for after this must follow the save.
      loading = null;
      show({ problem: null });
      void inTurn(async () => {
        // A later change takes this one's place.
        if (at !== turn || pending !== change) return;
        try {
          const got = mine(account, await deps.save({ account, value }));
          if (at !== turn) return;
          confirmed = got;
          if (pending === change) pending = null;
          show({});
          channel?.postMessage(account);
        } catch (e) {
          if (at !== turn || pending !== change) return;
          pending = null;
          show({ problem: deps.explain(e) }, true);
        }
      });
    },
    dismiss: () => show({ problem: null }),
  };
}

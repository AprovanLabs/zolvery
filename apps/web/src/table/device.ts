// What a device keeps and tells the server about a match devices run alone.
import { SAVE_BYTES, SAVE_CHARS, SAVE_MS } from 'zolvery/platform';
import { type DeviceReport, type PeerView, packSaved, type Saved } from 'zolvery/runtime';
import { forget, recall, remember } from '../app/memory';

/** Least time between two reports of where a match stands. */
const REPORT_MS = 2000;
/** Matches this device remembers. */
const KEPT = 6;

export interface Kept {
  id: string;
  /** The whole match, on devices that hold it. */
  saved?: Saved;
  /** The last view shown. */
  view?: PeerView;
}

const all = (): Kept[] => {
  const k = recall<Kept[]>('table.kept');
  return Array.isArray(k) ? k.filter((x) => x && typeof x.id === 'string') : [];
};

/** What this device remembers of a match. */
export const keptOf = (id: string): Kept | null => all().find((k) => k.id === id) ?? null;

export function keep(id: string, more: Partial<Kept>) {
  const list = all();
  const next = { ...list.find((k) => k.id === id), ...more, id };
  remember('table.kept', [next, ...list.filter((k) => k.id !== id)].slice(0, KEPT));
}

/** Drops the whole match once it is over, keeping the last view to show. */
export function settle(id: string) {
  const list = all();
  if (!list.some((k) => k.id === id && k.saved)) return;
  remember(
    'table.kept',
    list.map((k) => (k.id === id ? { id, view: k.view } : k)),
  );
}

export function unkeep(id: string) {
  const rest = all().filter((k) => k.id !== id);
  if (rest.length) remember('table.kept', rest);
  else forget('table.kept');
}

/** Runs `work` at most once in `ms`, always with the latest value. */
function paced<T>(ms: number, work: (v: T) => Promise<unknown>) {
  let last = 0;
  let next: { v: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let over = false;
  const run = () => {
    timer = undefined;
    if (over || busy || !next) return;
    const wait = last + ms - Date.now();
    if (wait > 0) {
      timer = setTimeout(run, wait);
      return;
    }
    const { v } = next;
    next = null;
    last = Date.now();
    busy = true;
    void work(v)
      .catch(() => {
        next ??= { v };
      })
      .finally(() => {
        busy = false;
        run();
      });
  };
  return {
    put(v: T) {
      next = { v };
      if (!timer) run();
    },
    stop() {
      over = true;
      clearTimeout(timer);
    },
  };
}

/** Tells the server where the match stands and leaves it a copy now and then. */
export function reporter(
  call: (action: 'report' | 'save', body: object) => Promise<unknown>,
  checked: boolean,
) {
  const pack = (s: Saved) => {
    const save = packSaved(s, checked);
    return save.length <= SAVE_CHARS && new Blob([JSON.stringify(save)]).size <= SAVE_BYTES
      ? save
      : null;
  };
  const reports = paced<DeviceReport>(REPORT_MS, (r) => call('report', r));
  const saves = paced<Saved>(SAVE_MS, async (s) => {
    const save = pack(s);
    if (save) await call('save', { seq: s.match.seq, save });
  });
  let ended = false;
  let last: (() => void) | null = null;
  let tries: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    reports.stop();
    saves.stop();
    clearTimeout(tries);
  };
  const finish = () => {
    clearTimeout(tries);
    const go = last;
    last = null;
    go?.();
  };
  return {
    stop() {
      last = null;
      stop();
    },
    /** Sends the held result, now that players have seen the end. */
    finish,
    tell(s: Saved, r: DeviceReport) {
      if (ended) return;
      if (!r.result) {
        reports.put(r);
        saves.put(s);
        return;
      }
      ended = true;
      stop();
      const save = checked ? pack(s) : null;
      const send = (n: number) =>
        void call('report', { ...r, ...(save ? { save } : {}) }).catch(() => {
          if (n < 6) tries = setTimeout(() => send(n + 1), 1000 * (n + 1));
        });
      // Give other devices a moment to see the last move before the server ends it.
      last = () => {
        tries = setTimeout(() => send(0), checked ? 0 : 400);
      };
      tries = setTimeout(finish, 5000);
    },
  };
}

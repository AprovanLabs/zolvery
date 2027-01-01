// Keeps one table in sync with the server and reconnects when the link drops.
import {
  type Forward,
  GAME_GONE,
  type PeerEvent,
  TABLE_BARRED,
  TABLE_ELSEWHERE,
  TABLE_GONE,
  type Table,
  type TableAction,
} from 'zolvery/platform';
import { ApiFailure, api, outsideApp } from '../app/api';
import { host } from '../app/host';

export type Via = 'shield' | 'relay';

export type Link = 'connecting' | 'live' | 'lost' | 'elsewhere';

export interface TableState {
  table: Table | null;
  link: Link;
  /** Why the table can't be shown. */
  error: ApiFailure | null;
}

const PING_MS = 20_000;
const PONG_MS = 6_000;
export const path = (id: string) => `/tables/${encodeURIComponent(id)}`;

/**
 * `peer` names this device when it can connect to other players directly.
 * `via` asks to reach them only through the server: `shield` by choice, or
 * `relay` because this browser can't connect directly.
 */
export function connect(id: string, peer?: string, via?: Via) {
  const events = new Set<(e: PeerEvent) => void>();
  /** What arrived for a match devices run alone before its page listened. */
  let early: PeerEvent[] = [];
  let state: TableState = { table: null, link: 'connecting', error: null };
  const listeners = new Set<() => void>();
  let ws: WebSocket | null = null;
  let done = false;
  let tries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let beat: ReturnType<typeof setTimeout> | undefined;

  const set = (next: Partial<TableState>) => {
    if (done) return;
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  const take = (table: Table) => {
    if (tries < 0 && state.error) return;
    if (!state.table || table.rev >= state.table.rev) set({ table, error: null });
  };
  const gone = (status = 404, why = 'This table has closed') => {
    stop();
    set({ table: null, error: new ApiFailure(status, why) });
  };

  const drop = () => {
    clearTimeout(retry);
    clearTimeout(beat);
    if (!ws) return;
    ws.onmessage = ws.onclose = ws.onerror = null;
    ws.close();
    ws = null;
  };
  const stop = () => {
    drop();
    tries = -1;
  };

  const later = () => {
    drop();
    if (tries < 0) return;
    set({ link: 'lost' });
    const wait = Math.min(10_000, 500 * 2 ** tries++) * (0.75 + Math.random() / 2);
    retry = setTimeout(open, wait);
  };

  /** Asks for a sign of life, and gives up on a silent connection. */
  const probe = () => {
    clearTimeout(beat);
    if (ws?.readyState !== WebSocket.OPEN) return;
    ws.send('ping');
    beat = setTimeout(later, PONG_MS);
  };
  /** Tells the server whether this page is in sight. */
  let away = false;
  const sight = () => {
    if (ws?.readyState !== WebSocket.OPEN || away === document.hidden) return;
    away = document.hidden;
    ws.send(away ? 'away' : 'back');
  };
  const rest = () => {
    clearTimeout(beat);
    beat = setTimeout(probe, PING_MS);
  };

  function open() {
    drop();
    const url = new URL(`/api/live?table=${encodeURIComponent(id)}`, location.href);
    if (peer) url.searchParams.set('peer', peer);
    if (peer && via) url.searchParams.set(via, '1');
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const s = new WebSocket(url);
    ws = s;
    away = false;
    s.onopen = sight;
    beat = setTimeout(later, 10_000);
    s.onmessage = (e) => {
      rest();
      if (e.data === 'pong') return;
      tries = 0;
      const m = JSON.parse(e.data);
      if (m.peer) {
        if (!events.size && state.table?.peers?.device && early.length < 100) early.push(m.peer);
        for (const l of events) l(m.peer);
        return;
      }
      take(m);
      if (state.link !== 'live') set({ link: 'live' });
    };
    s.onclose = (e) => {
      if (e.code === TABLE_GONE) return gone();
      if (e.code === GAME_GONE) return gone(410);
      if (e.code === TABLE_BARRED) {
        stop();
        return void api(path(id)).then(
          // Let back in meanwhile.
          () => !done && resume(),
          (f: ApiFailure) =>
            f.status === 404
              ? gone()
              : gone(403, f.status === 403 ? f.message : "You can't join this table."),
        );
      }
      if (e.code === TABLE_ELSEWHERE) {
        stop();
        return set({ link: 'elsewhere' });
      }
      // Where sockets are blocked, keep up by asking.
      if (tries > 1) void load();
      later();
    };
  }

  async function load() {
    try {
      take(await api<Table>(path(id)));
    } catch (e) {
      const error = e as ApiFailure;
      if (error.status === 403) return gone(403, error.message);
      if (error.status === 404) {
        // The game may have been removed while the link was down.
        const slug = state.table?.game;
        const removed =
          slug &&
          (await api(`/games/${encodeURIComponent(slug)}`).then(
            () => false,
            (f: ApiFailure) => f.status === 404 && !outsideApp(f),
          ));
        return gone(removed ? 410 : 404);
      }
      if (!state.table) set({ error });
    }
  }

  const wake = () => {
    sight();
    if (tries < 0 || document.hidden) return;
    if (state.link === 'live') probe();
    else if (state.link === 'lost') {
      tries = 0;
      open();
    }
  };
  const offline = () => tries >= 0 && later();
  addEventListener('online', wake);
  addEventListener('offline', offline);
  document.addEventListener('visibilitychange', wake);
  const unwake = host.onWake?.((table) => {
    if (tries < 0 || (table !== undefined && table !== id)) return;
    void load();
    wake();
  });

  void load();
  open();

  function resume() {
    tries = 0;
    set({ link: 'connecting', error: null });
    void load();
    open();
  }

  return {
    get: () => state,
    id,
    get peer() {
      return peer;
    },
    /** Reconnects with or without a direct identity. */
    setPeer(next: string | undefined, how?: Via) {
      if (!next === !peer && (!next || how === via)) return;
      peer = next;
      via = how;
      if (tries < 0) return;
      set({ link: 'connecting' });
      tries = 0;
      open();
    },
    /** Sends a piece of a message for another device through the server. */
    forward(f: Forward) {
      if (ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(f));
      return true;
    },
    /** Hears what passes between devices through the server. */
    onPeer(l: (e: PeerEvent) => void) {
      events.add(l);
      const held = early;
      early = [];
      for (const e of held) l(e);
      return () => void events.delete(l);
    },
    /** Fetches the latest copy, for changes made outside the table. */
    refresh: () => {
      if (tries >= 0) void load();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    async act(action: TableAction, body: object = {}) {
      if (action === 'leave') stop();
      try {
        const t = await api<Table | null>(`${path(id)}/${action}`, body);
        if (t) take(t);
      } catch (e) {
        if (action === 'leave') {
          tries = 0;
          open();
        } else if ([403, 404, 409].includes((e as ApiFailure).status)) void load();
        throw e;
      }
    },
    resume,
    close() {
      done = true;
      stop();
      listeners.clear();
      unwake?.();
      removeEventListener('online', wake);
      removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', wake);
    },
  };
}

export type Connection = ReturnType<typeof connect>;

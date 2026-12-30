// Carries a casual match over WebRTC data channels, and leaves it to the
// server whenever a direct connection isn't there.
import {
  checkSignal,
  type LiveMatch,
  type PeerAction,
  type PeerClaim,
  type PeerEvent,
  type Signal,
  type TablePeers,
} from 'zolvery/platform';
import {
  checkMove,
  createPeerHost,
  joinMessages,
  LIMITS,
  type Move,
  type Outcome,
  PEER_LIMITS,
  type PeerHost,
  type PeerView,
  readToGuest,
  readToHost,
  type Seat,
  splitMessage,
  type ToGuest,
  type ToHost,
  withView,
} from 'zolvery/runtime';
import { ApiFailure, api, unreachable } from '../app/api';
import { fetchRules } from '../app/local';
import { type LiveHost, liveHost } from '../boards/live';
import { type Connection, path } from './connection';

const CONNECT_MS = 8000;
const REPLY_MS = 10_000;
const BEAT_MS = 5000;
const SILENT_MS = 15_000;
/** How long the server's copy may run ahead of what the host shows. */
const LAG_MS = 8000;
const RETRY_MS = [1000, 4000, 15_000, 60_000];
/** Messages a device accepts in ten seconds. */
const FLOOD = 200;

export type Direct = 'direct' | 'connecting' | 'server';

export const canConnect = () => typeof RTCPeerConnection === 'function';
export const newPeerId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Link {
  id: string;
  who: string;
  pc: RTCPeerConnection;
  open: boolean;
  send(m: ToHost | ToGuest): void;
  take(s: Signal): Promise<void>;
  close(): void;
}

/** One data channel to another player. */
function openLink(
  id: string,
  who: string,
  ice: string[],
  o: {
    offer: boolean;
    max: number;
    signal(s: Signal): void;
    opened(): void;
    heard(text: string): void;
    closed(): void;
  },
): Link {
  const pc = new RTCPeerConnection({ iceServers: ice.map((urls) => ({ urls })) });
  let channel: RTCDataChannel | null = null;
  let done = false;
  let last = Date.now();
  let count = 0;
  let window = Date.now();
  const early: Signal[] = [];
  const join = joinMessages(o.max);

  const close = (tell = true) => {
    if (done) return;
    done = true;
    link.open = false;
    clearTimeout(timer);
    clearInterval(beat);
    pc.close();
    if (tell) o.closed();
  };
  const send = (m: ToHost | ToGuest) => {
    if (!link.open || channel?.readyState !== 'open') return;
    try {
      for (const p of splitMessage(JSON.stringify(m))) channel.send(p);
    } catch {
      close();
    }
  };
  const timer = setTimeout(close, CONNECT_MS);
  const beat = setInterval(() => {
    if (!link.open) return;
    if (Date.now() - last > SILENT_MS) close();
    else send({ t: 'ping' });
  }, BEAT_MS);

  const attach = (c: RTCDataChannel) => {
    if (channel) return c.close();
    channel = c;
    const up = () => {
      if (done || link.open) return;
      clearTimeout(timer);
      link.open = true;
      last = Date.now();
      o.opened();
    };
    c.onopen = up;
    c.onclose = () => close();
    c.onerror = () => close();
    c.onmessage = (e) => {
      if (done) return;
      last = Date.now();
      if (last - window > 10_000) {
        window = last;
        count = 0;
      }
      try {
        const text = join(e.data);
        if (text === null) return;
        if (++count > FLOOD) throw new Error('Too many messages');
        o.heard(text);
      } catch {
        close();
      }
    };
    if (c.readyState === 'open') up();
  };

  const addIce = (s: Signal) =>
    s.kind === 'ice'
      ? pc
          .addIceCandidate({ candidate: s.candidate, sdpMid: s.mid, sdpMLineIndex: s.index })
          .catch(() => {})
      : undefined;

  pc.onicecandidate = ({ candidate: c }) => {
    if (c?.candidate)
      o.signal({
        link: id,
        kind: 'ice',
        candidate: c.candidate,
        mid: c.sdpMid,
        index: c.sdpMLineIndex,
      });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') close();
  };
  pc.ondatachannel = (e) => attach(e.channel);

  const describe = async (kind: 'offer' | 'answer') => {
    await pc.setLocalDescription();
    if (!done) o.signal({ link: id, kind, sdp: pc.localDescription!.sdp });
  };
  if (o.offer) {
    attach(pc.createDataChannel('match', { ordered: true }));
    describe('offer').catch(() => close());
  }

  const link: Link = {
    id,
    who,
    pc,
    open: false,
    send,
    close: () => close(false),
    async take(s) {
      if (done) return;
      try {
        if (s.kind === 'ice') {
          if (pc.remoteDescription) await addIce(s);
          else if (early.length < 30) early.push(s);
          return;
        }
        if (s.kind !== (o.offer ? 'answer' : 'offer') || pc.remoteDescription) return;
        await pc.setRemoteDescription({ type: s.kind, sdp: s.sdp });
        for (const e of early.splice(0)) await addIce(e);
        if (!o.offer) await describe('answer');
      } catch {
        close();
      }
    },
  };
  return link;
}

/** What one device does during one host's term. */
interface Term {
  term: number;
  carry(move: Move, seq: number): Promise<Outcome | null>;
  event(e: PeerEvent): void;
  /** Whether this device follows the host now. */
  following(): boolean;
  status(): Direct;
  close(): void;
}

/**
 * A live match that travels directly between players when it can. The
 * server's copy still decides the result and takes over at any time.
 */
export function directHost(
  first: LiveMatch,
  conn: Connection,
  me: string,
  onError: (e: Error) => void,
): LiveHost & { direct(): Direct; watch(l: () => void): () => void; start(): () => void } {
  let server = first;
  let term: Term | null = null;
  let lag: ReturnType<typeof setTimeout> | undefined;
  let shown: Direct = 'server';
  const watchers = new Set<() => void>();
  const seat = first.observation.me!;

  const host = liveHost(first, onError, async (raw, seq) => {
    if (!term) return null;
    let move: Move;
    try {
      move = checkMove(raw);
    } catch {
      return null;
    }
    return term.carry(move, seq);
  });

  const tell = () => {
    const now = term?.status() ?? 'server';
    if (now === shown) return;
    shown = now;
    for (const l of watchers) l();
  };
  const show = (v: PeerView) => {
    if (server.status !== 'open' || v.seq > server.observation.seq + PEER_LIMITS.ahead) return;
    host.update({ ...server, observation: withView(server.observation, v) });
    if (v.seq >= server.observation.seq) {
      clearTimeout(lag);
      lag = undefined;
    }
  };
  const fallBack = () => {
    clearTimeout(lag);
    lag = undefined;
    const gap = host.get().seq - server.observation.seq;
    if (gap > 0) host.reset(server);
    else host.update(server);
  };

  function begin(p: TablePeers): Term {
    let over = false;
    const links = new Map<string, Link>();
    const call = <T = unknown>(action: PeerAction, body: object = {}) =>
      api<T>(`${path(conn.id)}/peer/${action}`, {
        match: first.id,
        term: p.term,
        peer: conn.peer,
        ...body,
      });
    const seatOf = (who: string) => p.seats.indexOf(who);
    // Signals leave in order, so candidates never overtake their description.
    let out: Promise<unknown> = Promise.resolve();
    const signal = (to: string) => (s: Signal) => {
      out = out.then(() => (over ? null : call('signal', { to, signal: s }))).catch(() => {});
    };
    const end = () => {
      over = true;
      for (const l of links.values()) l.close();
      links.clear();
    };
    return p.host === me ? hosting() : joining(p.host!);

    function hosting(): Term {
      let runner: PeerHost | null = null;
      let lonely = false;
      const patience = setTimeout(() => {
        lonely = true;
        tell();
      }, CONNECT_MS);
      const held: PeerEvent[] = [];
      const giveUp = () => {
        if (over) return;
        runner?.close();
        runner = null;
        for (const l of links.values()) l.close();
        links.clear();
        fallBack();
        tell();
        void call('drop').catch(() => conn.refresh());
      };
      const commit = async (s: Seat, move: Move, seq: number, relay?: number) => {
        for (let i = 0; ; i++) {
          try {
            await call('commit', { seat: s, move, seq, relay });
            return;
          } catch (e) {
            if (over || i >= 2 || !unreachable(e)) throw e;
            await wait(500 * (i + 1));
          }
        }
      };
      void (async () => {
        try {
          const rules = await fetchRules(
            first.rules ?? `/g/${encodeURIComponent(first.version)}/rules.js`,
          );
          const { match, recent } = await call<PeerClaim>('claim');
          if (over) return;
          runner = createPeerHost({
            rules,
            match,
            recent,
            commit,
            fail: giveUp,
            // Hidden tabs slow timers down, so don't pace bots there.
            botDelayMs: () => (document.hidden ? 0 : 450),
            audience: () => [
              seat,
              ...[...links.values()].filter((l) => l.open).map((l) => seatOf(l.who)),
            ],
            show(s, v) {
              if (s === seat) show(v);
              else links.get(p.seats[s]!)?.send({ t: 'view', ...v });
            },
          });
          for (const e of held.splice(0)) handle(e);
          tell();
        } catch (e) {
          if (e instanceof ApiFailure && (e.status === 409 || e.status === 403)) {
            // Another tab of this player, or a newer term.
            conn.refresh();
            return;
          }
          giveUp();
        }
      })();

      function accept(who: string, s: Signal) {
        const from = seatOf(who);
        if (from < 0) return;
        let l = links.get(who);
        if (l?.id !== s.link) {
          if (s.kind !== 'offer') return;
          l?.close();
          let busy = 0;
          const made: Link = openLink(s.link, who, p.ice, {
            offer: false,
            max: LIMITS.moveBytes + 256,
            signal: signal(who),
            opened() {
              void runner?.sync(from);
              tell();
            },
            closed() {
              if (links.get(who) === made) links.delete(who);
              tell();
            },
            heard(text) {
              const m = readToHost(text);
              if (m.t === 'ping') return made.send({ t: 'pong' });
              if (m.t !== 'move' || !runner) return;
              if (++busy > PEER_LIMITS.waiting) throw new Error('Too many moves');
              void runner.move(from, m.move, m.seq).then((r) => {
                busy--;
                made.send({ t: 'reply', id: m.id, ...r });
              });
            },
          });
          links.set(who, made);
          l = made;
        }
        void l.take(s);
      }

      function handle(e: PeerEvent) {
        if (!runner) return;
        if (e.kind === 'signal') return accept(e.from, checkSignal(e.signal));
        void runner.move(e.seat, e.move, e.seq, e.id).then((r) => {
          if (over || !runner) return;
          // A committed move needs no answer; the server ignores a late one.
          void call('answer', { relay: e.id, reason: r.ok ? undefined : r.reason }).catch(() => {});
        });
      }

      return {
        term: p.term,
        async carry(move, seq) {
          if (!runner) return null;
          const r = await runner.move(seat, move, seq);
          // The server has the last word when this device gave up meanwhile.
          return r.ok || runner ? r : null;
        },
        event(e) {
          if (runner) handle(e);
          else if (held.length < 100) held.push(e);
        },
        following: () => !!runner,
        status() {
          if (!runner) return 'server';
          const others = p.seats.filter((s) => s && s !== me).length;
          if (!others || [...links.values()].some((l) => l.open)) return 'direct';
          return lonely ? 'server' : 'connecting';
        },
        close() {
          clearTimeout(patience);
          runner?.close();
          runner = null;
          end();
        },
      };
    }

    function joining(to: string): Term {
      let link: Link | null = null;
      let synced = false;
      let tries = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let ids = 0;
      const pending = new Map<number, (r: Outcome | null) => void>();

      const lost = () => {
        link?.close();
        link = null;
        synced = false;
        for (const done of [...pending.values()]) done(null);
        if (over) return;
        fallBack();
        tell();
        clearTimeout(retry);
        retry = setTimeout(dial, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
      };
      function dial() {
        if (over) return;
        try {
          link = openLink(newPeerId(), to, p.ice, {
            offer: true,
            max: PEER_LIMITS.chars,
            signal: signal(to),
            opened: tell,
            closed: lost,
            heard(text) {
              const m = readToGuest(text, p.seats.length);
              if (m.t === 'ping') link?.send({ t: 'pong' });
              else if (m.t === 'view') {
                synced = true;
                tries = 0;
                show(m);
                tell();
              } else if (m.t === 'reply')
                pending.get(m.id)?.(m.ok ? { ok: true } : { ok: false, reason: m.reason });
            },
          });
        } catch {
          lost();
        }
        tell();
      }
      dial();

      return {
        term: p.term,
        carry(move, seq) {
          if (!link?.open || !synced) return Promise.resolve(null);
          const id = ++ids;
          return new Promise((resolve) => {
            // Without an answer the same move goes to the server, which applies it once.
            const timer = setTimeout(lost, REPLY_MS);
            pending.set(id, (r) => {
              clearTimeout(timer);
              pending.delete(id);
              resolve(r);
            });
            link!.send({ t: 'move', id, seq, move });
          });
        },
        event(e) {
          if (e.kind === 'signal' && e.from === to && link?.id === e.signal.link)
            void link.take(checkSignal(e.signal));
        },
        following: () => synced,
        status: () => (synced ? 'direct' : tries ? 'server' : 'connecting'),
        close() {
          clearTimeout(retry);
          end();
          lost();
        },
      };
    }
  }

  function follow() {
    const { table, link } = conn.get();
    const m = table?.match;
    if (!m || m.id !== first.id) return;
    if (m.observation.seq >= server.observation.seq) server = m;
    const p = server.status === 'open' && link === 'live' ? table!.peers : undefined;
    const want = p?.host ? p : null;
    if (term && term.term !== want?.term) {
      term.close();
      term = null;
      fallBack();
    }
    if (!term && want) term = begin(want);
    if (!term?.following()) host.update(server);
    else if (server.observation.seq > host.get().seq && !lag)
      lag = setTimeout(() => {
        lag = undefined;
        host.update(server);
      }, LAG_MS);
    tell();
  }

  return {
    ...host,
    get live() {
      return host.live;
    },
    update(next) {
      if (next.id !== server.id) return;
      if (next.observation.seq >= server.observation.seq) server = next;
      if (!term?.following() || next.status !== 'open') host.update(next);
    },
    direct: () => shown,
    watch(l) {
      watchers.add(l);
      return () => void watchers.delete(l);
    },
    start() {
      const offs = [
        conn.subscribe(follow),
        conn.onPeer((e) => {
          if (term?.term !== e.term) return;
          try {
            term.event(e);
          } catch {}
        }),
      ];
      follow();
      return () => {
        for (const off of offs) off();
        term?.close();
        term = null;
        clearTimeout(lag);
        lag = undefined;
      };
    },
  };
}

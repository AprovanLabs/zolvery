// Carries a casual match over WebRTC data channels, and leaves it to the
// server whenever a direct connection isn't there. A match devices run alone
// passes the same messages through the server instead.
import {
  checkSignal,
  type DeviceClaim,
  type DeviceEnd,
  FORWARD_CLOSE,
  FORWARD_OPEN,
  FORWARD_PART,
  type LiveMatch,
  type PeerAction,
  type PeerClaim,
  type PeerEvent,
  relayInputPace,
  relayPace,
  type Signal,
  type TablePeers,
} from 'zolvery/platform';
import {
  type Checker,
  checkMove,
  createChecker,
  createDeviceHost,
  createPeerHost,
  type Json,
  joinMessages,
  LIMITS,
  type Match,
  Mismatch,
  MOVED_ON,
  type Move,
  type Outcome,
  PEER_LIMITS,
  type PeerHost,
  type PeerView,
  pointIn,
  proveEnd,
  RULES_FAILED,
  type Rules,
  type RunPoint,
  type RunRole,
  readSaved,
  readToGuest,
  readToHost,
  resumeMatch,
  type Saved,
  type Seat,
  sameResult,
  splitMessage,
  type ToGuest,
  type ToHost,
  withView,
} from 'zolvery/runtime';
import { ApiFailure, api, unreachable } from '../app/api';
import { fetchRules } from '../app/local';
import { hurry, speed } from '../app/prefer';
import { type LiveHost, liveHost } from '../boards/live';
import { type Connection, path } from './connection';
import { keep, keptOf, reporter, settle, unkeep } from './device';
import { LIVE, liveCopy, liveLink, liveSeq } from './realtime';

const CONNECT_MS = 8000;
const REPLY_MS = 10_000;
const BEAT_MS = 5000;
const SILENT_MS = 15_000;
/** How long the server's copy may run ahead of what the host shows. */
const LAG_MS = 8000;
const RETRY_MS = [1000, 4000, 15_000, 60_000];
/** Messages a device accepts in ten seconds. */
const FLOOD = 200;
/** How long a guest waits to see a reported end before asking for its proof. */
const PROOF_MS = 4000;

export type Direct = 'direct' | 'connecting' | 'server' | 'relayed' | 'waiting';

export const canConnect = () => typeof RTCPeerConnection === 'function';
export const newPeerId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Link {
  id: string;
  who: string;
  open: boolean;
  /** True when the server passes this link's messages along. */
  relayed: boolean;
  send(m: ToHost | ToGuest): void;
  take(s: Signal): Promise<void>;
  /** Takes a forwarded piece. */
  piece(part: string): void;
  close(): void;
}

interface LinkEvents {
  offer: boolean;
  max: number;
  /** Messages accepted in ten seconds. */
  flood?: number;
  signal(s: Signal): void;
  opened(): void;
  heard(text: string): void;
  closed(): void;
}

/** What every kind of link shares: pieces, heartbeats, and limits. */
function linkCore(
  id: string,
  who: string,
  o: LinkEvents,
  wire: { relayed: boolean; size?: number; write(part: string): void; shut(): void },
) {
  let done = false;
  let last = Date.now();
  let count = 0;
  let window = Date.now();
  const join = joinMessages(o.max);
  const close = (tell = true) => {
    if (done) return;
    done = true;
    link.open = false;
    clearTimeout(timer);
    clearInterval(beat);
    wire.shut();
    if (tell) o.closed();
  };
  const send = (m: ToHost | ToGuest) => {
    if (!link.open) return;
    try {
      for (const p of splitMessage(JSON.stringify(m), wire.size)) wire.write(p);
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
  const link: Link = {
    id,
    who,
    open: false,
    relayed: wire.relayed,
    send,
    take: async () => {},
    piece() {},
    close: () => close(false),
  };
  return {
    link,
    close,
    done: () => done,
    up() {
      if (done || link.open) return;
      clearTimeout(timer);
      link.open = true;
      last = Date.now();
      o.opened();
    },
    read(data: unknown) {
      if (done) return;
      last = Date.now();
      if (last - window > 10_000) {
        window = last;
        count = 0;
      }
      try {
        const text = join(data);
        if (text === null) return;
        if (++count > (o.flood ?? FLOOD)) throw new Error('Too many messages');
        o.heard(text);
      } catch {
        close();
      }
    },
  };
}

/** A link whose messages the server passes along unread. */
function relayLink(id: string, who: string, o: LinkEvents, out: (part: string) => boolean): Link {
  const core = linkCore(id, who, o, {
    relayed: true,
    size: FORWARD_PART,
    write(part) {
      if (!out(part)) throw new Error('Offline');
    },
    shut: () => void out(FORWARD_CLOSE),
  });
  core.link.piece = (part) => {
    if (part === FORWARD_CLOSE) core.close();
    else if (part === FORWARD_OPEN) {
      if (o.offer) core.up();
    } else core.read(part);
  };
  out(FORWARD_OPEN);
  if (!o.offer) queueMicrotask(core.up);
  return core.link;
}

/** One data channel to another player. */
function openLink(id: string, who: string, ice: string[], o: LinkEvents): Link {
  const pc = new RTCPeerConnection({ iceServers: ice.map((urls) => ({ urls })) });
  let channel: RTCDataChannel | null = null;
  const early: Signal[] = [];
  const core = linkCore(id, who, o, {
    relayed: false,
    write(part) {
      if (channel?.readyState === 'open') channel.send(part);
    },
    shut: () => pc.close(),
  });
  const { link, close } = core;

  const attach = (c: RTCDataChannel) => {
    if (channel) return c.close();
    channel = c;
    c.onopen = core.up;
    c.onclose = () => close();
    c.onerror = () => close();
    c.onmessage = (e) => core.read(e.data);
    if (c.readyState === 'open') core.up();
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
    if (!core.done()) o.signal({ link: id, kind, sdp: pc.localDescription!.sdp });
  };
  if (o.offer) {
    attach(pc.createDataChannel('match', { ordered: true }));
    describe('offer').catch(() => close());
  }

  link.take = async (s) => {
    if (core.done()) return;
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
  };
  return link;
}

/** What one device does during one host's term. */
interface Term {
  term: number;
  carry(move: Move, seq: number): Promise<Outcome | null>;
  event(e: PeerEvent): void;
  /** Hears that the host reported an end. */
  ending(end: DeviceEnd): void;
  /** Whether this device follows the host now. */
  following(): boolean;
  status(): Direct;
  /** Carries traffic of a real-time match. */
  live?(m: Record<string, Json>): void;
  /** Ends a real-time match this device runs. */
  finish?(at: RunPoint): Promise<boolean>;
  close(): void;
}

export type DirectHost = LiveHost & {
  direct(): Direct;
  /** False while a match devices run alone has shown nothing yet. */
  ready(): boolean;
  watch(l: () => void): () => void;
  start(): () => void;
};

const viewOf = (m: Match): PeerView => ({
  seq: m.seq,
  turn: m.turn,
  state: m.state,
  ...(m.result ? { result: m.result } : {}),
});

/**
 * A live match that travels directly between players when it can. The
 * server's copy still decides the result and takes over at any time, unless
 * devices run the match alone.
 */
export function directHost(
  first: LiveMatch,
  conn: Connection,
  me: string,
  onError: (e: Error) => void,
): DirectHost {
  const alone = !!first.device;
  let server = first;
  let term: Term | null = null;
  let lag: ReturnType<typeof setTimeout> | undefined;
  const idle: Direct = alone ? 'waiting' : 'server';
  let shown: Direct = idle;
  const watchers = new Set<() => void>();
  const seat = first.observation.me!;
  /** The latest view of a match devices run alone. */
  let view: PeerView | null = alone ? (keptOf(first.id)?.view ?? null) : null;
  let known: Saved | null = null;
  let loaded: Promise<Rules> | null = null;
  const rulesOf = () => {
    const url = first.rules ?? `/g/${encodeURIComponent(first.version)}/rules.js`;
    if (!alone) return fetchRules(url);
    loaded ??= fetchRules(url).catch((e) => {
      loaded = null;
      throw e;
    });
    return loaded;
  };

  const live = alone && !!first.realtime;
  const flood = live ? LIVE.flood : undefined;
  const wire = liveLink({
    send: (t, m) => {
      if (term?.term === t) term.live?.(m);
    },
    async end(at) {
      if (!at.result) return { ok: false, reason: "This game isn't over" };
      return (await term?.finish?.(at)) ? { ok: true } : { ok: false, reason: MOVED_ON };
    },
  });
  let keptAt = 0;
  /** Whether it is time to keep another copy of a real-time match. */
  const due = () => {
    const t = Date.now();
    if (t - keptAt < LIVE.keepMs) return false;
    keptAt = t;
    return true;
  };

  /** The server's record of a match devices run alone, filled in with what this one saw. */
  const filled = (): LiveMatch => {
    if (!view) return server;
    const o = withView(server.observation, view);
    return {
      ...server,
      observation:
        server.status === 'open'
          ? live
            ? { ...o, run: { seed: '', cursor: 0, step: 0, content: null, link: true } }
            : o
          : { ...o, seq: Math.max(o.seq, server.observation.seq), turn: [] },
    };
  };

  const host = liveHost(alone ? filled() : first, onError, async (raw, seq) => {
    const none: Outcome | null = alone ? { ok: false, reason: MOVED_ON } : null;
    if (!term) return none;
    let move: Move;
    try {
      move = checkMove(raw);
    } catch (e) {
      return alone ? { ok: false, reason: (e as Error).message } : null;
    }
    return (await term.carry(move, seq)) ?? none;
  });

  const tell = () => {
    const now = term?.status() ?? idle;
    if (now === shown) return;
    shown = now;
    for (const l of watchers) l();
  };
  const show = (v: PeerView) => {
    if (alone) {
      const fresh = !view;
      view = {
        seq: v.seq,
        turn: v.turn,
        state: v.state,
        ...(v.result ? { result: v.result } : {}),
      };
      keep(first.id, { view });
      host.reset(filled());
      if (fresh) for (const l of watchers) l();
      return;
    }
    if (server.status !== 'open' || v.seq > server.observation.seq + PEER_LIMITS.ahead) return;
    host.update({ ...server, steps: undefined, observation: withView(server.observation, v) });
    if (v.seq >= server.observation.seq) {
      clearTimeout(lag);
      lag = undefined;
    }
  };
  const fallBack = () => {
    clearTimeout(lag);
    lag = undefined;
    if (alone) return;
    const gap = host.get().seq - server.observation.seq;
    if (gap > 0) host.reset(server);
    else host.update(server);
  };

  function begin(p: TablePeers): Term {
    let over = false;
    const d = p.device;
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
    const relay = (id: string, who: string, o: LinkEvents) =>
      relayLink(id, who, o, (part) => conn.forward({ term: p.term, to: who, link: id, part }));
    const through = (who: string) => {
      const now = conn.get().table?.peers?.device?.relayed ?? d?.relayed ?? [];
      return now.includes(who) || now.includes(me);
    };
    const end = () => {
      over = true;
      for (const l of links.values()) l.close();
      links.clear();
    };
    const remember = (s: Saved) => {
      known = s;
      keep(first.id, { saved: s });
    };
    const role = (r: Pick<RunRole, 'role' | 'seed' | 'at' | 'pace'>) =>
      wire.set({
        term: p.term,
        bots: d!.setup.seats.map((s) => s.bot),
        ...(d!.matched ? { matched: true as const } : {}),
        ...r,
      });
    const keepLive = (s: Saved) => {
      known = s;
      view = viewOf(s.match);
      keep(first.id, { saved: s, view });
    };
    return p.host === me ? hosting() : joining(p.host!);

    function hosting(): Term {
      let runner: Pick<PeerHost, 'move' | 'close'> | null = null;
      let greet: (s: Seat) => void = () => {};
      let reports: ReturnType<typeof reporter> | null = null;
      let lonely = false;
      let device: ReturnType<typeof createDeviceHost> | null = null;
      let toldAt = Date.now();
      const pace = () => {
        const through = [...links.values()].filter((l) => l.open && l.relayed).length;
        return through ? relayPace(through) : LIVE.direct;
      };
      const patience = setTimeout(() => {
        lonely = true;
        tell();
      }, CONNECT_MS);
      const held: PeerEvent[] = [];
      const giveUp = () => {
        if (over) return;
        runner?.close();
        runner = null;
        if (live) wire.set(null);
        reports?.stop();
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
      const shared = {
        fail: giveUp,
        // Hidden tabs slow timers down, so don't pace bots there.
        botDelayMs: { speed: () => (document.hidden ? null : speed()), hurry: () => hurry() },
        audience: () => [
          seat,
          ...[...links.values()].filter((l) => l.open).map((l) => seatOf(l.who)),
        ],
      };
      void (async () => {
        try {
          const rules = await rulesOf();
          if (d) {
            const { save } = await call<DeviceClaim>('claim');
            const mine = known ?? keptOf(first.id)?.saved;
            const saved = await resumeMatch(rules, d.setup, [save], d.checked, mine);
            if (over) return;
            const r = reporter(call, d.checked);
            reports = r;
            const run = createDeviceHost({
              ...shared,
              rules,
              saved,
              checked: d.checked,
              live,
              me: seat,
              show: (_, v) => show(v),
              send: (s, m) => links.get(p.seats[s]!)?.send(m),
              ended: r.finish,
              changed(s, rep) {
                remember(s);
                r.tell(s, rep);
              },
            });
            runner = run;
            device = run;
            greet = (s) => void run.join(s);
            await run.join(seat);
            void run.open();
            if (live && !over && runner && !run.match.result) {
              const { seed, step, cursor, state } = run.match;
              role({ role: 'host', seed, at: { step, cursor, state, result: null }, pace: pace() });
            }
          } else {
            const { match, recent } = await call<PeerClaim>('claim');
            if (over) return;
            const run = createPeerHost({
              ...shared,
              rules,
              match,
              recent,
              commit,
              show(s, v) {
                if (s === seat) show(v);
                else links.get(p.seats[s]!)?.send({ t: 'view', ...v });
              },
            });
            runner = run;
            greet = (s) => void run.sync(s);
          }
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

      function accept(who: string, id: string, relayed: boolean) {
        const from = seatOf(who);
        links.get(who)?.close();
        let busy = 0;
        const o: LinkEvents = {
          offer: false,
          max: LIMITS.moveBytes + 256,
          flood,
          signal: signal(who),
          opened() {
            greet(from);
            if (live) wire.pace(pace());
            tell();
          },
          closed() {
            if (links.get(who) === made) links.delete(who);
            if (live && !over && runner) wire.pace(pace());
            tell();
          },
          heard(text) {
            const m = readToHost(text);
            if (m.t === 'ping') return made.send({ t: 'pong' });
            if (m.t === 'live') {
              if (live && runner) wire.hear(from, p.term, m.m);
              return;
            }
            if (m.t !== 'move' || !runner) return;
            if (++busy > PEER_LIMITS.waiting) throw new Error('Too many moves');
            void runner.move(from, m.move, m.seq).then((r) => {
              busy--;
              made.send({ t: 'reply', id: m.id, ...r });
            });
          },
        };
        const made: Link = relayed ? relay(id, who, o) : openLink(id, who, p.ice, o);
        links.set(who, made);
        return made;
      }

      function handle(e: PeerEvent) {
        if (!runner) return;
        if (e.kind === 'forward') {
          if (!d || seatOf(e.from) < 0) return;
          const l = links.get(e.from);
          if (l?.id === e.link) l.piece(e.part);
          else if (e.part === FORWARD_OPEN) accept(e.from, e.link, true);
          return;
        }
        if (e.kind === 'signal') {
          const s = checkSignal(e.signal);
          if (seatOf(e.from) < 0) return;
          let l = links.get(e.from);
          if (l?.id !== s.link) {
            if (s.kind !== 'offer' || (d && through(e.from))) return;
            l = accept(e.from, s.link, false);
          }
          void l.take(s);
          return;
        }
        void runner.move(e.seat, e.move, e.seq, e.id).then((r) => {
          if (over || !runner) return;
          if (reports) return reports.answer(e.id, r.ok ? undefined : r.reason);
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
        ending() {},
        live(m) {
          if (!runner || !device) return;
          for (const l of links.values()) l.send({ t: 'live', m });
          if (!due()) return;
          const at = pointIn(m, p.seats.length);
          if (!at || at.result) return;
          const quiet = Date.now() - toldAt < LIVE.tellMs;
          if (!quiet) toldAt = Date.now();
          device.mark(at, liveSeq(at.step), quiet);
          if (quiet) keepLive({ match: device.match, log: [] });
        },
        async finish(at) {
          if (!runner || !device) return false;
          await device.finish(at);
          return !!device.match.result;
        },
        following: () => !!runner,
        status() {
          if (!runner) return d ? 'connecting' : 'server';
          const others = p.seats.filter((s) => s && s !== me).length;
          const open = [...links.values()].filter((l) => l.open);
          if (d && open.some((l) => l.relayed)) return 'relayed';
          if (!others || open.length) return 'direct';
          if (d) return 'connecting';
          return lonely ? 'server' : 'connecting';
        },
        close() {
          clearTimeout(patience);
          reports?.stop();
          runner?.close();
          runner = null;
          if (live) wire.set(null);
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
      let checker: Checker | null = null;
      let rules: Rules | null = null;
      let broken = false;
      let confirmed = false;
      let proving: ReturnType<typeof setTimeout> | undefined;
      let asked = false;
      const sent: string[] = [];
      let floor = d?.floor;
      let seed: string | null = null;

      const dispute = (e: unknown) => {
        if (over || broken) return;
        if (!(e instanceof Mismatch)) {
          onError(new Error(RULES_FAILED));
          return;
        }
        broken = true;
        unkeep(first.id);
        link?.close();
        link = null;
        void call('dispute').catch(() => conn.refresh());
      };
      const agree = (s: Saved) => {
        if (confirmed || !s.match.result) return;
        confirmed = true;
        clearTimeout(proving);
        void call('confirm', { seq: s.match.seq, result: s.match.result }).catch(() => {});
      };
      const reached = () => {
        synced = true;
        tries = 0;
        worked = !link?.relayed;
        tell();
      };

      const lost = () => {
        const was = link;
        link?.close();
        link = null;
        synced = false;
        checker = null;
        seed = null;
        if (live) wire.set(null);
        for (const done of [...pending.values()]) done(null);
        if (over || broken) return;
        fallBack();
        tell();
        clearTimeout(retry);
        // Without a direct connection, go through the server. One that worked gets another try.
        if (d && !was?.relayed) {
          if (worked) {
            worked = false;
            retry = setTimeout(dial, RETRY_MS[0]);
            return;
          }
          relayed = true;
          return dial();
        }
        retry = setTimeout(dial, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
      };
      let relayed = !!d && (!canConnect() || through(to));
      let worked = false;

      function follow(m: ToGuest) {
        if (!d) return;
        if (d.checked) {
          const c = checker;
          if (c && (m.t === 'start' || m.t === 'moves' || m.t === 'view' || m.t === 'end'))
            c.take(m).catch((e) => c === checker && dispute(e));
          return;
        }
        if (live && m.t === 'start') seed = m.seed ?? null;
        if (live && m.t === 'live') {
          if (!synced || !seed) return;
          wire.hear(seatOf(to), p.term, m.m);
          if (!due()) return;
          const at = pointIn(m.m, p.seats.length);
          if (at && !at.result) keepLive(liveCopy(d.setup, seed, at));
          return;
        }
        if (m.t === 'view' || m.t === 'end') {
          show(m);
          reached();
          if (live && seed && m.t === 'view')
            role({
              role: 'guest',
              seed,
              pace: link?.relayed
                ? relayInputPace(p.seats.filter((s) => s).length - 1)
                : LIVE.direct,
            });
        }
      }

      function dial() {
        if (over || broken) return;
        const id = newPeerId();
        if (d?.checked && rules)
          checker = createChecker({
            rules,
            setup: d.setup,
            me: seat,
            saved: known,
            floor,
            asked: sent,
            show(s) {
              if (over || link?.id !== id) return;
              floor = undefined;
              remember(s);
              show(viewOf(s.match));
              reached();
              agree(s);
            },
          });
        const o: LinkEvents = {
          offer: true,
          max: PEER_LIMITS.chars,
          flood,
          signal: signal(to),
          opened: tell,
          closed: lost,
          heard(text) {
            const m = readToGuest(text, p.seats.length);
            if (m.t === 'ping') link?.send({ t: 'pong' });
            else if (m.t === 'reply')
              pending.get(m.id)?.(m.ok ? { ok: true } : { ok: false, reason: m.reason });
            else if (d) follow(m);
            else if (m.t === 'view') {
              synced = true;
              tries = 0;
              show(m);
              tell();
            }
          },
        };
        try {
          if (d && through(to)) relayed = true;
          link = relayed ? relay(id, to, o) : openLink(id, to, p.ice, o);
        } catch {
          lost();
        }
        tell();
      }

      if (d?.checked)
        rulesOf().then((r) => {
          rules = r;
          const k = keptOf(first.id)?.saved;
          if (!known && k)
            try {
              known = readSaved(k, d.setup);
            } catch {}
          dial();
        }, dispute);
      else dial();

      return {
        term: p.term,
        carry(move, seq) {
          if (!link?.open || !synced) return Promise.resolve(null);
          const id = ++ids;
          checker?.ask(move);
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
          else if (e.kind === 'forward' && e.from === to) {
            if (link?.id === e.link) link.piece(e.part);
            else if (e.part !== FORWARD_CLOSE)
              conn.forward({ term: p.term, to, link: e.link, part: FORWARD_CLOSE });
          }
        },
        ending(at) {
          if (!d?.checked || asked) return;
          asked = true;
          proving = setTimeout(
            async () => {
              if (over || confirmed || broken) return;
              try {
                const r = await rulesOf();
                const { save } = await call<{ save: string | null }>('proof');
                if (over || confirmed || broken) return;
                if (!save) throw new Mismatch('No proof');
                const s = await proveEnd(r, d.setup, save, at, known, floor);
                if (over || confirmed || !sameResult(s.match.result, at.result)) return;
                show(viewOf(s.match));
                agree(s);
              } catch (e) {
                if (e instanceof Mismatch) dispute(e);
              }
            },
            synced ? PROOF_MS : 0,
          );
        },
        live(m) {
          if (synced) link?.send({ t: 'live', m });
        },
        following: () => synced,
        status: () =>
          synced ? (link?.relayed ? 'relayed' : 'direct') : tries && !d ? 'server' : 'connecting',
        close() {
          clearTimeout(retry);
          clearTimeout(proving);
          end();
          lost();
        },
      };
    }
  }

  function record(next: LiveMatch) {
    const was = server;
    server = next;
    if (next.status !== 'open') settle(first.id);
    if (was.status !== next.status || !view) host.reset(filled());
  }

  /** What arrived for a term this device hasn't been told of yet. */
  const ahead: PeerEvent[] = [];
  function hear(e: PeerEvent) {
    if (term?.term !== e.term) {
      const known = conn.get().table?.peers?.term ?? 0;
      if (alone && e.term > known && ahead.length < 100) ahead.push(e);
      return;
    }
    try {
      term.event(e);
    } catch {}
  }

  function follow() {
    const { table, link } = conn.get();
    const m = table?.match;
    if (!m || m.id !== first.id) return;
    if (alone) record(m);
    else if (m.observation.seq >= server.observation.seq) server = m;
    const p = server.status === 'open' && link === 'live' ? table!.peers : undefined;
    const want = p?.host ? p : null;
    if (term && term.term !== want?.term) {
      term.close();
      term = null;
      fallBack();
    }
    if (!term && want) {
      term = begin(want);
      for (const e of ahead.splice(0)) hear(e);
    }
    if (alone) {
      if (want?.device?.ending) term?.ending(want.device.ending);
      return tell();
    }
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
    ...(live && { run: wire.run }),
    get live() {
      return host.live;
    },
    update(next) {
      if (next.id !== server.id) return;
      if (alone) {
        if (next.status !== 'open' || server.status === 'open') record(next);
        return;
      }
      if (next.observation.seq >= server.observation.seq) server = next;
      if (!term?.following() || next.status !== 'open') host.update(next);
    },
    direct: () => shown,
    ready: () => !alone || !!view,
    watch(l) {
      watchers.add(l);
      return () => void watchers.delete(l);
    },
    start() {
      // The term comes first, so that what arrived early reaches it.
      follow();
      const offs = [conn.subscribe(follow), conn.onPeer(hear)];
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

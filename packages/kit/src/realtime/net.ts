// A real-time match for several seats inside a view. Alone, the view runs it.
// Across devices, the host's view runs it and sends snapshots, and every other
// view runs a little ahead of those so its own player feels no delay.
import type { Game, Json, Observation, Outcome, Result, Seat, Strength } from '../api';
import { check, isInt, isNum, isObject } from '../runtime/check';
import { checkPoint, type RunDown, type RunPoint, type RunRole } from './link';
import type { Run, RunCall, RunPhase } from './run';
import { checkHeld, contextOf, type Versus, versus } from './sim';
import type { RunStart } from './tape';
import { listenLive, uplink } from './wire';

export const NET = {
  /** Countdown before play, online and on one device. */
  countMs: 3000,
  localCountMs: 2000,
  /** How long a guest may be silent before the match waits for them. */
  silentMs: 2000,
  /** How long the match waits for a player before a bot takes over. */
  waitMs: 8000,
  /** The same before the first step, while devices connect. */
  joinMs: 12_000,
  /** How long a guest waits on a silent host before saying so. */
  stallMs: 1500,
  /** Furthest a guest runs ahead of the host, in milliseconds. */
  aheadMs: 400,
  /** Furthest ahead an input may be scheduled. */
  queueMs: 1000,
  /** Inputs in one message, and waiting for one seat. */
  batch: 8,
  queued: 24,
  /** Waiting inputs repeated in one snapshot. */
  echoed: 6,
  /** Least often a device says anything. */
  beatMs: 400,
  /** Characters a second one device sends. */
  charsPerSecond: 40_000,
} as const;

/** What holds a match for several seats up. */
export interface RunHold {
  /** `start` waits for this player, `connect` for other devices, `away` for players, `count` counts down. */
  kind: 'start' | 'connect' | 'away' | 'count';
  /** Seats waited for. */
  seats: Seat[];
  /** Whole seconds left of a countdown. */
  count: number;
}

export interface NetOptions {
  now?: () => number;
  listen?: (fn: (d: RunDown) => void) => () => void;
  countMs?: number;
  hidden?: () => boolean;
}

type Stamped = [id: number, step: number, input: Json];
interface Peer {
  session: number;
  heard: number;
  /** Since when this seat has been away, or null. */
  away: number | null;
  filled: boolean;
  /** The last input taken. */
  ack: number;
  queue: Stamped[];
  ping: number;
  pingAt: number;
}

const STRENGTHS: readonly unknown[] = [null, 'easy', 'medium', 'hard'];
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const pointOf = ({ sim }: Versus): RunPoint => ({
  step: sim.step,
  cursor: sim.cursor,
  state: sim.state,
  result: sim.result,
});

export function createVersus(
  game: Game,
  seen: Observation,
  call: RunCall,
  o: NetOptions = {},
): Run {
  const { rate, maxSteps } = game.realtime!;
  const now = o.now ?? (() => performance.now());
  const hidden = o.hidden ?? (() => typeof document !== 'undefined' && document.hidden);
  const n = seen.seats.length;
  const me = seen.me;
  const start = seen.run;
  const linked = !!start?.link;
  const base = contextOf(seen, start?.content ?? null);
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of listeners) l();
  };

  let phase: RunPhase = seen.result ? 'done' : start ? 'ready' : 'closed';
  let problem = '';
  let v: Versus | null = null;
  let shown: any = seen.state;
  let hold: RunHold | null = null;
  let fixed = 0;
  let countEnd = 0;
  let counting = false;
  let begun = false;
  let saving = false;
  let ended: RunPoint | null = null;
  let filled: Seat[] = [];
  let holdMs = 0;

  const setHold = (kind: RunHold['kind'] | null, seats: Seat[] = [], count = 0) => {
    if (!kind) {
      if (!hold) return;
      hold = null;
    } else {
      if (hold && hold.kind === kind && hold.count === count && hold.seats.join() === seats.join())
        return;
      hold = { kind, seats, count };
    }
    tell();
  };
  const setPhase = (p: RunPhase) => {
    if (p === phase) return;
    phase = p;
    tell();
  };
  const setFilled = (list: Seat[]) => {
    if (list.join() === filled.join()) return;
    filled = list;
    tell();
  };
  const make = (from: RunStart, state: unknown, bots?: (Strength | null)[]) =>
    versus(game, clone(base), from, clone(state), bots);
  const begin = () => {
    if (begun) return;
    begun = true;
    try {
      call({ begin: true }).catch(() => undefined);
    } catch {}
  };
  const countdown = (ms: number) => {
    counting = ms > 0;
    countEnd = now() + ms;
  };
  const left = () => (counting ? Math.max(0, Math.ceil((countEnd - now()) / 1000)) : 0);
  const finish = (at: RunPoint) => {
    ended = at;
    hold = null;
    phase = 'saving';
    tell();
  };

  // Across devices.
  let role: RunRole | null = null;
  const send = uplink(call);
  let sentAt = -Infinity;
  let seq = 0;
  let people: (Strength | null)[] = [];
  let peers: (Peer | null)[] = [];
  let paused = false;
  let lastPump = 0;

  const gap = (chars = 0) =>
    Math.max(1000 / (role?.pace || 10), (chars * 1000) / NET.charsPerSecond);
  const out = (m: object, must = false) => {
    if (!role || !send(role.term, m as Record<string, Json>, must)) return false;
    sentAt = now();
    return true;
  };

  // Host side.
  const snapshot = () => {
    if (!v) return;
    const t = now();
    const q: Json[] = [];
    const acks = peers.map((p) => p?.ack ?? 0);
    peers.forEach((p, seat) => {
      if (!p) return;
      // Inputs left out here stay with their sender, who repeats them.
      const room = Math.max(1, Math.floor(NET.echoed / n));
      for (const [id, step, input] of p.queue.slice(0, room)) q.push([seat, id, step, input]);
      if (p.queue.length > room) acks[seat] = p.queue[room - 1][0];
    });
    out(
      {
        ...pointOf(v),
        n: ++seq,
        h: v.held,
        b: v.bots,
        a: acks,
        s: peers.map((p) => p?.session ?? 0),
        e: peers.map((p) => (p?.ping ? [p.ping, Math.round(t - p.pingAt)] : null)),
        q,
        w: hold?.kind === 'away' ? hold.seats : [],
        c: counting ? Math.max(1, Math.round(countEnd - t)) : 0,
        ...(paused ? { z: 1 } : {}),
      },
      !!v.sim.result || paused,
    );
  };
  let size = 0;

  function hearGuest(seat: Seat, m: Record<string, any>) {
    const p = peers[seat];
    if (!p || !v || !isInt(m.s, 1, 2 ** 31) || !isNum(m.p)) return;
    const t = now();
    if (m.s !== p.session) {
      p.session = m.s;
      p.ack = 0;
      p.queue = [];
    }
    p.heard = t;
    p.ping = m.p;
    p.pingAt = t;
    if (p.away !== null) {
      p.away = null;
      if (p.filled) {
        p.filled = false;
        v.bots[seat] = null;
        v.held[seat] = null;
        setFilled(filled.filter((s) => s !== seat));
      }
    }
    if (!Array.isArray(m.i)) return;
    const most = v.sim.step + Math.ceil((NET.queueMs * rate) / 1000);
    for (const e of m.i.slice(0, NET.batch)) {
      if (!Array.isArray(e) || !isInt(e[0], 1, 1e9) || !isInt(e[1], 0, 1e6)) continue;
      if (e[0] <= p.ack) continue;
      let input: Json;
      try {
        input = checkHeld(e[2]);
      } catch {
        continue;
      }
      p.ack = e[0];
      const last = p.queue.at(-1)?.[1] ?? 0;
      p.queue.push([e[0], Math.max(last, v.sim.step, Math.min(most, e[1])), input]);
      if (p.queue.length > NET.queued) p.queue.splice(0, 1);
    }
  }

  /** Decides whether the host's match may run now. */
  function govern() {
    if (!v || v.sim.result) return;
    const t = now();
    const waiting: Seat[] = [];
    const fill: Seat[] = [];
    peers.forEach((p, seat) => {
      if (!p) return;
      if (p.away === null && t - p.heard > NET.silentMs) {
        p.away = t;
        p.queue = [];
      }
      if (p.away !== null && !p.filled) {
        const patience = v!.sim.step === 0 && !p.session ? NET.joinMs : NET.waitMs;
        if (!role?.matched && t - p.away > patience) {
          p.filled = true;
          v!.bots[seat] = 'medium';
        } else waiting.push(seat);
      }
      if (p.filled) fill.push(seat);
    });
    setFilled(fill);
    const was = hold?.kind;
    if (waiting.length) {
      counting = false;
      setHold('away', waiting);
    } else {
      if (was === 'away' || was === 'connect') countdown(o.countMs ?? NET.countMs);
      if (counting && t >= countEnd) counting = false;
      if (counting) setHold('count', [], left());
      else setHold(null);
    }
    if (hold?.kind !== was && t - sentAt > 50) snapshot();
  }

  // Guest side.
  let session = 1;
  let ids = 0;
  let mine: Stamped[] = [];
  let heardN = 0;
  let heardAt = 0;
  let rtt = -1;
  let anchor = { step: 0, at: 0 };
  let hostSeat: Seat = 0;
  let stalled = false;
  let others: [Seat, number, Json][] = [];
  let fresh = true;
  let dirty = false;
  let remoteHold: { seats: Seat[]; until: number; paused: boolean } = {
    seats: [],
    until: 0,
    paused: false,
  };

  const lead = () => Math.min(NET.aheadMs, (rtt < 0 ? 100 : rtt) + 25);
  const target = () => anchor.step + ((now() - anchor.at + lead()) * rate) / 1000;

  let applied = 0;
  let sent = 0;

  function predict(sim: Versus) {
    const at = sim.sim.step;
    if (others.length) {
      for (const [seat, step, input] of others)
        if (step <= at && !sim.bots[seat]) sim.held[seat] = input;
      others = others.filter(([, step]) => step > at);
    }
    for (const [id, step, input] of mine)
      if (id > applied && step <= at) {
        sim.held[me!] = input;
        applied = id;
      }
    sim.tick();
  }

  function hearHost(from: Seat, m: Record<string, any>) {
    if (!role || ended || !isInt(m.n, 1, 1e9) || m.n <= heardN) return;
    let at: RunPoint;
    let held: Json[];
    let bots: (Strength | null)[];
    try {
      at = checkPoint(m, n, maxSteps);
      check(Array.isArray(m.h) && m.h.length === n, 'held');
      check(Array.isArray(m.b) && m.b.length === n && m.b.every((b) => STRENGTHS.includes(b)), 'b');
      check(Array.isArray(m.a) && Array.isArray(m.s) && Array.isArray(m.e), 'acks');
      check(Array.isArray(m.q) && m.q.length <= n * NET.queued && Array.isArray(m.w), 'q');
      held = m.h.map(checkHeld);
      bots = m.b;
    } catch {
      return;
    }
    const t = now();
    heardN = m.n;
    heardAt = t;
    hostSeat = from;
    stalled = false;
    const echo = m.s[me!] === session ? m.e[me!] : null;
    if (Array.isArray(echo) && isNum(echo[0]) && isNum(echo[1])) {
      const took = Math.max(0, Math.min(2000, t - echo[0] - echo[1]));
      rtt = rtt < 0 ? took : rtt + (took - rtt) * 0.15;
    }
    const ack = m.s[me!] === session && isInt(m.a[me!], 0, 1e9) ? m.a[me!] : 0;
    const queued: Stamped[] = [];
    others = [];
    for (const e of m.q) {
      if (!Array.isArray(e) || !isInt(e[0], 0, n - 1) || !isInt(e[2], 0, 1e6)) continue;
      let input: Json;
      try {
        input = checkHeld(e[3]);
      } catch {
        continue;
      }
      if (e[0] === me) {
        if (m.s[me!] === session && isInt(e[1], 1, 1e9)) queued.push([e[1], e[2], input]);
      } else others.push([e[0], e[2], input]);
    }
    mine = [...queued, ...mine.filter(([id]) => id > ack)];
    applied = 0;

    const next = make(
      { ...start!, seed: role.seed, cursor: at.cursor, step: at.step },
      at.state,
      bots,
    );
    next.held = held;
    setFilled(bots.flatMap((b, s) => (b && !role!.bots[s] ? [s] : [])));
    if (at.result) {
      next.sim.result = at.result;
      v = next;
      return finish(at);
    }
    const seats = m.w.filter((s: unknown) => isInt(s, 0, n - 1)) as Seat[];
    remoteHold = {
      seats,
      until: isNum(m.c) && m.c > 0 ? t + Math.min(m.c, 10_000) - Math.max(0, rtt) / 2 : 0,
      paused: m.z === 1,
    };
    const before = v?.sim.step ?? 0;
    anchor = { step: at.step, at: t };
    v = next;
    const waiting = seats.length > 0 || remoteHold.paused || remoteHold.until > t;
    if (!waiting) {
      const want = Math.floor(target());
      const most = at.step + Math.ceil(((NET.aheadMs + 300) * rate) / 1000);
      const to = fresh || Math.abs(before - want) > rate / 3 ? want : Math.min(before, most);
      while (v.sim.step < Math.max(to, at.step) && !v.sim.result) predict(v);
      if (!fresh) fixed++;
      fresh = false;
    } else fresh = true;
    follow();
  }

  function follow() {
    if (!v || ended) return;
    const t = now();
    if (t - heardAt > NET.stallMs) stalled = true;
    if (stalled || remoteHold.paused) setHold('away', [hostSeat]);
    else if (remoteHold.seats.length) setHold('away', remoteHold.seats);
    else if (remoteHold.until > t) setHold('count', [], Math.ceil((remoteHold.until - t) / 1000));
    else setHold(null);
  }

  function upload() {
    const t = now();
    const since = t - sentAt;
    // In a matched game, leaving the page holds the match up.
    if (role?.matched && hidden()) return;
    if (since < gap() || (!dirty && since < NET.beatMs)) return;
    if (out({ s: session, p: Math.max(1, Math.round(t)), i: mine.slice(-NET.batch) })) {
      dirty = false;
      sent = ids;
    }
  }

  /** Where this device had carried the match as host, should its view attach again. */
  let kept: { term: number; at: RunPoint } | null = null;

  function take(r: RunRole) {
    if (phase === 'done') return;
    if (ended) {
      // Another device carries on, so this end was never saved.
      if (r.role === 'none' || r.term === role?.term) return;
      ended = null;
      saving = false;
      problem = '';
      phase = 'playing';
      tell();
    }
    const same = role && role.term === r.term && role.role === r.role;
    if (same) {
      role = r;
      return;
    }
    if (v && !v.sim.result) shown = v.sim.state;
    role = r;
    v = null;
    counting = false;
    paused = false;
    sentAt = -Infinity;
    setFilled([]);
    if (r.role === 'none') return setHold('connect');
    people = r.bots;
    const t = now();
    if (r.role === 'host') {
      const at = (kept?.term === r.term ? kept.at : r.at) ?? {
        step: 0,
        cursor: 0,
        state: shown,
        result: null,
      };
      v = make({ ...start!, seed: r.seed, cursor: at.cursor, step: at.step }, at.state, r.bots);
      lastPump = t;
      peers = people.map((b, s) =>
        b || s === me
          ? null
          : {
              session: 0,
              heard: t,
              away: t,
              filled: false,
              ack: 0,
              queue: [],
              ping: 0,
              pingAt: t,
            },
      );
      hold = { kind: 'connect', seats: [], count: 0 };
      govern();
      tell();
      return;
    }
    session = 1 + Math.floor(Math.random() * 2 ** 30);
    ids = sent = 0;
    mine = [];
    heardN = 0;
    heardAt = t;
    rtt = -1;
    fresh = true;
    stalled = false;
    setHold('connect');
    upload();
  }

  let off: (() => void) | null = null;
  const attach = () => {
    if (!linked || off || phase === 'done' || phase === 'closed') return;
    off = (o.listen ?? listenLive)((d) => {
      if ('role' in d) return take(d.role);
      if (!role || d.term !== role.term || !isObject(d.m)) return;
      if (role.role === 'host') hearGuest(d.from, d.m);
      else if (role.role === 'guest') hearHost(d.from, d.m);
    });
  };

  if (start && phase === 'ready') {
    if (linked) hold = { kind: 'connect', seats: [], count: 0 };
    else {
      v = make(start, seen.state);
      // Bots playing alone need nobody to start them.
      if (me === null) countdown(o.countMs ?? 0);
      else hold = { kind: 'start', seats: [], count: 0 };
      if (counting) hold = { kind: 'count', seats: [], count: left() };
    }
  }

  const hosting = () => !linked || role?.role === 'host';

  const run: Run = {
    rate,
    maxSteps,
    get phase() {
      return phase;
    },
    get state() {
      return v ? v.sim.state : shown;
    },
    get step() {
      return v ? v.sim.step : 0;
    },
    get problem() {
      return problem;
    },
    many: {
      linked,
      get hold() {
        return hold;
      },
      get filled() {
        return filled;
      },
      get fixed() {
        return fixed;
      },
      delay(ms) {
        holdMs = ms;
      },
      get rtt() {
        return rtt;
      },
      attach() {
        attach();
        return () => {
          off?.();
          off = null;
          if (v) shown = v.sim.state;
          if (v && role?.role === 'host' && !v.sim.result)
            kept = { term: role.term, at: pointOf(v) };
          if (!ended) role = null;
        };
      },
      go() {
        if (linked || hold?.kind !== 'start') return;
        countdown(o.countMs ?? NET.localCountMs);
        if (counting) setHold('count', [], left());
        else setHold(null);
      },
      pump() {
        if (ended || phase === 'done' || phase === 'closed') return;
        const t = now();
        if (!linked) {
          if (counting) {
            if (t >= countEnd) {
              counting = false;
              setHold(null);
            } else setHold('count', [], left());
          }
          return;
        }
        if (role?.role === 'host' && v) {
          if (paused && hidden()) {
            if (t - sentAt >= NET.beatMs) snapshot();
            return;
          }
          // Back from a hidden tab or a long stall.
          if (paused || (t - lastPump > 1500 && v.sim.step > 0 && !hold)) {
            paused = false;
            countdown(o.countMs ?? NET.countMs);
            for (const p of peers) if (p) p.heard = t;
          }
          lastPump = t;
          govern();
          const since = t - sentAt;
          const every = hold ? Math.max(gap(size), 200) : gap(size);
          if (since >= every) {
            size = JSON.stringify(v.sim.state).length + 200;
            const was = sentAt;
            snapshot();
            // Steps rarely fall on the beat, so time lost waiting counts toward the next.
            if (sentAt === t && since < every * 2) sentAt = was + every;
          }
        } else if (role?.role === 'guest') {
          follow();
          upload();
        }
      },
      hide() {
        if (role?.role !== 'host' || !v || ended) return;
        paused = true;
        snapshot();
      },
      pace() {
        if (!linked || role?.role !== 'guest' || !v || hold) return 1;
        const off = target() - v.sim.step;
        if (Math.abs(off) < 1.5) return 1;
        return 1 + Math.max(-0.1, Math.min(0.15, (off / rate) * 1.5));
      },
      stop(result: Result, state: unknown) {
        if (phase === 'done') return;
        if (ended) return setPhase('done');
        if (state != null && (linked || !v)) {
          shown = state;
          v = null;
        }
        ended = { step: 0, cursor: 0, state: null, result };
        hold = null;
        phase = 'done';
        tell();
      },
    },
    input(raw) {
      if (!v || me === null || ended || phase === 'done' || phase === 'closed') return false;
      if (linked && hold) return false;
      let input: Json;
      try {
        input = checkHeld(raw);
      } catch {
        return false;
      }
      if (hosting()) {
        v.held[me] = input;
        return true;
      }
      const at = v.sim.step;
      const last = mine.at(-1);
      if (last && last[1] === at && last[0] > sent) last[2] = input;
      else mine.push([++ids, at, input]);
      if (mine.length > 64) mine.shift();
      dirty = true;
      upload();
      return true;
    },
    tick() {
      if (!v || hold || ended || phase === 'done' || phase === 'closed') return false;
      if (phase === 'ready') {
        begin();
        setPhase('playing');
      }
      if (hosting()) {
        const at = v.sim.step;
        peers.forEach((p, seat) => {
          if (!p) return;
          while (p.queue.length && p.queue[0][1] <= at) v!.held[seat] = p.queue.shift()![2];
        });
        v.tick();
        if (v.sim.result) {
          v.sim.settle();
          if (linked) snapshot();
          finish(pointOf(v));
          const ms = Math.min(3000, Math.max(0, holdMs));
          if (ms > 0) setTimeout(() => void run.save(), ms);
          else void run.save();
        }
        return true;
      }
      // Too far past the last word from the host.
      if (v.sim.result || v.sim.step - anchor.step > ((NET.aheadMs + 500) * rate) / 1000)
        return false;
      predict(v);
      return true;
    },
    async save() {
      if (!ended || phase === 'done' || saving || !hosting()) return;
      saving = true;
      problem = '';
      setPhase('saving');
      let r: Outcome;
      try {
        r = (await call({ end: ended })) as Outcome;
      } catch {
        r = { ok: false, reason: '' };
      }
      saving = false;
      if (!ended) return;
      if (r?.ok) return setPhase('done');
      if ((phase as RunPhase) === 'done') return;
      problem = r?.reason || "The result couldn't be saved.";
      setPhase('failed');
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return run;
}

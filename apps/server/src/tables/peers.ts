// Chooses the device that runs each casual match and introduces the others to it.
import {
  can,
  checkAnswer,
  checkCommit,
  checkForward,
  checkPeerCall,
  checkSignal,
  type DeviceClaim,
  type DeviceEnd,
  FORWARD_CLOSE,
  FORWARD_OPEN,
  type Forward,
  MATCHMAKING_LIMITS,
  type PeerAction,
  type PeerEvent,
  relayLoad,
  relayPace,
  SAVE_CHARS,
  SAVE_MS,
  type Table,
  type TablePeers,
} from 'zolvery/platform';
import {
  checkReport,
  checksMoves,
  type DeviceReport,
  type DeviceSetup,
  isCarryOn,
  isVersus,
  MOVED_ON,
  type Move,
  PEER_LIMITS,
  type Seat,
  sameResult,
} from 'zolvery/runtime';
import { type App, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { serializer } from '../core/shared';
import type { LiveSocket } from '../core/socket';
import { MATCHES, type MatchRecord, type Moved } from '../matches/service';
import { keptLeases, meter } from './devices';

const R = MATCHMAKING_LIMITS.realtime;

export const PEER_TIMING = {
  /** How long a host may be away before another device takes over. */
  graceMs: 3000,
  /** How long a chosen host has to take the match. */
  claimMs: 15_000,
  /** How long the host has to answer a relayed move. */
  relayMs: 8000,
  /** Relayed moves waiting at once, in all and for one match. */
  relays: 24,
  relaysEach: 12,
  /** The same grace in a match devices run alone, where taking over may lose moves. */
  aloneGraceMs: 20_000,
  /** How long such a match waits for any device to run it before closing. */
  orphanMs: 180_000,
  /** How long a host that failed waits before it may try again. */
  benchMs: 30_000,
  /** How long a checked result waits for another device to agree. */
  confirmMs: 12_000,
  /** Least time between two saved copies. */
  saveMs: SAVE_MS * 0.8,
  /** How often a matched real-time match checks who is there. */
  watchMs: 1000,
  /** The waits of such a match. `winMs` is how long before a win may be claimed. */
  arriveMs: R.arriveMs,
  hideMs: R.hideMs,
  winMs: R.claimMs,
  forfeitMs: R.forfeitMs,
  overtimeMs: R.overtimeMs,
};

/** How a message of a real-time match begins on a forwarded link. */
const LIVE_PART = '{"t":"live"';

const DEFAULT_STUN = 'stun:stun.cloudflare.com:3478';

/** STUN servers from `STUN_URLS`. `off` uses none. */
export function stunServers(env: NodeJS.ProcessEnv, dev: boolean): string[] {
  const raw = env.STUN_URLS?.trim() || (dev ? 'off' : DEFAULT_STUN);
  if (raw === 'off') return [];
  const list = raw.split(',').map((s) => s.trim());
  for (const s of list)
    if (!/^stuns?:[\w.-]+(:\d{1,5})?$/.test(s)) throw new Error(`STUN_URLS: bad address ${s}`);
  return list.slice(0, 4);
}

/** A device that can connect directly. */
export interface Endpoint {
  player: string;
  peer: string;
  socket: LiveSocket;
  /** Set when this device asked to connect only through the server. */
  shield?: boolean;
  /** Set when this device can reach others only through the server. */
  relayOnly?: boolean;
  /** Set when plans are off, so `relayOnly` counts only in real-time matches. */
  unplanned?: boolean;
  /** Set while this device's page is out of sight. */
  hidden?: boolean;
}

/** What a lease of a real-time match between matched players adds. */
interface Matched {
  players: string[];
  /** Players whose views have spoken. The match begins once all have. */
  spoke: Set<string>;
  begun: boolean;
  /** When players must have arrived, and when the match closes at the latest. */
  arrive: number;
  closes: number;
  /** Since when each absent player has been away. */
  gone: Map<string, number>;
  timer?: NodeJS.Timeout;
}

/** What a lease of a match devices run alone adds. */
interface Alone {
  checked: boolean;
  live: boolean;
  floor: number;
  /** Whether this term's host has reported. Its first report may go back. */
  reported: boolean;
  /** Whether this term's host has saved. */
  saved: boolean;
  orphan?: NodeJS.Timeout;
  unbench?: NodeJS.Timeout;
  /** The reported end, held for another device to agree. */
  ending?: { report: DeviceReport; proved: boolean; timer: NodeJS.Timeout };
  /** Ends other devices reached. */
  ends: Map<string, DeviceEnd>;
  /** Devices that may exchange messages in this term. */
  reach: Map<string, Endpoint>;
  meter: (size: number) => boolean;
  /** Excess pieces of a real-time match dropped before the socket closes. */
  spare: (size: number) => boolean;
  matched?: Matched;
}

interface Relay {
  seat: Seat;
  move: string;
  seq: number;
  done: (r: Moved | null) => void;
}

interface Lease {
  table: string;
  match: string;
  term: number;
  host: Endpoint | null;
  claimed: boolean;
  /** Players whose devices failed to host this match. */
  benched: Set<string>;
  timer?: NodeJS.Timeout;
  away: boolean;
  relays: Map<number, Relay>;
  stop: () => void;
  alone?: Alone;
}

const setupOf = (r: MatchRecord): DeviceSetup => ({
  day: r.day,
  seats: r.match!.seats,
  settings: r.match!.settings,
});
const isSave = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= SAVE_CHARS;

const checked = <T>(read: () => T): T => {
  try {
    return read();
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
};
const stale = () => new HttpError(409, 'Another device runs this match now');

export function createPeers(
  app: App,
  o: {
    /** Devices of the players at a table, the preferred host first. */
    present(table: string): Promise<Endpoint[]>;
    changed(table: string): void;
    /** Whether Zolvery matched the players at a table. */
    matched?(table: string): Promise<boolean>;
    /** A matched match closed before it began. */
    missed?(table: string, came: string[]): Promise<void>;
  },
) {
  const T = PEER_TIMING;
  const matches = app.services.get(MATCHES);
  const accounts = app.services.get(PLAYERS);
  const ice = stunServers(app.config.env, app.config.dev);
  const leases = new Map<string, Lease>();
  // One change at a time to the leases of a table.
  const queue = serializer();
  /** Turns asked for at each table and not yet over. */
  const asked = new Map<string, number>();
  /** What matches told leases of each table while its turn was taken. */
  const news = new Map<string, (() => Promise<void>)[]>();
  const turn = <T>(table: string, work: () => Promise<T>) => {
    asked.set(table, (asked.get(table) ?? 0) + 1);
    return queue(table, async () => {
      const heard: (() => Promise<void>)[] = [];
      news.set(table, heard);
      try {
        return await work();
      } finally {
        for (let fn = heard.shift(); fn; fn = heard.shift())
          await fn().catch((e) => console.error(e));
        news.delete(table);
        const left = asked.get(table)! - 1;
        if (left) asked.set(table, left);
        else asked.delete(table);
      }
    });
  };
  const timers = new Set<NodeJS.Timeout>();
  let closed = false;
  /** Runs `fn` in the lease's turn, unless cancelled before that turn comes. */
  const later = (l: Lease, ms: number, fn: () => Promise<unknown>) => {
    const timer = setTimeout(
      sequential.background(() =>
        turn(l.table, async () => {
          if (timers.delete(timer) && leases.get(l.match) === l) await fn();
        }),
      ),
      ms,
    ).unref();
    timers.add(timer);
    return timer;
  };
  const cancel = (timer: NodeJS.Timeout | undefined) => {
    if (!timer) return;
    clearTimeout(timer);
    timers.delete(timer);
  };
  let terms = Date.now();
  let relayIds = 0;
  let relaying = 0;
  const D = BUDGET.devices;
  const kept = keptLeases(app.store);
  const reports = limiter(D.reportsPerMinute, 60_000);
  const overall = meter(Infinity, D.forwardAllChars);
  const shielded = async (e: Endpoint) => {
    if (!e.shield) return false;
    const a = await accounts.get(e.player);
    return !!a && can(a, 'table.private');
  };

  /** Whether a device connects only through the server. Others aren't told why. */
  const relayed = async (e: Endpoint) => !!e.relayOnly || (await shielded(e));
  const able = async (player: string) => {
    const a = await accounts.get(player);
    return !!a && can(a, 'table.join', { casual: true });
  };
  /** Only account holders' devices run a match and hold its full state. */
  const hosts = async (l: Lease, e: Endpoint) => {
    if (l.benched.has(e.player)) return false;
    const a = await accounts.get(e.player);
    return !!a && can(a, 'table.direct');
  };
  const send = (e: Endpoint, peer: PeerEvent) => e.socket.send(JSON.stringify({ peer }));
  const seated = (r: MatchRecord, player: string) => r.seats.some((s) => s.player === player);
  const endpoints = async (l: Lease, r: MatchRecord) => {
    const here = await sequential.filter(
      await o.present(l.table),
      async (e) =>
        seated(r, e.player) &&
        (await able(e.player)) &&
        (l.alone || e.unplanned || !(e.shield || e.relayOnly)),
    );
    // Matched players never learn each other's addresses.
    if (l.alone?.matched) for (const e of here) e.relayOnly = true;
    return here;
  };

  function release(l: Lease) {
    cancel(l.timer);
    l.away = false;
    for (const r of [...l.relays.values()]) r.done(null);
    if (l.alone) {
      l.alone.reach.clear();
      orphan(l);
    }
  }

  /** Closes a match no device runs for too long. */
  function orphan(l: Lease) {
    const a = l.alone!;
    if (a.orphan || a.ending) return;
    a.orphan = later(l, T.orphanMs, async () => {
      a.orphan = undefined;
      await matches.close(l.match);
      o.changed(l.table);
    });
  }

  async function grant(l: Lease, host: Endpoint | null) {
    const a = l.alone;
    // Read before changing anything, so readers never see half a term.
    const floor = a && host ? ((await kept.get(l.match))?.saved ?? 0) : 0;
    release(l);
    l.term = ++terms;
    l.host = host;
    l.claimed = false;
    if (host) {
      const term = l.term;
      l.timer = later(l, T.claimMs, async () => {
        if (l.term === term && !l.claimed) await bench(l);
      });
    }
    if (!a) return;
    a.reported = a.saved = false;
    a.ends.clear();
    if (!host) return;
    a.floor = floor;
    await kept.hold(l.match, l.term, host.player, a.floor);
  }

  /** The device to run the match next. One that connects directly comes first. */
  async function pick(l: Lease, here: Endpoint[]) {
    const able = await sequential.filter(here, async (e) => hosts(l, e));
    const m = l.alone?.matched;
    if (m) {
      const seen = able.filter((e) => !e.hidden);
      // A matched game waits for everyone before it starts.
      if (!m.begun && !m.players.every((p) => seen.some((e) => e.player === p))) return null;
      return seen[0] ?? able[0] ?? null;
    }
    return (
      (l.alone && (await sequential.find(able, async (e) => !(await relayed(e))))) ||
      able[0] ||
      null
    );
  }

  async function elect(l: Lease) {
    const r = await matches.get(l.match);
    if (!r) return;
    // The server plays out long runs of bot moves itself.
    await grant(l, r.botting ? null : await pick(l, await endpoints(l, r)));
  }

  async function bench(l: Lease) {
    if (l.host) l.benched.add(l.host.player);
    const a = l.alone;
    // With no server to fall back on, failed hosts get another chance later.
    if (a && !a.unbench)
      a.unbench = later(l, T.benchMs, async () => {
        a.unbench = undefined;
        l.benched.clear();
        if (l.host || a.ending) return;
        await elect(l);
        o.changed(l.table);
      });
    await elect(l);
    o.changed(l.table);
  }

  async function end(l: Lease, keep = false) {
    if (leases.get(l.match) !== l) return;
    release(l);
    l.stop();
    leases.delete(l.match);
    if (!l.alone) return;
    cancel(l.alone.orphan);
    cancel(l.alone.unbench);
    cancel(l.alone.ending?.timer);
    cancel(l.alone.matched?.timer);
    if (!keep && !(await kept.disputed(l.match))) await kept.drop(l.match);
  }

  async function dispute(l: Lease) {
    await kept.dispute(l.match);
    await matches.close(l.match);
    o.changed(l.table);
  }

  async function finish(l: Lease, report: DeviceReport) {
    try {
      await matches.report(l.match, report);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
    }
  }

  async function report(l: Lease, a: Alone, r: MatchRecord, here: Endpoint[], body: any) {
    const rep = checked(() => checkReport(body, r.seats.length));
    if (a.matched) {
      // Nothing a host writes reaches the other player.
      rep.turn = [];
      if (rep.result) rep.result = { winners: rep.result.winners };
    }
    if (a.ending) return { ok: true };
    if (a.reported && rep.seq < r.match!.seq)
      throw new HttpError(409, 'The game moved on. Try again.');
    if (!rep.result) reports(r.id);
    a.reported = true;
    const others = here.filter((e) => e.player !== l.host!.player);
    if (!rep.result || !a.checked || !others.length) {
      await matches.report(r.id, rep);
      return { ok: true };
    }
    const agrees = (e: DeviceEnd) => e.seq === rep.seq && sameResult(e.result, rep.result);
    const ends = [...a.ends.values()];
    if (ends.some((e) => !agrees(e))) {
      await dispute(l);
      return { ok: true };
    }
    if (ends.length) {
      await matches.report(r.id, rep);
      return { ok: true };
    }
    // The copy behind the end waits in the store, beside every other.
    const proved = isSave(body.save);
    if (proved) await kept.keep(r.id, rep.seq, body.save, Date.now());
    a.ending = {
      report: rep,
      proved,
      timer: later(l, T.confirmMs, () => finish(l, rep)),
    };
    o.changed(l.table);
    return { ok: true };
  }

  async function confirm(l: Lease, a: Alone, r: MatchRecord, player: string, body: any) {
    const { seq, result } = checked(() => checkReport(body, r.seats.length));
    if (!result) throw new HttpError(400, 'Invalid report');
    if (!a.ending) {
      a.ends.set(player, { seq, result });
      return { ok: true };
    }
    const held = a.ending.report;
    if (held.seq === seq && sameResult(held.result, result)) await finish(l, held);
    else await dispute(l);
    return { ok: true };
  }

  async function make(table: string, r: MatchRecord): Promise<Lease> {
    const made: Lease = {
      table,
      match: r.id,
      term: ++terms,
      host: null,
      claimed: false,
      benched: new Set(),
      away: false,
      relays: new Map(),
      stop: () => {},
    };
    if (r.device) {
      await kept.add(r.id, table, made.term);
      const was = (await kept.get(r.id))!;
      terms = Math.max(terms, was.term);
      made.term = ++terms;
      // More people in a real-time match send more through the server.
      const links = r.seats.filter((s) => s.player).length - 1;
      // Others get room for one of the largest views on each link at once.
      const grow = isVersus(r.manifest)
        ? links > 1
          ? Math.max(1, relayLoad(links) / relayLoad(1))
          : 1
        : Math.max(1, (links * PEER_LIMITS.chars) / D.forwardChars);
      // Guests of real-time matches send inputs faster than hosts send views.
      const pieces = Math.ceil(
        D.forwardPieces * (isVersus(r.manifest) ? relayLoad(links) / (2 * relayPace(1)) : grow),
      );
      made.alone = {
        checked: checksMoves(r.manifest),
        live: isVersus(r.manifest),
        floor: was.floor,
        reported: false,
        saved: false,
        ends: new Map(),
        reach: new Map(),
        meter: meter(pieces, D.forwardChars * grow),
        spare: meter(pieces, Infinity),
      };
      if (made.alone.live && (await o.matched?.(table))) {
        const { rate, maxSteps } = r.manifest.realtime!;
        const t = Date.now();
        made.alone.matched = {
          players: r.seats.flatMap((s) => s.player ?? []),
          spoke: new Set(),
          // A match that had a host before a restart carries on.
          begun: !!was.host,
          arrive: t + T.arriveMs,
          closes: Math.max(t + T.arriveMs, r.startedAt + (maxSteps / rate) * 1000 + T.overtimeMs),
          gone: new Map(),
        };
        watch(made, made.alone.matched);
      }
      orphan(made);
      // After a restart the last host gets the usual time to come back.
      if (was.host) {
        made.host = { player: was.host, peer: '', socket: { send() {}, close() {} } };
        wait(made);
      }
    }
    made.stop = matches.subscribe(r.id, async (now) => {
      if (now.status === 'open' && !now.botting) return;
      const apply = async () => {
        if (leases.get(made.match) !== made) return;
        if (now.status !== 'open') await end(made);
        else if (made.host && (await matches.get(made.match))?.botting) {
          await grant(made, null);
          o.changed(table);
        }
      };
      // The turn under way may be the one that changed the match, so it applies this itself.
      const heard = news.get(table);
      if (heard) return void heard.push(apply);
      // Matches may hold a lock that a waiting turn needs.
      if (asked.has(table)) sequential.background(() => turn(table, apply))();
      else await turn(table, apply);
    });
    leases.set(r.id, made);
    return made;
  }

  function watch(l: Lease, m: Matched) {
    m.timer = later(l, T.watchMs, async () => {
      try {
        await oversee(l, m);
      } finally {
        if (leases.get(l.match) === l && !closed) watch(l, m);
      }
    });
  }

  async function shut(l: Lease) {
    await matches.close(l.match);
    o.changed(l.table);
  }

  /** Notes who is away from a matched match. True when that changed. */
  function note(m: Matched, here: Endpoint[]) {
    if (!m.begun) return false;
    let moved = false;
    for (const p of m.players) {
      const there = here.some((e) => e.player === p && !e.hidden);
      if (there === !m.gone.has(p)) continue;
      moved = true;
      if (there) m.gone.delete(p);
      else m.gone.set(p, Date.now());
    }
    return moved;
  }

  /** Keeps a matched match from stalling. */
  async function oversee(l: Lease, m: Matched) {
    const t = Date.now();
    const here = (await o.present(l.table)).filter((e) => m.players.includes(e.player));
    const seen = here.filter((e) => !e.hidden).map((e) => e.player);
    if (!m.begun) {
      if (t < m.arrive) return;
      let came = seen;
      if (seen.length === m.players.length) {
        // Everyone is here and the game never started. Guests speak first.
        const spoke = seen.filter((p) => m.spoke.has(p));
        const host = l.host?.player;
        if (spoke.length) came = spoke;
        else if (host) came = seen.filter((p) => (p === host) === l.claimed);
      }
      await matches.close(l.match);
      await o.missed?.(l.table, came);
      o.changed(l.table);
      return;
    }
    if (t >= m.closes) return shut(l);
    if (note(m, here)) o.changed(l.table);
    const [first] = [...m.gone].sort((x, y) => x[1] - y[1]);
    if (!first) return;
    const [gone, since] = first;
    if (!seen.length) {
      if ([...m.gone.values()].every((at) => t - at >= T.forfeitMs)) await shut(l);
      return;
    }
    if (t - since >= T.forfeitMs) {
      await matches.forfeit(l.match, gone, undefined, true);
      o.changed(l.table);
      return;
    }
    const host = l.host && !l.away ? m.gone.get(l.host.player) : undefined;
    if (host !== undefined && t - host >= T.hideMs) {
      const r = await matches.get(l.match);
      const next = r && (await pick(l, await endpoints(l, r)));
      if (!next || next.hidden) return;
      await elect(l);
      const now = await matches.get(l.match);
      if (now) await settle(l.table, now);
      o.changed(l.table);
    }
  }

  function wait(l: Lease) {
    release(l);
    l.away = true;
    l.claimed = false;
    const term = l.term;
    l.timer = later(
      l,
      // Every device keeps a copy of a real-time match, and players are waiting.
      l.alone && !l.alone.live ? T.aloneGraceMs : T.graceMs,
      async () => {
        if (l.term !== term || !l.away) return;
        await elect(l);
        o.changed(l.table);
      },
    );
  }

  /** Brings the lease of a table's match in line with who is here. */
  async function settle(table: string, seen: MatchRecord | null) {
    if (closed || !seen?.direct || seen.status !== 'open' || !seen.match) return;
    // The match may have moved on while this waited its turn.
    const r = await matches.get(seen.id);
    if (r?.status !== 'open' || !r.match) return;
    const l = leases.get(r.id) ?? (await make(table, r));
    if (r.botting || l.alone?.ending) return;
    const here = await endpoints(l, r);
    if (l.alone?.matched && note(l.alone.matched, here)) o.changed(table);
    const reach = () => {
      if (l.alone && l.host && !l.away) l.alone.reach = new Map(here.map((e) => [e.player, e]));
    };
    if (!l.host) {
      const next = await pick(l, here);
      if (next) await grant(l, next);
      return reach();
    }
    const host = l.host;
    if (here.some((e) => e.socket === host.socket)) return reach();
    const back = here.find((e) => e.player === host.player);
    if (back) {
      await grant(l, back);
      return reach();
    }
    if (!(await able(host.player))) {
      await elect(l);
      return reach();
    }
    if (l.away) return;
    wait(l);
  }

  matches.delegate(async (r, player, move: Move, seq) => {
    const l = leases.get(r.id);
    if (!l?.host || !l.claimed || l.away) return null;
    if (relaying >= T.relays || l.relays.size >= T.relaysEach)
      throw new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
    const seat = r.seats.findIndex((s) => s.player === player);
    if (seat < 0) return null;
    const id = ++relayIds;
    relaying++;
    return new Promise<Moved | null>((resolve) => {
      const term = l.term;
      const timer = setTimeout(
        sequential.background(async () => {
          try {
            await turn(l.table, async () => {
              if (l.relays.has(id) && leases.get(l.match) === l && l.term === term) await bench(l);
            });
          } finally {
            done(null);
          }
        }),
        T.relayMs,
      ).unref();
      const done = (out: Moved | null) => {
        if (!l.relays.delete(id)) return;
        clearTimeout(timer);
        relaying--;
        resolve(out);
      };
      l.relays.set(id, { seat, move: JSON.stringify(move), seq, done });
      send(l.host!, { kind: 'relay', term: l.term, id, seat, move, seq });
    });
  });

  async function call(
    table: string,
    seen: MatchRecord | null,
    player: string,
    action: PeerAction,
    body: any,
  ) {
    const c = checked(() => checkPeerCall(body));
    const l = leases.get(c.match);
    if (!seen || seen.id !== c.match || !l || l.table !== table || l.term !== c.term) throw stale();
    if (seen.status !== 'open' || !seen.match || !l.host || l.away) throw stale();
    // Calls ahead of this one may have moved the match on.
    const r = await matches.get(c.match);
    if (r?.status !== 'open' || !r.match) throw stale();
    const here = await endpoints(l, r);
    const me = here.find((e) => e.player === player && e.peer === c.peer);
    if (!me) throw new HttpError(403, 'This device is not connected to the match');
    const hosting = me.socket === l.host.socket;

    const a = l.alone;
    if (action === 'confirm' || action === 'dispute' || action === 'proof') {
      if (!a?.checked) throw new HttpError(400, 'This match is played another way');
      if (hosting) throw new HttpError(403, 'Another device checks this match');
      if (action === 'proof') return { save: a.ending?.proved ? await kept.save(r.id) : null };
      if (action === 'confirm') return confirm(l, a, r, player, body);
      await dispute(l);
      return { ok: true };
    }

    if (action === 'signal') {
      const signal = checked(() => checkSignal(body.signal));
      const to = here.find((e) => e.player === body.to);
      if (!to || to === me) throw new HttpError(409, 'That player is away');
      if (a && ((await relayed(me)) || (await relayed(to))))
        throw new HttpError(403, 'This connection goes through Zolvery');
      const fromHost = hosting;
      if (!fromHost && to.socket !== l.host.socket)
        throw new HttpError(403, 'Players connect only to the host');
      // Guests offer and the host answers.
      if (signal.kind === (fromHost ? 'offer' : 'answer'))
        throw new HttpError(400, 'Unexpected signal');
      send(to, { kind: 'signal', term: l.term, from: player, signal });
      return { ok: true };
    }

    if (!hosting) throw new HttpError(403, 'Another device runs this match');
    if (a) {
      if (action === 'claim') {
        cancel(l.timer);
        cancel(a.orphan);
        a.orphan = undefined;
        l.claimed = true;
        return { save: await kept.save(r.id) } satisfies DeviceClaim;
      }
      if (action === 'drop') {
        if (!a.ending) await bench(l);
        return { ok: true };
      }
      if (!l.claimed) throw stale();
      if (action === 'report') return report(l, a, r, here, body);
      if (action === 'answer') {
        const { relay, reason } = checked(() => checkAnswer(body));
        const asked = l.relays.get(relay);
        if (!asked) return { ok: true };
        // Recorded first, so whoever asked sees where the match stands.
        if (body.report !== undefined) await report(l, a, r, here, body.report);
        const record = (await matches.get(r.id)) ?? r;
        const moved = !record.match || record.match.seq > asked.seq;
        asked.done(
          reason || !moved
            ? { ok: false, reason: reason ?? MOVED_ON, record }
            : { ok: true, record },
        );
        return { ok: true };
      }
      if (action !== 'save') throw new HttpError(400, 'This match is played another way');
      if (!isSave(body.save)) throw new HttpError(400, 'Invalid save');
      if (!Number.isInteger(body.seq) || body.seq < 0 || body.seq > PEER_LIMITS.moves)
        throw new HttpError(400, 'Invalid save');
      const t = Date.now();
      if (a.saved && t - ((await kept.get(r.id))?.saved_at ?? 0) < T.saveMs)
        throw new HttpError(429, 'Slow down a little and try again');
      a.saved = true;
      await kept.keep(r.id, body.seq, body.save, t);
      return { ok: true };
    }
    switch (action) {
      case 'claim':
        cancel(l.timer);
        l.claimed = true;
        return { match: r.match, recent: (await matches.log(r.id)).slice(-(r.seats.length + 1)) };
      case 'drop':
        await bench(l);
        return { ok: true };
      case 'answer': {
        const { relay, reason } = checked(() => checkAnswer(body));
        // Without a reason the server looks the move up itself.
        l.relays.get(relay)?.done(reason ? { ok: false, reason, record: r } : null);
        return { ok: true };
      }
      case 'commit': {
        if (!l.claimed) throw stale();
        const m = checked(() => checkCommit(body, r.seats.length));
        const who = r.seats[m.seat].player;
        if (!who) throw new HttpError(400, 'Bots move by themselves');
        if (!(await able(who))) throw new HttpError(403, "That player can't move now");
        const relay = m.relay === undefined ? undefined : l.relays.get(m.relay);
        if (relay && (relay.seat !== m.seat || relay.move !== JSON.stringify(m.move)))
          throw new HttpError(400, 'That is not the move sent');
        let out: Moved;
        const past = isCarryOn(m.move);
        if (past && relay?.seq !== m.seq) {
          // The same commit again, after its answer was lost.
          const back = r.match.seq - m.seq;
          const was = back > 0 ? (await matches.log(r.id)).at(-back) : undefined;
          if (was?.seat === m.seat && isCarryOn(was.move)) return { seq: r.match.seq };
          throw new HttpError(400, 'Nobody asked to carry on');
        }
        try {
          out = past
            ? await matches.carryOn(r.id, who, m.seq, true)
            : await matches.move(r.id, who, m.move, m.seq);
        } catch (e) {
          if (leases.get(l.match) === l && l.term === c.term) await bench(l);
          throw e;
        }
        if (!out.ok) {
          if (leases.get(l.match) === l && l.term === c.term) await bench(l);
          throw new HttpError(409, out.reason ?? 'Not allowed');
        }
        relay?.done(out);
        return { seq: out.record.match?.seq ?? m.seq + 1 };
      }
    }
  }

  return {
    settle: (table: string, r: MatchRecord | null) => turn(table, () => settle(table, r)),

    /** What a player of this match is told. */
    async of(r: MatchRecord | null, viewer: string | null): Promise<TablePeers | undefined> {
      if (!r?.direct || r.status !== 'open' || !viewer || !seated(r, viewer)) return undefined;
      const l = leases.get(r.id);
      // The only wait comes first, so the rest describes one term.
      const matched = !!l?.alone?.matched;
      const relayedNow = matched
        ? [...l!.alone!.matched!.players]
        : l?.alone
          ? (await sequential.filter([...l.alone.reach.values()], relayed)).map((e) => e.player)
          : [];
      return {
        term: l?.term ?? 0,
        host: l?.host && !l.away ? l.host.player : null,
        seats: r.seats.map((s) => s.player),
        ice: matched ? [] : ice,
        ...(r.device && r.match
          ? {
              device: {
                setup: setupOf(r),
                checked: checksMoves(r.manifest),
                floor: l?.alone?.floor ?? 0,
                relayed: relayedNow,
                ...(matched ? { matched: true as const } : {}),
                ...(l?.alone?.ending
                  ? {
                      ending: {
                        seq: l.alone.ending.report.seq,
                        result: l.alone.ending.report.result!,
                      },
                    }
                  : {}),
              },
            }
          : {}),
      };
    },

    /** Whether devices disagreed about this match. */
    disputed: kept.disputed,

    /** Whether another device-run match may start. */
    full: () => [...leases.values()].filter((l) => l.alone).length >= D.open,

    /** How many more matched real-time matches may start. */
    realtimeRoom: () =>
      BUDGET.matchmaking.realtime - [...leases.values()].filter((l) => l.alone?.matched).length,

    /** The absent player `viewer` may claim a matched real-time match from. */
    claim(match: string, viewer: string | null): Table['claim'] {
      const m = leases.get(match)?.alone?.matched;
      if (!m || !viewer || !m.players.includes(viewer) || m.gone.has(viewer)) return null;
      const [first] = [...m.gone].sort((x, y) => x[1] - y[1]);
      return first ? { player: first[0], at: first[1] + T.winMs } : null;
    },

    /** Picks up device-run matches from before a restart. */
    async restore() {
      for (const k of await kept.all()) {
        const r = await matches.get(k.match);
        if (r?.device && r.status === 'open' && r.match) await make(k.tbl, r);
        else await kept.drop(k.match);
      }
    },

    /** Passes a piece of a message between the host and a player. */
    forward(table: string, match: string | null, from: Endpoint, text: string) {
      const l = match ? leases.get(match) : undefined;
      const a = l?.alone;
      if (!l || !a || l.table !== table || !l.host || l.away) return;
      if (!a.meter(text.length) || !overall(text.length)) {
        // A real-time match recovers from a dropped message, and a burst is brief.
        if (a.live && a.spare(0)) return;
        return void from.socket.close(1008);
      }
      let f: Forward;
      try {
        f = checkForward(JSON.parse(text));
      } catch {
        return void from.socket.close(1008);
      }
      if (f.term !== l.term || a.reach.get(from.player)?.socket !== from.socket) return;
      const to = a.reach.get(f.to);
      if (!to || to === from) return;
      const hosting = from.socket === l.host.socket;
      if (!hosting && to.socket !== l.host.socket) return;
      if (f.part !== FORWARD_OPEN && f.part !== FORWARD_CLOSE && !/^[+.]/.test(f.part)) return;
      const m = a.matched;
      if (m && !m.begun && f.part.slice(1, 1 + LIVE_PART.length) === LIVE_PART) {
        m.spoke.add(from.player);
        m.begun = m.players.every((p) => m.spoke.has(p));
      }
      send(to, { kind: 'forward', term: l.term, from: from.player, link: f.link, part: f.part });
    },

    /** A device left. */
    left: (table: string) =>
      turn(table, async () => {
        for (const l of [...leases.values()]) {
          if (l.table !== table) continue;
          const r = await matches.get(l.match);
          if (r?.status !== 'open') await end(l);
          else await settle(table, r);
        }
      }),

    call(table: string, r: MatchRecord | null, player: string, action: PeerAction, body: any) {
      return turn(table, () => call(table, r, player, action, body));
    },

    async sweep() {
      for (const l of [...leases.values()])
        await turn(l.table, async () => {
          if ((await matches.get(l.match))?.status !== 'open' && leases.get(l.match) === l)
            await end(l);
        });
      await kept.tidy();
    },

    async close() {
      closed = true;
      for (const l of [...leases.values()]) await turn(l.table, () => end(l, true));
      for (const timer of timers) cancel(timer);
    },
  };
}

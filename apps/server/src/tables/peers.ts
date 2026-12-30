// Chooses the device that runs each casual match and introduces the others to it.
import {
  can,
  checkAnswer,
  checkCommit,
  checkPeerCall,
  checkSignal,
  type PeerAction,
  type PeerEvent,
  type TablePeers,
} from 'zolvery/platform';
import type { Move, Seat } from 'zolvery/runtime';
import { type App, PLAYERS } from '../core/app';
import { HttpError } from '../core/http';
import type { LiveSocket } from '../core/socket';
import { MATCHES, type MatchRecord, type Moved } from '../matches/service';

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
};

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
}

interface Relay {
  seat: Seat;
  move: string;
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
}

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
    present(table: string): Endpoint[];
    changed(table: string): void;
  },
) {
  const T = PEER_TIMING;
  const matches = app.services.get(MATCHES);
  const accounts = app.services.get(PLAYERS);
  const ice = stunServers(app.config.env, app.config.dev);
  const leases = new Map<string, Lease>();
  let terms = Date.now();
  let relayIds = 0;
  let relaying = 0;

  const able = (player: string) => {
    const a = accounts.get(player);
    return !!a && can(a, 'table.join', { casual: true });
  };
  /** Only account holders' devices run a match and hold its full state. */
  const hosts = (l: Lease, e: Endpoint) => {
    if (l.benched.has(e.player)) return false;
    const a = accounts.get(e.player);
    return !!a && can(a, 'table.direct');
  };
  const send = (e: Endpoint, peer: PeerEvent) => e.socket.send(JSON.stringify({ peer }));
  const seated = (r: MatchRecord, player: string) => r.seats.some((s) => s.player === player);
  const endpoints = (l: Lease, r: MatchRecord) =>
    o.present(l.table).filter((e) => seated(r, e.player) && able(e.player));

  function release(l: Lease) {
    clearTimeout(l.timer);
    l.away = false;
    for (const r of [...l.relays.values()]) r.done(null);
  }

  function grant(l: Lease, host: Endpoint | null) {
    release(l);
    l.term = ++terms;
    l.host = host;
    l.claimed = false;
    if (host) l.timer = setTimeout(() => bench(l), T.claimMs).unref();
  }

  function elect(l: Lease) {
    const r = matches.get(l.match);
    if (!r) return;
    // The server plays out long runs of bot moves itself.
    grant(l, r.botting ? null : (endpoints(l, r).find((e) => hosts(l, e)) ?? null));
  }

  function bench(l: Lease) {
    if (l.host) l.benched.add(l.host.player);
    elect(l);
    o.changed(l.table);
  }

  function end(l: Lease) {
    release(l);
    l.stop();
    leases.delete(l.match);
  }

  /** Brings the lease of a table's match in line with who is here. */
  function settle(table: string, r: MatchRecord | null) {
    if (!r?.direct || r.status !== 'open' || !r.match) return;
    let l = leases.get(r.id);
    if (!l) {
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
      made.stop = matches.subscribe(r.id, (now) => {
        if (now.status !== 'open') end(made);
        else if (now.botting && made.host) grant(made, null);
      });
      leases.set(r.id, made);
      l = made;
    }
    if (r.botting) return;
    const here = endpoints(l, r);
    if (!l.host) {
      const next = here.find((e) => hosts(l, e));
      if (next) grant(l, next);
      return;
    }
    const host = l.host;
    if (here.some((e) => e.socket === host.socket)) return;
    const back = here.find((e) => e.player === host.player);
    if (back) return grant(l, back);
    if (!able(host.player)) return elect(l);
    if (l.away) return;
    release(l);
    l.away = true;
    l.claimed = false;
    const lease = l;
    l.timer = setTimeout(() => {
      elect(lease);
      o.changed(lease.table);
    }, T.graceMs).unref();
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
      const timer = setTimeout(() => {
        if (leases.get(l.match) === l) bench(l);
        done(null);
      }, T.relayMs).unref();
      const done = (out: Moved | null) => {
        if (!l.relays.delete(id)) return;
        clearTimeout(timer);
        relaying--;
        resolve(out);
      };
      l.relays.set(id, { seat, move: JSON.stringify(move), done });
      send(l.host!, { kind: 'relay', term: l.term, id, seat, move, seq });
    });
  });

  return {
    settle,

    /** What a player of this match is told. */
    of(r: MatchRecord | null, viewer: string | null): TablePeers | undefined {
      if (!r?.direct || r.status !== 'open' || !viewer || !seated(r, viewer)) return undefined;
      const l = leases.get(r.id);
      return {
        term: l?.term ?? 0,
        host: l?.host && !l.away ? l.host.player : null,
        seats: r.seats.map((s) => s.player),
        ice,
      };
    },

    /** A device left. */
    left(table: string) {
      for (const l of leases.values()) {
        if (l.table !== table) continue;
        const r = matches.get(l.match);
        if (r?.status !== 'open') end(l);
        else settle(table, r);
      }
    },

    async call(
      table: string,
      r: MatchRecord | null,
      player: string,
      action: PeerAction,
      body: any,
    ) {
      const c = checked(() => checkPeerCall(body));
      const l = leases.get(c.match);
      if (!r || r.id !== c.match || !l || l.table !== table || l.term !== c.term) throw stale();
      if (r.status !== 'open' || !r.match || !l.host || l.away) throw stale();
      const here = endpoints(l, r);
      const me = here.find((e) => e.player === player && e.peer === c.peer);
      if (!me) throw new HttpError(403, 'This device is not connected to the match');
      const hosting = me.socket === l.host.socket;

      if (action === 'signal') {
        const signal = checked(() => checkSignal(body.signal));
        const to = here.find((e) => e.player === body.to);
        if (!to || to === me) throw new HttpError(409, 'That player is away');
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
      switch (action) {
        case 'claim':
          clearTimeout(l.timer);
          l.claimed = true;
          return { match: r.match, recent: matches.log(r.id).slice(-(r.seats.length + 1)) };
        case 'drop':
          bench(l);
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
          if (!able(who)) throw new HttpError(403, "That player can't move now");
          const relay = m.relay === undefined ? undefined : l.relays.get(m.relay);
          if (relay && (relay.seat !== m.seat || relay.move !== JSON.stringify(m.move)))
            throw new HttpError(400, 'That is not the move sent');
          let out: Moved;
          try {
            out = await matches.move(r.id, who, m.move, m.seq);
          } catch (e) {
            if (leases.get(l.match) === l && l.term === c.term) bench(l);
            throw e;
          }
          if (!out.ok) {
            if (leases.get(l.match) === l && l.term === c.term) bench(l);
            throw new HttpError(409, out.reason ?? 'Not allowed');
          }
          relay?.done(out);
          return { seq: out.record.match?.seq ?? m.seq + 1 };
        }
      }
    },

    sweep() {
      for (const l of [...leases.values()]) if (matches.get(l.match)?.status !== 'open') end(l);
    },

    close() {
      for (const l of [...leases.values()]) end(l);
    },
  };
}

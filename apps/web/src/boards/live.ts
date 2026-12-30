import {
  can,
  type GameSummary,
  type LiveMatch,
  type MoveReply,
  type StartMatch,
} from 'zolvery/platform';
import type { MatchHost, Observation, Outcome } from 'zolvery/runtime';
import { ApiFailure, api, unreachable } from '../app/api';
import { type HostSource, Unavailable } from '../app/sources';

/** A match the server runs. */
export interface LiveHost extends MatchHost {
  readonly live: LiveMatch;
}

export const liveOf = (host: MatchHost | null): LiveMatch | null =>
  host && 'live' in host ? (host as LiveHost).live : null;

const passing = (e: unknown) =>
  unreachable(e) || (e instanceof ApiFailure && (e.status === 429 || e.status === 503));

export function liveHost(first: LiveMatch, onError: (e: Error) => void): LiveHost {
  let live = first;
  let closed = false;
  const listeners = new Set<() => void>();
  const see = ({ observation: o }: LiveMatch): Observation => ({
    ...o,
    seats: o.seats.map((s) => (s.seat === o.me ? { ...s, name: 'You' } : s)),
  });
  let seen = see(live);

  const send = async (move: unknown, seq: number) => {
    const post = () => api<MoveReply>(`/matches/${live.id}/moves`, { move, seq });
    try {
      return await post();
    } catch (e) {
      // The same seq makes a retry safe.
      if (!passing(e) || (e as ApiFailure).status === 429) throw e;
      await new Promise((r) => setTimeout(r, 800));
      return post();
    }
  };

  let queue: Promise<unknown> = Promise.resolve();
  const play = async (move: unknown): Promise<Outcome> => {
    if (closed) return { ok: false, reason: 'You are not playing' };
    try {
      const r = await send(move, seen.seq);
      live = r.match;
      seen = see(live);
      if (!closed) for (const l of listeners) l();
      return r.ok ? { ok: true } : { ok: false, reason: r.reason ?? 'Not allowed' };
    } catch (e) {
      if (passing(e)) return { ok: false, reason: (e as Error).message };
      if (!closed) onError(e as Error);
      return { ok: false, reason: 'Something went wrong in this game' };
    }
  };

  return {
    get live() {
      return live;
    },
    get: () => seen,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    move(move) {
      const next = queue.then(() => play(move));
      queue = next;
      return next;
    },
    close() {
      closed = true;
      listeners.clear();
    },
  };
}

// Identical requests in flight share one answer, so a repeated open starts one match.
const pending = new Map<string, Promise<LiveMatch>>();
function start(o: StartMatch) {
  const k = JSON.stringify(o);
  let p = pending.get(k);
  if (!p) {
    p = api<LiveMatch>('/matches', o).finally(() => pending.delete(k));
    pending.set(k, p);
  }
  return p;
}

export const DAILY = 'daily';
export const RANKED = 'ranked';

/** The server-run modes a game has, whoever is looking. */
export function liveModes({ manifest: m, hidden }: GameSummary): string[] {
  if (hidden || m.realtime || (m.seats.min > 1 && !m.hasBot)) return [];
  const modes: string[] = [];
  if (m.daily) modes.push(DAILY);
  if (m.boards.length && (!m.daily || m.daily.optional)) modes.push(RANKED);
  return modes;
}

function source(daily: boolean): HostSource {
  const id = daily ? DAILY : RANKED;
  return {
    id,
    label: daily ? 'Daily' : 'Ranked',
    offers: (game, actor) => can(actor, 'game.rank', game) && liveModes(game).includes(id),
    async open(game, { seats, settings, fresh, onError }) {
      const bot = seats.find((s) => s.bot)?.bot ?? undefined;
      const o: StartMatch = daily
        ? { game: game.slug, daily, fresh, bot, seats: game.manifest.seats.min }
        : { game: game.slug, daily, fresh, bot, seats: seats.length, settings };
      try {
        const m = await start(o);
        return {
          host: liveHost(m, onError),
          frame: m.frame,
          again: !m.daily || (m.today ? m.today.used < m.today.attempts : false),
        };
      } catch (e) {
        if (daily && e instanceof ApiFailure && e.status === 404)
          throw new Unavailable('Nothing to play today', 'Come back tomorrow for a new one.');
        if (daily && e instanceof ApiFailure && e.status === 409)
          throw new Unavailable('Come back tomorrow', `${e.message}.`);
        throw e;
      }
    },
  };
}

export const liveSources = [source(true), source(false)];

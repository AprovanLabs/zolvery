import {
  dailyAction,
  type GameSummary,
  type LiveMatch,
  type MoveReply,
  offered,
  type StartMatch,
  type Today,
  type Unfinished,
} from 'zolvery/platform';
import {
  botWait,
  cadenceOf,
  type MatchHost,
  type Observation,
  type Outcome,
  RULES_FAILED,
  type RunHost,
  ranks,
  type Tape,
} from 'zolvery/runtime';
import { ApiFailure, api, unreachable } from '../app/api';
import { CADENCE } from '../app/format';
import { botDelay, speed } from '../app/prefer';
import { type HostSource, Unavailable } from '../app/sources';
import { arrivalsFor } from './arrivals';

/** A match the server runs. */
export interface LiveHost extends MatchHost {
  readonly live: LiveMatch;
  /** True when this match was still under way as it opened here. */
  readonly watched?: boolean;
  /** Takes a newer copy of the match, such as one the server pushed. */
  update(next: LiveMatch): void;
  /** Goes back to the server's copy, dropping anything shown ahead of it. */
  reset(next: LiveMatch): void;
}

/** Another way to carry moves. Resolves null to leave the move to the server. */
export type Carrier = (move: unknown, seq: number) => Promise<Outcome | null>;

/** Hears of moves this player makes. */
export interface MoveWatch {
  /** Awaited before a move goes to the server. */
  before(): Promise<void>;
  after(m: LiveMatch): void;
}

export const liveOf = (host: MatchHost | null): LiveMatch | null =>
  host && 'live' in host ? (host as LiveHost).live : null;

const passing = (e: unknown) =>
  unreachable(e) || (e instanceof ApiFailure && (e.status === 429 || e.status === 503));

/** Waits before resending a finished run. Together they stay within a frame call. */
const RETRIES = [1000, 2500, 5000];

/** Wait between looks at a match whose bots are still playing. */
const POLL_MS = 700;

/**
 * `poll` fetches the match again while the server plays out bot moves, for
 * hosts that get no pushed copies.
 */
export function liveHost(
  first: LiveMatch,
  onError: (e: Error) => void,
  carry?: Carrier,
  poll = false,
  watch?: MoveWatch,
): LiveHost {
  let live = first;
  let closed = false;
  const listeners = new Set<() => void>();
  const see = ({ observation: o }: LiveMatch): Observation => ({
    ...o,
    seats: o.seats.map((s) => (s.seat === o.me ? { ...s, name: 'You' } : s)),
  });
  let seen = see(live);
  let stepping: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    for (const l of listeners) l();
  };
  /** Shows `next`, passing through the steps bots took to get there. */
  const show = (next: LiveMatch, after: number) => {
    clearTimeout(stepping);
    stepping = undefined;
    const end = see(next);
    const steps =
      speed() === 'fast' || end.run ? [] : (next.steps ?? []).filter((s) => s.seq > after);
    const at = (i: number) => {
      if (i >= steps.length || speed() === 'fast') {
        stepping = undefined;
        seen = end;
        return tell();
      }
      seen = { ...end, ...steps[i], result: null };
      stepping = setTimeout(() => at(i + 1), botWait(botDelay, seen.turn.length > 1, steps.length));
      tell();
    };
    at(0);
  };
  if (first.steps?.length && first.status === 'open') show(first, -1);
  const update = (next: LiveMatch, always = false) => {
    if (closed || next.id !== live.id) return;
    // Replies and pushes can cross, so an older copy never replaces a newer one.
    const gap = next.observation.seq - live.observation.seq;
    if (gap < 0 || (gap === 0 && live.status !== 'open' && next.status === 'open')) return;
    if (
      gap === 0 &&
      next.status === live.status &&
      next.ranked === live.ranked &&
      next.botting === live.botting &&
      // Someone may take a seat held open for them.
      next.observation.seats.every((s, i) => s.name === live.observation.seats[i]?.name) &&
      !always
    )
      return;
    // A match can stop counting, but never starts again.
    live = live.ranked ? next : { ...next, ranked: false };
    if (gap > 0) show(live, seen.seq);
    else if (!stepping) {
      seen = see(live);
      tell();
    }
    follow();
  };

  let polling: ReturnType<typeof setTimeout> | undefined;
  let misses = 0;
  const follow = () => {
    if (!poll || closed || polling || !live.botting) return;
    polling = setTimeout(
      async () => {
        try {
          const next = await api<LiveMatch>(`/matches/${live.id}`);
          polling = undefined;
          misses = 0;
          if (closed) return;
          update(next);
          if (next.status === 'closed') onError(new Error(RULES_FAILED));
        } catch (e) {
          polling = undefined;
          if (closed) return;
          if (!passing(e)) return onError(e as Error);
          misses++;
        }
        follow();
      },
      POLL_MS * 2 ** Math.min(misses, 4),
    );
  };
  follow();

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
    if (closed) return { ok: false, reason: "You're not in this game" };
    try {
      // Moving skips the rest of the bot moves being shown.
      if (stepping) {
        clearTimeout(stepping);
        stepping = undefined;
        seen = see(live);
        tell();
      }
      const carried = await carry?.(move, seen.seq);
      if (carried) return carried;
      await watch?.before();
      const r = await send(move, seen.seq);
      update(r.match, true);
      if (r.ok) watch?.after(r.match);
      return r.ok ? { ok: true } : { ok: false, reason: r.reason ?? "You can't do that now" };
    } catch (e) {
      if (passing(e) || (e instanceof ApiFailure && e.code === 'terms'))
        return { ok: false, reason: (e as Error).message };
      if (!closed) onError(e as Error);
      return { ok: false, reason: RULES_FAILED };
    }
  };

  const run: RunHost = {
    begin: () => api(`/matches/${live.id}/begin`, {}).then(() => undefined),
    async finish(tape: Tape): Promise<Outcome> {
      // The same tape is safe to send again, so wait out a busy server.
      for (let i = 0; ; i++) {
        if (closed) return { ok: false, reason: "You're not in this game" };
        try {
          update(await api<LiveMatch>(`/matches/${live.id}/replay`, tape), true);
          return { ok: true };
        } catch (e) {
          if (!passing(e)) {
            if (!closed) onError(e as Error);
            return { ok: false, reason: RULES_FAILED };
          }
          if (i >= RETRIES.length) return { ok: false, reason: (e as Error).message };
          await new Promise((r) => setTimeout(r, RETRIES[i]));
        }
      }
    },
  };

  return {
    id: first.id,
    ...(first.observation.run && { run }),
    watched: first.status === 'open',
    get live() {
      return live;
    },
    update: (next) => update(next),
    reset(next) {
      if (closed || next.id !== live.id) return;
      clearTimeout(stepping);
      stepping = undefined;
      live = next;
      seen = see(live);
      tell();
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
      clearTimeout(polling);
      clearTimeout(stepping);
      listeners.clear();
    },
  };
}

// Identical requests in flight share one answer, so a repeated open starts one match.
const pending = new Map<string, Promise<LiveMatch>>();
export function start(o: object, path = '/matches', limited?: (why: string) => Unavailable) {
  const k = path + JSON.stringify(o);
  let p = pending.get(k);
  if (!p) {
    p = api<LiveMatch>(path, o)
      .catch((e) => {
        if (e instanceof ApiFailure && e.code === 'limit')
          throw limited?.(e.message) ?? new Unavailable("That's all for today", e.message);
        throw e;
      })
      .finally(() => pending.delete(k));
    pending.set(k, p);
  }
  return p;
}

export const needsTerms = (why: string) =>
  new Unavailable('Accept the terms to play', why, 'Review terms');

export const DAILY = 'daily';
export const RANKED = 'ranked';

/** The server-run modes a game has, whoever is looking. */
export function liveModes({ manifest: m, hidden }: GameSummary): string[] {
  if (hidden || (m.seats.min > 1 && !m.hasBot)) return [];
  const modes: string[] = [];
  if (m.daily) modes.push(DAILY);
  if (ranks(m, 'solo')) modes.push(RANKED);
  return modes;
}

const unfinishedAt = (slug: string) =>
  api<Unfinished | null>(`/games/${encodeURIComponent(slug)}/unfinished`);

function source(daily: boolean): HostSource {
  const id = daily ? DAILY : RANKED;
  return {
    id,
    label: daily ? 'Daily' : 'Ranked',
    ranks: daily ? 'daily' : 'solo',
    offers: (game, actor) =>
      offered(actor, daily ? dailyAction(actor) : 'game.rank', game) &&
      liveModes(game).includes(id),
    ...(daily
      ? { exists: (game) => liveModes(game).includes(id) }
      : {
          async unfinished(game) {
            const u = await unfinishedAt(game.slug);
            if (!u) return null;
            const seats = Array.from({ length: u.seats }, (_, i) => ({
              name: i ? 'Bot' : 'You',
              bot: i ? u.bot : null,
            }));
            return {
              setup: { seats, settings: u.settings },
              at: u.at,
              // Servers from before this offer no way to discard.
              ...(u.id && {
                discard: async () => {
                  await api(`/matches/${encodeURIComponent(u.id)}/close`, {});
                },
              }),
            };
          },
        }),
    async ahead({ slug }) {
      if (!daily) return (await unfinishedAt(slug)) ? 'begun' : 'new';
      const today = await api<Today>(`/games/${encodeURIComponent(slug)}/today`);
      if (today.match || today.used) return 'begun';
      return today.available ? 'new' : 'closed';
    },
    async open(game, { seats, settings, fresh, onError }) {
      const bot = seats.find((s) => s.bot)?.bot ?? undefined;
      const o: StartMatch = daily
        ? {
            game: game.slug,
            daily,
            fresh,
            bot,
            seats: game.manifest.seats.min,
            ...arrivalsFor(game.slug),
          }
        : {
            game: game.slug,
            daily,
            fresh,
            bot,
            seats: seats.length,
            settings,
            ...arrivalsFor(game.slug),
          };
      const w = CADENCE[cadenceOf(game.manifest)];
      try {
        const m = await start(
          o,
          undefined,
          daily ? (why) => new Unavailable(`${w.Own} game is busy`, why, 'Try again') : undefined,
        );
        return {
          host: liveHost(m, onError, undefined, true),
          frame: m.frame,
          version: m.version,
          again: !m.daily || (m.today ? m.today.used < m.today.attempts : false),
        };
      } catch (e) {
        if (e instanceof ApiFailure && e.code === 'terms')
          throw needsTerms('Other players see your name and results here.');
        if (daily && e instanceof ApiFailure && e.status === 404)
          throw new Unavailable(`Nothing to play ${w.now}`, `Come back ${w.next} for a new one.`);
        if (daily && e instanceof ApiFailure && e.status === 409)
          throw new Unavailable(`Come back ${w.next}`, `${e.message}.`);
        throw e;
      }
    },
  };
}

export const liveSources = [source(true), source(false)];

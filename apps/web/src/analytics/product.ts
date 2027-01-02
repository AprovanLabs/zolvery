// Product events: visits, matches, and what visitors do around them.
// Loaded with the analytics client, so only for visitors who take part.
import { browsing, readBrowse, readPage, topicOf, traitsOf } from 'zolvery/browse';
import {
  type Actor,
  actionOf,
  endingOf,
  type GameSummary,
  GUEST,
  type LiveMatch,
  lineupOf,
  paceOf,
  playMode,
  readTableLink,
  secondsOf,
  segmentOf,
  sharePath,
  type Table,
  type Traits,
} from 'zolvery/platform';
import type { LocalHost, MatchHost, Observation } from 'zolvery/runtime';
import type { Shared } from '../app/host';
import { forget, recall, remember } from '../app/memory';
import { onPace, onShared, type Pace } from '../app/progress';
import type { EventName, EventProps } from './events';
import { AREAS, LONGEST, outcomeOf, UNMEASURED } from './measure';
import { type Known, pageOf, UNSEEN } from './scrub';

const DAY = 86_400_000;
/** Quiet after which a new visit begins, as PostHog's sessions do. */
export const AWAY_MS = 30 * 60_000;
const SLOW_MS = 1000;
/** How long a search or filter rests before it counts. */
const SETTLE_MS = 1500;
/** Most failures reported in one visit. */
const FAILURES = 5;
const TABLES = 20;
const KEPT = 'analytics.visits';

/** Actions other events already tell, or that happen too often to send one by one. */
const UNTOLD = new Set([
  'match.opened',
  'match.moved',
  'match.replayed',
  'archive.opened',
  'voice.command',
  'signout',
  'game.rated',
  'favorite.changed',
]);

/** What this browser remembers of its visits. */
interface Kept {
  first: number;
  last: number;
  visits: number;
  account: string;
  plan: string;
}

/** What happens in the match on screen. */
export type Moment =
  | {
      kind: 'open';
      game: GameSummary;
      mode: string;
      host: MatchHost;
      since?: number;
      table?: Table;
    }
  | { kind: 'start' | 'resume' | 'finish'; host: MatchHost; seen: Observation }
  | { kind: 'closed'; host: MatchHost };

export type Send = <E extends EventName>(event: E, props: EventProps<E>, now?: boolean) => void;

const tenure = (days: number) =>
  days < 1 ? 'new' : days < 7 ? 'week' : days < 30 ? 'month' : 'longer';

const tableOf = (t: Table): Traits => ({
  game: t.game,
  pace: paceOf(t.pace),
  ranked: !t.casual,
  matched: !!t.matched,
  bots: t.bots ? Math.max(0, t.bots.seats - t.players.length) : 0,
  seats: t.invitation?.players ?? Math.max(t.players.length, t.bots?.seats ?? 0),
});
const isTable = (v: unknown): v is Table =>
  !!v && typeof (v as Table).game === 'string' && Array.isArray((v as Table).players);

/** Who plays a match and how it is run. */
export function aboutMatch(mode: string, host: MatchHost, seen: Observation, t?: Table): Traits {
  const { live } = host as { live?: LiveMatch };
  const { match } = host as Partial<LocalHost>;
  const local = seen.seats.filter((s) => s.local).length;
  return {
    mode: playMode(mode),
    ...lineupOf({
      seats: seen.seats.length,
      bots: seen.seats.filter((s) => s.bot).length,
      strength: t?.bots?.strength ?? match?.seats?.find((s) => s.bot)?.bot,
      shared: local > 1,
      group: !!seen.group,
    }),
    ranked: !!live?.ranked,
    ...(t
      ? {
          pace: paceOf(t.pace),
          matched: !!t.matched,
          hosting: live?.device ? 'devices' : t.direct && !live?.ranked ? 'direct' : 'server',
        }
      : {}),
  };
}

/** What a search or filter asks for, without its text. Null when it asks for nothing. */
export function browsedAt(path: string, query: string): Traits | null {
  const topic = path.startsWith('/browse/') ? topicOf(path.slice(8)) : null;
  if (!topic && path !== '/') return null;
  const b = topic ? readPage(topic, query) : readBrowse(query);
  if (!browsing(b)) return null;
  const { q, category, tag, players, length, sort, ...rest } = b;
  const scopes = ['all', 'favorites', 'collection', 'remixes', 'like'];
  const on = Object.keys(rest).filter((k) => (rest as Record<string, unknown>)[k]);
  const ways = on.filter((k) => !scopes.includes(k));
  const scope = on.find((k) => scopes.includes(k));
  return {
    searched: !!q?.trim(),
    ...(category ? { category } : {}),
    ...(tag ? { tag } : {}),
    ...(players ? { players } : {}),
    ...(length ? { length } : {}),
    ...(sort ? { sort } : {}),
    ...(ways.length ? { ways } : {}),
    ...(scope ? { scope } : {}),
  };
}

/** The kind of link shared. */
export function linkKind(s: Shared, known: Known): { kind: string; slug?: string; table?: string } {
  if (s.table) return { kind: s.table.match !== undefined ? 'turn' : 'invite', table: s.table.id };
  let path = '';
  let query = '';
  try {
    ({ pathname: path, search: query } = new URL(s.url, known.origin));
  } catch {}
  const t = readTableLink(path, query);
  if (t) return { kind: t.path === sharePath(t.id) ? 'invite' : 'turn', table: t.id };
  const { route, slug } = pageOf(path, known);
  const kind =
    route === '/play/:slug'
      ? 'game'
      : route === '/boards/:slug'
        ? 'leaderboard'
        : route === '/e/:link'
          ? 'entry'
          : route.startsWith('/friends')
            ? 'friend'
            : route === '/' || route.startsWith('/browse')
              ? 'browse'
              : 'other';
  return { kind, slug };
}

/** Counts time while the page is in view. */
function clock(now: () => number) {
  let sum = 0;
  let from: number | null = now();
  return {
    pause() {
      if (from !== null) sum += now() - from;
      from = null;
    },
    go() {
      from ??= now();
    },
    read: () => sum + (from === null ? 0 : now() - from),
    take() {
      const ms = sum + (from === null ? 0 : now() - from);
      sum = 0;
      if (from !== null) from = now();
      return ms;
    },
  };
}

interface Playing {
  game: GameSummary;
  mode: string;
  host: MatchHost;
  table?: Table;
  since?: number;
  opened: number;
  open?: number;
  again: boolean;
  began: boolean;
  over: boolean;
  left: boolean;
  time: ReturnType<typeof clock>;
  moves: number;
  waited: number;
  slow: number;
}

export function product(
  send: Send,
  known: Known,
  o: {
    returning?: boolean;
    installed?: boolean;
    now?: () => number;
    at?: () => { pathname: string; search: string };
  } = {},
) {
  const now = o.now ?? Date.now;
  const at = o.at ?? (() => location);
  const seen = () => live && !UNSEEN.test(at().pathname);
  let live = true;
  let actor: Actor = GUEST;
  const stored = recall<Kept>(KEPT);
  let kept: Kept | null = typeof stored?.last === 'number' ? stored : null;
  let visit = clock(now);
  let counts = { pages: 0, games_started: 0, games_finished: 0, actions: 0 };
  let failures = 0;
  let playing: Playing | null = null;
  let lastGame = '';
  let browsed = '';
  let settling: ReturnType<typeof setTimeout> | undefined;
  const tables = new Map<string, Traits>();
  const traits = new WeakMap<GameSummary, Traits>();

  const keep = () => {
    if (kept) remember(KEPT, kept);
  };
  const tell: Send = (event, props, urgent) => {
    if (seen()) send(event, props, urgent);
  };
  const segment = () => segmentOf(actor);

  const traitsFor = (g: GameSummary): Traits => {
    let t = traits.get(g);
    if (!t) {
      try {
        t = traitsOf(g);
      } catch {
        t = { game: g.slug };
      }
      traits.set(g, t);
    }
    return t;
  };

  const learnTable = (t: unknown) => {
    if (!isTable(t)) return;
    tables.delete(t.id);
    tables.set(t.id, tableOf(t));
    if (tables.size > TABLES) tables.delete(tables.keys().next().value!);
  };

  /** Compares who is here with who was, across the reload signing in takes. */
  const notice = () => {
    if (!kept) return;
    const { account, plan } = segment() as { account: string; plan: string };
    if (kept.account === account && kept.plan === plan) return;
    const before = kept;
    kept = { ...kept, account, plan };
    keep();
    if (account === 'account' && before.account !== 'account')
      tell('signed in', { from: before.account });
    else if (account === before.account && account === 'account' && plan !== before.plan)
      if (plan !== 'none' && before.plan !== 'none') tell('plan changed', { from: before.plan });
  };

  const arrive = () => {
    const t = now();
    if (kept && t - kept.last < AWAY_MS) {
      kept.last = t;
      keep();
      return notice();
    }
    const { account, plan } = segment() as { account: string; plan: string };
    const away = kept ? Math.floor((t - kept.last) / DAY) : undefined;
    kept = {
      ...(kept ?? { first: t, account, plan }),
      last: t,
      visits: (kept?.visits ?? 0) + 1,
    };
    keep();
    failures = 0;
    const nav =
      o.returning && counts.pages === 0
        ? (performance.getEntriesByType?.('navigation')[0] as
            | PerformanceNavigationTiming
            | undefined)
        : undefined;
    const paint = nav && performance.getEntriesByName?.('first-contentful-paint')[0];
    const link = (navigator as { connection?: { effectiveType?: string } }).connection
      ?.effectiveType;
    tell('visit started', {
      visits: kept.visits,
      ...(away === undefined ? {} : { days_away: away }),
      ...(nav && nav.loadEventEnd > 0 && nav.loadEventEnd <= LONGEST
        ? { load_ms: Math.round(nav.loadEventEnd) }
        : {}),
      ...(paint && paint.startTime <= LONGEST
        ? { first_paint_ms: Math.round(paint.startTime) }
        : {}),
      ...(link && /^(slow-)?[234]g$/.test(link) ? { connection: link } : {}),
    });
    notice();
  };

  const about = (p: Playing, s: Observation): Traits => ({
    game: p.game.slug,
    ...aboutMatch(p.mode, p.host, s, p.table),
    again: p.again,
  });
  const opening = (p: Playing): Traits => (p.open === undefined ? {} : { open_ms: p.open });
  const played = (p: Playing, s: Observation): Traits => ({
    ...about(p, s),
    ...opening(p),
    seconds: secondsOf(p.time.read()),
    moves: p.moves,
    ...(p.moves ? { move_ms: Math.round(p.waited / p.moves), slow_moves: p.slow } : {}),
  });
  const leave = (urgent = false) => {
    const p = playing;
    if (!p?.began || p.over || p.left) return;
    p.left = true;
    tell('game left', played(p, p.host.get()), urgent);
  };

  const pace: Pace = {
    request(path, method, status, _ms, _sent, got) {
      if (!seen() || UNMEASURED.test(path)) return;
      const part = path.split(/[/?]/)[1] as (typeof AREAS)[number];
      const area = AREAS.includes(part) ? part : 'other';
      const outcome = outcomeOf(status);
      if (outcome === 'failed' || outcome === 'unreachable') {
        if (failures++ < FAILURES) tell('request failed', { area, outcome });
        return;
      }
      if (outcome !== 'ok') return;
      if (part === 'tables') learnTable(got);
      if (method === 'GET') return;
      const did = actionOf(method, `/api${path}`);
      if (!did || UNTOLD.has(did.action)) return;
      counts.actions++;
      const { slug, id } = did.params;
      const table = part === 'tables' ? tables.get(isTable(got) ? got.id : id) : undefined;
      tell('action', {
        action: did.action,
        area,
        ...(slug && known.game(slug) ? { game: slug } : {}),
        ...table,
      });
    },
    move(ok, ms) {
      const p = playing;
      if (!p || !ok) return;
      p.moves++;
      p.waited += Math.min(ms, LONGEST);
      if (ms > SLOW_MS) p.slow++;
    },
    shown() {
      const p = playing;
      if (p?.since === undefined) return;
      const ms = performance.now() - p.since;
      p.since = undefined;
      if (ms >= 0 && ms <= LONGEST) p.open = Math.round(ms);
    },
  };

  const shared = (s: Shared, how: string) => {
    const { kind, slug, table } = linkKind(s, known);
    tell('link shared', {
      kind,
      how,
      ...(slug && known.game(slug) ? { game: slug } : {}),
      ...(table ? tables.get(table) : {}),
    });
  };

  const hidden = () => {
    if (document.visibilityState !== 'hidden') {
      visit.go();
      playing?.time.go();
      return arrive();
    }
    const seconds = secondsOf(visit.take());
    visit.pause();
    playing?.time.pause();
    if (kept) {
      kept.last = now();
      keep();
    }
    if (!seconds && !counts.pages) return;
    tell('visit ended', { seconds, ...counts }, true);
    counts = { pages: 0, games_started: 0, games_finished: 0, actions: 0 };
  };
  const gone = () => leave(true);

  let unpace = () => {};
  const listen = (on: boolean) => {
    unpace();
    unpace = () => {};
    onShared(on ? shared : null);
    if (on) unpace = onPace(pace);
    else clearTimeout(settling);
    if (typeof document === 'undefined') return;
    if (on) {
      document.addEventListener('visibilitychange', hidden);
      addEventListener('pagehide', gone);
    } else {
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('pagehide', gone);
    }
  };
  listen(true);

  return {
    /** What every event carries. */
    context(): Traits {
      return {
        ...segment(),
        platform: o.installed ? 'installed_web' : 'web',
        ...(kept ? { tenure: tenure(Math.floor((now() - kept.first) / DAY)) } : {}),
      };
    },
    traits: traitsFor,
    /** Says who is here. `left` means the one before signed out. */
    visitor(a: Actor, left: boolean) {
      actor = a;
      if (left) {
        forget(KEPT);
        kept = null;
        tables.clear();
      } else notice();
    },
    learnTable,
    /** A page was shown. */
    page() {
      if (!seen()) return;
      arrive();
      counts.pages++;
    },
    /** The address changed, perhaps only its query. */
    moved() {
      clearTimeout(settling);
      const { pathname, search } = at();
      const b = browsedAt(pathname, search);
      const key = b ? JSON.stringify(b) : '';
      if (key === browsed) return;
      settling = setTimeout(() => {
        browsed = key;
        if (b) tell('browsed', b);
      }, SETTLE_MS);
    },
    play(m: Moment) {
      if (m.kind === 'open') {
        if (m.table) learnTable(m.table);
        // Spectators aren't playing.
        if (m.table && m.host.get().me === null) return;
        playing = {
          ...m,
          opened: now(),
          again: lastGame === m.game.slug,
          began: false,
          over: false,
          left: false,
          time: clock(now),
          moves: 0,
          waited: 0,
          slow: 0,
        };
        return;
      }
      const p = playing;
      if (!p || p.host !== m.host) return;
      if (m.kind === 'closed') {
        leave();
        playing = null;
      } else if (m.kind === 'finish') {
        p.over = true;
        counts.games_finished++;
        const mine = m.seen.seats.filter((s) => s.local);
        const outcome = m.seen.result
          ? endingOf(
              m.seen.result,
              mine.length === 1 ? mine[0].seat : null,
              m.seen.seats.length,
              p.game.manifest.teams?.length,
            )
          : 'done';
        // The move that ended it is counted just after.
        setTimeout(() => tell('game finished', { ...played(p, m.seen), outcome }));
      } else {
        p.began = true;
        p.time.take();
        lastGame = p.game.slug;
        if (m.kind === 'resume') tell('game resumed', about(p, m.seen));
        else {
          counts.games_started++;
          tell('game started', {
            ...about(p, m.seen),
            ...opening(p),
            first_move_s: secondsOf(now() - p.opened),
          });
        }
      }
    },
    stop() {
      live = false;
      listen(false);
      forget(KEPT);
      kept = null;
      playing = null;
      tables.clear();
    },
    resume() {
      if (live) return;
      live = true;
      visit = clock(now);
      counts = { pages: 0, games_started: 0, games_finished: 0, actions: 0 };
      listen(true);
    },
  };
}

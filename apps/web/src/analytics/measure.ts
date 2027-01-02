// Measurements of how the website feels, summed in the browser and sent over OTLP.
// Loaded with the analytics client, so only for visitors who take part.
import { PLAY_MODES, type WebAnalytics, type WebTelemetry } from 'zolvery/platform';
import {
  counter,
  createTelemetry,
  duration,
  posthogOtlp,
  type TelemetryClient,
} from 'zolvery/telemetry';
import { onPace, type Pace } from '../app/progress';
import { spend } from './gate';
import { type Known, PAGES, pageOf, UNSEEN } from './scrub';

export const EVERY_MS = 60_000;
/** Longer waits than this are a tab left in the background. */
export const LONGEST = 60_000;
const WAITS = [100, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 15000];

/** Parts of the API told apart. The rest are `other`. */
export const AREAS = [
  'session',
  'games',
  'today',
  'matches',
  'tables',
  'table-invites',
  'matchmaking',
  'friends',
  'favorites',
  'players',
  'account',
  'auth',
  'notifications',
  'voice',
  'entries',
  'maker',
  'assist',
  'billing',
] as const;
/** Left out, as on the server: widget games and the counts browsers already report. */
export const UNMEASURED = /^\/(widget|stats|games\/[^/]+\/activity)/;

const ROUTES = Object.keys(PAGES);
const OUTCOMES = ['ok', 'refused', 'failed', 'unreachable'] as const;
export const SOURCES = ['script', 'page', 'rules', 'view'] as const;
export type Source = (typeof SOURCES)[number];

export const W = {
  visits: counter('zolvery.web.visits'),
  pages: counter('zolvery.web.pages', { route: ROUTES }),
  actions: counter('zolvery.web.actions', { area: AREAS }),
  plays: counter('zolvery.web.plays', { mode: PLAY_MODES, event: ['start', 'resume', 'finish'] }),
  load: duration('zolvery.web.load.duration', { route: ROUTES }, WAITS),
  request: duration('zolvery.web.request.duration', { area: AREAS }),
  open: duration('zolvery.web.game.open', { mode: PLAY_MODES }, WAITS),
  move: duration('zolvery.web.move.duration', { mode: PLAY_MODES }),
  failed: counter('zolvery.web.request.failures', { area: AREAS, outcome: OUTCOMES }),
  errors: counter('zolvery.web.errors', { source: SOURCES }),
};

export const outcomeOf = (status: number) =>
  status === 0 ? 'unreachable' : status >= 500 ? 'failed' : status >= 400 ? 'refused' : 'ok';

/** What happens in the match on screen. */
export type Play =
  /** It opened. `since` is when opening began, on `performance.now()`. */
  | { mode: string; open: true; since?: number }
  | { mode: string; event: 'start' | 'resume' | 'finish' }
  | { mode: string; closed: true };

export interface Measure {
  page(path: string): void;
  play(p: Play): void;
  fail(source: Source): void;
  flush(): Promise<void>;
  stop(): void;
  resume(): void;
}

/** Null for visits outside the sample. */
export function measure(
  config: WebAnalytics & { telemetry: WebTelemetry },
  known: Known,
  build: string | null | undefined,
  o: {
    to?: TelemetryClient;
    random?: () => number;
    take?: () => boolean;
    path?: () => string;
    /** True when the visitor took part before this page loaded. */
    returning?: boolean;
  } = {},
): Measure | null {
  const { sample, release, flags } = config.telemetry;
  if ((o.random ?? Math.random)() >= sample) return null;
  const take = o.take ?? (() => spend('batches'));
  const here = o.path ?? (() => location.pathname);
  const to =
    o.to ??
    posthogOtlp(config.host, config.token, {
      init: { keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' },
    });
  const t = createTelemetry({
    service: 'zolvery-web',
    release: release ?? build,
    resource: { 'zolvery.flags': flags?.length ? [...flags].sort().join(',') : 'none' },
    sample: 0,
    // Browsers send totals only.
    limits: { series: 20, total: 60, spans: 0, failures: 0, perTrace: 0, logs: 0 },
    to: {
      export: async (a) =>
        take() ? to.export(a) : { accepted: { spans: 0, logs: 0, metrics: 0 } },
    },
  });
  let playing: { mode: string; since?: number } | null = null;
  const seen = () => t.on && !UNSEEN.test(here());
  const wait = (ms: number) => ms >= 0 && ms <= LONGEST;
  const mode = (m: string) => m as (typeof PLAY_MODES)[number];

  const pace: Pace = {
    request(path, method, status, ms) {
      if (!seen() || UNMEASURED.test(path)) return;
      const area = path.split(/[/?]/)[1] as (typeof AREAS)[number];
      const outcome = outcomeOf(status);
      if (outcome !== 'unreachable' && wait(ms)) t.record(W.request, ms, { area });
      if (outcome !== 'ok') t.count(W.failed, { area, outcome });
      else if (method !== 'GET') t.count(W.actions, { area });
    },
    move(ok, ms) {
      if (playing && ok && seen() && wait(ms)) t.record(W.move, ms, { mode: mode(playing.mode) });
    },
    shown() {
      const m = playing;
      if (m?.since === undefined) return;
      const ms = performance.now() - m.since;
      m.since = undefined;
      if (seen() && wait(ms)) t.record(W.open, ms, { mode: mode(m.mode) });
    },
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  let unpace = () => {};
  const hidden = () => {
    if (document.visibilityState === 'hidden') void t.flush();
  };
  const listen = (on: boolean) => {
    unpace();
    if (on) unpace = onPace(pace);
    clearInterval(timer);
    if (typeof document === 'undefined') return;
    if (on) {
      timer = setInterval(() => void t.flush(), EVERY_MS);
      document.addEventListener('visibilitychange', hidden);
    } else document.removeEventListener('visibilitychange', hidden);
  };

  const page = (path: string) => {
    if (!UNSEEN.test(path)) t.count(W.pages, { route: pageOf(path, known).route });
  };

  listen(true);
  if (seen()) {
    t.count(W.visits);
    const nav = o.returning
      ? (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)
      : undefined;
    if (nav && nav.loadEventEnd > 0 && wait(nav.loadEventEnd))
      t.record(W.load, nav.loadEventEnd, {
        route: pageOf(new URL(nav.name).pathname, known).route,
      });
  }

  return {
    page,
    play(p) {
      if ('open' in p) playing = { mode: p.mode, since: p.since };
      else if ('closed' in p) playing = null;
      else if (seen()) t.count(W.plays, { mode: mode(p.mode), event: p.event });
    },
    fail(source) {
      if (seen()) t.count(W.errors, { source });
    },
    flush: t.flush,
    stop() {
      listen(false);
      t.stop();
    },
    resume() {
      if (t.on) return;
      t.resume();
      listen(true);
    },
  };
}

// Sends PostHog totals of how games are played across everyone. See README.md.
import { traitsOf } from 'zolvery/browse';
import {
  ACTIONS,
  type GameSummary,
  GUEST,
  isPublic,
  paceOf,
  planOf,
  type Traits,
} from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { billing, defineFeature, serviceKey } from '../core/app';
import { BUDGET, type Config, isLoopback } from '../core/config';
import { clientOf } from '../core/http';
import { onEnded } from '../core/observe';
import { cache } from '../core/shared';
import { posthogEvents, posthogHost, posthogToken, type SendEvents } from '../flags/posthog';
import { MATCHES } from '../matches/service';
import { CHAT_OPENED, TABLES } from '../tables/events';
import { USAGE } from '../usage/service';
import { ratingsOf } from './ratings';
import { dayReport, dayStart, lookbackFrom } from './report';
import { tally } from './tally';

const B = BUDGET.insights;

export interface InsightsConfig {
  send: SendEvents;
  /** Also tells platforms apart and counts tables opened from chat. */
  platforms: boolean;
  /** Also tells paid plans apart. */
  plans: boolean;
}

/** What the server sends, for the privacy page. */
export interface Insights {
  platforms: boolean;
  plans: boolean;
  /** Sends yesterday's report unless it went, and the counts held since the last call. */
  run(): Promise<void>;
}
export const INSIGHTS = serviceKey<Insights>('insights');

const switched = (name: string, raw: string | undefined) => {
  const v = raw?.trim();
  if (!v || v === 'off') return false;
  if (v === 'on') return true;
  throw new Error(`${name} is off or on`);
};

/** Reads `ZOLVERY_INSIGHTS` and its two switches. All are off unless set. */
export function insightsFrom({
  env,
  dev,
  origin,
}: Pick<Config, 'env' | 'dev' | 'origin'>): InsightsConfig | null {
  const where = env.ZOLVERY_INSIGHTS?.trim();
  const platforms = switched('ZOLVERY_INSIGHTS_PLATFORMS', env.ZOLVERY_INSIGHTS_PLATFORMS);
  const plans = switched('ZOLVERY_INSIGHTS_PLANS', env.ZOLVERY_INSIGHTS_PLANS);
  if (!where || where === 'off') return null;
  if (where !== 'posthog') throw new Error('ZOLVERY_INSIGHTS is off or posthog');
  if (dev || isLoopback(new URL(origin).hostname)) return null;
  const token = posthogToken(env);
  if (!token) throw new Error('ZOLVERY_INSIGHTS=posthog needs POSTHOG_PROJECT_TOKEN');
  return { send: posthogEvents({ token, host: posthogHost(env) }), platforms, plans };
}

/** Builds the feature. Tests pass their own destination, clock, and limits. */
export const insightsFeature = (
  given?: Partial<InsightsConfig> & { now?: () => number; least?: number },
) =>
  defineFeature({
    name: 'insights',
    setup(app) {
      const config: InsightsConfig | null = given?.send
        ? { platforms: false, plans: false, ...given, send: given.send }
        : insightsFrom(app.config);
      if (!config) return;
      const { send, platforms, plans } = config;
      const now = given?.now ?? Date.now;
      const least = given?.least ?? B.least;
      const counts = tally(B.groups);
      let games = new Map<string, GameSummary>();
      let sent = '';

      const load = async () => {
        games = new Map((await app.catalog.list()).filter(isPublic).map((g) => [g.slug, g]));
      };
      const about = (slug: string): Traits | null => {
        const g = games.get(slug);
        if (!g) return null;
        const { category, has_leaderboard } = traitsOf(g);
        return { category, has_leaderboard };
      };

      const report = async (day: string) => {
        const usage = app.services.find(USAGE);
        const matches = app.services.find(MATCHES);
        if (!usage || !matches) return;
        const rows = await usage.played(lookbackFrom(day), day);
        const from = dayStart(day);
        const played = await matches.outlines(
          [...games.keys()],
          from,
          from + 86_400_000,
          B.matches,
        );
        const seen = new Map<string, Set<string>>();
        for (const r of rows) {
          if (!games.has(r.game)) continue;
          const s = seen.get(r.game) ?? new Set();
          seen.set(r.game, s.add(r.player));
        }
        const more = await ratingsOf(
          usage,
          [...seen].filter(([, s]) => s.size >= least).map(([slug]) => slug),
          least,
        );
        let held: Map<string, string> | undefined;
        if (plans && billing(app).enabled) {
          held = new Map();
          for (const id of [...new Set(rows.map((r) => r.player))].slice(0, B.plans))
            held.set(id, planOf(await billing(app).entitle({ ...GUEST, id })).plan);
        }
        const events = dayReport({
          day,
          games: [...games.values()],
          rows,
          matches: played,
          more,
          plans: held,
          least,
          most: B.games,
        });
        for (let i = 0; i < events.length; i += B.batch) await send(events.slice(i, i + B.batch));
      };

      const flush = async () => {
        const events = counts.take();
        for (let i = 0; i < events.length; i += B.batch) await send(events.slice(i, i + B.batch));
      };
      const run = async () => {
        await load();
        await flush();
        const day = addDays(platformDay(now()), -1);
        if (day === sent) return;
        await report(day);
        sent = day;
      };

      if (platforms) {
        app.onStart(() =>
          onEnded(app, (o, status) => {
            if (!o.route || status >= 400) return;
            const action = ACTIONS[`${o.route.method} ${o.route.path}`];
            if (action) counts.add({ what: 'action', action, platform: clientOf(o.req).platform });
          }),
        );
        const chats = cache<string, true>(B.chats);
        app.services.provide(CHAT_OPENED, (t) => {
          if (chats.has(t.id)) return;
          chats.set(t.id, true);
          const a = about(t.game);
          if (a) counts.add({ what: 'chat', event: 'opened', ...a });
        });
        app.onStart(() => {
          app.services.find(TABLES)?.on((e) => {
            const a = chats.has(e.table.id) ? about(e.table.game) : null;
            if (a) counts.add({ what: 'chat', event: e.kind, ...a });
          });
        });
      }

      app.services.provide(INSIGHTS, { platforms, plans, run });
      app.onStart(() => {
        app.services.find(TABLES)?.on((e) => {
          const a = about(e.table.game);
          if (a) counts.add({ what: 'table', event: e.kind, pace: paceOf(e.table.pace), ...a });
        });
        void run().catch(warn);
      });
      app.every(B.everyMs, () => run().catch(warn));
      app.onClose(() => flush().catch(warn));
    },
  });

const warn = (e: unknown) =>
  console.warn(`Insights: ${e instanceof Error ? e.message : 'sending failed'}`);

export default insightsFeature();

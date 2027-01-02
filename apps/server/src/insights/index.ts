// Sends PostHog totals of how games are played across everyone. See README.md.
import { traitsOf } from 'zolvery/browse';
import {
  ACTIONS,
  type GameSummary,
  GUEST,
  isPublic,
  opponentsOf,
  paceOf,
  planOf,
  type Traits,
} from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { billing, defineFeature, GUEST_PLAYERS, PLAYERS, serviceKey } from '../core/app';
import { BUDGET, type Config, isLoopback } from '../core/config';
import { clientOf } from '../core/http';
import { onEnded } from '../core/observe';
import { cache } from '../core/shared';
import { type Total, totalSources } from '../core/totals';
import { posthogEvents, posthogHost, posthogToken, type SendEvents } from '../flags/posthog';
import { MATCHES } from '../matches/service';
import { CHAT_OPENED, TABLES, type TableEvent, type TableSetup } from '../tables/events';
import { USAGE } from '../usage/service';
import { minimum } from './minimum';
import { sitters, span } from './played';
import { ARRIVALS, dayReport, dayStart, lookbackFrom, WEEK } from './report';
import { tally } from './tally';

const B = BUDGET.insights;
const DAY = 86_400_000;

/** Actions counted across everyone: those about playing. Others wait for the platform split. */
const PLAYING = /^(match|archive|table|entry|game)\./;
const counted = (action: string) => PLAYING.test(action) && action !== 'match.moved';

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
      const counts = tally(B.groups, minimum(least), B.waitMs);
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
        const to = from + DAY;
        const slugs = [...games.keys()];
        const played = await matches.outlines(slugs, from, to, B.matches);
        const earlier = await matches.outlines(slugs, from - (WEEK - 1) * DAY, from, B.week);
        const week = [...played, ...earlier];
        const times = await matches.moveTimes(played.slice(0, B.timed), B.timedMoves);
        const people = app.services.find(PLAYERS);
        const joined = await people?.joined([
          ...new Set([...rows.map((r) => r.player), ...sitters(week)]),
        ]);
        const arrivals = await people?.joinedBetween(from - (ARRIVALS - 1) * DAY, to, B.joined);
        const totals: Total[] = [];
        for (const source of totalSources(app))
          try {
            totals.push(...(await source({ day, from, to })));
          } catch (e) {
            warn(e);
          }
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
          week,
          times,
          popularity: await usage.popularity(),
          raters: await usage.raters(least),
          since: await usage.sinceAll(
            [...new Set(rows.map((r) => r.game))].filter((g) => games.has(g)),
          ),
          joined,
          arrivals,
          totals,
          plans: held,
          least,
          most: B.games,
          splits: B.splits,
        });
        for (let i = 0; i < events.length; i += B.batch) await send(events.slice(i, i + B.batch));
      };

      const flush = async (last = false) => {
        const events = counts.take(now(), last);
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

      app.onStart(() =>
        onEnded(app, (o, status) => {
          if (!o.route || status >= 400) return;
          const action = ACTIONS[`${o.route.method} ${o.route.path}`];
          if (!action) return;
          const overall = { what: 'action', action };
          const who = o.actor?.id ? [o.actor.id] : [];
          if (platforms && who.length)
            counts.add(
              { groups: [{ ...overall, platform: clientOf(o.req).platform }], overall },
              who,
              now(),
            );
          else if (platforms || counted(action)) counts.add({ overall }, who, now());
        }),
      );
      if (platforms) {
        const chats = cache<string, true>(B.chats);
        app.services.provide(CHAT_OPENED, (t) => {
          if (chats.has(t.id)) return;
          chats.set(t.id, true);
          const a = about(t.game);
          if (a) counts.add({ groups: chatGroups('opened', a) }, [t.host], now());
        });
        app.onStart(() => {
          app.services.find(TABLES)?.on((e) => {
            const a = chats.has(e.table.id) ? about(e.table.game) : null;
            if (a) counts.add({ groups: chatGroups(e.kind, a) }, behind(e), now());
          });
        });
      }

      app.services.provide(INSIGHTS, { platforms, plans, run });
      app.onStart(() => {
        app.services.find(TABLES)?.on((e, setup) => {
          const a = about(e.table.game);
          if (!a) return;
          const { more, sums } = tableOf(e, setup, now());
          const overall = { what: 'table', event: e.kind };
          const paced = { ...overall, pace: paceOf(e.table.pace) };
          counts.add(
            { groups: [{ ...paced, ...a, ...more }, paced], overall },
            behind(e),
            now(),
            sums,
          );
        });
        // Guests who go on to sign in. A visitor who only becomes a guest isn't one.
        const people = app.services.find(PLAYERS);
        if (people)
          app.services.find(GUEST_PLAYERS)?.onJoin(async (guest, account) =>
            app.store.afterCommit(async () => {
              try {
                if (!(await people.joined([account])).size) return;
                counts.add(
                  {
                    overall: { what: 'conversion', event: guest === account ? 'new' : 'existing' },
                  },
                  [],
                  now(),
                );
              } catch (e) {
                warn(e);
              }
            }),
          );
        void run().catch(warn);
      });
      app.every(B.everyMs, () => run().catch(warn));
      app.onClose(() => flush(true).catch(warn));
    },
  });

const chatGroups = (event: string, a: Traits): Traits[] => [
  { what: 'chat', event, ...a },
  { what: 'chat', event },
];

/** The players something at a table concerns. */
function behind(e: TableEvent): string[] {
  if (e.kind === 'joined' || e.kind === 'rematch') return [e.player];
  if (e.kind === 'invited') return [e.from];
  const seated = e.table.match?.seats.flatMap((s) => s.player ?? []) ?? [];
  if (seated.length) return seated;
  return e.kind === 'turn' ? e.players : e.table.players.map((p) => p.id);
}

/** What a count of something at a table says about it. */
function tableOf(e: TableEvent, setup: TableSetup | undefined, now: number) {
  const more: Traits = {};
  const sums: Record<string, number> = {};
  if (setup) more.ranked = setup.ranked;
  const m = e.table.match;
  if (!m) return { more, sums };
  if (e.kind === 'started' || e.kind === 'over') {
    const seats = m.seats.length;
    more.opponents = opponentsOf({ seats, bots: m.seats.filter((s) => s.bot).length });
  }
  if (e.kind === 'turn' && setup?.before != null) sums.waited = span(m.at - setup.before);
  if (e.kind === 'over') {
    const won = m.winners?.length ?? 0;
    more.outcome =
      m.forfeit !== undefined
        ? 'forfeited'
        : (m.outcome ?? (!won || won === m.seats.length ? 'draw' : 'won'));
    sums.moves = m.seq;
    if (setup?.startedAt != null) sums.seconds = span(now - setup.startedAt);
  }
  return { more, sums };
}

const warn = (e: unknown) =>
  console.warn(`Insights: ${e instanceof Error ? e.message : 'sending failed'}`);

export default insightsFeature();

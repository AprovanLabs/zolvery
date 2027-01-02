// Checks the text of what players submit before others see it. Boards sends
// entries through `SCREENING` and keeps those held for a moderator.
import {
  type ScreeningBudget,
  type ScreeningDecision,
  type ScreeningQueue,
  screeningCovers,
} from 'zolvery/platform';
import { periodEnd, platformDay } from 'zolvery/runtime';
import { MICROS } from '../assist/provider';
import { BOARDS } from '../boards/service';
import { defineFeature, PLAYERS, SCREENING } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { createTally, tallySql } from '../core/ledger';
import { body } from '../core/shared';
import { FLAGS_SERVICE } from '../flags/contract';
import { ALERTS } from '../moderation/alerts';
import { fakeScreener } from './fake';
import { createJudge } from './judge';
import { type Screener, screeners } from './models';

const FLAG = 'zolvery-screening';
const DAY = 86_400_000;

/** Anonymous totals for each day. */
const SQL = `CREATE TABLE screening_counts (
  day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
);`;

type Count = 'allowed' | 'flagged' | 'refused' | 'cleared' | 'removed';
const COUNTS: Count[] = ['allowed', 'flagged', 'refused', 'cleared', 'removed'];
const OF = { allow: 'allowed', flag: 'flagged', block: 'refused' } as const;

const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** Builds the feature. Tests pass their own models and clock. */
export const screeningFeature = (
  given: {
    models?: Screener[];
    cap?: number;
    now?: () => number;
    onReady?: (s: { sweep(): Promise<void> }) => void;
  } = {},
) =>
  defineFeature({
    name: 'screening',
    after: ['auth', 'flags', 'boards'],
    migrations: [tallySql('screening') + SQL],
    async setup(app) {
      const { config, store } = app;
      const L = BUDGET.screening;
      const now = given.now ?? Date.now;
      const flags = app.services.get(FLAGS_SERVICE);
      const people = app.services.get(PLAYERS);
      const kept = app.services.get(BOARDS).screening;
      const models = given.models ?? screeners(config.env, config.dev, fakeScreener);
      const ready = models.length > 0;

      flags.guard(FLAG, (rule) =>
        rule.mode !== 'off' && !ready
          ? 'Entry screening needs OPENROUTER_API_KEY or ZOLVERY_SCREENING_KEY.'
          : null,
      );
      const on = () => ready && flags.anyone(FLAG);
      const tally = await createTally(store, now, {
        name: 'screening',
        cap: given.cap ?? L.dollars * MICROS,
        most: L.mostDollars * MICROS,
        calls: L.perDay,
        accounts: L.accounts,
      });

      let fresh = new Map<string, { day: string; kind: Count; n: number }>();
      const count = (kind: Count) => {
        const day = platformDay(now());
        const k = `${day} ${kind}`;
        const c = fresh.get(k) ?? { day, kind, n: 0 };
        c.n++;
        fresh.set(k, c);
      };
      const flush = async () => {
        await tally.flush();
        const batch = [...fresh.values()];
        fresh = new Map();
        if (!batch.length) return;
        try {
          await store.tx(async () => {
            for (const c of batch)
              await store.run(
                `INSERT INTO screening_counts (day, kind, n) VALUES (?, ?, ?)
                 ON CONFLICT (day, kind) DO UPDATE SET n = screening_counts.n + excluded.n`,
                c.day,
                c.kind,
                c.n,
              );
          });
        } catch (e) {
          for (const c of batch) {
            const k = `${c.day} ${c.kind}`;
            fresh.set(k, { ...c, n: c.n + (fresh.get(k)?.n ?? 0) });
          }
          throw e;
        }
        await store.run(
          'DELETE FROM screening_counts WHERE day < ?',
          platformDay(now() - 90 * DAY),
        );
      };

      let urgentNews = () => {};
      let heldNews = () => {};
      let stallNews = () => {};
      let spentAt = 0;

      const judge = createJudge({
        models,
        tally,
        now,
        counted: (kind) => count(OF[kind]),
        spent: () => {
          spentAt = now();
          stallNews();
        },
      });
      people.onDelete(async (id) => {
        store.afterCommit(() => judge.forget(id));
        return tally.forget(id);
      });

      // Whether entries may be waiting. A restart can't know, so it looks once.
      let waiting = true;
      let marks = 0;
      let running: Promise<void> | null = null;
      let closed = false;
      const sweep = () => {
        if (!waiting || closed || !ready) return Promise.resolve();
        running ??= (async () => {
          const seen = marks;
          const left = await kept.finish();
          if (!left && seen === marks) waiting = false;
          if (left) {
            const { since } = await kept.pending();
            if (since !== null && now() - since >= L.lateMs) stallNews();
          }
        })().finally(() => {
          running = null;
        });
        return running;
      };

      app.onStart(() => {
        const alerts = app.services.find(ALERTS);
        if (!alerts) return;
        const topic = (name: string, urgent: boolean) =>
          alerts.watch({
            topic: name,
            async news(through) {
              const { count: n, last } = await kept.arrived(through, urgent);
              if (!n) return null;
              return {
                through: last,
                subject: urgent
                  ? `${entries(n)} on Zolvery ${n === 1 ? 'needs' : 'need'} urgent review`
                  : `${entries(n)} waiting for review on Zolvery`,
                lines: [
                  urgent
                    ? `Screening held ${entries(n)} that may concern child safety or self-harm.`
                    : `Screening held ${entries(n)} for a moderator.`,
                  'Held entries stay hidden until someone allows them. They are listed under Entries.',
                ],
              };
            },
          });
        urgentNews = topic('screening-urgent', true);
        heldNews = topic('screening', false);
        stallNews = alerts.watch({
          topic: 'screening-stalled',
          async news(through) {
            const t = now();
            const today = periodEnd('day', t)! - DAY;
            const { count: n, since } = await kept.pending();
            const late = since !== null && t - since >= L.lateMs;
            const broke = spentAt >= today;
            // Once a day at most while the trouble lasts.
            if ((!late && !broke) || through >= today) return null;
            return {
              through: t,
              subject: 'Entry screening on Zolvery has stopped',
              lines: [
                broke
                  ? "Today's budget for screening entries is spent. Raise the cap in moderation settings, or wait for tomorrow."
                  : `Entries have waited over ${L.lateMs / 60_000} minutes to be checked. The AI service may be down or out of credit.`,
                `${entries(n)} ${n === 1 ? 'is' : 'are'} hidden until checked.`,
              ],
            };
          },
        });
      });

      app.services.provide(SCREENING, {
        on,
        async covers(author) {
          if (!on()) return false;
          if (flags.everyone(FLAG)) return true;
          const who = await people.get(author);
          return !!who && flags.on(FLAG, flags.subject(who));
        },
        guards: (game) => ready && flags.everyone(FLAG) && screeningCovers(game),
        onChange: (fn) =>
          flags.onChange((name) => {
            if (name === FLAG) fn();
          }),
        screen: judge.screen,
        waiting() {
          waiting = true;
          marks++;
          // Something stored without asking can be checked at once.
          if (!judge.stalled()) sweep().catch((e) => console.error(e));
        },
        held: (urgent) => (urgent ? urgentNews() : heldNews()),
      });

      app.every(L.flushMs, flush);
      app.every(L.sweepMs, sweep);
      app.onClose(async () => {
        closed = true;
        judge.close();
        await running?.catch(() => {});
        await flush();
      });
      given.onReady?.({
        sweep: async () => {
          await running;
          await sweep();
        },
      });

      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route(
        'GET /api/screening',
        async (): Promise<ScreeningQueue> => {
          const { held, total } = await kept.queue(L.queueShown);
          const { count: pending } = await kept.pending();
          const stalled = pending ? judge.stalled() : undefined;
          return { on: on(), held, total, pending, ...(stalled ? { stalled } : {}) };
        },
        mod,
      );

      const budget = async (): Promise<ScreeningBudget> => {
        await flush();
        const month = await tally.over(30);
        const rows = await store.all<{ kind: Count; n: number }>(
          'SELECT kind, sum(n) AS n FROM screening_counts WHERE day > ? GROUP BY kind',
          platformDay(now() - 30 * DAY),
        );
        const sums = Object.fromEntries(
          COUNTS.map((k) => [k, rows.find((r) => r.kind === k)?.n ?? 0]),
        ) as Record<Count, number>;
        const { cap, spent, reserved, calls } = tally.spend();
        return {
          enabled: ready,
          model: models[0]?.model ?? null,
          fallback: models[1]?.model ?? null,
          on: on(),
          cap: cap / MICROS,
          spent: spent / MICROS,
          reserved: reserved / MICROS,
          calls,
          max: L.mostDollars,
          renewsAt: periodEnd('day', now())!,
          perPlayer: L.perDay,
          month: { calls: month.calls, spent: month.spent / MICROS, ...sums },
          pending: (await kept.pending()).count,
        };
      };
      app.route('GET /api/screening/budget', budget, mod);
      app.route(
        'POST /api/screening/budget',
        async (ctx) => {
          const { cap } = body<{ cap: number }>(await ctx.body());
          if (typeof cap !== 'number' || !(cap >= 0 && cap <= L.mostDollars))
            throw new HttpError(400, `Choose a cap from $0 to $${L.mostDollars}`);
          await tally.setCap(Math.round(cap * 100) * (MICROS / 100));
          spentAt = 0;
          sweep().catch((e) => console.error(e));
          return budget();
        },
        mod,
      );
      app.route(
        'POST /api/screening/:id',
        async (ctx) => {
          const { action } = body<ScreeningDecision>(await ctx.body());
          if (action !== 'allow' && action !== 'remove' && action !== 'undo')
            throw new HttpError(400, 'Unknown action');
          await kept.decide(ctx.params.id, action, ctx.actor.id!);
          if (action !== 'undo') count(action === 'allow' ? 'cleared' : 'removed');
          return { ok: true };
        },
        mod,
      );
    },
  });

export default screeningFeature();

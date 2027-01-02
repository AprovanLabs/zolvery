// Decides which move a spoken command means. The browser builds the choices from
// what its player sees and plays the move itself, so this reads no match.
import {
  type Actor,
  allowance,
  can,
  type GameDetail,
  inForce,
  NAVIGATE_FLAG,
  suitsVoice,
  VOICE_FLAG,
  type VoiceBudget,
  type VoiceReply,
  type VoiceRequest,
  type VoiceSetting,
  type VoiceSetup,
} from 'zolvery/platform';
import { hasMini, hasWidget, periodEnd } from 'zolvery/runtime';
import { appAsk, gate, readAsk } from 'zolvery/voice';
import { meteredCall } from '../assist/metered';
import { MICROS, ModelError } from '../assist/provider';
import { billing, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError, usedUp } from '../core/http';
import { createTally, type Shortfall, tallySql } from '../core/ledger';
import { gauge, limiter, slots, tooMany } from '../core/limit';
import { body, cache, gameFor } from '../core/shared';
import { FLAGS_SERVICE } from '../flags/contract';
import { fakeDecisions } from './fake';
import { type PaidModel, voiceModel } from './models';
import { VOICE } from './service';
import { noTotals, type Reporter, reporterFrom, type Totals } from './totals';

const USED_UP: Record<Shortfall, string> = {
  all: 'Voice control is resting for today. It comes back tomorrow.',
  share: "You've reached today's limit for voice commands. It renews tomorrow.",
  balance: 'Voice control is resting for today. It comes back tomorrow.',
};
// Accounts that have voice control on.
const SQL = 'CREATE TABLE voice_on (account TEXT PRIMARY KEY);';

const COUNT = { go: 'played', ask: 'asked', miss: 'missed' } as const;

/** Builds the feature. Tests pass their own model, clock, and reporter. */
export const voiceFeature = (
  given: {
    model?: PaidModel;
    cap?: number;
    now?: () => number;
    reporter?: Reporter;
    onReady?: (v: { flush(): Promise<void>; report(): Promise<void> }) => void;
  } = {},
) =>
  defineFeature({
    name: 'voice',
    after: ['auth', 'flags'],
    migrations: [tallySql('voice'), SQL],
    async setup(app) {
      const { config } = app;
      const L = BUDGET.voice;
      const now = given.now ?? Date.now;
      const flags = app.services.get(FLAGS_SERVICE);
      const model = given.model ?? voiceModel(config.env, config.dev, fakeDecisions);
      const reporter = given.reporter ?? reporterFrom(config.env, config.dev);

      for (const flag of [VOICE_FLAG, NAVIGATE_FLAG] as const)
        flags.guard(flag, (rule) =>
          rule.mode !== 'off' && !model
            ? 'Voice control needs OPENROUTER_API_KEY, ZOLVERY_VOICE_KEY, or ZOLVERY_VOICE_URL.'
            : null,
        );
      const tally = await createTally(app.store, now, {
        name: 'voice',
        cap: given.cap ?? L.dollars * MICROS,
        most: L.mostDollars * MICROS,
        calls: L.perDay,
        accounts: L.accounts,
      });
      const { store } = app;
      const people = app.services.get(PLAYERS);
      const drop = (id: string) => store.run('DELETE FROM voice_on WHERE account = ?', id);
      people.onDelete(async (id) => {
        await drop(id);
        return tally.forget(id);
      });
      app.services.provide(VOICE, {
        offered: () => (model && flags.anyone(VOICE_FLAG) ? model.reader : null),
        navigates: () => !!model && flags.anyone(NAVIGATE_FLAG),
        navigatesOnWeb: (reader) => flags.webOnly(NAVIGATE_FLAG, reader),
        reporting: !!reporter,
      });

      const on = (a: Actor) => !!model && flags.on(VOICE_FLAG, flags.subject(a));
      /** Commands this actor may send in a day. */
      const daily = (a: Actor) =>
        inForce(a, 'voice.commands') ? (allowance(a, 'voice.commands') ?? 0) : L.perDay;
      if (model)
        app.onStart(() => {
          billing(app).provide('voice.play', {
            on: (a) => (a ? on(a) : flags.anyone(VOICE_FLAG)),
          });
          billing(app).provide('voice.navigate', {
            on: (a, req) =>
              a ? flags.on(NAVIGATE_FLAG, flags.subject(a, req)) : flags.anyone(NAVIGATE_FLAG),
          });
          billing(app).provide('voice.commands', {
            used: (a, most) => most - tally.left(a.id!, most),
          });
        });
      const often = limiter(L.perMinute, 60_000, now, () => {
        totals.limited++;
        throw tooMany();
      });
      const nearby = app.clientLimit(L.perClientHour, 3600_000);
      const one = gauge(1);
      const busy = () => new HttpError(503, 'Voice control is busy. Try again in a moment.');
      const run = slots(L.calls, L.queue, busy, L.waitMs);
      const stop = new AbortController();

      let totals = noTotals();
      let failing = false;
      async function report() {
        if (!reporter || !model || !Object.values(totals).some(Boolean)) return;
        const sent = totals;
        totals = noTotals();
        try {
          await reporter({ model: model.model, totals: sent, today: tally.spend() });
          failing = false;
        } catch (e) {
          // Kept for the next report.
          for (const k of Object.keys(sent) as (keyof Totals)[]) totals[k] += sent[k];
          if (!failing) console.error(`Voice: couldn't send totals. ${(e as Error).message}`);
          failing = true;
        }
      }
      app.every(L.flushMs, tally.flush);
      if (reporter) app.every(L.reportMs, report);
      app.onClose(async () => {
        stop.abort();
        await tally.flush();
        await report();
      });
      given.onReady?.({ flush: tally.flush, report });

      // Read from the program's marks, so asking runs no rules.
      const described = cache<string, boolean>(L.games);
      const offers = async (g: GameDetail) => {
        if (!suitsVoice(g.manifest)) return false;
        let yes = described.get(g.version);
        if (yes === undefined) {
          const program = await app.catalog.rules(g.version);
          yes = !!program && (hasMini(program) || hasWidget(program));
          described.set(g.version, yes);
        }
        return yes;
      };

      const setting = async (account: string): Promise<VoiceSetting> => ({
        account,
        on: !!(await store.get('SELECT account FROM voice_on WHERE account = ?', account)),
      });

      app.route(
        'GET /api/voice',
        async ({ actor, url }): Promise<VoiceSetup> => {
          const slug = url.searchParams.get('game');
          const game = slug === null ? null : await gameFor(app, actor, slug, 'game.voice');
          const setup = {
            ...(await setting(actor.id!)),
            ...(can(actor, 'voice.play') ? {} : { on: false }),
            reader: model!.reader,
            left: tally.left(actor.id!, daily(actor)),
          };
          return game ? { ...setup, offered: await offers(game) } : setup;
        },
        { shown: on, allow: 'game.voice' },
      );

      const switches = limiter(L.switchesPerMinute, 60_000, now);
      app.route(
        'POST /api/voice',
        async (ctx): Promise<VoiceSetting> => {
          const me = ctx.actor.id!;
          switches(me);
          const sent = body<VoiceSetting>(await ctx.body());
          if (sent.account !== me)
            throw new HttpError(409, 'You signed in to another account. Reload the page.');
          if (typeof sent.on !== 'boolean')
            throw new HttpError(400, 'Say whether voice control is on');
          if (sent.on) ctx.require('voice.play');
          if (!sent.on) await drop(me);
          else
            await store.tx(async () => {
              // The account may have gone while the request arrived.
              if (!(await people.get(me))) throw new HttpError(401, 'Sign in first');
              await store.run(
                'INSERT INTO voice_on (account) VALUES (?) ON CONFLICT DO NOTHING',
                me,
              );
            });
          return { account: me, on: sent.on };
        },
        { shown: on, allow: 'game.voice', bodyBytes: 1024 },
      );

      app.route(
        'POST /api/voice/decide',
        async (ctx): Promise<VoiceReply> => {
          const me = ctx.actor.id!;
          const m = model!;
          ctx.require('voice.play');
          often(me);
          nearby(ctx.req);
          const sent = body<VoiceRequest>(await ctx.body());
          // A page left open through a change of provider asks its player again.
          if (sent.reader !== m.reader)
            throw new HttpError(409, 'Voice control changed. Reload the page to turn it on again.');
          const around = sent.game === null;
          if (around && !flags.on(NAVIGATE_FLAG, flags.subject(ctx.actor, ctx.req)))
            throw new HttpError(404, 'Not found');
          if (around) ctx.require('voice.navigate');
          const game = around ? null : await gameFor(app, ctx.actor, sent.game, 'game.voice');
          const read = readAsk({
            heard: sent.heard,
            situation: sent.situation,
            choices: sent.choices,
            game: game?.manifest.name,
            rules: game?.manifest.description,
          });
          const ask = read && !game ? appAsk(read) : read;
          if (!ask) throw new HttpError(400, 'Send what was heard and the choices on offer');

          const release = one(me);
          if (!release) throw tooMany();
          try {
            return await run(async () => {
              const most = m.quote(ask);
              const calls = daily(ctx.actor);
              const held = await tally.reserve(me, most, calls);
              if (held === null) {
                totals.limited++;
                const short = (await tally.short(me, most, calls)) ?? 'all';
                if (short === 'share' && inForce(ctx.actor, 'voice.commands'))
                  throw usedUp('voice.commands', calls);
                throw new HttpError(429, USED_UP[short], 'limit');
              }
              const began = performance.now();
              const paying = {
                settle: (id: number, cost: number | null) => {
                  totals.cost += cost ?? most;
                  return tally.settle(id, cost);
                },
              };
              try {
                const { scores } = await meteredCall(
                  paying,
                  m.model,
                  held,
                  (signal) => m.score(ask, signal),
                  stop.signal,
                  () => false,
                  L.callMs,
                  L.retry,
                );
                const d = gate(scores);
                totals[COUNT[d.kind]]++;
                totals.ms += performance.now() - began;
                return d;
              } catch (e) {
                totals.failed++;
                if (!(e instanceof ModelError))
                  console.error(`Voice: ${m.model} failed (${(e as Error)?.name})`);
                throw new HttpError(503, "Voice control couldn't answer. Try again.");
              }
            });
          } finally {
            release();
          }
        },
        { shown: on, allow: 'game.voice', bodyBytes: L.bodyBytes },
      );

      const budget = async (): Promise<VoiceBudget> => {
        const month = await tally.over(30);
        const { cap, spent, reserved, calls, accounts } = tally.spend();
        return {
          enabled: !!model,
          model: model?.model ?? null,
          cap: cap / MICROS,
          spent: spent / MICROS,
          reserved: reserved / MICROS,
          calls,
          max: L.mostDollars,
          renewsAt: periodEnd('day', now())!,
          players: accounts,
          perPlayer: L.perDay,
          month: { calls: month.calls, spent: month.spent / MICROS },
          reporting: !!reporter,
        };
      };
      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route('GET /api/voice/budget', budget, mod);
      app.route(
        'POST /api/voice/budget',
        async (ctx) => {
          const { cap } = body<{ cap: number }>(await ctx.body());
          if (typeof cap !== 'number' || !(cap >= 0 && cap <= L.mostDollars))
            throw new HttpError(400, `Choose a cap from $0 to $${L.mostDollars}`);
          await tally.setCap(Math.round(cap * 100) * (MICROS / 100));
          return budget();
        },
        mod,
      );
    },
  });

export default voiceFeature();

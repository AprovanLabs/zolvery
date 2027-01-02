import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readReference } from 'zolvery/maker';
import {
  type Actor,
  AI_DAILY_CAP,
  type AssistBudget,
  type AssistCreate,
  type AssistHistory,
  type AssistJob,
  type AssistRequest,
  type AssistStatus,
  type AssistTier,
  type CheckReport,
  can,
  changesFit,
  type DaySpend,
  defaultTier,
  type GameMeta,
  grantedBy,
  guessName,
  hasAccount,
  iconOf,
  iconType,
  isTier,
  NEW_ICON,
  needsPlan,
  OTHER_ICON,
  PAID_PLANS,
  PROMPT_MAX,
  type PreviewResult,
  paysForAi,
  planIncludes,
  type SourceFiles,
  sourceProblem,
  type Plan as Tier,
  usedUpWords,
  withChanges,
} from 'zolvery/platform';
import { ExecError, periodEnd } from 'zolvery/runtime';
import { templateFor } from 'zolvery/templates';
import { billing, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { createLedger, type Shortfall, type Spend, type Wallet } from '../core/ledger';
import { limiter } from '../core/limit';
import { body } from '../core/shared';
import { DISCOVERY } from '../discovery/service';
import { PUBLISHING } from '../publish/service';
import { assistPlan, LEDGER_SQL } from './budget';
import {
  CREDIT,
  CREDITS_SQL,
  createCredits,
  type Outcome,
  shortOfCredits,
  stepOf,
} from './credits';
import { guessMeta, withAuto, withoutAuto, withoutExtras } from './defaults';
import { fakeDrawer, fakeProvider } from './fake';
import { aboutGame, askIcon, ICON_PROMPT, readIcon } from './icon';
import { createJobs, JOB_ORDER_SQL, JOBS_SQL, type StoredJob } from './jobs';
import { metered } from './metered';
import { dollarsFrom, type Models, openRouterFrom, tuningOf } from './openrouter';
import {
  addImports,
  applyAnswer,
  ask,
  BadAnswer,
  changesBetween,
  type Earlier,
  failures,
  kitNames,
  type Shown,
  showFiles,
  systemPrompt,
} from './prompt';
import {
  estimate,
  MICROS,
  ModelError,
  type ModelProvider,
  type ModelReply,
  type ModelRequest,
} from './provider';
import { PAID_AI, SUGGESTIONS } from './service';

const L = BUDGET.assist;

const USED_UP: Record<Shortfall, string> = {
  all: "Today's AI budget is used up. It renews tomorrow.",
  share: "You've used your share of today's AI budget. It renews tomorrow.",
  balance: "Today's AI budget is used up. It renews tomorrow.",
};
const noCredits = (days: () => number[]): Record<Shortfall, string> => ({
  all: 'AI building is resting for today. Try again tomorrow.',
  get share() {
    const all = new Set(days());
    return all.size === 1
      ? usedUpWords('ai.daily', [...all][0])
      : "You've reached today's limit of credits. It renews tomorrow.";
  },
  balance: "You don't have enough credits left this month for that.",
});

/** Who pays for a request and which models answer it. */
interface Payer {
  models: Models;
  wallet: Wallet;
  paid: boolean;
  refusal: Record<Shortfall, string>;
}

interface Job extends StoredJob {
  payer: Payer;
  provider: ModelProvider;
  stop: AbortController;
  outcome: Outcome;
  /** The earlier proposal this one builds on. */
  from?: string;
  /** How drawing a new game's icon went. */
  drawn?: Outcome;
  /** A listing to propose once the new game is saved. */
  listing?: GameMeta;
  /** True once the game is finished, so stopping only skips its icon. */
  finished?: boolean;
}

/** What one request will ask of which model. */
interface Plan {
  provider: ModelProvider;
  request: ModelRequest;
  typical: number;
  run(job: Job, held: number): Promise<Partial<AssistJob>>;
}

/** A failure to tell the maker about. `outcome` says whether credits come back. */
class Refusal extends Error {
  constructor(
    message: string,
    readonly outcome: Outcome = 'broken',
  ) {
    super(message);
  }
}

const dollars = (micros: number) => micros / MICROS;
const renewsAt = () => periodEnd('day')!;
const shownSpend = (s: Spend): DaySpend => ({
  cap: dollars(s.cap),
  spent: dollars(s.spent),
  reserved: dollars(s.reserved),
  calls: s.calls,
});

const limitsOf = (p: ModelProvider, fresh: boolean) => {
  const t = tuningOf(p.model);
  const most = fresh ? L.newOutput : L.maxOutput;
  return { ...t, maxOutput: Math.max(most, t.maxOutput ?? 0) };
};
const typicalOf = (p: ModelProvider, r: ModelRequest, fresh: boolean) =>
  estimate(p, r, fresh ? L.typicalNew : L.typicalChange);

const drawerOf = (m: Models) => m.icon ?? m.standard ?? m.best;
const typicalIcon = (p: ModelProvider, r: ModelRequest) => estimate(p, r, L.typicalIcon);
const iconRequest = (text: string): ModelRequest => ({
  system: ICON_PROMPT,
  turns: [{ role: 'user', text }],
  effort: 'medium',
  maxOutput: L.iconOutput,
});
/** One request to draw an icon, and the accent color it must use. */
interface Drawing {
  request: ModelRequest;
  accent: string;
}
const drawing = ({ text, accent }: { text: string; accent: string }): Drawing => ({
  request: iconRequest(text),
  accent,
});
/** The maker's current icon, when the model can read it. */
const currentIcon = (files: SourceFiles) => {
  const f = files['icon.svg'];
  return typeof f === 'string' && f.trim() && Buffer.byteLength(f) <= L.iconSource ? f : null;
};

const outcomeOf = (j: AssistJob): string =>
  j.accepted
    ? `accepted: ${j.summary}`
    : j.discarded
      ? `discarded: ${j.summary}`
      : j.status === 'failed'
        ? 'failed'
        : `${j.changes ? 'not accepted yet' : 'no change'}: ${j.summary}`;

/** Builds the feature. Tests pass their own provider, or one for each tier. */
export function assistFeature(given?: ModelProvider | Models) {
  return defineFeature({
    name: 'assist',
    after: ['auth', 'publish'],
    migrations: [LEDGER_SQL, CREDITS_SQL + JOBS_SQL, JOB_ORDER_SQL],
    async setup(app) {
      const { config, store } = app;
      const { env } = config;
      const fake = !given && config.dev && env.ZOLVERY_AI_FAKE === '1';
      const models: Models | null = given
        ? 'complete' in given
          ? { best: given }
          : given
        : fake
          ? {
              best: fakeProvider(),
              standard: fakeProvider('fake-standard', 0.4),
              icon: fakeDrawer(),
            }
          : openRouterFrom(env);
      // Paid use has a key and a budget of its own.
      const paidKey = env.ZOLVERY_AI_PAID_KEY?.trim();
      const paidModels = given || fake ? models : paidKey ? openRouterFrom(env, paidKey) : null;

      const publishing = app.services.get(PUBLISHING);
      const players = app.services.get(PLAYERS);
      const most = dollarsFrom(env.ZOLVERY_AI_BUDGET, 'ZOLVERY_AI_BUDGET', L.budgetMost);
      const budgetMost = most ?? AI_DAILY_CAP;
      const ledger = await createLedger(
        store,
        Date.now,
        assistPlan(Math.round(budgetMost * MICROS), async (id) => {
          const who = await players.get(id);
          return !!who && can(who, 'moderate');
        }),
      );
      /** The plans that come with credits. */
      const tiers = () =>
        PAID_PLANS.filter((p) => planIncludes(p, 'ai.credits', billing(app).plans));
      const gives = (p: Tier | undefined) => {
        if (!p) return { month: 0, day: 0 };
        const c = billing(app).plans;
        return { month: grantedBy(c, p, 'ai.credits') ?? 0, day: grantedBy(c, p, 'ai.daily') ?? 0 };
      };
      const holders = async () => {
        let n = 0;
        let monthly = 0;
        for (const p of tiers()) {
          const h = await billing(app).holders(p);
          n += h;
          monthly += h * gives(p).month;
        }
        return { n, monthly };
      };
      const fixed = dollarsFrom(env.ZOLVERY_AI_PAID_BUDGET, 'ZOLVERY_AI_PAID_BUDGET', 1000);
      // Twice what every subscriber would spend using all their credits evenly.
      const paidCap = async () =>
        fixed !== null
          ? Math.round(fixed * MICROS)
          : Math.min(
              L.paidCeiling * MICROS,
              Math.max(
                L.paidFloor * MICROS,
                Math.ceil(((await holders()).monthly * CREDIT * 2) / 30),
              ),
            );
      const credits = await createCredits(store, {
        cap: paidCap,
        refunds: L.refunds,
        plan: async (id) => {
          const p = await billing(app).plan(id);
          // A request that outlasts its plan settles under the least plan with credits.
          return gives(p !== 'free' && tiers().includes(p) ? p : tiers()[0]);
        },
      });
      if (paidModels)
        app.onStart(() => {
          // Reading credits grants them, so only those who pay for AI are asked about.
          const pays = (a: Actor) => !!payerOf(a)?.paid;
          billing(app).provide('ai.credits', {
            used: async (a) => {
              if (!pays(a)) return null;
              const c = await credits.credits(a.id!);
              return { used: c.month - c.left, most: c.month };
            },
          });
          billing(app).provide('ai.daily', {
            used: (a) => (pays(a) ? credits.spentToday(a.id!) : null),
          });
        });

      const free: Payer | null = models && {
        models,
        wallet: ledger,
        paid: false,
        refusal: USED_UP,
      };
      const paid: Payer | null = paidModels && {
        models: paidModels,
        wallet: credits,
        paid: true,
        refusal: noCredits(() => tiers().map((p) => gives(p).day)),
      };
      /** Moderators never pay. Subscribers use credits. Invited makers share the budget. */
      const payerOf = (a: Actor): Payer | null => {
        if (!can(a, 'ai.use')) return null;
        if (can(a, 'moderate')) return free;
        if (paid && paysForAi(a)) return paid;
        return can(a, 'game.create') ? free : null;
      };

      const limit = limiter(10, 60_000);
      const kept = createJobs(store, L);
      const jobs = new Map<string, Job>();
      let closed = false;
      app.onClose(() => {
        closed = true;
        for (const j of jobs.values()) j.stop.abort();
      });

      const blank = templateFor('blank')!.files;
      /** Ends a request's charges, with those for drawing a new game's icon. */
      const charge = async (owner: string, id: string, outcome: Outcome, drawn: Outcome) => {
        const step = stepOf(id, 'icon');
        await credits.finish(owner, id, outcome);
        await credits.finish(owner, step, outcome === 'ok' ? drawn : outcome);
        return credits.cost(id, step);
      };
      for (const j of await kept.interrupted()) {
        // A game finished before the restart is kept without its icon.
        if (j.view.status === 'drawing' && j.view.changes) {
          const view: AssistJob = { ...j.view, status: 'done', reportable: true };
          const seq = view.created
            ? await publishing.save(view.game, view.seq, withChanges(blank, view.changes!))
            : view.seq;
          if (seq) {
            if (view.created) Object.assign(view, { seq, accepted: true });
            if (j.paid) view.credits = await charge(j.owner, view.id, 'ok', 'broken');
            await kept.put({ ...j, view });
            continue;
          }
        }
        const error = 'The server restarted before this finished. Try again.';
        const { changes: _, report: __, ...rest } = j.view;
        const view: AssistJob = { ...rest, status: 'failed', error };
        if (j.paid) view.credits = await charge(j.owner, view.id, 'broken', 'broken');
        if (view.created) await publishing.remove(view.game);
        await kept.put({ ...j, view });
      }
      await kept.sweep();
      app.every(L.sweepMs, kept.sweep);

      let guide = readReference('');
      let names: string[] = [];
      let sample = '';
      if (models || paidModels) {
        let reference = '';
        try {
          reference = readFileSync(join(config.distDir, 'assist.md'), 'utf8');
        } catch {
          if (!given) throw new Error('dist/assist.md is missing. Run pnpm build.');
        }
        guide = readReference(reference);
        sample = systemPrompt(guide.pick('', ''));
        names = kitNames(guide.all);
      }

      players.onDelete(async (id) => {
        await credits.forget(id);
        store.afterCommit(() => {
          for (const j of jobs.values()) if (j.owner === id) j.stop.abort();
        });
      });

      const call = async (
        held: number,
        r: ModelRequest,
        job: Job,
        provider = job.provider,
        ms = L.callMs,
      ): Promise<ModelReply> => {
        try {
          const stop = job.stop.signal;
          return await metered(job.payer.wallet, provider, held, r, stop, () => closed, ms);
        } catch (e) {
          if (e instanceof ModelError) throw new Refusal(e.message);
          const err = e as Error & { cause?: { code?: string; message?: string } };
          if (!job.stop.signal.aborted) {
            const cause = err?.cause?.code ?? err?.cause?.message;
            console.error(
              `AI help (${provider.model}) failed:`,
              err?.message ?? e,
              ...(cause ? [cause] : []),
            );
          }
          throw new Refusal(
            err?.name === 'TimeoutError'
              ? "The AI service didn't answer in time. Try again."
              : 'The connection to the AI service broke. Try again.',
          );
        }
      };
      const check = async (owner: string, files: SourceFiles): Promise<CheckReport> => {
        for (let tries = 0; ; tries++) {
          try {
            return await publishing.check(owner, files);
          } catch (e) {
            if (e instanceof HttpError) throw new Refusal(e.message);
            if (!(e instanceof ExecError && e.kind === 'busy')) throw e;
            if (tries >= 3 || closed)
              throw new Refusal('The server was too busy to check the change. Try again.');
            await new Promise((ok) => setTimeout(ok, 2000));
          }
        }
      };

      const remember = (job: Job, text: string) => {
        const said = job.suggestion;
        said.answer = (said.answer ? `${said.answer}\n\n${text}` : text).slice(0, L.keptAnswer);
      };
      const hold = async (
        job: Job,
        p: ModelProvider,
        r: ModelRequest,
        typical: number,
        ref = job.view.id,
      ) => job.payer.wallet.reserve(job.owner, p.quote(r), typical, ref);

      /** Asks for an icon, with one more try when the first can't be used. */
      async function draw(
        job: Job,
        p: ModelProvider,
        { request: first, accent }: Drawing,
        held: number,
        ref: string,
      ): Promise<ReturnType<typeof readIcon>> {
        let request = first;
        for (let attempt = 0; ; attempt++) {
          const reply = await call(held, request, job, p, L.iconMs);
          job.stop.signal.throwIfAborted();
          remember(job, reply.text);
          let problem = 'The answer was too long. Draw something simpler.';
          if (!reply.truncated) {
            try {
              return readIcon(reply.text, L.iconBytes, accent);
            } catch (e) {
              if (!(e instanceof BadAnswer)) throw e;
              problem = e.message;
            }
          }
          const failed = new Refusal("That icon couldn't be used. Try again.", 'failed');
          if (attempt > 0) throw failed;
          request = {
            ...first,
            turns: [
              ...first.turns,
              { role: 'assistant', text: reply.text.slice(0, L.iconSource) || '(nothing)' },
              {
                role: 'user',
                text: `That icon can't be used: ${problem}\nAnswer again with the whole icon, fixed.`,
              },
            ],
          };
          const again = await hold(job, p, request, typicalIcon(p, request), ref);
          if (again === null) throw failed;
          held = again;
        }
      }

      /** A request about the icon alone. Icons stay out of the rules, so nothing needs checking. */
      async function redraw(
        job: Job,
        draft: SourceFiles,
        files: SourceFiles,
        d: Drawing,
        edits: boolean,
        held: number,
      ): Promise<Partial<AssistJob>> {
        const got = await draw(job, job.provider, d, held, job.view.id);
        const none = (summary: string): Partial<AssistJob> => {
          job.suggestion.summary = summary;
          job.outcome = 'failed';
          return { status: 'done', summary };
        };
        if ('declined' in got) return none(got.declined);
        // The drawing takes the place of an uploaded picture.
        const next: SourceFiles = { 'icon.svg': got.svg };
        for (const [path, f] of Object.entries(files)) if (!iconType(path)) next[path] = f;
        if (!changesBetween(files, next).length) return none('That icon came out the same.');
        const bad = sourceProblem(next);
        if (bad) throw new Refusal(bad, 'failed');
        const summary = edits ? 'Here is your icon with that change.' : 'Here is a new icon.';
        job.suggestion.summary = summary;
        job.suggestion.icon = got.svg;
        return { status: 'done', summary, changes: changesBetween(draft, next) };
      }

      /** Draws an icon for a new game that passed its checks. Without one the game still stands. */
      async function illustrate(
        job: Job,
        draft: SourceFiles,
        out: Partial<AssistJob>,
      ): Promise<Partial<AssistJob>> {
        const files = withChanges(draft, out.changes!);
        if (iconOf(files)) return out;
        const p = drawerOf(job.payer.models);
        const d = drawing(askIcon(aboutGame(files, job.title, job.view.prompt), null));
        const ref = stepOf(job.view.id, 'icon');
        const held = await hold(job, p, d.request, typicalIcon(p, d.request), ref);
        if (held === null) return out;
        job.finished = true;
        job.drawn = 'broken';
        job.view = { ...job.view, status: 'drawing' };
        await kept.put({ ...job, view: { ...job.view, ...out, status: 'drawing' } });
        try {
          const got = await draw(job, p, d, held, ref);
          const next = 'svg' in got ? { ...files, 'icon.svg': got.svg } : null;
          if (!next || !('svg' in got) || sourceProblem(next)) {
            job.drawn = 'failed';
            return out;
          }
          job.drawn = 'ok';
          job.suggestion.icon = got.svg;
          if (p.model !== job.provider.model) job.suggestion.model += `, ${p.model}`;
          return { ...out, changes: changesBetween(draft, next) };
        } catch (e) {
          if (job.stop.signal.aborted) job.drawn = 'ok';
          else if (e instanceof Refusal) job.drawn = e.outcome;
          else console.error(e);
          return out;
        }
      }

      async function work(
        job: Job,
        draft: SourceFiles,
        files: SourceFiles,
        editable: Set<string>,
        first: ModelRequest,
        held: number,
        dress: (next: SourceFiles) => SourceFiles,
        replaces: (next: SourceFiles) => boolean,
      ): Promise<Partial<AssistJob>> {
        let request = first;
        let base = files;
        let open = editable;
        let summary: string | undefined;
        let checked: CheckReport | undefined;
        for (let attempt = 0; ; attempt++) {
          job.view = { ...job.view, status: 'thinking' };
          const reply = await call(held, request, job);
          job.stop.signal.throwIfAborted();
          const said = job.suggestion;
          remember(job, reply.text);
          if (reply.truncated)
            throw new Refusal(
              'That was too much for one request. Try asking for something smaller.',
              'failed',
            );
          let problem: string;
          let report: CheckReport | undefined;
          try {
            const p = applyAnswer(reply.text, base, open);
            p.files = addImports(p.files, base, names);
            said.summary ||= p.summary;
            if (!changesBetween(files, p.files).length) {
              job.outcome = 'failed';
              return job.view.created
                ? { status: 'failed', error: p.summary, summary: p.summary }
                : { status: 'done', summary: p.summary };
            }
            const changes = changesBetween(draft, p.files);
            summary ??= p.summary;
            job.view = { ...job.view, status: 'checking' };
            const dressed = dress(p.files);
            report = await check(job.owner, dressed);
            // Extras the server added never cost a repair.
            if (!report.ok && dressed !== p.files && /summary|too large/i.test(failures(report)))
              report = await check(job.owner, p.files);
            else if (report.ok) p.files = dressed;
            job.stop.signal.throwIfAborted();
            if (report.ok)
              return { status: 'done', summary, changes: changesBetween(draft, p.files), report };
            problem = `These publish checks failed after applying your change:\n${failures(report)}`;
            base = p.files;
            checked = report;
            open = new Set([
              ...open,
              ...changes.filter((c) => c.after !== null).map((c) => c.path),
            ]);
          } catch (e) {
            if (!(e instanceof BadAnswer)) throw e;
            problem = `Your answer couldn't be applied: ${e.message}`;
          }
          const failed: Partial<AssistJob> = {
            status: 'failed',
            error: report
              ? "That version didn't pass our checks. Try asking again or rewording it."
              : "The AI's answer couldn't be used. Try again.",
            ...(report ? { report } : {}),
          };
          job.outcome = 'failed';
          // A new game that works is worth keeping without an extra that doesn't.
          const giveUp = async (): Promise<Partial<AssistJob>> => {
            const less = checked && replaces(base) ? withoutExtras(base, checked) : null;
            if (!less) return failed;
            const kept = dress(less.files);
            const again = await check(job.owner, kept);
            job.stop.signal.throwIfAborted();
            if (!again.ok) return failed;
            job.outcome = 'ok';
            return {
              status: 'done',
              summary:
                `${summary ?? ''} I left out ${less.left.join(' and ')}, which didn't pass our checks.`.trim(),
              changes: changesBetween(draft, kept),
              report: again,
            };
          };
          if (attempt > 0) return giveUp();
          request = {
            ...first,
            turns: [
              ...first.turns,
              { role: 'assistant', text: reply.text },
              {
                role: 'user',
                text: `${problem}\n\nSend only the further blocks that fix this, applied on top of ${report ? 'your changed files' : 'the same files as before'}. Fix the game when it is wrong and the test when the test is. Rewriting a whole file with <<<WRITE is fine.`,
              },
            ],
          };
          const again = await hold(
            job,
            job.provider,
            request,
            typicalOf(job.provider, request, false),
          );
          if (again === null) return giveUp();
          job.outcome = 'ok';
          held = again;
        }
      }

      const find = async (owner: string, id: string): Promise<StoredJob | null> => {
        const j = jobs.get(id);
        return j ? (j.owner === owner ? j : null) : await kept.get(owner, id);
      };
      if (paid)
        app.services.provide(PAID_AI, {
          model: paid.models.best,
          allows: (a) => can(a, 'ai.use') && paysForAi(a),
          adult: credits.adult,
          credits: credits.credits,
          wallet: credits,
          refusal: paid.refusal,
          finish: credits.finish,
        });
      app.services.provide(SUGGESTIONS, {
        async get(owner, id) {
          const j = await find(owner, id);
          return j?.view.reportable ? { game: j.title, suggestion: j.suggestion } : null;
        },
      });

      const mine = async ({ actor, params }: Ctx) => {
        const j = await find(actor.id!, params.job);
        if (!j) throw new HttpError(404, 'That proposal has expired');
        return j;
      };
      const maker = { allow: 'ai.use' as const };
      const asking = { ...maker, bodyBytes: 16 * 1024 };

      /** A typical change, to tell whether the caller can afford another. */
      const probe = (p: ModelProvider): ModelRequest => ({
        system: sample,
        turns: [{ role: 'user', text: ' '.repeat(L.typicalSource) }],
        ...limitsOf(p, false),
      });
      const iconCost = (m: Models) => typicalIcon(drawerOf(m), iconRequest(' '.repeat(600)));

      const status = async (actor: Actor): Promise<AssistStatus> => {
        const payer = payerOf(actor);
        if (!payer)
          return {
            enabled: false,
            spent: false,
            renewsAt: renewsAt(),
            ...(can(actor, 'moderate') ? { setup: true as const } : {}),
            ...(paid && hasAccount(actor) && needsPlan(actor, 'ai.credits')
              ? { offer: true as const }
              : {}),
          };
        const p = payer.models.standard ?? payer.models.best;
        const r = probe(p);
        const short = await payer.wallet.short(actor.id!, p.quote(r), typicalOf(p, r, false));
        const creating = [...jobs.values()].find((j) => j.owner === actor.id && j.view.created);
        return {
          enabled: true,
          spent: !!short,
          ...(short === 'share' ? { share: true as const } : {}),
          renewsAt: renewsAt(),
          ...(payer.models.standard ? { tiers: ['best', 'standard'] as AssistTier[] } : {}),
          ...(creating ? { creating: creating.view } : {}),
          ...(payer.paid ? { credits: await credits.credits(actor.id!) } : {}),
          ...(payer.paid && !(await credits.adult(actor.id!)) ? { confirm: true as const } : {}),
        };
      };
      app.route('GET /api/assist', async ({ actor, require }): Promise<AssistStatus> => {
        // Others hear only whether a plan would open it.
        if (!hasAccount(actor) || actor.plan === undefined) require('ai.use');
        return status(actor);
      });
      app.route(
        'POST /api/assist/adult',
        async ({ actor }) => {
          await credits.confirm(actor.id!);
          return status(actor);
        },
        asking,
      );

      const payerFor = async (actor: Actor) => {
        if (!models && !paidModels) throw new HttpError(503, "AI help isn't available here");
        const now = await players.get(actor.id!);
        const payer = now && payerOf(now);
        if (!now || !payer) throw new HttpError(503, "AI help isn't available here");
        if (payer.paid && !(await credits.adult(now.id!)))
          throw new HttpError(403, 'Confirm that you are 18 or older first');
        return { now, payer };
      };
      const readAsk = (b: Partial<AssistRequest>) => {
        const { prompt, tier } = b;
        if (typeof prompt !== 'string' || (!prompt.trim() && b.icon !== true))
          throw new HttpError(400, 'Describe what you want');
        if (prompt.length > PROMPT_MAX)
          throw new HttpError(400, `Use ${PROMPT_MAX} characters or fewer`);
        if (tier !== undefined && !isTier(tier)) throw new HttpError(400, 'Unknown quality');
        return { prompt: prompt.trim(), tier };
      };
      const owned = async (actor: Actor | null, id: string) => {
        const game = await publishing.game(id);
        if (!game || game.id !== id || !actor || !can(actor, 'draft.edit', game))
          throw new HttpError(404, 'That game was not found');
        return game;
      };
      // Requests admitted whose job isn't stored yet, by owner, with whether they pay.
      const starting = new Map<string, boolean>();
      const room = (owner: string, payer: Payer) => {
        const busy = [
          ...[...jobs.values()].map((j) => ({ owner: j.owner, paid: j.paid })),
          ...[...starting].map(([owner, paid]) => ({ owner, paid })),
        ];
        if (busy.some((j) => j.owner === owner))
          throw new HttpError(409, 'AI is already working on something for you');
        if (
          busy.length >= L.running ||
          (payer.paid && busy.filter((j) => j.paid).length >= L.runningPaid)
        )
          throw new HttpError(503, 'AI building is busy. Try again in a moment.');
      };
      const admit = (owner: string, payer: Payer) => {
        room(owner, payer);
        limit(owner);
      };

      /** Takes a place for the request before anything is awaited. */
      async function start(o: Parameters<typeof begin>[0]): Promise<AssistJob> {
        room(o.owner, o.payer);
        starting.set(o.owner, o.payer.paid);
        try {
          return await begin(o);
        } finally {
          starting.delete(o.owner);
        }
      }

      async function begin(o: {
        owner: string;
        payer: Payer;
        prompt: string;
        tier?: AssistTier;
        draft: SourceFiles;
        plan: Plan;
        created?: true;
        icon?: true;
        from?: string;
        /** Finds or makes the draft once the request is affordable. */
        game: () => Promise<{ id: string; name: string; seq: number }>;
      }): Promise<AssistJob> {
        const { owner, payer, prompt } = o;
        const { provider, request, typical } = o.plan;
        const id = randomBytes(9).toString('base64url');
        const cost = provider.quote(request);
        const refuse = async () => {
          const short = (await payer.wallet.short(owner, cost, typical)) ?? 'all';
          return payer.paid
            ? shortOfCredits(short, payer.refusal, () => credits.credits(owner))
            : new HttpError(429, payer.refusal[short]);
        };
        if (await payer.wallet.short(owner, cost, typical)) throw await refuse();
        const game = await o.game();
        const held = await payer.wallet.reserve(owner, cost, typical, id);
        if (held === null) {
          if (o.created) await publishing.remove(game.id);
          throw await refuse();
        }
        const job: Job = {
          owner,
          payer,
          provider,
          paid: payer.paid,
          outcome: 'ok',
          from: o.from,
          title: game.name,
          view: {
            id,
            game: game.id,
            prompt,
            at: Date.now(),
            seq: game.seq,
            status: 'thinking',
            ...(o.created ? { created: true } : {}),
            ...(o.icon ? { icon: true } : {}),
          },
          stop: new AbortController(),
          suggestion: { prompt, summary: '', answer: '', model: provider.model },
        };
        await kept.put(job);
        await kept.trim(owner);
        jobs.set(id, job);
        starting.delete(owner);
        o.plan
          .run(job, held)
          .catch((e): Partial<AssistJob> => {
            job.outcome = e instanceof Refusal ? e.outcome : 'broken';
            if (e instanceof Refusal) return { status: 'failed', error: e.message };
            if (!job.stop.signal.aborted) console.error(e);
            return { status: 'failed', error: 'Something went wrong. Try again.' };
          })
          .then(async (out) => {
            // Left open, so the next start refunds it.
            if (closed) return;
            const stopped = job.stop.signal.aborted && !job.finished;
            // The maker saw the model's words in a proposal, or in the checks it failed.
            const seen = !stopped && (out.status === 'done' || !!out.report);
            const view: AssistJob = {
              ...job.view,
              ...(stopped ? { status: 'failed', error: 'Stopped.', discarded: true } : out),
              ...(seen ? { reportable: true } : {}),
            };
            let outcome: Outcome = stopped ? 'ok' : job.outcome;
            if (o.created) {
              // A new game goes straight into its draft, even when nobody is watching.
              const seq =
                view.changes &&
                (await publishing.save(game.id, game.seq, withChanges(o.draft, view.changes)));
              if (seq) {
                Object.assign(view, { seq, accepted: true });
                if (job.listing) await suggest(owner, game.id, job.listing);
              } else {
                await publishing.remove(game.id);
                if (view.changes) {
                  delete view.changes;
                  Object.assign(view, { status: 'failed', error: 'That game changed meanwhile.' });
                  outcome = 'broken';
                }
              }
            }
            if (job.from && view.changes) await kept.discard(owner, job.from);
            if (job.paid) view.credits = await charge(owner, id, outcome, job.drawn ?? 'ok');
            await kept.put({ ...job, view });
          })
          .catch((e) => console.error(e))
          // The job keeps its place until its result is stored.
          .finally(() => jobs.delete(id));
        return job.view;
      }

      /** Proposes a listing for a new game its owner may publish. */
      async function suggest(owner: string, id: string, meta: GameMeta) {
        try {
          const discovery = app.services.find(DISCOVERY);
          if (!discovery) return;
          const who = await players.get(owner);
          const game = await publishing.game(id);
          if (who && game && can(who, 'game.publish', game)) await discovery.suggest(id, meta);
        } catch (e) {
          console.error(e);
        }
      }

      /** A request to build or change a game. */
      function build(o: {
        payer: Payer;
        prompt: string;
        tier?: AssistTier;
        draft: SourceFiles;
        files: SourceFiles;
        shown: Shown;
        earlier: Earlier[];
      }): Plan {
        const { payer, prompt, shown, draft, files } = o;
        const fresh = shown.starter === 'blank';
        const tier = o.tier ?? defaultTier(prompt, !!shown.starter);
        const provider = payer.models[tier] ?? payer.models.best;
        const request: ModelRequest = {
          system: systemPrompt(
            guide.pick(
              [prompt, ...o.earlier.map((e) => e.prompt)].join('\n'),
              fresh ? '' : shown.text,
            ),
          ),
          turns: [{ role: 'user', text: ask(shown, prompt, o.earlier) }],
          ...limitsOf(provider, fresh),
        };
        return {
          provider,
          request,
          // A new game's icon is paid for with it.
          typical: typicalOf(provider, request, fresh) + (fresh ? iconCost(payer.models) : 0),
          async run(job, held) {
            // A sample game counts as replaced once it has another name.
            const replaces = (next: SourceFiles) =>
              !!shown.starter && (fresh || guessName(next) !== guessName(files));
            const out = await work(
              job,
              draft,
              withoutAuto(files),
              shown.editable,
              request,
              held,
              (next) => withAuto(next, files, replaces(next)),
              replaces,
            );
            if (!out.changes) return out;
            const made = withChanges(draft, out.changes);
            if (!replaces(made)) return out;
            if (job.view.created) job.listing = guessMeta(made, prompt);
            return illustrate(job, draft, out);
          },
        };
      }

      app.route(
        'POST /api/assist/games',
        async ({ actor, body: read }): Promise<AssistJob> => {
          const { prompt, tier } = body<AssistCreate>(await read());
          const asked = readAsk({ prompt, tier });
          const { now, payer } = await payerFor(actor);
          admit(now.id!, payer);
          const plan = build({
            ...asked,
            payer,
            draft: blank,
            files: blank,
            shown: showFiles(blank)!,
            earlier: [],
          });
          return start({
            ...asked,
            owner: now.id!,
            payer,
            draft: blank,
            plan,
            created: true,
            game: async () => publishing.create(now, blank),
          });
        },
        asking,
      );

      app.route(
        'POST /api/assist/games/:id',
        async ({ actor, params, body: read }): Promise<AssistJob> => {
          if (!models && !paidModels) throw new HttpError(503, "AI help isn't available here");
          const b = body<AssistRequest>(await read());
          if (b.icon !== undefined && b.icon !== true)
            throw new HttpError(400, 'Describe what you want');
          const icon = b.icon === true;
          const asked = readAsk(b);
          const game = await owned(await players.get(actor.id!), params.id);
          const { now, payer } = await payerFor(actor);
          const owner = now.id!;
          admit(owner, payer);
          const draft = (await publishing.draft(game.id))!;
          if (b.seq !== draft.seq)
            throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
          let files = draft.files;
          if (b.from !== undefined) {
            const prior =
              typeof b.from === 'string' ? (await kept.get(owner, b.from))?.view : undefined;
            if (
              !prior?.changes ||
              prior.game !== game.id ||
              !!prior.icon !== icon ||
              !changesFit(files, prior.changes)
            )
              throw new HttpError(409, 'That proposal no longer fits this game.');
            files = withChanges(files, prior.changes);
          }
          const past = await kept.of(owner, game.id);
          const common = {
            owner,
            payer,
            draft: draft.files,
            from: b.from,
            game: async () => draft,
          };
          if (icon) {
            const prompt = asked.prompt || (iconOf(files) ? OTHER_ICON : NEW_ICON);
            const provider = drawerOf(payer.models);
            const idea = past.find((j) => j.created)?.prompt;
            const current = currentIcon(files);
            const d = drawing(askIcon(aboutGame(files, draft.name, idea), current, asked.prompt));
            const edits = !!current && !!asked.prompt;
            const base = files;
            return start({
              ...common,
              prompt,
              icon: true,
              plan: {
                provider,
                request: d.request,
                typical: typicalIcon(provider, d.request),
                run: (job, held) => redraw(job, draft.files, base, d, edits, held),
              },
            });
          }
          const shown = showFiles(withoutAuto(files), L.sourceBytes);
          if (!shown) throw new HttpError(422, "This game's code is too large for AI help");
          const earlier = past
            .filter((j) => !j.icon && (j.status === 'done' || j.reportable))
            .slice(0, L.earlier)
            .reverse()
            .map((j) => ({
              prompt: j.prompt.slice(0, 400),
              outcome: j.id === b.from ? `applied here: ${j.summary}` : outcomeOf(j),
            }));
          const plan = build({ ...asked, payer, draft: draft.files, files, shown, earlier });
          return start({ ...common, ...asked, plan });
        },
        asking,
      );

      app.route(
        'GET /api/assist/games/:id',
        async ({ actor, params }): Promise<AssistHistory> =>
          (await kept.of(actor.id!, (await owned(actor, params.id)).id)).map((j, i) => {
            const live = jobs.get(j.id)?.view;
            if (live || (j.changes && !j.accepted && !j.discarded)) return live ?? j;
            const { report, changes, ...rest } = j;
            return {
              ...rest,
              ...(i === 0 && report && j.status === 'failed' ? { report } : {}),
              // Kept so the latest change can be taken back.
              ...(changes && j.accepted && !j.created ? { changes } : {}),
            };
          }),
        maker,
      );
      app.route('GET /api/assist/jobs/:job', async (ctx) => (await mine(ctx)).view, maker);

      /** The finished proposal and the draft it still fits. */
      const fitting = async (ctx: Ctx) => {
        const j = await mine(ctx);
        const { changes } = j.view;
        if (!changes || j.view.accepted) throw new HttpError(409, 'There is nothing to apply');
        const draft = (await publishing.draft((await owned(ctx.actor, j.view.game)).id))!;
        if (!changesFit(draft.files, changes))
          throw new HttpError(409, 'This game changed since. Ask again to get a fresh version.');
        return { j, draft, files: withChanges(draft.files, changes) };
      };
      app.route(
        'POST /api/assist/jobs/:job/preview',
        async (ctx): Promise<PreviewResult> => {
          const { draft, files } = await fitting(ctx);
          return publishing.preview(draft.id, files);
        },
        maker,
      );
      app.route(
        'POST /api/assist/jobs/:job/accept',
        async (ctx): Promise<AssistJob> => {
          const { j: seen, draft, files } = await fitting(ctx);
          return store.tx(async () => {
            // `seq` refuses a draft changed since it was read.
            const seq = await publishing.save(draft.id, draft.seq, files);
            if (seq === null)
              throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
            const j = await kept.get(seen.owner, seen.view.id);
            if (!j) throw new HttpError(404, 'That proposal has expired');
            if (j.view.accepted) throw new HttpError(409, 'There is nothing to apply');
            const { discarded: _, ...view } = j.view;
            const next: AssistJob = { ...view, seq, accepted: true };
            await kept.put({ ...j, view: next });
            // Other open proposals of the same kind were built on the same draft.
            for (const other of await kept.of(j.owner, draft.id))
              if (
                other.id !== next.id &&
                other.icon === next.icon &&
                other.changes &&
                !other.accepted &&
                !other.discarded
              ) {
                const o = (await kept.get(j.owner, other.id))!;
                await kept.put({ ...o, view: { ...o.view, discarded: true } });
              }
            return next;
          });
        },
        maker,
      );
      app.route(
        'POST /api/assist/jobs/:job/cancel',
        async (ctx) => {
          const j = await mine(ctx);
          const live = jobs.get(j.view.id);
          // A running job keeps its place until the call ends.
          if (live) live.stop.abort();
          else await kept.discard(j.owner, j.view.id);
          return { ok: true };
        },
        maker,
      );

      const budget = async (): Promise<AssistBudget> => ({
        enabled: !!models,
        model: models?.best.model ?? null,
        ...(models ? { iconModel: drawerOf(models).model } : {}),
        max: budgetMost,
        ...shownSpend(await ledger.spend()),
        renewsAt: renewsAt(),
        ...(paidModels && billing(app).anyone
          ? {
              paid: {
                ...shownSpend(await credits.spend()),
                accounts: (await holders()).n,
              },
            }
          : {}),
      });
      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route('GET /api/assist/budget', budget, mod);
      app.route(
        'POST /api/assist/budget',
        async (ctx) => {
          const { cap } = body<{ cap: number }>(await ctx.body());
          if (typeof cap !== 'number' || !(cap >= 0 && cap <= budgetMost))
            throw new HttpError(400, `Choose a cap from $0 to $${budgetMost}`);
          await ledger.setCap(Math.round(cap * 100) * (MICROS / 100));
          return budget();
        },
        mod,
      );
    },
  });
}

export default assistFeature();

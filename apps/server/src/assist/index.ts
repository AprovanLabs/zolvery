import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readReference } from 'zolvery/maker';
import {
  type Actor,
  AI_CREDITS,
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
  ENTITLEMENTS,
  hasAccount,
  isTier,
  needsPlan,
  PROMPT_MAX,
  type PreviewResult,
  paysForAi,
  type SourceFiles,
  type TierOffer,
  withChanges,
} from 'zolvery/platform';
import { ExecError, periodEnd } from 'zolvery/runtime';
import { templateFor } from 'zolvery/templates';
import { billing, defineFeature, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body } from '../matches/shared';
import { PUBLISHING } from '../publish/service';
import { CREDIT, CREDITS_SQL, createCredits, type Outcome, toCredits } from './credits';
import { fakeProvider } from './fake';
import { createJobs, isRunning, JOBS_SQL, type StoredJob } from './jobs';
import {
  assistPlan,
  createLedger,
  LEDGER_SQL,
  metered,
  type Shortfall,
  type Spend,
  type Wallet,
} from './ledger';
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
import { SUGGESTIONS } from './service';

const L = BUDGET.assist;

const USED_UP: Record<Shortfall, string> = {
  all: "Today's AI budget is used up. It renews tomorrow.",
  share: "You've used your share of today's AI budget. It renews tomorrow.",
  balance: "Today's AI budget is used up. It renews tomorrow.",
};
const NO_CREDITS: Record<Shortfall, string> = {
  all: 'AI building is resting for today. Try again tomorrow.',
  share: `You've reached today's limit of ${AI_CREDITS.day} credits. It renews tomorrow.`,
  balance: "You don't have enough credits left this month for that.",
};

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
    migrations: [LEDGER_SQL, CREDITS_SQL + JOBS_SQL],
    setup(app) {
      const { config, store } = app;
      const { env } = config;
      const fake = !given && config.dev && env.ZOLVERY_AI_FAKE === '1';
      const models: Models | null = given
        ? 'complete' in given
          ? { best: given }
          : given
        : fake
          ? { best: fakeProvider(), standard: fakeProvider('fake-standard', 0.4) }
          : openRouterFrom(env);
      // Paid use has a key and a budget of its own.
      const paidKey = env.ZOLVERY_AI_PAID_KEY?.trim();
      const paidModels = given || fake ? models : paidKey ? openRouterFrom(env, paidKey) : null;

      const publishing = app.services.get(PUBLISHING);
      const players = app.services.get(PLAYERS);
      const most = dollarsFrom(env.ZOLVERY_AI_BUDGET, 'ZOLVERY_AI_BUDGET', L.budgetMost);
      const budgetMost = most ?? AI_DAILY_CAP;
      const ledger = createLedger(
        store,
        Date.now,
        assistPlan(Math.round(budgetMost * MICROS), (id) => {
          const who = players.get(id);
          return !!who && can(who, 'moderate');
        }),
      );
      const plan = ENTITLEMENTS['ai.credits'];
      const fixed = dollarsFrom(env.ZOLVERY_AI_PAID_BUDGET, 'ZOLVERY_AI_PAID_BUDGET', 1000);
      // Twice what every subscriber would spend using all their credits evenly.
      const paidCap = () =>
        fixed !== null
          ? Math.round(fixed * MICROS)
          : Math.min(
              L.paidCeiling * MICROS,
              Math.max(
                L.paidFloor * MICROS,
                Math.ceil((billing(app).holders(plan) * AI_CREDITS.month * CREDIT * 2) / 30),
              ),
            );
      const credits = createCredits(store, { cap: paidCap, refunds: L.refunds });
      if (paidModels) app.onStart(() => billing(app).sell(plan));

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
        refusal: NO_CREDITS,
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
      for (const j of kept.interrupted()) {
        const error = 'The server restarted before this finished. Try again.';
        const view: AssistJob = { ...j.view, status: 'failed', error };
        if (j.paid) view.credits = credits.finish(j.owner, view.id, 'broken');
        if (view.created) publishing.remove(view.game);
        kept.put({ ...j, view });
      }
      kept.sweep();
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

      players.onDelete((id) => {
        credits.forget(id);
        for (const j of jobs.values()) if (j.owner === id) j.stop.abort();
      });

      const call = async (held: number, r: ModelRequest, job: Job): Promise<ModelReply> => {
        try {
          const stop = job.stop.signal;
          return await metered(
            job.payer.wallet,
            job.provider,
            held,
            r,
            stop,
            () => closed,
            L.callMs,
          );
        } catch (e) {
          if (e instanceof ModelError) throw new Refusal(e.message);
          const err = e as Error & { cause?: { code?: string; message?: string } };
          if (!job.stop.signal.aborted) {
            const cause = err?.cause?.code ?? err?.cause?.message;
            console.error(
              `AI help (${job.provider.model}) failed:`,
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

      async function work(
        job: Job,
        draft: SourceFiles,
        files: SourceFiles,
        editable: Set<string>,
        first: ModelRequest,
        held: number,
      ): Promise<Partial<AssistJob>> {
        let request = first;
        let base = files;
        let open = editable;
        let summary: string | undefined;
        for (let attempt = 0; ; attempt++) {
          job.view = { ...job.view, status: 'thinking' };
          const reply = await call(held, request, job);
          job.stop.signal.throwIfAborted();
          const said = job.suggestion;
          said.answer = (said.answer ? `${said.answer}\n\n${reply.text}` : reply.text).slice(
            0,
            L.keptAnswer,
          );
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
            report = await check(job.owner, p.files);
            job.stop.signal.throwIfAborted();
            if (report.ok) return { status: 'done', summary, changes, report };
            problem = `These publish checks failed after applying your change:\n${failures(report)}`;
            base = p.files;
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
          if (attempt > 0) return failed;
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
          const again = job.payer.wallet.reserve(
            job.owner,
            job.provider.quote(request),
            typicalOf(job.provider, request, false),
            job.view.id,
          );
          if (again === null) return failed;
          job.outcome = 'ok';
          held = again;
        }
      }

      const find = (owner: string, id: string): StoredJob | null => {
        const j = jobs.get(id);
        return j ? (j.owner === owner ? j : null) : kept.get(owner, id);
      };
      app.services.provide(SUGGESTIONS, {
        get(owner, id) {
          const j = find(owner, id);
          return j?.view.reportable ? { game: j.title, suggestion: j.suggestion } : null;
        },
      });

      const mine = ({ actor, params }: Ctx) => {
        const j = find(actor.id!, params.job);
        if (!j) throw new HttpError(404, 'That proposal has expired');
        return j;
      };
      const maker = { allow: 'ai.use' as const };
      const asking = { ...maker, bodyBytes: 16 * 1024 };

      const probe = (p: ModelProvider, fresh: boolean): ModelRequest => ({
        system: sample,
        // A change also sends the game's code.
        turns: fresh ? [] : [{ role: 'user', text: ' '.repeat(L.typicalSource) }],
        ...limitsOf(p, fresh),
      });
      const offers = (m: Models): TierOffer[] | undefined =>
        m.standard &&
        (['best', 'standard'] as const).map((tier) => {
          const p = m[tier]!;
          const cost = (fresh: boolean) =>
            Math.max(1, toCredits(typicalOf(p, probe(p, fresh), fresh)));
          return { tier, create: cost(true), change: cost(false) };
        });
      const offered = new Map<Payer, TierOffer[] | undefined>();
      for (const p of [free, paid]) if (p) offered.set(p, offers(p.models));

      const status = (actor: Actor): AssistStatus => {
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
        const r = probe(p, false);
        const short = payer.wallet.short(actor.id!, p.quote(r), typicalOf(p, r, false));
        const tiers = offered.get(payer);
        const creating = [...jobs.values()].find((j) => j.owner === actor.id && j.view.created);
        return {
          enabled: true,
          spent: !!short,
          ...(short === 'share' ? { share: true as const } : {}),
          renewsAt: renewsAt(),
          ...(tiers ? { tiers } : {}),
          ...(creating ? { creating: creating.view } : {}),
          ...(payer.paid ? { credits: credits.credits(actor.id!) } : {}),
          ...(payer.paid && !credits.adult(actor.id!) ? { confirm: true as const } : {}),
        };
      };
      app.route('GET /api/assist', ({ actor, require }): AssistStatus => {
        // Others hear only whether a plan would open it.
        if (!hasAccount(actor) || actor.plan === undefined) require('ai.use');
        return status(actor);
      });
      app.route(
        'POST /api/assist/adult',
        ({ actor }) => {
          credits.confirm(actor.id!);
          return status(actor);
        },
        asking,
      );

      const payerFor = (actor: Actor) => {
        if (!models && !paidModels) throw new HttpError(503, "AI help isn't available here");
        const now = players.get(actor.id!);
        const payer = now && payerOf(now);
        if (!now || !payer) throw new HttpError(503, "AI help isn't available here");
        if (payer.paid && !credits.adult(now.id!))
          throw new HttpError(403, 'Confirm that you are 18 or older first');
        return { now, payer };
      };
      const readAsk = (b: Partial<AssistCreate>) => {
        const { prompt, tier } = b;
        if (typeof prompt !== 'string' || !prompt.trim())
          throw new HttpError(400, 'Describe what you want');
        if (prompt.length > PROMPT_MAX)
          throw new HttpError(400, `Use ${PROMPT_MAX} characters or fewer`);
        if (tier !== undefined && !isTier(tier)) throw new HttpError(400, 'Unknown quality');
        return { prompt: prompt.trim(), tier };
      };
      const owned = (actor: Actor | null, id: string) => {
        const game = publishing.game(id);
        if (!game || game.id !== id || !actor || !can(actor, 'draft.edit', game))
          throw new HttpError(404, 'That game was not found');
        return game;
      };
      const admit = (owner: string, payer: Payer) => {
        const busy = [...jobs.values()];
        if (busy.some((j) => j.owner === owner))
          throw new HttpError(409, 'AI is already working on something for you');
        if (
          busy.length >= L.running ||
          (payer.paid && busy.filter((j) => j.paid).length >= L.runningPaid)
        )
          throw new HttpError(503, 'AI building is busy. Try again in a moment.');
        limit(owner);
      };

      function start(o: {
        owner: string;
        payer: Payer;
        prompt: string;
        tier?: AssistTier;
        draft: SourceFiles;
        files: SourceFiles;
        shown: Shown;
        earlier: Earlier[];
        created?: true;
        from?: string;
        /** Finds or makes the draft once the request is affordable. */
        game: () => { id: string; name: string; seq: number };
      }): AssistJob {
        const { owner, payer, prompt, shown } = o;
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
        const id = randomBytes(9).toString('base64url');
        const cost = provider.quote(request);
        const typical = typicalOf(provider, request, fresh);
        const refuse = () =>
          new HttpError(
            429,
            payer.refusal[payer.wallet.short(owner, cost, typical) ?? 'all'],
            payer.paid ? 'limit' : undefined,
          );
        if (payer.wallet.short(owner, cost, typical)) throw refuse();
        const game = o.game();
        const held = payer.wallet.reserve(owner, cost, typical, id);
        if (held === null) {
          if (o.created) publishing.remove(game.id);
          throw refuse();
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
          },
          stop: new AbortController(),
          suggestion: { prompt, summary: '', answer: '', model: provider.model },
        };
        kept.put(job);
        kept.trim(owner);
        jobs.set(id, job);
        work(job, o.draft, o.files, shown.editable, request, held)
          .catch((e): Partial<AssistJob> => {
            job.outcome = e instanceof Refusal ? e.outcome : 'broken';
            if (e instanceof Refusal) return { status: 'failed', error: e.message };
            if (!job.stop.signal.aborted) console.error(e);
            return { status: 'failed', error: 'Something went wrong. Try again.' };
          })
          .then((out) => {
            jobs.delete(id);
            // Left open, so the next start refunds it.
            if (closed) return;
            const stopped = job.stop.signal.aborted;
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
                publishing.save(game.id, game.seq, withChanges(o.draft, view.changes));
              if (seq) Object.assign(view, { seq, accepted: true });
              else {
                publishing.remove(game.id);
                if (view.changes) {
                  delete view.changes;
                  Object.assign(view, { status: 'failed', error: 'That game changed meanwhile.' });
                  outcome = 'broken';
                }
              }
            }
            if (job.from && view.changes) {
              const prior = kept.get(owner, job.from);
              if (prior && !prior.view.accepted)
                kept.put({ ...prior, view: { ...prior.view, discarded: true } });
            }
            if (job.paid) view.credits = credits.finish(owner, id, outcome);
            kept.put({ ...job, view });
          })
          .catch((e) => console.error(e));
        return job.view;
      }

      app.route(
        'POST /api/assist/games',
        async ({ actor, body: read }): Promise<AssistJob> => {
          const asked = readAsk(body<AssistCreate>(await read()));
          const { now, payer } = payerFor(actor);
          admit(now.id!, payer);
          return start({
            ...asked,
            owner: now.id!,
            payer,
            draft: blank,
            files: blank,
            shown: showFiles(blank)!,
            earlier: [],
            created: true,
            game: () => publishing.create(now, blank),
          });
        },
        asking,
      );

      app.route(
        'POST /api/assist/games/:id',
        async ({ actor, params, body: read }): Promise<AssistJob> => {
          if (!models && !paidModels) throw new HttpError(503, "AI help isn't available here");
          const b = body<AssistRequest>(await read());
          const asked = readAsk(b);
          const game = owned(players.get(actor.id!), params.id);
          const { now, payer } = payerFor(actor);
          const owner = now.id!;
          admit(owner, payer);
          const draft = publishing.draft(game.id)!;
          if (b.seq !== draft.seq)
            throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
          let files = draft.files;
          if (b.from !== undefined) {
            const prior = typeof b.from === 'string' ? kept.get(owner, b.from)?.view : undefined;
            if (!prior?.changes || prior.game !== game.id || !changesFit(files, prior.changes))
              throw new HttpError(409, 'That proposal no longer fits this game.');
            files = withChanges(files, prior.changes);
          }
          const shown = showFiles(files, L.sourceBytes);
          if (!shown) throw new HttpError(422, "This game's code is too large for AI help");
          const earlier = kept
            .of(owner, game.id)
            .filter((j) => j.status === 'done' || j.reportable)
            .slice(0, L.earlier)
            .reverse()
            .map((j) => ({
              prompt: j.prompt.slice(0, 400),
              outcome: j.id === b.from ? `applied here: ${j.summary}` : outcomeOf(j),
            }));
          return start({
            ...asked,
            owner,
            payer,
            draft: draft.files,
            files,
            shown,
            earlier,
            from: b.from,
            game: () => draft,
          });
        },
        asking,
      );

      app.route(
        'GET /api/assist/games/:id',
        ({ actor, params }): AssistHistory =>
          kept.of(actor.id!, owned(actor, params.id).id).map((j, i) => {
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
      app.route('GET /api/assist/jobs/:job', (ctx) => mine(ctx).view, maker);

      /** The finished proposal and the draft it still fits. */
      const fitting = (ctx: Ctx) => {
        const j = mine(ctx);
        const { changes } = j.view;
        if (!changes || j.view.accepted) throw new HttpError(409, 'There is nothing to apply');
        const draft = publishing.draft(owned(ctx.actor, j.view.game).id)!;
        if (!changesFit(draft.files, changes))
          throw new HttpError(409, 'This game changed since. Ask again to get a fresh version.');
        return { j, draft, files: withChanges(draft.files, changes) };
      };
      app.route(
        'POST /api/assist/jobs/:job/preview',
        (ctx): Promise<PreviewResult> => {
          const { draft, files } = fitting(ctx);
          return publishing.preview(draft.id, files);
        },
        maker,
      );
      app.route(
        'POST /api/assist/jobs/:job/accept',
        (ctx): AssistJob => {
          const { j, draft, files } = fitting(ctx);
          return store.tx(() => {
            const seq = publishing.save(draft.id, draft.seq, files);
            if (seq === null)
              throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
            const { discarded: _, ...view } = j.view;
            const next: AssistJob = { ...view, seq, accepted: true };
            kept.put({ ...j, view: next });
            // Other open proposals for this game were built on the same draft.
            for (const other of kept.of(j.owner, draft.id))
              if (other.id !== next.id && other.changes && !other.accepted && !other.discarded) {
                const o = kept.get(j.owner, other.id)!;
                kept.put({ ...o, view: { ...o.view, discarded: true } });
              }
            return next;
          });
        },
        maker,
      );
      app.route(
        'POST /api/assist/jobs/:job/cancel',
        (ctx) => {
          const j = mine(ctx);
          const live = jobs.get(j.view.id);
          // A running job keeps its place until the call ends.
          if (live) live.stop.abort();
          else if (!isRunning(j.view) && !j.view.accepted)
            kept.put({ ...j, view: { ...j.view, discarded: true } });
          return { ok: true };
        },
        maker,
      );

      const budget = (): AssistBudget => ({
        enabled: !!models,
        model: models?.best.model ?? null,
        max: budgetMost,
        ...shownSpend(ledger.spend()),
        renewsAt: renewsAt(),
        ...(paidModels && billing(app).anyone
          ? { paid: { ...shownSpend(credits.spend()), accounts: billing(app).holders(plan) } }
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
          ledger.setCap(Math.round(cap * 100) * (MICROS / 100));
          return budget();
        },
        mod,
      );
    },
  });
}

export default assistFeature();

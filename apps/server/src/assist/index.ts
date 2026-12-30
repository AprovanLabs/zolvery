import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AI_DAILY_CAP,
  type AssistBudget,
  type AssistJob,
  type AssistRequest,
  type AssistStatus,
  type CheckReport,
  can,
  PROMPT_MAX,
  type SourceFiles,
  type Suggestion,
} from 'zolvery/platform';
import { ExecError, periodEnd } from 'zolvery/runtime';
import { defineFeature, PLAYERS } from '../core/app';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import { body } from '../matches/shared';
import { PUBLISHING } from '../publish/service';
import { fakeProvider } from './fake';
import { createLedger, LEDGER_SQL, type Shortfall } from './ledger';
import { openRouterFrom } from './openrouter';
import {
  applyAnswer,
  ask,
  BadAnswer,
  changesBetween,
  failures,
  showFiles,
  systemPrompt,
} from './prompt';
import {
  MICROS,
  ModelError,
  type ModelProvider,
  type ModelReply,
  type ModelRequest,
} from './provider';
import { SUGGESTIONS } from './service';

export const ASSIST_LIMITS = {
  maxOutput: 12_000,
  callMs: 150_000,
  /** Calls running at once across all makers. */
  running: 3,
  /** Finished proposals kept in memory. */
  kept: 12,
  keepMs: 15 * 60_000,
  /** Characters of an answer kept for a report. */
  keptAnswer: 8000,
};

const USED_UP: Record<Shortfall, string> = {
  all: "Today's AI budget is used up. It renews tomorrow.",
  share: "You've used your share of today's AI budget. It renews tomorrow.",
};

interface Job {
  owner: string;
  view: AssistJob;
  stop: AbortController;
  ended: number | null;
  game: string;
  suggestion: Suggestion;
}

class Refusal extends Error {}

const dollars = (micros: number) => micros / MICROS;
const renewsAt = () => periodEnd('day')!;

/** Builds the feature. Tests pass their own provider. */
export function assistFeature(given?: ModelProvider) {
  return defineFeature({
    name: 'assist',
    after: ['auth', 'publish'],
    migrations: [LEDGER_SQL],
    setup(app) {
      const { config } = app;
      const provider =
        given ??
        (config.dev && config.env.ZOLVERY_AI_FAKE === '1'
          ? fakeProvider()
          : openRouterFrom(config.env));
      const ledger = createLedger(app.store);
      const publishing = app.services.get(PUBLISHING);
      const players = app.services.get(PLAYERS);
      const limit = limiter(10, 60_000);
      const jobs = new Map<string, Job>();
      let closed = false;
      app.onClose(() => {
        closed = true;
        for (const j of jobs.values()) j.stop.abort();
      });

      let system = '';
      if (provider) {
        let reference = '';
        try {
          reference = readFileSync(join(config.distDir, 'assist.md'), 'utf8');
        } catch {
          if (!given) throw new Error('dist/assist.md is missing. Run pnpm build.');
        }
        system = systemPrompt(reference);
      }

      const running = () => [...jobs.values()].filter((j) => j.ended === null);
      const tidy = () => {
        const done = [...jobs.values()].filter((j) => j.ended !== null);
        done.forEach((j, i) => {
          if (i < done.length - ASSIST_LIMITS.kept || Date.now() - j.ended! > ASSIST_LIMITS.keepMs)
            jobs.delete(j.view.id);
        });
      };
      players.onDelete((id) => {
        for (const j of jobs.values())
          if (j.owner === id) {
            j.stop.abort();
            jobs.delete(j.view.id);
          }
      });

      const hold = (owner: string, r: ModelRequest) => {
        const cost = provider!.quote(r);
        const id = ledger.reserve(owner, cost);
        if (id === null) throw new Refusal(USED_UP[ledger.short(owner, cost) ?? 'all']);
        return id;
      };
      const call = async (held: number, r: ModelRequest, job: Job): Promise<ModelReply> => {
        let cost: number | null = null;
        try {
          const signal = AbortSignal.any([
            job.stop.signal,
            AbortSignal.timeout(ASSIST_LIMITS.callMs),
          ]);
          const reply = await provider!.complete(r, signal);
          cost = reply.cost;
          return reply;
        } catch (e) {
          if (e instanceof ModelError) {
            cost = e.cost;
            throw new Refusal(e.message);
          }
          if (!job.stop.signal.aborted)
            console.error('AI help failed:', (e as Error)?.message ?? e);
          throw new Refusal("The AI service didn't answer in time. Try again.");
        } finally {
          // After shutdown the reservation stays and is charged on the next start.
          if (!closed) ledger.settle(held, cost);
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
          const kept = job.suggestion;
          kept.answer = (kept.answer ? `${kept.answer}\n\n${reply.text}` : reply.text).slice(
            0,
            ASSIST_LIMITS.keptAnswer,
          );
          if (reply.truncated)
            throw new Refusal('That change was too long. Try asking for something smaller.');
          let problem: string;
          let report: CheckReport | undefined;
          try {
            const p = applyAnswer(reply.text, base, open);
            kept.summary ||= p.summary;
            const changes = changesBetween(files, p.files);
            if (!changes.length) return { status: 'done', summary: p.summary };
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
              ? "The proposed change didn't pass the checks. Try rewording your request."
              : "The AI's answer couldn't be used. Try again.",
            ...(report ? { report } : {}),
          };
          if (attempt > 0) return failed;
          request = {
            ...first,
            turns: [
              ...first.turns,
              { role: 'assistant', text: reply.text },
              {
                role: 'user',
                text: `${problem}\n\nSend only the further blocks that fix this, applied on top of ${report ? 'your changed files' : 'the same files as before'}.`,
              },
            ],
          };
          const again = ledger.reserve(job.owner, provider!.quote(request));
          if (again === null) return failed;
          held = again;
        }
      }

      app.services.provide(SUGGESTIONS, {
        get(owner, id) {
          tidy();
          const j = jobs.get(id);
          return j?.owner === owner && j.view.reportable
            ? { game: j.game, suggestion: j.suggestion }
            : null;
        },
      });

      const mine = ({ actor, params }: Ctx) => {
        const j = jobs.get(params.job);
        if (!j || j.owner !== actor.id) throw new HttpError(404, 'That proposal has expired');
        return j;
      };
      const maker = { allow: 'ai.use' as const };

      app.route(
        'GET /api/assist',
        ({ actor }): AssistStatus => {
          const short =
            provider &&
            ledger.short(
              actor.id!,
              provider.quote({ system, turns: [], maxOutput: ASSIST_LIMITS.maxOutput }),
            );
          return {
            enabled: !!provider,
            spent: !!short,
            ...(short === 'share' ? { share: true as const } : {}),
            renewsAt: renewsAt(),
          };
        },
        maker,
      );

      app.route(
        'POST /api/assist/games/:id',
        async ({ actor, params, body: read }): Promise<AssistJob> => {
          if (!provider) throw new HttpError(503, "AI help isn't available here");
          const { prompt, seq } = body<AssistRequest>(await read());
          if (typeof prompt !== 'string' || !prompt.trim())
            throw new HttpError(400, 'Describe the change you want');
          if (prompt.length > PROMPT_MAX)
            throw new HttpError(400, `Use ${PROMPT_MAX} characters or fewer`);
          const game = publishing.game(params.id);
          const now = players.get(actor.id!);
          if (!game || game.id !== params.id || !now || !can(now, 'game.edit', game))
            throw new HttpError(404, 'That game was not found');
          const owner = now.id!;
          const busy = running();
          if (busy.some((j) => j.owner === owner))
            throw new HttpError(409, 'AI help is already working on a change for you');
          if (busy.length >= ASSIST_LIMITS.running)
            throw new HttpError(503, 'AI help is busy. Try again in a moment.');
          limit(owner);
          const draft = publishing.draft(game.id)!;
          if (seq !== draft.seq)
            throw new HttpError(409, 'This draft changed somewhere else. Reload to see it.');
          const shown = showFiles(draft.files);
          if (!shown) throw new HttpError(422, "This game's code is too large for AI help");

          const request: ModelRequest = {
            system,
            turns: [{ role: 'user', text: ask(shown, prompt.trim()) }],
            maxOutput: ASSIST_LIMITS.maxOutput,
          };
          let held: number;
          try {
            held = hold(owner, request);
          } catch (e) {
            if (e instanceof Refusal) throw new HttpError(429, e.message);
            throw e;
          }
          for (const j of jobs.values()) if (j.owner === owner) jobs.delete(j.view.id);
          tidy();
          const job: Job = {
            owner,
            view: { id: randomBytes(9).toString('base64url'), seq: draft.seq, status: 'thinking' },
            stop: new AbortController(),
            ended: null,
            game: game.name,
            suggestion: { prompt: prompt.trim(), summary: '', answer: '', model: provider.model },
          };
          jobs.set(job.view.id, job);
          work(job, draft.files, shown.editable, request, held)
            .catch((e): Partial<AssistJob> => {
              if (e instanceof Refusal) return { status: 'failed', error: e.message };
              if (!job.stop.signal.aborted) console.error(e);
              return { status: 'failed', error: 'Something went wrong. Try again.' };
            })
            .then((out) => {
              // The maker saw the model's words in a proposal, or in the checks it failed.
              const shown = out.status === 'done' || !!out.report;
              job.view = { ...job.view, ...out, ...(shown ? { reportable: true } : {}) };
              job.ended = Date.now();
            });
          return job.view;
        },
        { ...maker, bodyBytes: 16 * 1024 },
      );
      app.route('GET /api/assist/jobs/:job', (ctx) => mine(ctx).view, maker);
      app.route(
        'POST /api/assist/jobs/:job/cancel',
        (ctx) => {
          const j = mine(ctx);
          // A running job keeps its place until the call ends.
          if (j.ended === null) j.stop.abort();
          else jobs.delete(j.view.id);
          return { ok: true };
        },
        maker,
      );

      const budget = (): AssistBudget => {
        const s = ledger.spend();
        return {
          enabled: !!provider,
          model: provider?.model ?? null,
          cap: dollars(s.cap),
          spent: dollars(s.spent),
          reserved: dollars(s.reserved),
          calls: s.calls,
          renewsAt: renewsAt(),
        };
      };
      const mod = { allow: 'moderate' as const, bodyBytes: 1024 };
      app.route('GET /api/assist/budget', budget, mod);
      app.route(
        'POST /api/assist/budget',
        async (ctx) => {
          const { cap } = body<{ cap: number }>(await ctx.body());
          if (typeof cap !== 'number' || !(cap >= 0 && cap <= AI_DAILY_CAP))
            throw new HttpError(400, `Choose a cap from $0 to $${AI_DAILY_CAP}`);
          ledger.setCap(Math.round(cap * 100) * (MICROS / 100));
          return budget();
        },
        mod,
      );
    },
  });
}

export default assistFeature();

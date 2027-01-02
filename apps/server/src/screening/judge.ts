// Turns a submission into a verdict: limits, remembered answers, the first
// model and then the next, and a rest for a model that keeps failing.
import { createHash } from 'node:crypto';
import { type HoldReason, judgeScores, type ScreeningVerdict } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import type { DecisionAsk } from '../assist/decisions';
import { meteredCall } from '../assist/metered';
import { ModelError } from '../assist/provider';
import { BUDGET } from '../core/config';
import type { createTally } from '../core/ledger';
import { slots } from '../core/limit';
import type { Screened, Submission } from '../core/ranking';
import { cache } from '../core/shared';
import { askFor, type Screener } from './models';

const L = BUDGET.screening;
const ONCE = { tries: 0, backoffMs: 0, waitMs: 0 };
const PENDING: Screened = { kind: 'pending' };
const hold = (reason: HoldReason): Screened => ({ kind: 'flag', reasons: [reason] });

/** The text a model reads, without repeats or characters nobody sees. */
export const textOf = (parts: readonly string[]) =>
  [
    ...new Set(
      parts
        .map((p) =>
          p
            .normalize('NFKC')
            .replace(/[\u00ad\u200b\u2060\ufeff]/g, '')
            .trim(),
        )
        .filter(Boolean),
    ),
  ].join('\n');

type Outcome = Exclude<Screened, { kind: 'pending' }>;

export function createJudge({
  models,
  tally,
  now,
  spent,
  counted,
}: {
  models: Screener[];
  tally: Awaited<ReturnType<typeof createTally>>;
  now: () => number;
  /** Hears that the day's budget ran out. */
  spent(): void;
  counted(kind: ScreeningVerdict['kind']): void;
}) {
  const run = slots(L.calls, L.queue, () => new Error('busy'), L.waitMs);
  const stop = new AbortController();
  const known = cache<string, Outcome>(L.remembered);
  const health = models.map(() => ({ failures: 0, until: 0 }));
  let stalled: 'budget' | 'provider' | undefined;
  let day = platformDay(now());
  let refusals = new Map<string, number>();
  const refused = (author: string) => {
    const today = platformDay(now());
    if (today !== day) {
      day = today;
      refusals = new Map();
    }
    return refusals.get(author) ?? 0;
  };

  const wait = (why?: typeof stalled): Screened => {
    stalled = why;
    return PENDING;
  };

  async function ask(author: string, a: DecisionAsk): Promise<Screened> {
    for (const [i, m] of models.entries()) {
      const h = health[i];
      if (h.until > now()) continue;
      const most = m.quote(a);
      const held = await tally.reserve(author, most);
      if (held === null) {
        if ((await tally.short(author, most)) === 'share') return hold('repeated');
        spent();
        return wait('budget');
      }
      try {
        const { scores } = await meteredCall(
          tally,
          m.model,
          held,
          (signal) => m.ask(a, signal),
          stop.signal,
          () => false,
          L.callMs,
          ONCE,
        );
        h.failures = 0;
        stalled = undefined;
        return { ...judgeScores(scores, m.policy), scores, model: m.model };
      } catch (e) {
        if (stop.signal.aborted) return PENDING;
        // Providers decline harmful input, so a refusal is a signal of its own.
        if (e instanceof ModelError && e.declined) return { ...hold('unchecked'), model: m.model };
        if (!(e instanceof ModelError))
          console.error(`Screening: ${m.model} failed (${(e as Error)?.name})`);
        if (++h.failures >= L.failures) h.until = now() + L.restMs;
      }
    }
    return wait('provider');
  }

  async function judge(s: Submission, refusable: boolean): Promise<Screened> {
    const text = textOf(s.text);
    if (!text) return { kind: 'allow' };
    if (refused(s.author) >= L.refusals) return hold('repeated');
    if (text.length > L.chars) return hold('long');
    const a = askFor(s, text);
    const key = createHash('sha256').update(JSON.stringify(a.state)).digest('base64url');
    let v: Screened | undefined = known.get(key);
    if (!v) {
      if (health.every((h) => h.until > now())) return wait('provider');
      v = await run(() => ask(s.author, a)).catch(() => PENDING);
      if (v.kind !== 'pending' && v.scores) known.set(key, v);
    }
    if (v.kind === 'block') {
      if (!refusable) return { ...v, kind: 'flag' };
      if (refusals.size < L.accounts || refusals.has(s.author))
        refusals.set(s.author, refused(s.author) + 1);
    }
    return v;
  }

  return {
    async screen(s: Submission, refusable = false): Promise<Screened> {
      if (!models.length) return PENDING;
      try {
        const v = await judge(s, refusable);
        if (v.kind !== 'pending') counted(v.kind);
        return v;
      } catch (e) {
        console.error(`Screening failed (${(e as Error)?.name})`);
        return PENDING;
      }
    },
    stalled: () => stalled,
    forget: (author: string) => void refusals.delete(author),
    close: () => stop.abort(),
  };
}

import { GENERATE_DAILY_CAP, type Generator } from 'zolvery/platform';
import { cadenceOf, type Manifest, takesContent } from 'zolvery/runtime';
import { openRouter, priceOf } from '../assist/openrouter';
import type { ModelProvider } from '../assist/provider';
import { BUDGET } from '../core/config';

export const GENERATE_MODEL = 'anthropic/claude-opus-5.6';
const L = BUDGET.generate;

export const DEFAULTS = { tries: 3, effort: 'medium', maxOutput: 6000 } as const;

const within = (n: unknown, min: number, max: number) =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

/** Why a game can't take generated content, or null. */
export function gameProblem(m: Manifest): string | null {
  if (!takesContent(m) || !m.daily?.generated)
    return 'Generated dailies need built-in daily.content to fall back on';
  if (m.realtime) return "Real-time games can't keep generated content private";
  return null;
}

/** Why a model can't write puzzles for a maker's game, or null. Theirs may rely on uploaded content. */
export function makerProblem(m: Manifest): string | null {
  if (!takesContent(m)) return "This game doesn't use daily content";
  if (m.realtime) return "Real-time games can't keep generated content private";
  return cadenceOf(m) === 'day' ? null : 'Only games with a match each day can take requests';
}

/** Why more instances can't be requested for a game, or null. */
export function requestProblem(m: Manifest): string | null {
  return (
    gameProblem(m) ??
    (cadenceOf(m) === 'day' ? null : 'Only games with a match each day can take requests')
  );
}

/** Why a game can't use this generator, or null. The build checks every one. */
export function generatorProblem(g: Generator, m: Manifest): string | null {
  if (!g || typeof g.make !== 'function') return 'The generator must default-export a Generator';
  const bad = gameProblem(m);
  if (bad) return bad;
  if (!(typeof g.budget === 'number' && g.budget > 0 && g.budget <= GENERATE_DAILY_CAP))
    return `budget is dollars per day, up to ${GENERATE_DAILY_CAP}`;
  if (g.tries !== undefined && !within(g.tries, 1, L.tries)) return `tries is 1 to ${L.tries}`;
  if (g.maxOutput !== undefined && !within(g.maxOutput, 100, L.maxOutput))
    return `maxOutput is 100 to ${L.maxOutput}`;
  if (g.effort !== undefined && !['low', 'medium', 'high'].includes(g.effort))
    return 'effort is low, medium, or high';
  if (typeof g.brief !== 'string' || !g.brief.trim()) return 'brief is missing';
  if (g.solve && !m.hasBot) return 'solve needs a bot';
  if (g.model !== undefined) {
    try {
      priceOf(g.model, g.price, 'price');
    } catch (e) {
      return (e as Error).message;
    }
  }
  return null;
}

export interface GenerateConfig {
  /** Dollars per day. */
  budget: number;
  /** Slugs to generate for, or null for all. */
  games: Set<string> | null;
  approval: boolean;
  /** Dollars that may ever be spent generating past days. Absent or 0 is off. */
  backfill?: number;
  provider(g: Generator): ModelProvider;
}

/** A stand-in that gives each question's sample answer. */
export const sampleProvider = (): ModelProvider => ({
  model: 'fake',
  quote: () => 20_000,
  complete: async (r) => ({ text: r.sample ?? 'null', cost: 5_000, truncated: false }),
});

/** Reads the settings, or returns null when generation is off. */
export function generateConfig(env: NodeJS.ProcessEnv, dev: boolean): GenerateConfig | null {
  const fake = dev && env.ZOLVERY_AI_FAKE === '1';
  const key = env.ZOLVERY_GENERATE_KEY?.trim() || env.OPENROUTER_API_KEY?.trim();
  // Without a key nothing else is read, so stray settings can't stop the server.
  if (!fake && !key) return null;
  const raw = env.ZOLVERY_GENERATE_BUDGET?.trim();
  if (!raw) return null;
  const budget = Number(raw);
  if (!(Number.isFinite(budget) && budget >= 0 && budget <= GENERATE_DAILY_CAP))
    throw new Error(`ZOLVERY_GENERATE_BUDGET is dollars per day, from 0 to ${GENERATE_DAILY_CAP}`);
  if (budget === 0) return null;
  const approval = env.ZOLVERY_GENERATE_APPROVAL?.trim() ?? '';
  if (!['', '0', '1'].includes(approval)) throw new Error('ZOLVERY_GENERATE_APPROVAL is 0 or 1');
  const list = (env.ZOLVERY_GENERATE_GAMES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const once = Number(env.ZOLVERY_BACKFILL_BUDGET?.trim() || 0);
  const most = BUDGET.backfill.totalDollars;
  if (!(Number.isFinite(once) && once >= 0 && once <= most))
    throw new Error(`ZOLVERY_BACKFILL_BUDGET is dollars in all, from 0 to ${most}`);
  const base = {
    budget,
    games: list.length ? new Set(list) : null,
    approval: approval !== '0',
    backfill: once,
  };
  if (fake) return { ...base, provider: sampleProvider };
  const model = env.ZOLVERY_GENERATE_MODEL?.trim() || GENERATE_MODEL;
  const shared = openRouter({
    key: key!,
    model,
    price: priceOf(model, env.ZOLVERY_GENERATE_PRICE?.trim(), 'ZOLVERY_GENERATE_PRICE'),
  });
  return {
    ...base,
    provider: (g) =>
      g.model
        ? openRouter({ key: key!, model: g.model, price: priceOf(g.model, g.price, 'price') })
        : shared,
  };
}

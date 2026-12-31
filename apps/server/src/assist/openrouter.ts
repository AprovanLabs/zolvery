import type { AssistTier } from 'zolvery/platform';
import { readCapped } from '../core/http';
import {
  type Effort,
  MICROS,
  ModelError,
  type ModelProvider,
  type Price,
  typicalCost,
  worstCase,
} from './provider';

const URL_ = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.6';
/** The quicker, cheaper model for small changes. */
export const STANDARD_MODEL = 'openai/gpt-6.1-terra';
const KNOWN: Record<string, Price> = {
  'anthropic/claude-opus-5.6': { input: 4, output: 20 },
  'anthropic/claude-opus-5.5': { input: 4, output: 20 },
  'anthropic/claude-sonnet-5.6': { input: 2, output: 10 },
  'anthropic/claude-sonnet-5.5': { input: 2, output: 10 },
  'anthropic/claude-haiku-5.5': { input: 0.1, output: 0.5 },
  'openai/gpt-6.1-terra': { input: 1, output: 5 },
  'openai/gpt-6-luna': { input: 0.1, output: 0.5 },
  'google/gemini-helium': { input: 1.5, output: 7.5 },
};
/** How AI help runs models that need more thought or room than the defaults. */
const TUNED: Record<string, { effort?: Effort; maxOutput?: number }> = {
  'openai/gpt-6-luna': { effort: 'medium', maxOutput: 20_000 },
  'anthropic/claude-haiku-5.5': { maxOutput: 24_000 },
};
export const tuningOf = (model: string) => (Object.hasOwn(TUNED, model) ? TUNED[model] : {});
const MAX_BYTES = 1024 * 1024;
// Refusals that happen before any model runs.
const FREE = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

/** The price of `model`: `given` as "input,output", or the known one. `setting` names where it came from. */
export function priceOf(model: string, given: string | undefined, setting: string): Price {
  if (given) {
    const [input, output, ...rest] = given.split(',').map(Number);
    const ok = (n: number) => Number.isFinite(n) && n > 0 && n <= 100;
    if (rest.length || !ok(input) || !ok(output))
      throw new Error(`${setting} is "input,output" in dollars per million tokens`);
    return { input, output };
  }
  if (Object.hasOwn(KNOWN, model)) return KNOWN[model];
  throw new Error(`Set ${setting} to the price of ${model}, such as "2,10"`);
}

export type Models = Partial<Record<AssistTier, ModelProvider>> & { best: ModelProvider };

/** Bytes of prompt counted to a token when reserving. Measured prompts run near 2.5 or more. */
const PER_TOKEN = 1.8;

/**
 * Reads `ZOLVERY_AI_MODEL`, `ZOLVERY_AI_STANDARD_MODEL`, and their prices, or
 * returns null without a key. Choosing only the first uses that model for everything.
 */
export function openRouterFrom(
  env: NodeJS.ProcessEnv,
  key = env.OPENROUTER_API_KEY?.trim(),
): Models | null {
  if (!key) return null;
  const make = (model: string, price: Price) =>
    openRouter({ key, model, price, perToken: PER_TOKEN });
  const chosen = env.ZOLVERY_AI_MODEL?.trim();
  const model = chosen || DEFAULT_MODEL;
  const best = make(model, priceOf(model, env.ZOLVERY_AI_PRICE, 'ZOLVERY_AI_PRICE'));
  const other = env.ZOLVERY_AI_STANDARD_MODEL?.trim() || (chosen ? model : STANDARD_MODEL);
  if (other === model) return { best };
  const price = priceOf(other, env.ZOLVERY_AI_STANDARD_PRICE, 'ZOLVERY_AI_STANDARD_PRICE');
  return { best, standard: make(other, price) };
}

/** Reads a setting in dollars a day. */
export function dollarsFrom(given: string | undefined, setting: string, most: number) {
  if (!given?.trim()) return null;
  const n = Number(given);
  if (!(n > 0 && n <= most))
    throw new Error(`${setting} is dollars a day, above 0 and at most ${most}`);
  return n;
}

export function openRouter({
  key,
  model,
  price,
  fetcher = fetch,
  perToken = 1,
}: {
  key: string;
  model: string;
  price: Price;
  fetcher?: typeof fetch;
  perToken?: number;
}): ModelProvider {
  // OpenAI models cache prompts on their own and charge a quarter more to store them.
  const bound = model.startsWith('openai/') ? { ...price, input: price.input * 1.25 } : price;
  return {
    model,
    quote: (r) => worstCase(bound, r, perToken),
    estimate: (r, output) => typicalCost(price, r, output),
    async complete(r, signal) {
      const res = await fetcher(URL_, {
        method: 'POST',
        signal,
        redirect: 'error',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          max_tokens: r.maxOutput,
          reasoning: { effort: r.effort ?? 'low', exclude: true },
          messages: [
            { role: 'system', content: r.system },
            ...r.turns.map((t) => ({ role: t.role, content: t.text })),
          ],
          provider: {
            // OpenRouter refuses endpoints that charge more than was reserved.
            max_price: { prompt: price.input, completion: price.output, request: 0 },
            require_parameters: true,
            data_collection: 'deny',
          },
        }),
      });
      const raw = await readCapped(res, MAX_BYTES);
      let data: any = null;
      try {
        data = JSON.parse(raw);
      } catch {}
      const billed = data?.usage?.cost;
      const cost =
        typeof billed === 'number' && Number.isFinite(billed) && billed >= 0
          ? Math.ceil(billed * MICROS)
          : null;
      const choice = data?.choices?.[0];
      if (!res.ok || data?.error || !choice || choice.error) {
        const status = res.ok ? Number(data?.error?.code ?? choice?.error?.code) : res.status;
        const why = String(data?.error?.message ?? choice?.error?.message ?? '').slice(0, 300);
        console.error(`OpenRouter (${model}) answered ${status}: ${why}`);
        const free = !res.ok && FREE.has(res.status) && cost === null;
        throw new ModelError(
          status === 429
            ? 'The AI service is busy. Try again in a minute.'
            : "The AI service couldn't answer. Try again later.",
          free ? 0 : cost,
        );
      }
      const text = choice.message?.content;
      return {
        text: typeof text === 'string' ? text : '',
        cost,
        truncated: choice.finish_reason === 'length',
      };
    },
  };
}

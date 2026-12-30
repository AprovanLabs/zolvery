import {
  type Effort,
  MICROS,
  ModelError,
  type ModelProvider,
  type Price,
  worstCase,
} from './provider';

const URL_ = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.6';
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

/** Reads `ZOLVERY_AI_MODEL` and `ZOLVERY_AI_PRICE`, or returns null without a key. */
export function openRouterFrom(env: NodeJS.ProcessEnv): ModelProvider | null {
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) return null;
  const model = env.ZOLVERY_AI_MODEL?.trim() || DEFAULT_MODEL;
  return openRouter({
    key,
    model,
    price: priceOf(model, env.ZOLVERY_AI_PRICE, 'ZOLVERY_AI_PRICE'),
  });
}

async function readCapped(res: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  for (;;) {
    const next = await reader?.read();
    if (!next || next.done) break;
    size += next.value.length;
    if (size > MAX_BYTES) {
      await reader!.cancel();
      throw new Error('The answer was too large');
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString();
}

export function openRouter({
  key,
  model,
  price,
  fetcher = fetch,
}: {
  key: string;
  model: string;
  price: Price;
  fetcher?: typeof fetch;
}): ModelProvider {
  // OpenAI models cache prompts on their own and charge a quarter more to store them.
  const bound = model.startsWith('openai/') ? { ...price, input: price.input * 1.25 } : price;
  return {
    model,
    quote: (r) => worstCase(bound, r),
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
      const raw = await readCapped(res);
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

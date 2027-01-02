// The decisions API, where a model answers set questions about some state.
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';
import { billedCost, failure } from './openrouter';
import { ModelError } from './provider';

const OPENROUTER = 'https://openrouter.ai/api/v1/decisions';
// How providers word a refusal of the input itself.
const FILTERED = /content[ _-]?(filter|policy|management)|prohibited_content|responsible ?ai/i;

/** What a decision model is asked. */
export interface DecisionAsk {
  state: unknown;
  questions: Record<string, unknown>;
}

/** Posts to any decisions endpoint. `data` is null when the reply isn't JSON. */
export async function postDecision(
  fetcher: typeof fetch,
  url: string,
  key: string | undefined,
  body: string,
  signal: AbortSignal,
) {
  const res = await fetcher(url, {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body,
  });
  const raw = await readCapped(res, BUDGET.voice.responseBytes);
  let data: any = null;
  try {
    data = JSON.parse(raw);
  } catch {}
  return { res, data };
}

/**
 * One decision model on OpenRouter. Only providers that keep nothing and
 * collect no data answer. `price` is dollars per million input tokens, and
 * costs are in micro-dollars.
 */
export function hostedDecisions({
  key,
  model,
  price,
  fetcher = fetch,
}: {
  key: string;
  model: string;
  price: number;
  fetcher?: typeof fetch;
}) {
  const body = (ask: DecisionAsk) =>
    JSON.stringify({
      model,
      ...ask,
      provider: {
        max_price: { prompt: price, completion: 0, request: 0 },
        data_collection: 'deny',
        zdr: true,
      },
    });
  return {
    /** The most an ask can cost. A token covers at least one byte. The rest is the provider's framing. */
    quote: (ask: DecisionAsk) => Math.ceil((500 + Buffer.byteLength(body(ask))) * price),
    /** The model's answers as sent. Throws a `ModelError` for a failed call, logging none of its words. */
    async ask(
      ask: DecisionAsk,
      signal: AbortSignal,
    ): Promise<{ answers: any; cost: number | null }> {
      const { res, data } = await postDecision(fetcher, OPENROUTER, key, body(ask), signal);
      const cost = billedCost(data);
      if (!res.ok || data?.error) {
        const e = failure(res, data, { key, model, cost, quiet: true });
        const said = `${data?.error?.message ?? ''} ${data?.error?.metadata?.raw ?? ''}`;
        if (!e.declined && (res.status === 400 || res.status === 422) && FILTERED.test(said))
          throw new ModelError(e.message, e.cost, { reason: e.reason, declined: true });
        throw e;
      }
      return { answers: data?.answers, cost };
    },
  };
}

// Decision models the server calls: hosted through OpenRouter, or self-hosted.
import type { VoiceReader } from 'zolvery/platform';
import { questionsFor, scoresFrom, type VoiceAsk, type VoiceScores } from 'zolvery/voice';
import { billedCost, failure } from '../assist/openrouter';
import { ModelError } from '../assist/provider';
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';

/** A decision model with a price. Costs are in micro-dollars. */
export interface PaidModel {
  readonly model: string;
  readonly reader: VoiceReader;
  /** The most this ask can cost. */
  quote(ask: VoiceAsk): number;
  /** Throws a `ModelError` when the cost of a failure is known. */
  score(ask: VoiceAsk, signal: AbortSignal): Promise<{ scores: VoiceScores; cost: number | null }>;
}

export const DEFAULT_MODEL = 'google/gemini-decision-2';
/** Dollars per million input tokens. Output is free. */
const KNOWN: Record<string, { price: number; reader: VoiceReader }> = {
  'google/gemini-decision-2': { price: 0.1, reader: 'google' },
  'typesafe/jev-1.16': { price: 0.042, reader: 'typesafe' },
};
const OPENROUTER = 'https://openrouter.ai/api/v1/decisions';
const FAILED = "Voice control couldn't answer. Try again.";

async function post(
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

export function openRouterDecisions({
  key,
  model = DEFAULT_MODEL,
  price = KNOWN[model]?.price,
  fetcher = fetch,
}: {
  key: string;
  model?: string;
  price?: number;
  fetcher?: typeof fetch;
}): PaidModel {
  const body = (ask: VoiceAsk) =>
    JSON.stringify({
      model,
      ...questionsFor(ask),
      provider: {
        max_price: { prompt: price, completion: 0, request: 0 },
        data_collection: 'deny',
        zdr: true,
      },
    });
  return {
    model,
    reader: Object.hasOwn(KNOWN, model) ? KNOWN[model].reader : 'openrouter',
    // A token covers at least one byte. The rest is the provider's framing.
    quote: (ask) => Math.ceil((500 + Buffer.byteLength(body(ask))) * price),
    async score(ask, signal) {
      const { res, data } = await post(fetcher, OPENROUTER, key, body(ask), signal);
      const cost = billedCost(data);
      if (!res.ok || data?.error) throw failure(res, data, { key, model, cost, quiet: true });
      const scores = scoresFrom(data?.answers, ask.choices.length);
      if (!scores) {
        console.error(`OpenRouter (${model}) sent no decision`);
        throw new ModelError(FAILED, cost);
      }
      return { scores, cost };
    },
  };
}

/** A server of the operator's own that takes the same `state` and `questions`. */
export function ownDecisions({
  url,
  key,
  model = 'self-hosted',
  fetcher = fetch,
}: {
  url: string;
  key?: string;
  model?: string;
  fetcher?: typeof fetch;
}): PaidModel {
  return {
    model,
    reader: 'own',
    quote: () => 0,
    async score(ask, signal) {
      const body = JSON.stringify({ model, ...questionsFor(ask) });
      const { res, data } = await post(fetcher, url, key, body, signal).catch(() => {
        console.error(`Voice model (${model}) couldn't be reached`);
        throw new ModelError(FAILED);
      });
      const scores = res.ok ? scoresFrom(data?.answers, ask.choices.length) : null;
      if (scores) return { scores, cost: 0 };
      console.error(`Voice model (${model}) answered ${res.status} without a decision`);
      throw new ModelError(FAILED, 0, res.status === 429 ? { retry: {} } : {});
    },
  };
}

/** Reads the `ZOLVERY_VOICE_*` settings, or returns null without a model. */
export function voiceModel(
  env: NodeJS.ProcessEnv,
  dev: boolean,
  stand: () => PaidModel,
): PaidModel | null {
  if (dev && env.ZOLVERY_AI_FAKE === '1') return stand();

  const model = env.ZOLVERY_VOICE_MODEL?.trim() || undefined;
  const own = env.ZOLVERY_VOICE_KEY?.trim() || undefined;
  const url = env.ZOLVERY_VOICE_URL?.trim();
  if (url) {
    const at = URL.parse(url);
    if (!at || !['http:', 'https:'].includes(at.protocol) || at.username || at.password)
      throw new Error('ZOLVERY_VOICE_URL is the http or https address of a decisions endpoint');
    return ownDecisions({ url, key: own, model });
  }
  const key = own || env.OPENROUTER_API_KEY?.trim();
  if (!key) return null;
  const name = model ?? DEFAULT_MODEL;
  const given = env.ZOLVERY_VOICE_PRICE?.trim();
  const price = given ? Number(given) : Object.hasOwn(KNOWN, name) ? KNOWN[name].price : Number.NaN;
  if (!(price > 0 && price <= 10))
    throw new Error(
      `Set ZOLVERY_VOICE_PRICE to the price of ${name} in dollars per million input tokens, such as 0.1`,
    );
  return openRouterDecisions({ key, model: name, price });
}

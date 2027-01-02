import type { AssistTier } from 'zolvery/platform';
import { readCapped } from '../core/http';
import {
  type Effort,
  MICROS,
  ModelError,
  type ModelFailure,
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
  'openai/gpt-6.2-sol': { input: 2, output: 10 },
  'openai/gpt-6.1-terra': { input: 1, output: 5 },
  'openai/gpt-6-luna': { input: 0.1, output: 0.5 },
};
/**
 * Providers whose terms allow a service open to players aged 13 and up.
 * Add one only after checking its terms.
 */
const ALLOWED = ['anthropic', 'openai'];

/** Why `model` can't be used, or null. */
function modelProblem(model: string): string | null {
  const [provider, name] = model.replace(/^~/, '').split('/');
  return name && ALLOWED.includes(provider)
    ? null
    : `${model} can't be used. Choose a model from ${ALLOWED.join(' or ')}, whose terms allow players aged 13 and up.`;
}
/** How AI help runs models that need more thought or room than the defaults. */
const TUNED: Record<string, { effort?: Effort; maxOutput?: number }> = {
  'openai/gpt-6-luna': { effort: 'medium', maxOutput: 20_000 },
  'anthropic/claude-haiku-5.5': { maxOutput: 24_000 },
};
export const tuningOf = (model: string) => (Object.hasOwn(TUNED, model) ? TUNED[model] : {});
const MAX_BYTES = 1024 * 1024;
// Refusals that happen before any model runs.
const FREE = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

const IN_FLIGHT = 'openrouter_in_flight_budget';
const SPENT = new Set([
  'openrouter_credits',
  'openrouter_key_limit',
  'openrouter_guardrail_budget',
  'openrouter_workspace_budget',
]);
const DECLINED = new Set(['content_policy_violation', 'refusal']);
const TOO_LONG = new Set(['context_length_exceeded', 'max_tokens_exceeded', 'string_too_long']);
const BUSY = new Set(['rate_limit_exceeded', 'provider_overloaded']);

/** A short code from an error's metadata, safe to log. */
const code = (v: unknown) =>
  (typeof v === 'string' || typeof v === 'number') && v !== ''
    ? String(v)
        .replace(/[^\w .:/()-]/g, '')
        .slice(0, 80) || undefined
    : undefined;

/** Milliseconds a header asks to wait: seconds, or a date. */
function retryAfter(v: string | null): number | undefined {
  if (!v?.trim()) return undefined;
  const n = Number(v);
  if (Number.isFinite(n)) return n >= 0 ? Math.ceil(n * 1000) : undefined;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

function soon(ms = 0) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes > 60) return 'later';
  return minutes === 1 ? 'in a minute' : `in ${minutes} minutes`;
}

/** Reads what OpenRouter said about a failed call. `free` means no model ran. */
function failureOf(res: Response, data: any, free: boolean) {
  const choice = data?.choices?.[0];
  const error = data?.error ?? choice?.error;
  const meta = error?.metadata ?? {};
  const status = res.ok ? Number(error?.code) : res.status;
  const header = (name: string) => {
    const own = res.headers.get(name);
    if (own !== null) return own;
    const kept = meta.headers && typeof meta.headers === 'object' ? meta.headers : {};
    const k = Object.keys(kept).find((h) => h.toLowerCase() === name);
    return k ? String(kept[k]) : null;
  };
  const type = code(meta.error_type);
  const source = code(meta.limit_source);
  const reason = code(meta.reason) ?? type ?? source;

  const reset = Number(header('x-ratelimit-reset'));
  const afterMs =
    retryAfter(header('retry-after')) ??
    (status === 429 && reset > 1e12 ? Math.max(0, reset - Date.now()) : undefined);
  const crowded =
    status === 402 && (source === IN_FLIGHT || reason === 'in_flight_budget_exhausted');
  // A request larger than a whole limit never fits, however long it waits.
  const never = header('x-should-retry') === 'false';
  const passing = (status === 429 || crowded) && !never;
  const declined =
    DECLINED.has(type ?? '') ||
    (status === 403 && (Array.isArray(meta.reasons) || Array.isArray(meta.patterns)));
  const failure: ModelFailure = {
    ...(reason ? { reason } : {}),
    ...(free && passing ? { retry: afterMs === undefined ? {} : { afterMs } } : {}),
    ...(declined ? { declined: true as const } : {}),
  };
  const message =
    passing || (!never && BUSY.has(type ?? ''))
      ? `The AI service is busy. Try again ${soon(afterMs)}.`
      : status === 402 || SPENT.has(source ?? '') || type === 'payment_required'
        ? 'The AI service is out of funds on our side. Try again later.'
        : declined
          ? 'The AI service declined that request. Try rewording it.'
          : never || TOO_LONG.has(type ?? '') || status === 413
            ? 'That was too much for one request. Try asking for something smaller.'
            : status === 408 || status === 504 || type === 'timeout'
              ? "The AI service didn't answer in time. Try again."
              : status === 401 || status === 403 || status === 404
                ? "The AI service isn't set up correctly on our side. Try again later."
                : "The AI service couldn't answer. Try again later.";

  const facts = {
    reason: code(meta.reason),
    limit: source,
    type,
    provider: code(meta.provider_name ?? data?.provider),
    provider_code: code(meta.provider_code ?? meta.provider_error_code),
    routing: code(meta.failed_routing_step),
    retry_after: afterMs === undefined ? undefined : `${Math.ceil(afterMs / 1000)}s`,
    id: code(data?.id),
  };
  const detail = Object.entries(facts)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return {
    status: Number.isFinite(status) ? status : res.status,
    why: data ? String(error?.message ?? 'no answer in the reply') : 'the reply was not JSON',
    detail,
    message,
    failure,
  };
}

/** What a reply says its call cost, in micro-dollars. */
export function billedCost(data: any): number | null {
  const billed = data?.usage?.cost;
  return typeof billed === 'number' && Number.isFinite(billed) && billed >= 0
    ? Math.ceil(billed * MICROS)
    : null;
}

/** Logs a failed call and returns its error. `quiet` keeps OpenRouter's message out of the log. */
export function failure(
  res: Response,
  data: any,
  {
    key,
    model,
    cost,
    quiet = false,
  }: { key: string; model: string; cost: number | null; quiet?: boolean },
): ModelError {
  const free = !res.ok && FREE.has(res.status) && cost === null;
  const f = failureOf(res, data, free);
  const why = quiet
    ? 'failed'
    : f.why
        .replaceAll(key, '[key]')
        .replace(/sk-or-[\w-]+|Bearer\s+\S+/gi, '[key]')
        .replace(/\s+/g, ' ')
        .slice(0, 300);
  console.error(
    `OpenRouter (${model}) answered ${f.status}: ${why}${f.detail ? ` [${f.detail}]` : ''}`,
  );
  return new ModelError(f.message, free ? 0 : cost, f.failure);
}

/** The price of `model`: `given` as "input,output", or the known one. `setting` names where it came from. */
export function priceOf(model: string, given: string | undefined, setting: string): Price {
  const bad = modelProblem(model);
  if (bad) throw new Error(bad);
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

/** `icon` draws game icons. Without it, `standard` or `best` does. */
export type Models = Partial<Record<AssistTier | 'icon', ModelProvider>> & {
  best: ModelProvider;
};

/** Bytes of prompt counted to a token when reserving. Measured prompts run near 2.5 or more. */
const PER_TOKEN = 1.8;

/**
 * Reads `ZOLVERY_AI_MODEL`, `ZOLVERY_AI_STANDARD_MODEL`, `ZOLVERY_AI_ICON_MODEL`,
 * and their prices, or returns null without a key. Choosing only the first uses
 * that model for everything. Icons use the standard model unless given their own.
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
  const models: Models = { best };
  if (other !== model)
    models.standard = make(
      other,
      priceOf(other, env.ZOLVERY_AI_STANDARD_PRICE, 'ZOLVERY_AI_STANDARD_PRICE'),
    );
  const icon = env.ZOLVERY_AI_ICON_MODEL?.trim();
  if (icon)
    models.icon =
      icon === model
        ? best
        : make(icon, priceOf(icon, env.ZOLVERY_AI_ICON_PRICE, 'ZOLVERY_AI_ICON_PRICE'));
  return models;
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
      const cost = billedCost(data);
      const choice = data?.choices?.[0];
      if (!res.ok || data?.error || !choice || choice.error)
        throw failure(res, data, { key, model, cost });
      const text = choice.message?.content;
      return {
        text: typeof text === 'string' ? text : '',
        cost,
        truncated: choice.finish_reason === 'length',
      };
    },
  };
}

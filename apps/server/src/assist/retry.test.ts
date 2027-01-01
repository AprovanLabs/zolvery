import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET } from '../core/config';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import { assistFeature } from '.';
import { metered } from './metered';
import { openRouter } from './openrouter';
import { ModelError, type ModelRequest } from './provider';

const req: ModelRequest = { system: 's', turns: [{ role: 'user', text: 'hi' }], maxOutput: 100 };
const KEY = 'sk-or-v1-secret';
const limits = { ...BUDGET.modelRetry };

type Answer = [status: number, body: unknown, headers?: Record<string, string>];
const crowded = (after = '120'): Answer => [
  402,
  {
    error: {
      code: 402,
      message:
        'This request would exceed your available credits given your current in-flight requests.',
      metadata: {
        reason: 'in_flight_budget_exhausted',
        limit_source: 'openrouter_in_flight_budget',
        headers: { 'Retry-After': after },
      },
    },
  },
];
const limited = (headers: Record<string, string> = {}): Answer => [
  429,
  { error: { code: 429, message: 'Slow', metadata: { error_type: 'rate_limit_exceeded' } } },
  headers,
];
const ok: Answer = [
  200,
  { choices: [{ message: { content: 'SUMMARY: Nothing.' } }], usage: { cost: 0.01 } },
];

/** A provider whose calls get `answers` in turn, the last one repeating. */
function service(...answers: Answer[]) {
  const settled: (number | null)[] = [];
  const state = { calls: 0 };
  const provider = openRouter({
    key: KEY,
    model: 'm',
    price: { input: 1, output: 5 },
    fetcher: (async () => {
      const [status, body, headers] = answers[Math.min(state.calls++, answers.length - 1)];
      return new Response(JSON.stringify(body), { status, headers });
    }) as typeof fetch,
  });
  const call = (signal = new AbortController().signal, callMs = 5000) =>
    metered(
      { settle: async (_, cost) => void settled.push(cost) },
      provider,
      1,
      req,
      signal,
      () => false,
      callMs,
    );
  const failure = async () => (await call().catch((e) => e)) as ModelError;
  return { provider, call, failure, settled, state };
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(BUDGET.modelRetry, { tries: 3, backoffMs: 1, waitMs: 5000 });
});
afterEach(() => {
  Object.assign(BUDGET.modelRetry, limits);
  vi.restoreAllMocks();
});

describe('busy model service', () => {
  it('keeps the reason and the wait OpenRouter gave', async () => {
    const { provider } = service(crowded());
    const e = await provider.complete(req, new AbortController().signal).catch((e) => e);
    expect(e).toMatchObject({
      cost: 0,
      reason: 'in_flight_budget_exhausted',
      retry: { afterMs: 120_000 },
      message: 'The AI service is busy. Try again in 2 minutes.',
    });
    expect(log.mock.calls[0][0]).toContain(
      '[reason=in_flight_budget_exhausted limit=openrouter_in_flight_budget retry_after=120s]',
    );
    expect(limits.waitMs).toBeGreaterThan(120_000);
  });

  it('tries again and charges once', async () => {
    const t = service(crowded('0.05'), limited(), ok);
    const began = Date.now();
    expect((await t.call()).text).toBe('SUMMARY: Nothing.');
    expect(Date.now() - began).toBeGreaterThanOrEqual(45);
    expect(t.state.calls).toBe(3);
    expect(t.settled).toEqual([10_000]);
  });

  it('gives each try its own time limit', async () => {
    const t = service(limited({ 'retry-after': '0.15' }), ok);
    const complete = t.provider.complete;
    t.provider.complete = async (r, signal) => {
      signal.throwIfAborted();
      return complete(r, signal);
    };
    await expect(t.call(undefined, 100)).resolves.toMatchObject({ cost: 10_000 });
  });

  it('gives up after a few tries and charges nothing', async () => {
    const t = service(limited());
    expect(await t.failure()).toMatchObject({
      reason: 'rate_limit_exceeded',
      message: 'The AI service is busy. Try again in a minute.',
    });
    expect(t.state.calls).toBe(4);
    expect(t.settled).toEqual([0]);
  });

  it('gives up at once when the wait asked for is too long', async () => {
    const t = service(crowded('120'));
    expect((await t.failure()).message).toContain('in 2 minutes');
    expect(t.state.calls).toBe(1);
    const daily = service(limited({ 'x-ratelimit-reset': String(Date.now() + 86_400_000) }));
    expect((await daily.failure()).message).toBe('The AI service is busy. Try again later.');
    expect(daily.state.calls).toBe(1);
  });

  it('charges nothing when stopped while waiting', async () => {
    const t = service(crowded('4'));
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    await expect(t.call(stop.signal)).rejects.toBeInstanceOf(ModelError);
    expect(t.state.calls).toBe(1);
    expect(t.settled).toEqual([0]);
  });

  it('charges in full when a later try breaks off', async () => {
    const t = service(limited());
    const complete = t.provider.complete;
    t.provider.complete = (r, signal) =>
      t.state.calls ? Promise.reject(new Error('socket')) : complete(r, signal);
    await expect(t.call()).rejects.toThrow('socket');
    expect(t.settled).toEqual([null]);
  });

  it.each<[string, Answer, string, number | null]>([
    [
      'an empty account',
      [402, { error: { code: 402, metadata: { limit_source: 'openrouter_credits' } } }],
      'out of funds',
      0,
    ],
    [
      'a spent key',
      [403, { error: { code: 403, metadata: { limit_source: 'openrouter_key_limit' } } }],
      'out of funds',
      0,
    ],
    ['a bad key', [401, { error: { code: 401 } }], "isn't set up", 0],
    [
      'a refusal',
      [403, { error: { code: 403, metadata: { error_type: 'refusal' } } }],
      'declined',
      0,
    ],
    ['a limit it can never fit', limited({ 'x-should-retry': 'false' }), 'too much', 0],
    ['an outage', [502, { error: { code: 502 } }], "couldn't answer", null],
    ['a limit hit midway', [200, { error: { code: 429 } }], 'busy', null],
    ['a billed refusal', [429, { error: { code: 429 }, usage: { cost: 0.01 } }], 'busy', 10_000],
  ])('does not repeat %s', async (_, answer, said, cost) => {
    const t = service(answer);
    expect((await t.failure()).message).toContain(said);
    expect(t.state.calls).toBe(1);
    expect(t.settled).toEqual([cost]);
  });

  it('keeps keys and flagged text out of the log', async () => {
    const t = service([
      403,
      {
        error: {
          code: 403,
          message: `No access for ${KEY} or Bearer other`,
          metadata: { reasons: ['x'], flagged_input: 'private words', raw: 'private words' },
        },
      },
    ]);
    await t.failure();
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain('answered 403: No access for [key] or [key]');
    expect(line).not.toMatch(/secret|other|private/);
  });

  it('finishes a request through the editor with one charge', async () => {
    const t = service(crowded('0.01'), ok);
    const pub = fakePublishing();
    const s = await arena({}, [], [pub.feature, assistFeature(t.provider)]);
    try {
      pub.add('g', s.ids.maker);
      const maker = s.as('maker');
      const { id } = (await maker('/assist/games/g', { prompt: 'Hi', seq: 1 })).body;
      await vi.waitFor(async () =>
        expect((await maker(`/assist/jobs/${id}`)).body.status).toBe('done'),
      );
      expect((await s.as('mod')('/assist/budget')).body).toMatchObject({
        spent: 0.01,
        reserved: 0,
        calls: 1,
      });
    } finally {
      await s.close();
    }
  });
});

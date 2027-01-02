import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  CALENDAR,
  dayRef,
  type GenerateStatus,
  type Generator,
  type Making,
} from 'zolvery/platform';
import { addDays, directRules, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import archive from '../archive';
import { ModelError, type ModelRequest } from '../assist/provider';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import generate, { generateFeature } from '.';
import { generateConfig, generatorProblem } from './config';
import { parseAnswer, screen } from './prompt';
import { createGenerate, GENERATE } from './service';

const DAY = 86_400_000;
const on = (n: number) => addDays(platformDay(), n);

const puzzle = (o: object = {}): Game =>
  defineGame({
    name: 'Riddle',
    daily: { content: () => 'built in' },
    setup: ({ content }: any) => {
      if (typeof content !== 'string' || content === 'broken') throw new Error('Needs a riddle');
      return { secret: content, done: false };
    },
    moves: {
      solve(s: any) {
        s.done = true;
      },
    },
    view: (s: any) => ({ done: s.done }),
    end: (s: any) => (s.done ? { winners: [0] } : null),
    bot: (_: any, { content }: any) => (content === 'impossible' ? null : ['solve']),
    ...o,
  } as any);

const gen = (o: Partial<Generator> = {}): Generator => ({
  budget: 1,
  tries: 2,
  solve: true,
  brief: 'A riddle.',
  make: ({ day, ask }) => ask('Write one.', { sample: `riddle ${day}` }),
  ...o,
});

let s: Awaited<ReturnType<typeof arena>>;
beforeEach(() => {
  // Well past the grace period, so yesterday is settled.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await s?.close();
  s = undefined!;
});

const ON = { ZOLVERY_AI_FAKE: '1', ZOLVERY_GENERATE_BUDGET: '2', ZOLVERY_GENERATE_APPROVAL: '0' };

async function start(gens: Record<string, Generator>, env: NodeJS.ProcessEnv = ON) {
  s = await arena(
    Object.fromEntries(Object.keys(gens).map((k) => [k, puzzle()])),
    ['ann'],
    [archive, generateFeature(gens, { manual: true })],
    env,
  );
  for (const k of Object.keys(gens)) (await s.app.catalog.get(k))!.ownerId = null;
  const g = s.app.services.get(GENERATE);
  const { content, series } = s.app.services.get(MATCHES);
  const mod = s.as('mod');
  return {
    g,
    content,
    /** Asks for `n` puzzles of each game and makes them. */
    make: async (n = 2) => {
      for (const k of Object.keys(gens)) await g.request(null, k, n);
      await g.run();
    },
    /** What a match on that day starts with, or null for built-in content. */
    served: async (day: string) =>
      (await series.find((await s.app.catalog.get('riddle'))!, dayRef('riddle', day)))?.content ??
      null,
    status: async () => (await mod('/generate')).body as GenerateStatus,
    act: (day: string, what: string, slug = 'riddle') =>
      mod(`/generate/games/${slug}/${day}/${what}`, {}),
  };
}

/** A service whose model answers from `answer`. */
async function custom(g: Generator, answer: (r: ModelRequest) => string | Error, quote = 100_000) {
  const asked: ModelRequest[] = [];
  const svc = await createGenerate(
    s.app,
    {
      budget: 1,
      games: null,
      approval: false,
      provider: () => ({
        model: 'test',
        quote: () => quote,
        async complete(r) {
          asked.push(r);
          const a = answer(r);
          if (a instanceof Error) throw a;
          return { text: a, cost: quote, truncated: false };
        },
      }),
    },
    { riddle: g },
    {},
    { manual: true },
  );
  const make = async () => {
    await svc.request(null, 'riddle', 1);
    await svc.run();
    return (await svc.requests()).requests[0];
  };
  return { svc, asked, make };
}

describe('settings', () => {
  it('stays off without a key or a budget', async () => {
    expect(generateConfig({}, false)).toBeNull();
    expect(generateConfig({ OPENROUTER_API_KEY: 'k' }, false)).toBeNull();
    expect(
      generateConfig({ ZOLVERY_AI_FAKE: '1', ZOLVERY_GENERATE_BUDGET: '1' }, false),
    ).toBeNull();
    // Stray settings are ignored without a key.
    expect(generateConfig({ ZOLVERY_GENERATE_BUDGET: 'lots' }, false)).toBeNull();
    expect(
      generateConfig({ OPENROUTER_API_KEY: 'k', ZOLVERY_GENERATE_BUDGET: '0' }, false),
    ).toBeNull();
    s = await arena({}, [], [generate], { ZOLVERY_GENERATE_BUDGET: 'lots' });
    const mod = s.as('mod');
    expect((await mod('/generate')).body).toMatchObject({ enabled: false, games: [] });
    expect((await mod('/generate/budget', { cap: 0 })).status).toBe(503);
  });

  it('reads the budget, model, and games', () => {
    const env = { ZOLVERY_GENERATE_KEY: 'k', ZOLVERY_GENERATE_BUDGET: '1.5' };
    const c = generateConfig({ ...env, ZOLVERY_GENERATE_GAMES: 'a, b' }, false)!;
    expect(c).toMatchObject({ budget: 1.5, approval: true });
    expect(generateConfig({ ...env, ZOLVERY_GENERATE_APPROVAL: '0' }, false)!.approval).toBe(false);
    expect([...c.games!]).toEqual(['a', 'b']);
    expect(c.provider(gen()).model).toBe('anthropic/claude-opus-5.6');
    expect(c.provider(gen({ model: 'openai/y', price: '1,2' })).model).toBe('openai/y');
    expect(() =>
      generateConfig(
        { ...env, ZOLVERY_GENERATE_MODEL: 'google/gemini-helium', ZOLVERY_GENERATE_PRICE: '1,2' },
        false,
      ),
    ).toThrow(/13 and up/);
    expect(() => generateConfig({ ...env, ZOLVERY_GENERATE_BUDGET: '50' }, false)).toThrow();
    expect(() => generateConfig({ ...env, ZOLVERY_GENERATE_MODEL: 'openai/y' }, false)).toThrow(
      /ZOLVERY_GENERATE_PRICE/,
    );
  });

  it('needs built-in content to fall back on', async () => {
    const m = await directRules(puzzle()).call('describe', {});
    expect(generatorProblem(gen(), m)).toBeNull();
    expect(generatorProblem(gen({ budget: 0 }), m)).toMatch(/budget/);
    expect(generatorProblem(gen({ tries: 99 }), m)).toMatch(/tries/);
    expect(generatorProblem(gen({ model: 'google/gemini-helium', price: '1,2' }), m)).toMatch(
      /13 and up/,
    );
    const authored = await directRules(puzzle({ daily: { content: 'authored' } })).call(
      'describe',
      {},
    );
    expect(generatorProblem(gen(), authored)).toMatch(/fall back/);
  });

  it('reads and screens answers', () => {
    expect(parseAnswer('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => parseAnswer('Sure! {}')).toThrow(/JSON/);
    expect(() => screen({ a: ['see https://example.com'] })).toThrow(/link/);
    expect(() => screen('a\u202eb')).toThrow(/hidden/);
    expect(() => screen('x'.repeat(20_000))).toThrow(/large/);
    expect(screen({ a: ['Fine, thanks'] })).toEqual({ a: ['Fine, thanks'] });
  });
});

describe('generation', () => {
  it('fills the days ahead only when asked, privately, and keeps them by date', async () => {
    const seen: Making[] = [];
    const t = await start({
      riddle: gen({
        make: async (m) => {
          seen.push(m);
          return m.ask('Write one.', { sample: `riddle ${m.day}` });
        },
      }),
    });
    const [d1, d2] = [on(1), on(2)];
    await t.g.run();
    expect(seen).toEqual([]);
    expect((await t.status()).games[0].days).toEqual([]);
    await t.make();
    await t.g.run();
    expect(seen.map((m) => m.day)).toEqual([d1, d2]);
    expect(seen[0].builtIn).toBe('built in');
    expect(seen[1].recent).toEqual([`riddle ${d1}`]);
    expect(await t.served(on(0))).toBeNull();
    expect(await t.content.get('riddle', d1)).toBeNull();
    const st = await t.status();
    expect(st).toMatchObject({ enabled: true, cap: 2, max: 2, calls: 4, spent: 0.02 });
    expect(st.games[0]).toMatchObject({ spent: 0.02, budget: 1, active: true });

    expect((await s.as('ann')('/generate')).status).toBe(403);
    expect((await s.as('ann')(`/generate/games/riddle/${d1}/drop`, {})).status).toBe(403);
    expect((await s.as('ann')('/games/riddle/content')).status).toBe(403);

    vi.setSystemTime(Date.now() + DAY);
    const m = await s.as('ann')('/matches', { game: 'riddle' });
    expect(m.status).toBe(200);
    expect(JSON.stringify(m.body)).not.toContain('riddle 2');
    expect((await s.app.services.get(MATCHES).get(m.body.id))!.match!.content).toBe(`riddle ${d1}`);

    vi.setSystemTime(Date.now() + 200 * DAY);
    await s.app.services.get(MATCHES).sweep();
    expect(await t.served(d1)).toBe(`riddle ${d1}`);
    expect(await t.g.get('riddle', d1)).toMatchObject({
      status: 'stored',
      model: 'fake',
      content: `riddle ${d1}`,
    });
  });

  it('rejects unfit content, retries with the reason, then falls back', async () => {
    const t = await start({ riddle: gen() });
    const answers = ['broken', 'impossible'];
    const g = gen({
      make: ({ ask }) => ask('Write one.', { sample: '' }),
      check: (c) => {
        if (c === 'dull') throw new Error('Too dull');
      },
    });
    const { asked, make } = await custom(g, () => JSON.stringify(answers.shift() ?? 'broken'));
    const r = await make();
    expect(asked[1].turns[0].text).toContain('Needs a riddle');
    expect(r.failures.at(-1)!.error).toMatch(/couldn't finish/);
    expect(await t.served(on(1))).toBeNull();
  });

  it.each([
    ['built in', /repeats/],
    ['dull', /Too dull/],
    ['rude', /reviewer rejected it: Rude/],
    ['vague', /Unfair/],
  ])('rejects %s', async (text, why) => {
    await start({ riddle: gen() });
    const g = gen({
      tries: 1,
      check: (c) => {
        if (c === 'dull') throw new Error('Too dull');
      },
      quiz: (c) => ({
        prompt: 'quiz',
        sample: null,
        grade: () => {
          if (c === 'vague') throw new Error('Unfair');
        },
      }),
    });
    const { make } = await custom(g, (r) =>
      r.turns[0].text === 'rude'
        ? '{"ok":false,"reason":"Rude"}'
        : r.sample === '{"ok":true}'
          ? r.sample
          : JSON.stringify(text),
    );
    expect((await make()).failures[0].error).toMatch(why);
  });

  it('waits after the model fails', async () => {
    await start({ riddle: gen() });
    const { asked, make } = await custom(gen(), () => new ModelError('Down'));
    expect(await make()).toMatchObject({ status: 'running', resting: true });
    expect(asked).toHaveLength(1);
  });

  it('holds each game to its budget and all games to the cap', async () => {
    // Each day costs $0.01 in two calls quoted at $0.02.
    const t = await start({ a: gen({ budget: 0.026 }), b: gen() });
    await t.make(3);
    let st = await t.status();
    const stored = (i: number) => st.games[i].days.filter((d) => d.status === 'stored').length;
    expect(stored(0)).toBe(1);
    expect(stored(1)).toBe(3);

    const mod = s.as('mod');
    expect((await mod('/generate/budget', { cap: 3 })).status).toBe(400);
    expect((await mod('/generate/budget', { cap: 0 })).body.cap).toBe(0);
    // A refused request leaves the day as it was.
    expect((await t.act(on(1), 'retry', 'b')).status).toBe(409);
    st = await t.status();
    expect(stored(1)).toBe(3);
    await mod('/generate/budget', { cap: 2 });
    expect((await t.act(on(2), 'retry', 'b')).status).toBe(200);
    await t.g.run();
    st = await t.status();
    expect(stored(1)).toBe(3);
    expect(st.games[1].spent).toBe(0.04);
  });

  it('holds content for approval', async () => {
    const t = await start({ riddle: gen({ approval: true }) });
    await t.make();
    expect(await t.served(on(1))).toBeNull();
    expect((await t.status()).games[0].days[0]).toMatchObject({
      status: 'held',
      preview: `riddle ${on(1)}`,
    });
    expect((await t.act(on(1), 'approve')).status).toBe(200);
    expect(await t.served(on(1))).toBe(`riddle ${on(1)}`);
    expect((await t.act(on(1), 'approve')).status).toBe(409);
    expect((await t.act(on(2), 'drop')).status).toBe(200);
    await t.g.run();
    expect((await t.status()).games[0].days.map((d) => d.status)).toEqual(['stored', 'dropped']);
  });

  it("respects a moderator's content and removals", async () => {
    const t = await start({ riddle: gen() });
    const game = (await s.app.catalog.get('riddle'))!;
    await t.content.set(game, on(1), 'by hand');
    await t.make();
    expect(await t.served(on(1))).toBe('by hand');
    expect(await t.g.get('riddle', on(1))).toBeNull();
    await t.act(on(2), 'drop');
    await t.content.set(game, on(3), 'edited');
    await t.g.run();
    expect(await t.served(on(2))).toBeNull();
    expect((await t.g.get('riddle', on(2)))!.status).toBe('dropped');
    expect(await t.g.get('riddle', on(3))).toMatchObject({ status: 'replaced', content: null });
    expect(await t.served(on(3))).toBe('edited');
    expect((await t.act(on(3), 'retry')).status).toBe(409);
    await t.content.remove('riddle', on(3));
    expect(await t.served(on(3))).toBe(`riddle ${on(3)}`);
    await t.content.set(game, on(3), 'edited');
    await t.act(on(3), 'drop');
    expect(await t.served(on(3))).toBe('edited');
  });

  it('never overwrites content added while it worked', async () => {
    const t = await start({ riddle: gen() });
    const game = (await s.app.catalog.get('riddle'))!;
    const { svc, make } = await custom(
      gen({
        make: async ({ day }) => {
          await t.content.set(game, day, 'by hand');
          return 'late';
        },
      }),
      (r) => r.sample!,
    );
    await make();
    expect(await t.served(on(1))).toBe('by hand');
    expect(await svc.get('riddle', on(1))).toBeNull();
    expect((await svc.get('riddle', on(2)))!.status).toBe('stored');
  });

  const picky = puzzle({
    setup: ({ content }: any) => {
      if (content !== 'built in') throw new Error('Old format');
      return { done: false };
    },
  });
  const republish = async (game: Game) => {
    (await s.publish('riddle', game)).ownerId = null;
  };

  it('sets aside upcoming content a new version cannot play, even when off', async () => {
    const t = await start({ riddle: gen() });
    await t.make(1);
    const off = await createGenerate(s.app, null, {});
    await republish(puzzle({ description: 'Same' }));
    await off.run();
    expect(await t.served(on(1))).not.toBeNull();
    await republish(picky);
    await off.run();
    expect(await t.served(on(1))).toBeNull();
    expect((await off.get('riddle', on(1)))!.status).toBe('failed');
    // The next request takes its place.
    await republish(puzzle({ description: 'Again' }));
    expect((await t.g.request(null, 'riddle', 1)).status).toBe('running');
    await t.g.run();
    expect(await t.served(on(1))).toBe(`riddle ${on(1)}`);
  });

  it('serves the same content in replays of past days', async () => {
    const t = await start({ riddle: gen() });
    const matches = s.app.services.get(MATCHES);
    const [d1, d2, d3] = [on(1), on(2), on(3)];
    await t.make(3);
    await t.act(d3, 'drop');
    const replay = async (day: string) => {
      const r = await s.as('ann')(`/games/riddle/archive/${day}`, { fresh: true });
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain('riddle 2');
      return (await matches.get(r.body.id))!.match!.content;
    };

    vi.setSystemTime(Date.now() + DAY);
    expect((await t.act(d1, 'drop')).status).toBe(409);
    expect((await t.act(d1, 'retry')).status).toBe(400);
    const m = await s.as('ann')('/matches', { game: 'riddle' });
    expect((await matches.get(m.body.id))!.match!.content).toBe(`riddle ${d1}`);

    vi.setSystemTime(Date.now() + 4 * DAY);
    const listed = (await s.as('ann')('/games/riddle/archive')).body.days;
    expect(listed.map((d: any) => d.day)).toEqual(expect.arrayContaining([d1, d2, d3]));
    expect(await replay(d1)).toBe(`riddle ${d1}`);
    expect(await replay(d2)).toBe(`riddle ${d2}`);
    expect(await replay(d3)).toBe('built in');

    // A version that can't play old content falls back, and a later fix restores it.
    await republish(picky);
    expect(await replay(d1)).toBe('built in');
    expect(await t.g.get('riddle', d1)).toMatchObject({ status: 'failed', content: null });
    await republish(puzzle({ description: 'Fixed' }));
    expect(await replay(d1)).toBe(`riddle ${d1}`);
    expect((await t.g.get('riddle', d1))!.status).toBe('stored');

    expect((await t.status()).games[0].days.map((d) => d.day)).toContain(d2);
    const kept = async () => matches.archived('riddle', CALENDAR, s.ids.ann, d2);
    expect(await kept()).not.toBeNull();
    expect((await t.act(d2, 'drop')).status).toBe(200);
    expect(await kept()).toBeNull();
    expect(await matches.archived('riddle', CALENDAR, s.ids.ann, d1)).not.toBeNull();
    expect(await replay(d2)).toBe('built in');

    await matches.drop('riddle');
    expect(await t.g.get('riddle', d1)).toBeNull();
  });

  it("never spends the operator's budget on a maker's game", async () => {
    const t = await start({ riddle: gen() });
    (await s.app.catalog.get('riddle'))!.ownerId = s.ids.maker;
    await expect(t.g.request(null, 'riddle', 1)).rejects.toMatchObject({ status: 404 });
    await t.g.run();
    expect(await t.served(on(1))).toBeNull();
  });
});

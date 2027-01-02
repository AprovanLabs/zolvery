import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type CodeGenerator,
  dayRef,
  type GenerateRequests,
  type Generator,
} from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import archive from '../archive';
import { BUDGET } from '../core/config';
import type { Wallet } from '../core/ledger';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import { generateFeature } from '.';
import type { Chargeable } from './charge';
import { createMaker, type LineMaker, makerProblem, weekday } from './maker';
import { Crowded, localMaker, MAKER_LIMITS, type MakerHost } from './makers';
import { screen } from './prompt';
import { createGenerate, GENERATE } from './service';

const R = BUDGET.requests;
const on = (n: number) => addDays(platformDay(), n);

const puzzle = defineGame({
  name: 'Riddle',
  daily: { content: () => 'built in', distinct: 40 },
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
} as any) as Game;

let n = 0;
const code = (o: Partial<CodeGenerator> = {}, lines?: LineMaker) =>
  localMaker({
    slug: 'riddle',
    lines,
    supply: lines ? o : { make: ({ day }) => `riddle ${day} ${++n}`, ...o },
  });

let s: Awaited<ReturnType<typeof arena>>;
beforeEach(() => {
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

async function start(
  host: MakerHost | null,
  gens: Record<string, Generator> = {},
  env: NodeJS.ProcessEnv = {},
) {
  s = await arena(
    { riddle: puzzle, plain: puzzle },
    ['ann'],
    [archive, generateFeature(gens, { manual: true, makers: host ? { riddle: host } : {} })],
    env,
  );
  for (const k of ['riddle', 'plain']) (await s.app.catalog.get(k))!.ownerId = null;
  const g = s.app.services.get(GENERATE);
  const game = (await s.app.catalog.get('riddle'))!;
  const { content, series } = s.app.services.get(MATCHES);
  const mod = s.as('mod');
  const list = async () => (await mod('/generate/requests')).body as GenerateRequests;
  return {
    g,
    game,
    content,
    mod,
    list,
    last: async () => (await list()).requests[0],
    ask: (count: unknown, slug: unknown = 'riddle') =>
      mod('/generate/requests', { game: slug, count }),
    served: async (day: string) => (await series.find(game, dayRef('riddle', day)))?.content,
  };
}

it('lets only moderators ask, within limits', async () => {
  const t = await start(code());
  expect((await s.as('ann')('/generate/requests')).status).toBe(403);
  expect((await s.as('maker')('/generate/requests', { game: 'riddle', count: 1 })).status).toBe(
    403,
  );
  expect((await t.list()).games).toEqual([
    {
      game: 'riddle',
      name: 'Riddle',
      icon: null,
      kind: 'code',
      span: 'day',
      most: R.most,
      ahead: 0,
      until: null,
      builtIn: 40,
      approval: false,
    },
  ]);
  for (const bad of [0, R.most + 1, 1.5, '2']) expect((await t.ask(bad)).status).toBe(400);
  expect((await t.ask(1, 'plain')).status).toBe(400);
  expect((await t.ask(1, 'nope')).status).toBe(404);
  expect((await t.ask(1, 7)).status).toBe(404);
  expect((await t.ask(2)).body.requests[0]).toMatchObject({ count: 2, status: 'running' });
  expect((await t.ask(1)).status).toBe(409);
});

it('fills the next free days and leaves started and taken days alone', async () => {
  const t = await start(code());
  const today = await s.as('ann')('/matches', { game: 'riddle', daily: true });
  expect(today.status).toBe(200);
  await t.content.set(t.game, on(1), 'by hand');
  await s.app.store.run(
    "INSERT INTO daily_attempts (game, player, day, used, match) VALUES ('riddle', 'x', ?, 1, 'm')",
    on(2),
  );
  await t.g.run();
  expect(await t.served(on(3))).toBeUndefined();

  await t.ask(3);
  await t.g.run();
  const { games, requests } = await t.list();
  expect(requests[0]).toMatchObject({
    status: 'done',
    made: 3,
    failed: 0,
    spent: 0,
    from: on(3),
    to: on(5),
  });
  expect(games[0]).toMatchObject({ ahead: 4, until: on(5) });
  expect(await t.served(on(0))).toBeUndefined();
  expect(await t.served(on(1))).toBe('by hand');
  expect(await t.served(on(2))).toBeUndefined();
  expect(await t.served(on(3))).toContain(`riddle ${on(3)}`);
  const m = await s.app.services.get(MATCHES).get(today.body.id);
  expect(m!.match!.content).toBe('built in');
  expect(m!.match!.result).toBeNull();

  // Kept apart from the model's schedule and from past days.
  expect((await t.mod('/generate')).body.games).toEqual([]);
  expect((await t.mod('/games/riddle/backfill')).body.batches).toEqual([]);
  expect((await t.mod(`/generate/batches/${requests[0].id}`)).body.days).toHaveLength(3);
  expect((await t.mod(`/generate/games/riddle/${on(3)}/drop`, {})).status).toBe(200);
  expect(await t.served(on(3))).toBeUndefined();
});

it('gives a weekly instance to all seven days from a Monday', async () => {
  const t = await start(code({ span: 'week' }));
  expect((await t.ask(R.weeks + 1)).status).toBe(400);
  await t.ask(2);
  await t.g.run();
  const r = await t.last();
  expect(r).toMatchObject({ made: 2, span: 'week' });
  expect(weekday(r.from!)).toBe(0);
  expect(r.to).toBe(addDays(r.from!, 13));
  const first = await t.served(r.from!);
  expect(await t.served(addDays(r.from!, 6))).toBe(first);
  expect(await t.served(addDays(r.from!, 7))).not.toBe(first);
});

it('reports failures and stops after three in a row', async () => {
  const answers = ['broken', 'fine', 'impossible', ...Array(R.attempts).fill('fine'), 'nope'];
  const t = await start(
    code({
      make: () => answers.shift() ?? 'nope',
      check: (c) => {
        if (c === 'nope') throw new Error('Too easy');
      },
    }),
  );
  await t.ask(3);
  await t.g.run();
  const r = await t.last();
  expect(r).toMatchObject({ status: 'stopped', made: 1, failed: 4, from: on(1), to: on(1) });
  expect(r.error).toBe('Stopped after 3 failures in a row. Too easy');
  expect(r.failures.map((f) => f.error)).toEqual([
    'Too easy',
    'It repeats content that already exists',
    expect.stringContaining("couldn't"),
    'The game refused it: Needs a riddle',
  ]);
});

it('proves an instance with the moves its generator gives', async () => {
  const t = await start(code({ make: () => 'impossible', solve: () => [['solve']] }));
  await t.ask(1);
  await t.g.run();
  expect(await t.served(on(1))).toBe('impossible');
});

it('makes another when its day is taken meanwhile', async () => {
  let once = true;
  const t = await start(
    code({
      make: async ({ day }) => {
        if (once) {
          once = false;
          await t.content.set(t.game, day, 'by hand');
        }
        return `riddle ${day}`;
      },
    }),
  );
  await t.ask(1);
  await t.g.run();
  expect(await t.served(on(1))).toBe('by hand');
  expect(await t.served(on(2))).toBe(`riddle ${on(2)}`);
});

it('stops a running request at once', async () => {
  let release!: () => void;
  let began!: () => void;
  const working = new Promise<void>((ok) => {
    began = ok;
  });
  const host = code({
    make: () =>
      new Promise((_, no) => {
        release = () => no(new Error('closed'));
        began();
      }),
  });
  const t = await start({
    ...host,
    open: async () => ({ ...(await host.open()), close: async () => release?.() }),
  });
  const id = (await t.ask(2)).body.requests[0].id;
  const run = t.g.run();
  await working;
  expect((await t.last()).active).toBe(true);
  expect((await t.mod(`/generate/batches/${id}/stop`, {})).status).toBe(200);
  await run;
  expect(await t.last()).toMatchObject({ status: 'stopped', made: 0, failed: 0, active: false });
});

it('waits while the server is short of memory, and carries on after a restart', async () => {
  const host = code();
  let crowded = true;
  const t = await start({
    ...host,
    open: async () => {
      if (crowded) throw new Crowded('The server is short of memory');
      return host.open();
    },
  });
  await t.ask(2);
  await t.g.run();
  expect(await t.last()).toMatchObject({ status: 'running', resting: true, failed: 0 });
  crowded = false;
  vi.setSystemTime(Date.now() + R.retryMs);
  const again = await createGenerate(s.app, null, {}, { riddle: host }, { manual: true });
  await again.run();
  expect(await t.last()).toMatchObject({ status: 'done', made: 2 });

  await t.ask(1);
  await (await createGenerate(s.app, null, {}, {}, { manual: true })).run();
  expect(await t.last()).toMatchObject({
    status: 'stopped',
    error: "This game's generator is off",
  });
});

it('charges the requester for instances that pass', async () => {
  let left = 100;
  const held = new Map<number, number>();
  const wallet: Wallet = {
    short: async (_, most) => (most > left ? 'balance' : null),
    reserve: async (_, most) => {
      if (most > left) return null;
      held.set(++n, most);
      return n;
    },
    settle: async (id, cost) => {
      left -= cost ?? held.get(id)!;
    },
  };
  const answers = ['one', 'broken', 'two', 'three'];
  const t = await start(code({ make: () => answers.shift()! }));
  const asked: Chargeable[] = [];
  t.g.charge((r) => {
    asked.push(r);
    return r.requester === 'poor'
      ? null
      : { wallet, owner: r.requester!, most: 50, cost: () => 40 };
  });
  await expect(t.g.request('poor', 'riddle', 1)).rejects.toMatchObject({ status: 402 });
  await t.g.request(s.ids.ann, 'riddle', 3);
  await t.g.run();
  expect(asked.at(-1)).toMatchObject({ requester: s.ids.ann, game: 'riddle', kind: 'code' });
  expect(left).toBe(20);
  expect(await t.last()).toMatchObject({
    status: 'stopped',
    made: 2,
    spent: 0.00008,
    error: 'The budget is used up',
  });
  await expect(t.g.request(s.ids.ann, 'riddle', 1)).rejects.toMatchObject({ status: 409 });

  await s.remove('ann');
  expect(await s.app.store.get('SELECT requester FROM generate_batches')).toEqual({
    requester: null,
  });
});

it('makes more with a model from the daily budget', async () => {
  const gen: Generator = {
    budget: 1,
    brief: 'A riddle.',
    make: ({ day, ask }) => ask('Write one.', { sample: `riddle ${day}` }),
  };
  const t = await start(
    null,
    { riddle: gen },
    {
      ZOLVERY_AI_FAKE: '1',
      ZOLVERY_GENERATE_BUDGET: '2',
    },
  );
  expect((await t.list()).games[0]).toMatchObject({ kind: 'model', most: R.modelMost });
  expect((await t.list()).games[0].approval).toBe(true);
  await t.ask(2);
  await t.g.run();
  expect(await t.last()).toMatchObject({
    status: 'done',
    spent: 0.02,
    held: 2,
    from: on(1),
    to: on(2),
  });
  expect((await t.mod('/generate')).body).toMatchObject({ spent: 0.02 });
});

it('reuses the lines a script gives fill and drops repeats', async () => {
  const ask = { day: '2027-01-04', seed: '00'.repeat(32), recent: [], builtIn: 'x' };
  const lines = ['a', 'A', 'b', 'c', 'd'];
  let i = 0;
  const m = createMaker(
    {
      slug: 'riddle',
      supply: { level: ['hard', 'easy', 'easy', 'easy', 'easy', 'easy', 'easy'] },
      lines: { make: (level) => `${level}:${lines[i++] ?? 'a'}`, same: (p) => p.toLowerCase() },
      shipped: ['hard:a'],
    },
    MAKER_LIMITS,
  );
  await m.know(['hard:b']);
  expect((await m.make(ask)).content).toBe('hard:c');
  expect((await m.make(ask)).content).toBe('hard:d');
  await expect(m.make(ask)).rejects.toThrow('No new hard puzzle turned up');

  const seeded = createMaker(
    {
      slug: 'riddle',
      supply: { make: ({ draw }) => [draw('easy'), draw()] },
      lines: { maker: (seed, level) => `${level} ${seed}` },
    },
    MAKER_LIMITS,
  );
  expect((await seeded.make(ask)).content).toEqual([
    `easy riddle/${ask.seed}/0`,
    `medium riddle/${ask.seed}/1`,
  ]);
  expect(makerProblem({ supply: {}, lines: { group: () => [] } })).toMatch(/group/);
  expect(makerProblem({ supply: { proof: 'start' }, lines: { make: () => '' } })).toMatch(/check/);
});

it('tells boards made by code from links and email addresses', () => {
  const coded = (c: unknown) => screen(c, false, true);
  for (const board of [
    '..#.../..@.../...rf./.*..../.f*..*/.#..^.=ddrudrruullldlluurd',
    '..#.#/#.b.s/#.#../.@.../.bb../...## 3=uurlddlddrulurrrllddrulur',
  ]) {
    expect(coded(board)).toBe(board);
    expect(() => screen(board)).toThrow(/link/);
    expect(() => screen(board, true)).toThrow(/link/);
  }
  for (const bad of [
    'see https://example.com',
    'www.example.org',
    'ada@example.com',
    'Write to Ada.L+go@mail.example-site.co.uk.',
    'mailto:ada@example.com/x',
    '(ada@bücher.example)',
    '..@../..b..=ada@example.com',
  ])
    expect(() => coded({ a: [bad] })).toThrow(/link/);
});

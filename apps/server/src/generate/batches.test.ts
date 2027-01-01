import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type BackfillStatus,
  CALENDAR,
  dayRef,
  type GeneratedBatch,
  type Generator,
} from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import archive, { ARCHIVE, type BatchMaker } from '../archive';
import { ModelError } from '../assist/provider';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { insertRows } from '../core/store';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import { generateFeature } from '.';
import { createBatches } from './batches';
import { generateConfig } from './config';
import { createGenerate, GENERATE } from './service';

const B = BUDGET.backfill;
const START = BUDGET.archive.backfillDays;
const on = (n: number) => addDays(platformDay(), n);
const older = (n: number) => on(-START - n);

const puzzle = defineGame({
  name: 'Riddle',
  daily: { content: () => 'built in' },
  setup: ({ content }: any) => ({ secret: content }),
  moves: { solve() {} },
} as any) as Game;

const gen = (o: Partial<Generator> = {}): Generator => ({
  budget: 1,
  ahead: 1,
  tries: 2,
  brief: 'A riddle.',
  make: ({ day, ask }) => ask('Write one.', { sample: `riddle ${day}` }),
  ...o,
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

const ON = { ZOLVERY_AI_FAKE: '1', ZOLVERY_GENERATE_BUDGET: '2', ZOLVERY_BACKFILL_BUDGET: '25' };

async function start(g: Generator | null, env: NodeJS.ProcessEnv = ON) {
  s = await arena(
    { riddle: puzzle },
    ['ann'],
    [archive, generateFeature(g ? { riddle: g } : {}, { manual: true })],
    g ? env : {},
  );
  (await s.app.catalog.get('riddle'))!.ownerId = null;
  const mod = s.as('mod');
  return {
    run: () => s.app.services.get(GENERATE).run(),
    status: async () => (await mod('/games/riddle/backfill')).body as BackfillStatus,
    fill: (count: number, o: object = {}) =>
      mod('/games/riddle/backfill', { source: 'generate', count, confirm: true, ...o }),
    page: async (id: number, q = '') =>
      (await mod(`/generate/batches/${id}${q}`)).body as GeneratedBatch,
    act: (path: string) => mod(`/generate/${path}`, {}),
  };
}

/** A service whose every call costs `cost` dollars. */
async function custom(g: Generator, cost = 0.1, fail = () => false) {
  await start(null);
  const svc = await createGenerate(
    s.app,
    {
      budget: 2,
      backfill: 25,
      games: null,
      approval: false,
      provider: () => ({
        model: 'test',
        quote: () => cost * 1e6,
        async complete(r) {
          if (fail()) throw new ModelError('Down');
          return { text: r.sample!, cost: cost * 1e6, truncated: false };
        },
      }),
    },
    { riddle: g },
  );
  const game = (await s.app.catalog.get('riddle'))!;
  const mod = (await s.app.services.get(PLAYERS).get(s.ids.mod))!;
  const archives = s.app.services.get(ARCHIVE);
  return {
    svc,
    game,
    status: async () => archives.status(mod, game),
    fill: (count: number, o: object = {}) =>
      archives.backfill(mod, game, { source: 'generate', count, confirm: true, ...o }),
  };
}

it('stays off unless it has a budget of its own', async () => {
  const env = { ZOLVERY_GENERATE_KEY: 'k', ZOLVERY_GENERATE_BUDGET: '1' };
  expect(generateConfig(env, false)!.backfill).toBe(0);
  expect(generateConfig({ ...env, ZOLVERY_BACKFILL_BUDGET: '25' }, false)!.backfill).toBe(25);
  expect(() => generateConfig({ ...env, ZOLVERY_BACKFILL_BUDGET: '26' }, false)).toThrow(
    /ZOLVERY_BACKFILL_BUDGET/,
  );
  expect(
    generateConfig({ ZOLVERY_GENERATE_KEY: 'k', ZOLVERY_BACKFILL_BUDGET: '5' }, false),
  ).toBeNull();
  const t = await start(gen(), { ...ON, ZOLVERY_BACKFILL_BUDGET: '' });
  expect((await t.status()).generate).toBeUndefined();
  expect((await t.fill(1)).status).toBe(503);
});

it('fills past days after upcoming ones, from a separate budget', async () => {
  const seen: string[] = [];
  const t = await start(
    gen({
      make: ({ day, ask }) => {
        seen.push(day);
        return ask('Write one.', { sample: `riddle ${day}` });
      },
    }),
  );
  expect((await t.status()).generate).toMatchObject({
    batch: B.generateBatch,
    most: B.generated,
    ceiling: B.batchDollars,
    budget: B.gameDollars,
    left: 25,
  });
  expect((await t.fill(2, { confirm: false })).body).toEqual({
    keys: [older(1), older(2)],
    done: false,
  });
  expect((await t.status()).batches).toEqual([]);
  expect((await t.fill(B.generateBatch + 1)).status).toBe(400);
  expect((await t.fill(1, { ceiling: 3 })).status).toBe(400);

  expect((await t.fill(2)).body.batch).toMatchObject({ count: 2, status: 'running' });
  await t.run();
  expect(seen).toEqual([on(1), older(1), older(2)]);
  const st = await t.status();
  expect(st.batches[0]).toMatchObject({ made: 2, status: 'done', spent: 0.02 });
  expect(st.generate).toMatchObject({ used: 2, spent: 0.02, left: 24.98 });
  expect((await s.as('mod')('/generate')).body).toMatchObject({ spent: 0.01 });

  const m = (await s.as('ann')(`/games/riddle/archive/${older(2)}`, {})).body;
  expect(m.info).toEqual({ backfill: true });
  expect((await s.app.services.get(MATCHES).get(m.id))!.match!.content).toBe(`riddle ${older(2)}`);
  // Spending is never forgotten.
  vi.setSystemTime(Date.now() + 200 * 86_400_000);
  expect((await (await createBatches(s.app.store, 25)).money('riddle')).left).toBe(24.98);
});

it('stops at the ceiling of a batch, a game, and all games', async () => {
  // Each day costs $0.50.
  const t = await custom(gen({ budget: 1 }), 0.25);
  await t.fill(10, { ceiling: 1 });
  await t.svc.run();
  expect((await t.status()).batches[0]).toMatchObject({
    made: 2,
    spent: 1,
    status: 'stopped',
    error: 'The spending limit was reached',
  });
  await t.fill(10);
  await t.svc.run();
  expect((await t.status()).batches[0]).toMatchObject({ made: 4, spent: 2 });
  await t.fill(10);
  await t.svc.run();
  expect((await t.status()).generate).toMatchObject({ spent: 5, ceiling: 0 });
  await expect(t.fill(1)).rejects.toMatchObject({ status: 409 });

  await s.app.store.run(
    "INSERT INTO backfill_spend (day, account, reserved, cost, at) VALUES ('all', 'x', 0, 20000000, 0)",
  );
  expect(await (await createBatches(s.app.store, 25)).ceiling('other')).toBe(0);
});

it('gives a failed day the next good puzzle and stops after three failures', async () => {
  let calls = 0;
  const t = await custom(
    gen({
      tries: 1,
      make: async ({ day }) => {
        if (day > on(0)) return `riddle ${day}`;
        calls++;
        if (calls === 1 || calls > 2) throw new Error('Nope');
        return `good ${calls}`;
      },
    }),
  );
  await t.fill(5);
  await t.svc.run();
  const [b] = (await t.status()).batches;
  expect(b).toMatchObject({ made: 1, status: 'stopped' });
  expect(b.error).toMatch(/3 failed days in a row. Nope/);
  expect(calls).toBe(2 + B.failures);
  expect((await t.svc.get('riddle', older(1)))!.content).toBe('good 2');
});

it('rejects repeats from anywhere in the game', async () => {
  const t = await custom(gen({ tries: 1, make: async () => 'same' }));
  await s.app.services.get(MATCHES).series.store(dayRef('riddle', on(-300)), { content: 'same' });
  await t.fill(1);
  await t.svc.run();
  expect((await t.status()).batches[0].error).toMatch(/repeats/);
});

it('rests after the model fails and can be stopped', async () => {
  let down = false;
  const t = await custom(gen(), 0.01, () => down);
  await t.svc.run();
  down = true;
  const { batch } = await t.fill(3);
  await t.svc.run();
  expect((await t.status()).batches[0]).toMatchObject({ status: 'running', resting: true });
  await expect(t.fill(1)).rejects.toMatchObject({ status: 409 });
  await t.svc.stopBatch(String(batch!.id));
  expect((await t.status()).batches[0]).toMatchObject({ status: 'stopped' });
});

it('moves to the next free day when one is taken meanwhile', async () => {
  const t = await custom(
    gen({
      make: async ({ day }) => {
        if (day === older(1))
          await s.app.services
            .get(MATCHES)
            .content.put('riddle', day, 'by hand', { backfill: true });
        return `riddle ${day}`;
      },
    }),
  );
  await t.fill(1);
  await t.svc.run();
  expect((await t.svc.get('riddle', older(2)))!.status).toBe('stored');
});

it('pages through a batch and approves it whole', async () => {
  const t = await start(gen({ approval: true }));
  const n = B.page + 2;
  const r = await t.fill(n);
  expect(r.body.held).toBe(true);
  await t.run();
  const id = r.body.batch.id;
  const first = await t.page(id);
  expect(first.batch.held).toBe(n);
  expect(first.days).toHaveLength(B.page);
  expect(first.days[0]).toMatchObject({ day: older(1), status: 'held' });
  expect((await t.page(id, `?before=${first.before}`)).days).toHaveLength(2);
  expect((await s.as('ann')(`/generate/batches/${id}`)).status).toBe(403);
  expect((await t.status()).first).toBe(on(-START));

  // An older day approved alone doesn't strand the newer ones.
  expect((await t.act(`games/riddle/${older(3)}/approve`)).status).toBe(200);
  const done = await t.act(`batches/${id}/approve`);
  expect(done.body.batch.held).toBe(0);
  expect((await t.status()).first).toBe(older(n));
  const game = (await s.app.catalog.get('riddle'))!;
  expect(
    await s.app.services.get(MATCHES).series.list(game, CALENDAR, older(n), older(n), 1),
  ).toEqual([{ key: older(n), backfill: true }]);
  expect((await t.act(`batches/${id}/approve`)).status).toBe(409);
});

it('starts one batch of several asked for at once', async () => {
  await start(null);
  const archives = s.app.services.get(ARCHIVE);
  let maker!: BatchMaker;
  vi.spyOn(archives, 'maker').mockImplementation((m) => {
    maker = m;
  });
  const svc = await createGenerate(s.app, generateConfig(ON, true), { riddle: gen() });
  const game = (await s.app.catalog.get('riddle'))!;
  const got = await Promise.allSettled(
    [1, 2, 3].map(() => maker.start(game, CALENDAR, { count: 2, replace: false, confirm: true })),
  );
  svc.close();
  expect(got.filter((g) => g.status === 'fulfilled')).toHaveLength(1);
  expect(await s.app.store.all('SELECT id FROM generate_batches')).toHaveLength(1);
});

it('gives concurrent schedules days of their own or refuses', async () => {
  await start(null);
  const g = s.app.services.get(GENERATE);
  const game = (await s.app.catalog.get('riddle'))!;
  const taken: string[] = [];
  const got = await Promise.allSettled(
    ['a', 'b', 'c'].map((c) =>
      g.schedule(game, c, async (day) => {
        await Promise.resolve();
        s.app.store.afterCommit(() => taken.push(day));
      }),
    ),
  );
  const days = got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  expect(days.length).toBeGreaterThan(0);
  expect(new Set(days).size).toBe(days.length);
  // `then` has finished by the time `schedule` returns.
  expect(taken.sort()).toEqual(days.sort());
});

it("clears a dropped game's days in batches, finishing after an interruption", async () => {
  await start(null);
  const { store } = s.app;
  await insertRows(
    store,
    'generate_days',
    Array.from({ length: BUDGET.db.batchRows * 2 + 5 }, (_, i) => ({
      game: 'riddle',
      series: CALENDAR,
      key: on(-i - 10),
      added: 0,
      status: 'stored',
      content: '"x"',
      at: 0,
    })),
  );
  const left = async () =>
    (await store.get<{ n: number }>('SELECT count(*) AS n FROM generate_days'))!.n;
  const run = store.run;
  const spy = vi.spyOn(store, 'run').mockImplementation(async (sql, ...p) => {
    if (sql.startsWith('DELETE FROM generate_days')) throw new Error('Cut off');
    return run(sql, ...p);
  });
  await s.app.services.get(MATCHES).drop('riddle');
  expect(await left()).toBe(BUDGET.db.batchRows * 2 + 5);
  spy.mockRestore();
  await s.app.services.get(GENERATE).run();
  expect(await left()).toBe(0);
  expect(await store.all('SELECT * FROM generate_dropped')).toEqual([]);
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  dayRef,
  pickDay,
  type SupplyBatch,
  type SupplyDays,
  type SupplyDraft,
  type SupplyPage,
  type SupplyStatus,
} from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import archive from '../archive';
import { generateFeature } from '../generate';
import { GENERATE } from '../generate/service';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import { supplyFeature } from '.';
import { SUPPLIES } from './service';

const on = (n: number) => addDays(platformDay(), n);

const quiz = (refuse = 'broken'): Game =>
  defineGame({
    name: 'Quiz',
    daily: { content: () => ['a', 'b'] },
    setup: ({ content }: any) => {
      if (!Array.isArray(content) || content.length !== 2 || content.includes(refuse))
        throw new Error('Needs two questions');
      return { secret: content, done: false };
    },
    moves: {
      go(s: any) {
        s.done = true;
      },
    },
    view: (s: any) => ({ done: s.done }),
    end: (s: any) => (s.done ? { winners: [0] } : null),
  } as any);

const draft = (n: number, more: Partial<SupplyDraft> = {}): SupplyDraft => ({
  id: `q${n}`,
  content: `secret ${n}`,
  ask: `Question ${n}?`,
  answer: `Answer ${n}`,
  sources: [{ label: 'Wikidata', url: `https://www.wikidata.org/wiki/Q${n}` }],
  ...more,
});
const batch = (n: number, more: Partial<SupplyBatch> = {}): SupplyBatch => ({
  id: 'q1',
  game: 'quiz',
  title: 'First quarter',
  per: 2,
  items: Array.from({ length: n }, (_, i) => draft(i + 1)),
  ...more,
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

async function start() {
  s = await arena(
    { quiz: quiz(), theirs: quiz() },
    ['ann'],
    [archive, generateFeature({}, { manual: true }), supplyFeature({ manual: true })],
  );
  (await s.app.catalog.get('quiz'))!.ownerId = null;
  const mod = s.as('mod');
  const supply = s.app.services.get(SUPPLIES);
  const { series, content } = s.app.services.get(MATCHES);
  const page = async (state = 'waiting') =>
    (await mod(`/supply/quiz?state=${state}`)).body as SupplyPage;
  return {
    mod,
    supply,
    content,
    page,
    add: (b: unknown) => mod('/supply/import', b),
    ids: async (state = 'waiting') => (await page(state)).items.map((i) => i.id),
    decide: async (ids: number[], state = 'approved') => {
      const r = await mod('/supply/quiz/decide', { ids, state });
      await supply.run();
      return r;
    },
    days: async () => ((await mod('/supply/quiz/days')).body as SupplyDays).days,
    served: async (day: string) =>
      (await series.find((await s.app.catalog.get('quiz'))!, dayRef('quiz', day)))?.content ?? null,
  };
}

it('is for moderators and official games only', async () => {
  const t = await start();
  expect((await s.as('ann')('/supply')).status).toBe(403);
  expect((await s.as(null)('/supply')).status).toBe(401);
  expect((await s.as('ann')('/supply/import', batch(2))).status).toBe(403);
  expect((await s.as('ann')('/supply/quiz')).status).toBe(403);
  expect((await t.add(batch(2, { game: 'theirs' }))).status).toBe(404);
  expect((await t.add(batch(2, { game: 'nope' }))).status).toBe(404);
});

it('refuses batches without sources or that the game cannot play', async () => {
  const t = await start();
  const bad = async (more: object) =>
    (await t.add(batch(2, { items: [draft(1), draft(2, more)] }))).status;
  expect(await bad({ sources: [] })).toBe(400);
  expect(await bad({ sources: [{ label: 'x', url: 'javascript:alert(1)' }] })).toBe(400);
  expect(await bad({ level: 7 })).toBe(400);
  expect(await bad({ content: 'broken' })).toBe(422);
  expect(await bad({ content: 'see https://example.com' })).toBe(422);
  expect((await t.add(batch(1))).status).toBe(400);
  expect((await t.mod('/supply')).body.games).toEqual([]);
});

it('imports in parts, skips repeats, and holds everything for review', async () => {
  const t = await start();
  expect((await t.add(batch(4))).body).toEqual({ added: 4, skipped: 0 });
  expect((await t.add(batch(6))).body).toEqual({ added: 2, skipped: 4 });
  expect((await t.add(batch(2, { id: 'q2', per: 3 }))).status).toBe(409);
  const p = await t.page();
  expect(p.game).toMatchObject({ waiting: 6, ahead: 0, low: true, per: 2 });
  expect(p.items[0]).toMatchObject({ ask: 'Question 1?', batch: 'First quarter' });
  expect(JSON.stringify(p)).not.toContain('secret');
  await t.supply.run();
  expect(await t.served(on(1))).toBeNull();
});

it('pages through as many items as one decision covers', async () => {
  const t = await start();
  await t.add(batch(6));
  const first = (await t.mod('/supply/quiz?limit=4')).body as SupplyPage;
  expect(first.items).toHaveLength(4);
  const rest = (await t.mod(`/supply/quiz?limit=200&after=${first.after}`)).body as SupplyPage;
  expect(rest).toMatchObject({ after: null });
  expect(rest.items).toHaveLength(2);
  for (const bad of ['0', '201', 'many'])
    expect((await t.mod(`/supply/quiz?limit=${bad}`)).status).toBe(400);
});

it('schedules approved items from tomorrow and serves them', async () => {
  const t = await start();
  await t.add(batch(6));
  const ids = await t.ids();
  await t.content.set((await s.app.catalog.get('quiz'))!, on(1), ['x', 'y']);
  await t.decide([ids[0]], 'rejected');
  await t.decide(ids.slice(1));
  expect(await t.served(on(2))).toEqual(['secret 2', 'secret 3']);
  expect(await t.served(on(3))).toEqual(['secret 4', 'secret 5']);
  expect(await t.served(on(4))).toBeNull();
  const st = (await t.mod('/supply')).body as SupplyStatus;
  expect(st.games[0]).toMatchObject({ waiting: 0, spare: 1, rejected: 1, ahead: 2, until: on(3) });
  // The generator's own panel leaves these days out.
  expect((await t.mod('/generate')).body.games).toEqual([]);

  // Removing one item frees its partner, which fills the day again.
  await t.decide([ids[1]], 'rejected');
  expect(await t.served(on(2))).toEqual(['secret 3', 'secret 6']);

  expect((await t.mod(`/supply/quiz/days/${on(3)}/drop`, {})).status).toBe(200);
  expect(await t.served(on(3))).toBeNull();
  expect((await t.page('rejected')).items).toHaveLength(4);

  vi.setSystemTime(Date.now() + 2 * 86_400_000);
  const m = await s.play('ann', 'quiz', ['go']);
  expect(JSON.stringify(m)).not.toContain('secret');
  expect((await t.days())[0]).toMatchObject({ day: on(0), live: true });
  expect((await t.mod(`/supply/quiz/days/${on(0)}/drop`, {})).status).toBe(409);
  expect((await t.decide([ids[2]], 'rejected')).status).toBe(400);
});

it('keeps scheduled content a new version refuses', async () => {
  const t = await start();
  await t.add(batch(2));
  await t.decide(await t.ids());
  (await s.publish('quiz', quiz('secret 1'))).ownerId = null;
  await s.app.services.get(GENERATE).run();
  expect(await t.served(on(1))).toBeNull();
  expect((await t.days())[0]).toMatchObject({ failed: true });
  (await s.publish('quiz', quiz())).ownerId = null;
  await s.app.services.get(GENERATE).run();
  expect(await t.served(on(1))).toEqual(['secret 1', 'secret 2']);
});

it('mixes groups and levels within a day', () => {
  const pool = [
    { group: 'a', level: 3 },
    { group: 'a', level: 3 },
    { group: 'b', level: 3 },
    { group: 'a', level: 1 },
    { group: 'c', level: 1 },
    { group: 'd', level: 1 },
  ];
  const day = pickDay(pool, 2);
  expect(day.map((d) => d.level)).toEqual([1, 3]);
  expect(day[0].group).toBe('c');
  expect(pickDay(pool, 7)).toEqual([]);
  const eras = [0, 0, 1, 1, 2].map((band, i) => ({ band, group: `g${i}` }));
  expect(pickDay(eras, 3).map((d) => d.band)).toEqual([0, 1, 2]);
});

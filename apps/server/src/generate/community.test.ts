import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type DailyContent, dayRef, type MakerGeneration } from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import archive from '../archive';
import { assistFeature } from '../assist';
import { CREDIT } from '../assist/credits';
import { ModelError, type ModelProvider, type ModelRequest } from '../assist/provider';
import { BILLING_ON, billing, flags, subscribe } from '../billing/testing';
import { BILLING } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import { generateFeature } from '.';
import { sameShape, varied } from './community';
import { GENERATE } from './service';

const R = BUDGET.requests;
const on = (n: number) => addDays(platformDay(), n);
const PATH = '/games/riddle/generate';

const puzzle = (content: unknown = () => 'built in'): Game =>
  defineGame({
    name: 'Riddle',
    daily: { content },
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
  } as any);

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

/** Each call costs 4 credits. `answers` replace what the writer says next. */
async function start({ pays = true, env = BILLING_ON as NodeJS.ProcessEnv } = {}) {
  const asked: ModelRequest[] = [];
  const answers: (string | Error | (() => Promise<unknown>))[] = [];
  const model: ModelProvider = {
    model: 'test',
    quote: () => 20 * CREDIT,
    estimate: () => 8 * CREDIT,
    async complete(r) {
      asked.push(r);
      const a = r.sample === '{"ok":true}' ? undefined : answers.shift();
      if (a instanceof Error) throw a;
      if (typeof a === 'function') await a();
      return {
        text: typeof a === 'string' ? JSON.stringify(a) : r.sample!,
        cost: 4 * CREDIT,
        truncated: false,
      };
    },
  };
  s = await arena(
    { riddle: puzzle(), written: puzzle('authored'), other: puzzle() },
    ['ann'],
    [
      archive,
      flags,
      billing,
      fakePublishing().feature,
      assistFeature(model),
      generateFeature({}, { manual: true }),
    ],
    env,
  );
  const maker = s.as('maker');
  const grant = pays ? await subscribe(s, s.ids.maker, 'max') : '';
  if (pays) await maker('/assist/adult', {});
  const matches = s.app.services.get(MATCHES);
  const status = async (path = PATH) => (await maker(path)).body as MakerGeneration;
  return {
    asked,
    answers,
    maker,
    grant,
    matches,
    status,
    ask: (count: number, more: object = {}, path = PATH) => maker(path, { count, ...more }),
    run: () => s.app.services.get(GENERATE).run(),
    last: async () => (await status()).requests[0],
    left: async () => (await status()).ai.credits!.left,
    served: async (day: string, slug = 'riddle') =>
      (await matches.series.find((await s.app.catalog.get(slug))!, dayRef(slug, day)))?.content,
  };
}

it("makes puzzles for a maker's game from the owner's credits", async () => {
  const t = await start();
  expect(await t.status()).toMatchObject({
    ai: { enabled: true, spent: false },
    most: R.makerMost,
    needsExample: false,
  });
  expect((await t.ask(R.makerMost + 1)).status).toBe(400);
  const r = await t.ask(2, { prompt: 'About rivers' });
  expect(r.status).toBe(200);
  expect(r.body.requests[0]).toMatchObject({ status: 'running', credits: 0 });
  expect((await t.ask(1)).status).toBe(409);
  expect((await t.ask(1, {}, '/games/other/generate')).status).toBe(409);
  await t.run();

  const st = await t.status();
  expect(st.prompt).toBe('About rivers');
  expect(st.requests[0]).toMatchObject({
    status: 'done',
    made: 2,
    credits: 16,
    spent: 0,
    from: on(1),
    to: on(2),
  });
  expect(st.ai.credits!.left).toBe(484);
  expect((await t.maker('/assist')).body.credits.left).toBe(484);
  expect(await t.served(on(1))).toBe(`built in (${on(1)})`);
  expect((await t.maker('/games/riddle/content')).body).toHaveLength(2);

  // The maker's words reach the writer alone.
  expect(t.asked[0].turns[0].text).toContain('About rivers');
  expect(JSON.stringify(t.asked[1])).not.toContain('About rivers');
  expect(t.asked[2].turns[0].text).toContain(`built in (${on(1)})`);

  // Moderators' lists and budgets stay apart.
  const mod = s.as('mod');
  expect((await mod('/generate/requests')).body.requests).toEqual([]);
  expect((await mod('/generate')).body).toMatchObject({ games: [], spent: 0 });
  expect((await mod(`/generate/batches/${st.requests[0].id}`)).status).toBe(404);
  expect((await mod(`/generate/games/riddle/${on(1)}/drop`, {})).status).toBe(404);

  // A day the maker cleared can be filled again.
  await t.matches.content.remove('riddle', on(1));
  t.answers.push('another');
  await t.ask(1);
  await t.run();
  expect(await t.served(on(1))).toBe('another');
});

it('opens only to the owner with credits', async () => {
  const t = await start({ pays: false });
  expect((await t.status()).ai).toMatchObject({ enabled: false, offer: true });
  expect(await t.ask(1)).toMatchObject({ status: 403, body: { code: 'plan' } });
  await subscribe(s, s.ids.maker, 'max');
  expect((await t.status()).ai.confirm).toBe(true);
  expect((await t.ask(1)).status).toBe(403);
  await subscribe(s, s.ids.mod, 'max');
  for (const who of ['ann', 'mod']) {
    expect((await s.as(who)(PATH)).status).toBe(403);
    expect((await s.as(who)(PATH, { count: 1 })).status).toBe(403);
  }
  (await s.app.catalog.get('other'))!.ownerId = null;
  expect((await s.as('mod')('/games/other/generate', { count: 1 })).status).toBe(403);
  expect(t.asked).toEqual([]);
});

it('stays off without paid plans', async () => {
  const t = await start({ pays: false, env: {} });
  const { ai } = await t.status();
  expect(ai.enabled).toBe(false);
  expect(ai.offer).toBeUndefined();
  expect((await t.ask(1)).status).toBe(403);
});

it('needs an example for a game without content of its own', async () => {
  const t = await start();
  const path = '/games/written/generate';
  expect((await t.status(path)).needsExample).toBe(true);
  expect((await t.ask(1, {}, path)).status).toBe(400);
  expect((await t.ask(1, { example: 'broken' }, path)).status).toBe(422);
  expect((await t.ask(1, { example: 'x'.repeat(7000) }, path)).status).toBe(413);
  expect((await t.ask(1, { example: 'river' }, path)).status).toBe(200);
  await t.run();
  expect(await t.served(on(1), 'written')).toBe(`river (${on(1)})`);
  await t.matches.content.remove('written', on(1));
  expect((await t.status(path)).needsExample).toBe(false);
  expect((await t.ask(1, {}, path)).status).toBe(200);
});

it('sends puzzles for review as uploads go', async () => {
  const t = await start();
  const held = new Map<string, DailyContent>([[on(1), { day: on(1), content: 'waiting' }]]);
  let full = false;
  t.matches.content.hold({
    async keep(actor, _, day, content) {
      expect(actor.id).toBe(s.ids.maker);
      if (full) throw new HttpError(413, 'Too much for one review');
      s.app.store.afterCommit(() => held.set(day, { day, content }));
      return true;
    },
    list: async (_, from, to) => [...held.values()].filter((d) => d.day >= from && d.day <= to),
    drop: async (_, day) => held.delete(day),
  });
  expect((await t.status()).reviewed).toBe(true);
  await t.ask(1);
  await t.run();
  expect([...held.keys()]).toEqual([on(1), on(2)]);
  expect(await t.served(on(2))).toBeUndefined();
  full = true;
  await t.ask(1);
  await t.run();
  expect(await t.last()).toMatchObject({ status: 'stopped', error: 'Too much for one review' });
});

it('returns credits for failures as AI help does', async () => {
  const t = await start();
  t.answers.push('broken', 'fine');
  await t.ask(1);
  await t.run();
  expect(await t.last()).toMatchObject({ status: 'done', credits: 12 });
  expect(t.asked[1].turns[0].text).toContain('Needs a riddle');

  t.answers.push(...Array(R.makerTries * R.makerFailures).fill('impossible'));
  await t.ask(3);
  await t.run();
  expect(await t.last()).toMatchObject({ status: 'stopped', failed: 2, credits: 0 });

  t.answers.push('broken', new ModelError('Down'));
  await t.ask(1);
  await t.run();
  expect(await t.last()).toMatchObject({ status: 'stopped', credits: 0 });
  expect((await t.last()).error).toMatch(/unavailable/);
  expect(await t.left()).toBe(488);
});

it('stops when credits or the plan run out', async () => {
  const t = await start();
  // 140 of today's 150 credits are gone.
  await t.left();
  const { period } = (await s.app.store.get<{ period: number }>(
    'SELECT period FROM assist_credits',
  ))!;
  await s.app.store.run(
    "INSERT INTO assist_credits (player, period, day, kind, amount, ref, at) VALUES (?, ?, ?, 'spend', ?, 'x', 0)",
    s.ids.maker,
    period,
    platformDay(),
    -140 * CREDIT,
  );
  await t.ask(3);
  await t.run();
  expect(await t.last()).toMatchObject({ status: 'stopped', made: 1, credits: 8 });
  expect((await t.last()).error).toMatch(/today's limit/);
  expect((await t.status()).ai).toMatchObject({ spent: true, share: true });
  expect((await t.ask(1)).status).toBe(429);

  vi.setSystemTime(Date.now() + 86_400_000);
  await t.ask(1);
  await s.app.services.get(BILLING).revoke(t.grant);
  const before = t.asked.length;
  await t.run();
  expect(t.asked).toHaveLength(before);
  expect(
    await s.app.store.get("SELECT error FROM generate_batches WHERE error LIKE 'Your plan%'"),
  ).toBeTruthy();
});

it('lets the owner stop a request and forgets it with the game', async () => {
  const t = await start();
  const { id } = (await t.ask(2)).body.requests[0];
  expect((await t.maker(`/games/other/generate/${id}/stop`, {})).status).toBe(404);
  expect((await t.maker(`${PATH}/${id}/stop`, {})).body.requests[0].status).toBe('stopped');
  expect((await t.maker(`${PATH}/${id}/stop`, {})).status).toBe(409);
  await t.run();
  expect(t.asked).toEqual([]);
  await t.matches.drop('riddle');
  expect(await s.app.store.all('SELECT id FROM generate_batches')).toEqual([]);
});

it('keeps to the shape of the example', () => {
  expect(() => sameShape({ a: 1 }, { a: 2, b: 3 })).not.toThrow();
  expect(() => sameShape({ a: 1 }, [])).toThrow(/object/);
  expect(() => sameShape({ a: 1 }, { b: 1 })).toThrow(/"a" is missing/);
  expect(() => sameShape({ a: 1 }, { a: 'x' })).toThrow(/number/);
  expect(() => sameShape([1], [])).toThrow(/empty/);
  expect(varied({ ok: true, a: ['x', 'y'] }, 'd')).toEqual({ ok: true, a: ['x (d)', 'y'] });
});

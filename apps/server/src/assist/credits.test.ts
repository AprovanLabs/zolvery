import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Actor,
  type AssistJob,
  can,
  DEFAULT_PLANS,
  grantedBy,
  isRunning,
  paysForAi,
} from 'zolvery/platform';
import { MIGRATIONS } from '../auth/players';
import { BILLING_ON, billing, billingSwitch, flags, subscribe } from '../billing/testing';
import { testStore } from '../core/db/teststore';
import { insertRows } from '../core/store';
import { arena } from '../matches/testing';
import { fakePublishing, PASSED } from '../publish/testing';
import assist, { assistFeature } from '.';
import { LEDGER_SQL } from './budget';
import { CREDIT, CREDITS_SQL, createCredits, periodOf } from './credits';
import { createJobs, JOB_ORDER_SQL, JOBS_SQL } from './jobs';
import { MICROS, ModelError, type ModelProvider, type ModelRequest } from './provider';

const DAY = 86_400_000;
const AI_CREDITS = { day: grantedBy(DEFAULT_PLANS, 'max', 'ai.daily')! };
const edit = (from: string, to: string) =>
  `SUMMARY: Now ${to}.\n<<<EDIT game.tsx\n'${from}'\n=======\n'${to}'\n>>>END`;
const whole = "SUMMARY: Made it.\n<<<WRITE game.tsx\nexport const game = { name: 'Made' };\n>>>END";

const STEPS = [LEDGER_SQL, CREDITS_SQL + JOBS_SQL, JOB_ORDER_SQL];

async function store(steps = STEPS, file = ':memory:') {
  const s = await testStore(file);
  await s.migrate('auth', MIGRATIONS);
  await s.migrate('assist', steps);
  for (const id of ['x', 'y'])
    await s.run(
      `INSERT INTO players (id, subject, email, name, name_key, created) VALUES (?, ?, '', ?, ?, 0)`,
      id,
      id,
      id,
      id,
    );
  return s;
}

describe('credits', () => {
  const open = async (cap = 100 * MICROS) => {
    const db = await store();
    const clock = { now: Date.parse('2026-12-01T03:00:00Z') };
    const c = await createCredits(db, { cap: async () => cap, refunds: 1, now: () => clock.now });
    const spend = async (n: number, ref = 'r', who = 'x') => {
      const id = await c.reserve(who, 100 * CREDIT, 10 * CREDIT, ref);
      if (id !== null) await c.settle(id, n * CREDIT);
      return id;
    };
    return { db, clock, c, spend };
  };

  it('counts months from the first use', () => {
    const since = Date.parse('2027-01-31T12:00:00Z');
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    expect(iso(periodOf(since, since).end)).toBe('2027-02-28');
    const next = periodOf(since, Date.parse('2027-03-01T00:00:00Z'));
    expect([iso(next.start), iso(next.end)]).toEqual(['2027-02-28', '2027-03-31']);
  });

  it('grants monthly, limits each day, and expires what is left', async () => {
    const { db, clock, c, spend } = await open();
    expect(await c.credits('x')).toMatchObject({ left: 500, month: 500, today: 150, day: 150 });
    await spend(100, 'a');
    await spend(80, 'b');
    // Never charged past the day's limit.
    expect(await c.credits('x')).toMatchObject({ left: 350, today: 0 });
    expect(await c.short('x', 1, 10 * CREDIT)).toBe('share');
    expect(await spend(10, 'c')).toBeNull();
    expect((await c.credits('y')).left).toBe(500);
    // A repair of a request already begun still runs.
    expect(await spend(10, 'b')).not.toBeNull();
    expect(await c.finish('x', 'b', 'ok')).toBe(50);
    for (const ref of ['d', 'e', 'f']) {
      clock.now += DAY;
      await spend(150, ref);
    }
    clock.now += DAY;
    expect((await c.credits('x')).left).toBe(0);
    expect(await c.short('x', 1, 10 * CREDIT)).toBe('balance');
    clock.now += 30 * DAY;
    expect((await c.credits('x')).left).toBe(500);
    await spend(20, 'g');
    clock.now += 31 * DAY;
    expect((await c.credits('x')).left).toBe(500);
    expect(await db.get("SELECT amount FROM assist_credits WHERE kind = 'expire'")).toEqual({
      amount: -480 * CREDIT,
    });
  });

  it('refunds failures and respects the shared cap', async () => {
    const { c, spend } = await open(200 * CREDIT);
    await spend(20, 'a');
    expect(await c.finish('x', 'a', 'failed')).toBe(0);
    await spend(20, 'b');
    expect(await c.finish('x', 'b', 'failed')).toBe(20);
    await spend(20, 'c');
    expect(await c.finish('x', 'c', 'broken')).toBe(0);
    expect(await c.finish('x', 'c', 'broken')).toBe(0);
    expect((await c.credits('x')).left).toBe(480);
    await spend(60, 'd');
    expect(await c.short('y', 100 * CREDIT, 10 * CREDIT)).toBe('all');
    await c.forget('x');
    expect((await c.spend()).spent).toBe(120 * CREDIT);
  });

  it('keeps a bounded history', async () => {
    const jobs = createJobs(await store(), { kept: 2, keepMs: DAY });
    for (let i = 0; i < 4; i++)
      await jobs.put({
        owner: 'x',
        title: 't',
        paid: false,
        view: { id: `j${i}`, game: 'g', prompt: 'p', at: Date.now() + i, seq: 1, status: 'done' },
        suggestion: { prompt: 'p', summary: '', answer: '', model: 'm' },
      });
    await jobs.trim('x');
    expect((await jobs.of('x', 'g')).map((j) => j.id)).toEqual(['j3', 'j2']);
    expect(await jobs.get('y', 'j3')).toBeNull();
  });

  it('sweeps old requests in batches and keeps open ones', async () => {
    const db = await store();
    const jobs = createJobs(db, { kept: 100, keepMs: DAY });
    await insertRows(
      db,
      'assist_jobs',
      Array.from({ length: 50 }, (_, i) => ({
        id: `j${i}`,
        player: 'x',
        game: 'g',
        title: 't',
        at: i === 0 ? Date.now() : 5,
        open: i === 1 ? 1 : 0,
        paid: 0,
        view: JSON.stringify({ id: `j${i}` }),
        suggestion: '{}',
      })),
    );
    await jobs.sweep();
    expect((await jobs.of('x', 'g')).map((j) => j.id)).toEqual(['j0', 'j1']);
  });

  it('orders requests made at the same moment as they were stored', async () => {
    const jobs = createJobs(await store(), { kept: 2, keepMs: DAY });
    const put = async (id: string, accepted?: true) =>
      jobs.put({
        owner: 'x',
        title: 't',
        paid: false,
        view: { id, game: 'g', prompt: 'p', at: 5, seq: 1, status: 'done', accepted },
        suggestion: { prompt: 'p', summary: '', answer: '', model: 'm' },
      });
    for (const id of ['b', 'c', 'a']) await put(id);
    await put('b', true);
    expect((await jobs.of('x', 'g')).map((j) => j.id)).toEqual(['a', 'c', 'b']);
    await jobs.trim('x');
    expect((await jobs.of('x', 'g')).map((j) => j.id)).toEqual(['a', 'c']);
  });

  it('keeps icon requests stored before their kind had a column apart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jobs-'));
    const file = join(dir, 'db');
    const db = await store(STEPS.slice(0, 2), file);
    for (const [at, id, icon] of [
      [5, 'a', true],
      [6, 'b', false],
      [7, 'c', false],
    ] as const)
      await db.run(
        `INSERT INTO assist_jobs (id, player, game, title, at, open, paid, view, suggestion)
         VALUES (?, 'x', 'g', 't', ?, 0, 0, ?, '{}')`,
        id,
        at,
        JSON.stringify({ id, game: 'g', at, status: 'done', ...(icon ? { icon } : {}) }),
      );
    await db.close();
    // Postgres takes further steps only from a new connection.
    const later = await testStore(file);
    await later.migrate('auth', MIGRATIONS);
    await later.migrate('assist', STEPS);
    const jobs = createJobs(later, { kept: 1, keepMs: DAY });
    await jobs.trim('x');
    expect((await jobs.of('x', 'g')).map((j) => j.id)).toEqual(['c', 'a']);
    await later.close();
    rmSync(dir, { recursive: true });
  });
});

it('opens drafts to moderators and Max subscribers only', () => {
  const ann: Actor = { id: 'a', name: 'Ann', maker: false, moderator: false };
  const max: Actor = { ...ann, plan: 'max' };
  expect(paysForAi(ann)).toBe(false);
  expect(can(ann, 'ai.use')).toBe(false);
  expect(can({ ...ann, plan: 'pro' }, 'ai.use')).toBe(false);
  expect(can({ ...ann, moderator: true }, 'ai.use')).toBe(true);
  expect(can(max, 'ai.use')).toBe(true);
  expect(can(max, 'draft.edit', { ownerId: 'a' })).toBe(true);
  expect(can(max, 'draft.edit', { ownerId: 'b' })).toBe(false);
  expect(can(max, 'game.publish', { ownerId: 'a' })).toBe(false);
  expect(can({ ...max, hidden: true }, 'ai.use')).toBe(false);
});

describe('building games', () => {
  let s: Awaited<ReturnType<typeof arena>>;
  afterEach(() => s.close());

  async function start(o: { env?: NodeJS.ProcessEnv; flags?: typeof flags } = {}) {
    const pub = fakePublishing();
    const answers: (string | Error | Promise<string>)[] = [];
    const asked: (ModelRequest & { model: string })[] = [];
    const model = (name: string, cost: number): ModelProvider => ({
      model: name,
      quote: () => 100 * CREDIT,
      estimate: () => cost * CREDIT,
      async complete(r) {
        asked.push({ ...r, model: name });
        const a = await (answers.shift() ?? 'SUMMARY: Nothing.');
        if (a instanceof Error) throw a;
        return { text: a, cost: cost * CREDIT, truncated: false };
      },
    });
    // Icons cost nothing here. `icon.test.ts` covers them.
    const icon: ModelProvider = {
      model: 'icon',
      quote: () => 0,
      complete: async () => ({ text: 'SUMMARY: No icon.', cost: 0, truncated: false }),
    };
    const models = { best: model('best', 20), standard: model('standard', 5), icon };
    s = await arena(
      {},
      ['ann'],
      [o.flags ?? flags, billing, pub.feature, assistFeature(models)],
      o.env ?? BILLING_ON,
    );
    const finish = (who: string, id: string): Promise<AssistJob> =>
      vi.waitFor(async () => {
        const j = (await s.as(who)(`/assist/jobs/${id}`)).body;
        if (isRunning(j)) throw new Error('running');
        return j;
      });
    const run = async (who: string, path: string, body: object) => {
      const r = await s.as(who)(path, body);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return finish(who, r.body.id);
    };
    return { pub, answers, asked, finish, run };
  }

  it('builds a new game into a draft and iterates on it', async () => {
    const t = await start();
    const maker = s.as('maker');
    let release!: (a: string) => void;
    t.answers.push(new Promise((r) => (release = r)));
    const first = (await maker('/assist/games', { prompt: 'A frog game' })).body;
    expect((await maker('/assist')).body.creating.id).toBe(first.id);
    release(whole);
    const made = await t.finish('maker', first.id);
    expect(made).toMatchObject({ status: 'done', created: true, accepted: true, seq: 2 });
    expect(made.credits).toBeUndefined();
    expect(t.asked[0].model).toBe('best');

    const path = `/assist/games/${made.game}`;
    t.answers.push(edit('Made', 'Two'), edit('Two', 'Three'));
    const two = await t.run('maker', path, { prompt: 'Call it Two', seq: 2 });
    expect(t.asked[1].model).toBe('standard');
    expect(t.asked[1].turns[0].text).toContain('"A frog game"');
    const three = await t.run('maker', path, {
      prompt: 'No, Three',
      seq: 2,
      from: two.id,
      tier: 'best',
    });
    expect(t.asked[2].model).toBe('best');
    expect(three.changes![0].before).toContain('Made');
    expect((await maker(`/assist/jobs/${three.id}/preview`, {})).status).toBe(200);
    expect((await maker(`/assist/jobs/${three.id}/accept`, {})).body).toMatchObject({
      accepted: true,
      seq: 3,
    });
    expect((await maker(`/assist/jobs/${two.id}/accept`, {})).status).toBe(409);
    const history: AssistJob[] = (await maker(path)).body;
    expect(history.map((j) => [!!j.accepted, !!j.discarded, !!j.changes])).toEqual([
      [true, false, true],
      [false, true, false],
      [true, false, false],
    ]);
    expect((await maker(path, { prompt: 'x', seq: 3, tier: 'huge' })).status).toBe(400);
    expect((await s.as('mod')(path)).status).toBe(404);
  });

  it('leaves no draft behind when a new game fails', async () => {
    const t = await start();
    t.answers.push(whole, whole);
    t.pub.check = async () => ({ ...PASSED, ok: false, problems: [{ message: 'Bad' }] });
    const j = await t.run('maker', '/assist/games', { prompt: 'x' });
    expect(j.status).toBe('failed');
    const declined = await t.run('maker', '/assist/games', { prompt: 'y' });
    expect(declined).toMatchObject({ status: 'failed', error: 'Nothing.' });
    expect(await s.app.store.all('SELECT * FROM assist_jobs')).toHaveLength(2);
    expect((await s.as('maker')(`/assist/games/${j.game}`)).status).toBe(404);
  });

  it('charges Max subscribers credits once they confirm their age', async () => {
    const t = await start();
    const ann = s.as('ann');
    expect((await ann('/assist')).body).toMatchObject({ enabled: false, offer: true });
    expect((await s.as('mod')('/billing/gifts')).body.plans).toContain('max');
    expect((await ann('/assist/games', { prompt: 'x' })).status).toBe(403);
    await subscribe(s, s.ids.ann, 'max');
    const status = (await ann('/assist')).body;
    expect(status).toMatchObject({ enabled: true, confirm: true, credits: { left: 500 } });
    expect(status.tiers).toEqual(['best', 'standard']);
    expect((await ann('/assist/games', { prompt: 'x' })).status).toBe(403);
    expect((await ann('/assist/adult', {})).body.confirm).toBeUndefined();

    t.answers.push(whole, new ModelError('Down', 5 * CREDIT));
    expect((await t.run('ann', '/assist/games', { prompt: 'x' })).credits).toBe(20);
    expect(await t.run('ann', '/assist/games', { prompt: 'y' })).toMatchObject({
      status: 'failed',
      credits: 0,
    });
    expect((await ann('/assist')).body.credits).toMatchObject({ left: 480, today: 130 });
    const budget = (await s.as('mod')('/assist/budget')).body;
    expect(budget.spent).toBe(0);
    expect(budget.paid).toMatchObject({ accounts: 1, calls: 3, spent: 0.125 });

    await s.app.store.run(
      `INSERT INTO assist_credits (player, period, day, kind, amount, at)
       SELECT player, period, day, 'spend', ?, at FROM assist_credits LIMIT 1`,
      -AI_CREDITS.day * CREDIT,
    );
    expect((await ann('/assist')).body).toMatchObject({ spent: true, share: true });
    expect(await ann('/assist/games', { prompt: 'z' })).toMatchObject({
      status: 429,
      body: { code: 'limit' },
    });

    await s.remove('ann');
    for (const table of ['assist_credits', 'assist_accounts', 'assist_jobs'])
      expect(await s.app.store.all(`SELECT * FROM ${table}`)).toEqual([]);
    expect(await s.app.store.all("SELECT * FROM assistpaid_spend WHERE account != ''")).toEqual([]);
  });

  it('lets moderators build without paying, and customers only while billing is on', async () => {
    const sw = billingSwitch();
    const t = await start({ flags: sw.flags, env: {} });
    await subscribe(s, s.ids.ann, 'max');
    await subscribe(s, s.ids.mod, 'max');
    expect((await s.as('ann')('/assist')).status).toBe(403);
    t.answers.push(whole);
    expect((await t.run('mod', '/assist/games', { prompt: 'x' })).accepted).toBe(true);
    expect((await s.as('mod')('/assist/budget')).body.paid).toBeUndefined();

    await sw.on();
    expect((await s.as('ann')('/assist')).body.credits.left).toBe(500);
    const mod = (await s.as('mod')('/assist')).body;
    expect(mod.enabled).toBe(true);
    expect(mod.credits).toBeUndefined();
    await sw.off();
    expect((await s.as('ann')('/assist/games', { prompt: 'x' })).status).toBe(403);
  });

  it('needs a key of its own to sell Max', async () => {
    const real = {
      ...assist,
      setup(app: Parameters<typeof assist.setup>[0]) {
        writeFileSync(join(app.config.distDir, 'assist.md'), '');
        return assist.setup(app);
      },
    };
    const env = { ...BILLING_ON, OPENROUTER_API_KEY: 'k', ZOLVERY_AI_BUDGET: '10' };
    const features = [flags, billing, fakePublishing().feature, real];
    s = await arena({}, ['ann'], features, env);
    expect((await s.as('mod')('/assist/budget')).body).toMatchObject({ cap: 10, max: 10 });
    expect((await s.as('mod')('/billing/gifts')).body.plans).toEqual(['pro']);
    expect((await s.as('ann')('/assist')).body.offer).toBeUndefined();
    await subscribe(s, s.ids.ann, 'max');
    expect((await s.as('ann')('/assist')).body.enabled).toBe(false);
    await s.close();

    s = await arena({}, ['ann'], features, { ...env, ZOLVERY_AI_PAID_KEY: 'p' });
    expect((await s.as('mod')('/billing/gifts')).body.plans).toContain('max');
    await subscribe(s, s.ids.ann, 'max');
    expect((await s.as('ann')('/assist')).body.credits.left).toBe(500);
    await s.close();

    s = await arena({}, [], [assist, fakePublishing().feature]);
    expect((await s.as('mod')('/assist')).body).toMatchObject({ enabled: false, setup: true });
  });
});

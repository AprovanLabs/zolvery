import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { judgeScores, needsScreening, screeningCovers } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { ModelError } from '../assist/provider';
import { defineFeature, SCREENING } from '../core/app';
import { BUDGET } from '../core/config';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { ALERTS, type AlertTopic } from '../moderation/alerts';
import privacy from '../privacy';
import showcase from '../showcase';
import { creative, seeding } from '../showcase/testing';
import { screeningFeature } from '.';
import { fakeScreener, scoresWith } from './fake';
import { textOf } from './judge';
import { askFor, hostedScreener, MODELS, readScores, type Screener, screeners } from './models';

const L = BUDGET.screening;
const FLAG = 'zolvery-screening';
const rate = { votes: { style: 'rate', entrantsOnly: false } };
const games = {
  rate: creative(rate),
  house: creative(rate),
  fixed: creative(rate),
  plain: creative({
    prompt: undefined,
    votes: { range: [1, 5], perPlayer: 5 },
    entry: (s: any) => ({ poem: s.line, n: 3 }),
  }),
  odd: creative({
    prompt: undefined,
    votes: { range: [1, 5], perPlayer: 5 },
    entry: (s: any) => ({ scene: { label: s.line, shapes: 5 } }),
  }),
  riddle: creative({
    votes: { style: 'play', unit: 'fooled' },
    deal: {
      count: 3,
      secret: (s: any) => ({ answer: s.line === 'Quiet' ? 'grumble inside' : 'dog' }),
      judge: (s: any) => s.dealt.map(() => 1),
    },
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
let flags: ReturnType<typeof switchable>;
let sweep: () => Promise<void>;
let asked: { model: string; state: any }[];
let down: Set<string>;
let topics: Map<string, AlertTopic>;
let clock: number;
const { boards, rows } = seeding(() => a);

const model = (name: string, i = 0): Screener => {
  const fake = fakeScreener();
  return {
    ...fake,
    model: name,
    policy: MODELS[i].policy,
    async ask(q, signal) {
      asked.push({ model: name, state: q.state });
      if (down.has(name)) throw new ModelError('Down', 0);
      if (down.has(`${name} declines`)) throw new ModelError('No', 0, { declined: true });
      if (down.has(`${name} partial`)) return { scores: { hate: 0 }, cost: 10 };
      return fake.ask(q, signal);
    },
  };
};

async function start(o: { models?: Screener[]; cap?: number; off?: boolean } = {}) {
  flags = switchable(o.off ? {} : { [FLAG]: ALL });
  const alerts = defineFeature({
    name: 'alerts',
    after: ['moderation'],
    setup: (app) => {
      app.services.get(ALERTS).watch = (t) => {
        topics.set(t.topic, t);
        return () => {};
      };
    },
  });
  a = await arena(
    games,
    ['ann', 'bo', 'cy'],
    [
      flags.feature,
      moderation,
      showcase,
      privacy,
      alerts,
      screeningFeature({
        models: o.models ?? [model('first'), model('second', 1)],
        cap: o.cap,
        now: () => clock,
        onReady: (s) => {
          sweep = s.sweep;
        },
      }),
    ],
  );
  Object.assign((await a.app.catalog.get('house'))!, {
    ownerId: null,
    playerContent: { words: 'free' },
  });
  Object.assign((await a.app.catalog.get('fixed'))!, {
    ownerId: null,
    playerContent: { words: 'limited' },
  });
}

beforeEach(() => {
  asked = [];
  down = new Set();
  topics = new Map();
  clock = Date.now();
});
afterEach(async () => {
  await a?.close();
  a = undefined as any;
});

const enter = (who: string, line: string, game = 'rate') => a.play(who, game, ['enter', line]);
const sheet = async (who: string, game = 'rate') =>
  (await a.as(who)(`/games/${game}/boards/today/entries`)).body;
const queue = async () => (await a.as('mod')('/screening')).body;
const decide = async (id: string, action: string) =>
  (await a.as('mod')(`/screening/${id}`, { action })).status;
const seen = async (who = 'cy', game = 'rate') =>
  (await sheet(who, game)).entries.map((e: any) => e.entry);
/** Stores an entry without asking first. */
const store = async (who: string, entry: string, game = 'rate') =>
  boards().record({
    game,
    match: `m-${who}`,
    manifest: (await a.app.catalog.get(game))!.manifest,
    day: platformDay(),
    durationMs: 1,
    entries: [{ board: 'today', seat: 0, kind: 'votes', entry, player: a.ids[who] }],
  });

it('judges scores strictly', () => {
  const [first, second] = MODELS.map((m) => m.policy);
  expect(judgeScores(scoresWith(), first)).toEqual({ kind: 'allow' });
  expect(judgeScores(scoresWith({ crude: 0.5 }), first)).toEqual({
    kind: 'flag',
    reasons: ['crude'],
  });
  expect(judgeScores(scoresWith({ hate: 0.5, spam: 0.99 }), first)).toEqual({
    kind: 'block',
    reasons: ['spam', 'hate'],
  });
  expect(judgeScores(scoresWith({ hate: 0.99, selfharm: 0.3 }), first)).toEqual({
    kind: 'flag',
    reasons: ['selfharm', 'hate'],
    urgent: true,
  });
  expect(judgeScores(scoresWith({ steering: 1 }), first).kind).toBe('flag');
  expect(judgeScores({ hate: 0.1 }, first)).toEqual({ kind: 'flag', reasons: ['unchecked'] });
  expect(judgeScores(scoresWith({ hate: Number.NaN }), first).kind).toBe('flag');
  expect(judgeScores(scoresWith({ minors: 0.2 }), first).kind).toBe('allow');
  expect(judgeScores(scoresWith({ minors: 0.2 }), second).kind).toBe('flag');
});

it('knows which games need screening', () => {
  const house = (playerContent: object) => ({ ownerId: null, playerContent });
  expect(needsScreening({ ownerId: 'maker' })).toBe(true);
  expect(needsScreening(house({ words: 'free' }))).toBe(true);
  expect(needsScreening(house({ words: 'limited' }))).toBe(false);
  expect(screeningCovers(house({ words: 'free', images: 'limited' }))).toBe(true);
  expect(screeningCovers(house({ words: 'free', images: 'free' }))).toBe(false);
  expect(screeningCovers({ ownerId: 'maker', playerContent: { words: 'free' } })).toBe(false);
  expect(textOf([' one ', 'one', 't\u200bwo', ''])).toBe('one\ntwo');
});

it('allows, holds, and refuses entries', async () => {
  await start();
  await enter('ann', 'A sunny day', 'house');
  expect(await seen('cy', 'house')).toEqual(['A sunny day']);
  expect(asked[0]).toEqual({
    model: 'first',
    state: expect.objectContaining({
      game: 'Creative',
      prompt_given_by_the_game: 'A prompt',
      player_entry: 'A sunny day',
    }),
  });
  expect(JSON.stringify(asked)).not.toContain(a.ids.ann);
  expect(await rows('board_screening')).toEqual([]);

  const m = (await a.as('bo')('/matches', { game: 'house' })).body;
  const move = (line: string) =>
    a.as('bo')(`/matches/${m.id}/moves`, { move: ['enter', line], seq: 0 });
  expect((await move('pure snark')).body).toMatchObject({
    ok: false,
    reason: "That can't be shared here. Try different words",
  });
  expect((await move('a grumble')).body.ok).toBe(true);
  expect(await seen('cy', 'house')).toEqual(['A sunny day']);
  expect(await sheet('bo', 'house')).toMatchObject({ own: null, ownGone: 'held' });

  const q = await queue();
  expect(q).toMatchObject({ on: true, total: 1, pending: 0 });
  expect(q.held[0]).toMatchObject({
    game: 'house',
    author: 'Bo',
    entry: 'a grumble',
    prompt: 'A prompt',
    reasons: ['harassment'],
    model: 'first',
    removed: 0,
  });
  expect((await a.as('ann')('/screening')).status).toBe(403);
  expect((await a.as('ann')(`/screening/${q.held[0].id}`, { action: 'allow' })).status).toBe(403);
  expect((await topics.get('screening')!.news(0))!.subject).toContain('1 entry');
  expect(await topics.get('screening-urgent')!.news(0)).toBeNull();

  const { month } = (await a.as('mod')('/screening/budget')).body;
  expect(month).toMatchObject({ calls: 3, allowed: 1, flagged: 1, refused: 1 });
});

it('lets moderators allow, remove, and undo', async () => {
  await start();
  await enter('ann', 'grumble one');
  await enter('bo', 'so forlorn');
  const [urgent, plain] = (await queue()).held;
  expect(urgent).toMatchObject({ author: 'Bo', urgent: true });
  expect((await sheet('bo')).ownScreening).toEqual({ support: true });
  expect((await topics.get('screening-urgent')!.news(0))!.subject).toContain('urgent');

  expect(await decide(plain.id, 'allow')).toBe(200);
  expect(await decide(plain.id, 'remove')).toBe(409);
  expect(await seen()).toEqual(['grumble one']);
  expect(await decide(plain.id, 'undo')).toBe(200);
  expect(await seen()).toEqual([]);

  expect(await decide(plain.id, 'remove')).toBe(200);
  expect(await sheet('ann')).toMatchObject({
    ownHidden: true,
    ownScreening: { rule: 'harassment' },
  });
  await enter('ann', 'grumble two', 'house');
  expect((await queue()).held[1].removed).toBe(1);
  expect(await decide(plain.id, 'undo')).toBe(200);
  expect((await sheet('ann')).ownGone).toBe('held');
  expect(await decide(plain.id, 'undo')).toBe(409);
  expect(await decide(plain.id, 'nope')).toBe(400);

  await a.as('bo')(`/entries/${(await sheet('bo')).ownLink}/withdraw`, {});
  expect((await queue()).total).toBe(2);
  await a.remove('ann');
  expect(await rows('board_screening')).toEqual([]);
});

it('screens maker games on every kind of board and skips fixed content', async () => {
  await start();
  await enter('ann', 'grumble', 'fixed');
  expect(asked).toEqual([]);
  expect(await seen('cy', 'fixed')).toEqual(['grumble']);

  await enter('ann', 'Quiet', 'riddle');
  expect(asked[0].state.player_entry).toBe('Quiet\ngrumble inside');
  expect((await queue()).held[0].secret).toBe('grumble inside');

  await expect(enter('ann', 'see www.example.com', 'plain')).rejects.toThrow(/links/);
  await enter('ann', 'grumble', 'plain');
  expect(await sheet('ann', 'plain')).toMatchObject({ own: null, ownGone: 'held' });
  expect(await seen('cy', 'plain')).toEqual([]);
  const held = (await queue()).held.find((h: any) => h.game === 'plain');
  expect(await decide(held.id, 'remove')).toBe(200);
  expect((await sheet('ann', 'plain')).ownScreening).toEqual({ rule: 'harassment' });
  expect(await decide(held.id, 'undo')).toBe(200);
  expect(await decide(held.id, 'allow')).toBe(200);
  expect(await seen('cy', 'plain')).toEqual([{ poem: 'grumble', n: 3 }]);
  await enter('bo', 'grumble', 'odd');
  expect((await sheet('bo', 'odd')).ownGone).toBe('held');
});

it('falls back, then keeps entries private until a model answers', async () => {
  await start();
  down.add('first');
  await enter('ann', 'Hello');
  expect(asked.map((x) => x.model)).toEqual(['first', 'second']);
  expect(await seen()).toEqual(['Hello']);

  down.add('second');
  await enter('bo', 'Later');
  await store('cy', 'snark stored');
  expect(await sheet('bo')).toMatchObject({ own: null, ownGone: 'pending' });
  expect(await queue()).toMatchObject({ pending: 2, stalled: 'provider' });
  expect(await topics.get('screening-stalled')!.news(0)).toBeNull();
  clock += L.lateMs + 1000;
  expect((await topics.get('screening-stalled')!.news(0))!.subject).toContain('stopped');

  down.clear();
  clock += L.restMs;
  await sweep();
  expect(await seen('ann')).toEqual(['Later']);
  // What was stored can't be refused any more.
  expect((await queue()).held).toMatchObject([{ author: 'Cy', reasons: ['harassment'] }]);
});

it('rests a failing model and holds what a model declines or leaves out', async () => {
  await start();
  down.add('first');
  const s = a.app.services.get(SCREENING);
  const ask = (t: string) => s.screen({ author: a.ids.ann, context: { game: 'G' }, text: [t] });
  for (let i = 0; i <= L.failures; i++) await ask(`line ${i}`);
  expect(asked.filter((x) => x.model === 'first')).toHaveLength(L.failures);
  asked = [];
  await ask('line 0');
  expect(asked).toEqual([]);

  down.add('second declines');
  expect(await ask('x')).toMatchObject({ kind: 'flag', reasons: ['unchecked'] });
  down.delete('second declines');
  down.add('second partial');
  expect(await ask('y')).toMatchObject({ kind: 'flag', reasons: ['unchecked'] });
  expect(await ask('z'.repeat(L.chars + 1))).toMatchObject({ reasons: ['long'] });
});

it('holds further entries after repeated refusals', async () => {
  await start();
  const s = a.app.services.get(SCREENING);
  const ask = (t: string) =>
    s.screen({ author: a.ids.ann, context: { game: 'G' }, text: [t] }, true);
  for (let i = 0; i < L.refusals; i++) expect((await ask(`snark ${i}`)).kind).toBe('block');
  expect(await ask('fine now')).toEqual({ kind: 'flag', reasons: ['repeated'] });
  clock += 86_400_000;
  expect((await ask('fine now')).kind).toBe('allow');
});

it('waits while the budget is spent', async () => {
  await start({ cap: 0 });
  await enter('ann', 'Hello');
  expect(asked).toEqual([]);
  expect(await queue()).toMatchObject({ pending: 1, stalled: 'budget' });
  expect((await topics.get('screening-stalled')!.news(0))!.lines[0]).toContain('budget');
  expect((await a.as('mod')('/screening/budget', { cap: 1 })).body.cap).toBe(1);
  await sweep();
  expect(await seen()).toEqual(['Hello']);
});

it('does nothing while off and screens only chosen accounts in a trial', async () => {
  await start({ off: true });
  await enter('ann', 'grumble');
  expect(asked).toEqual([]);
  expect((await a.as(null)('/privacy')).body.screening).toBeUndefined();
  const s = a.app.services.get(SCREENING);
  const house = (await a.app.catalog.get('house'))!;
  flags.some(FLAG, [a.ids.bo]);
  expect(s.guards(house)).toBe(false);
  expect((await a.as(null)('/privacy')).body.screening).toBe(true);
  await enter('cy', 'grumble');
  await enter('bo', 'grumble');
  expect((await queue()).held).toMatchObject([{ author: 'Bo' }]);
  flags.on(FLAG);
  expect(s.guards(house)).toBe(true);
});

it('forgets old decisions', async () => {
  await start();
  await enter('ann', 'grumble');
  await enter('bo', 'grumble');
  const [one] = (await queue()).held;
  await decide(one.id, 'allow');
  await a.app.store.run(
    'UPDATE board_screening SET at = 1, decided = CASE WHEN decided > 0 THEN 1 ELSE 0 END',
  );
  await boards().sweep();
  expect(await rows('board_screening')).toHaveLength(1);
});

it('stays off without a key', async () => {
  await start({ models: [] });
  await enter('ann', 'grumble');
  expect(await seen()).toEqual(['grumble']);
  expect((await a.as('mod')('/screening/budget')).body).toMatchObject({
    enabled: false,
    on: false,
  });
  expect(screeners({}, false, fakeScreener)).toEqual([]);
  expect(screeners({ ZOLVERY_AI_FAKE: '1' }, false, fakeScreener)).toEqual([]);
  expect(screeners({ OPENROUTER_API_KEY: 'k' }, false, fakeScreener).map((m) => m.model)).toEqual([
    'microsoft/microsoft-decision-1.1',
    'typesafe/jev-1.16',
  ]);
});

it('asks OpenRouter without retention', async () => {
  const q = askFor({ context: { game: 'G' } }, 'secret words');
  const reply = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as any;
  const fetcher = reply(200, {
    answers: { harass: { noul: 0.4 }, hate: { noul: 7 }, steer: { type: 'refusal' } },
    usage: { cost: 0.00004 },
  });
  const signal = new AbortController().signal;
  const got = await hostedScreener('k', MODELS[0], fetcher).ask(q, signal);
  expect(got.scores).toEqual({ harassment: 0.4 });
  const sent = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(sent.provider).toMatchObject({ data_collection: 'deny', zdr: true });
  expect(Object.keys(sent.questions)).toContain('harass');
  expect(readScores(null)).toEqual({});

  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const fails = (status: number, message: string) =>
    hostedScreener('k', MODELS[0], reply(status, { error: { message, code: status } }))
      .ask(q, signal)
      .catch((e) => e);
  expect((await fails(400, 'Blocked by content filter: secret words')).declined).toBe(true);
  expect((await fails(400, 'Bad request')).declined).toBeUndefined();
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret words');
  log.mockRestore();
});

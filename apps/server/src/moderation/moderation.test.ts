import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import moderation from '.';

const game = defineGame({
  name: 'Slam',
  setup: () => ({ line: '' }),
  moves: {
    enter(s, line: string) {
      s.line = line;
    },
  },
  end: (s) => (s.line ? { winners: [0] } : null),
  boards: {
    best: { title: 'Best', score: (s) => s.line.length },
    club: {
      title: 'Club',
      entry: (s) => s.line,
      examples: () => ['sample'],
      votes: { range: [1, 5], perPlayer: 5, batch: 3, entrantsOnly: true },
    },
    crowd: { title: 'Crowd', entry: (s) => s.line, votes: { range: [1, 5], perPlayer: 5 } },
  },
});

let s: Awaited<ReturnType<typeof arena>>;
let pub: ReturnType<typeof fakePublishing>;
beforeEach(async () => {
  pub = fakePublishing();
  s = await arena({ slam: game }, ['ann', 'bob', 'cat'], [pub.feature, moderation]);
  pub.add('slam', s.ids.maker);
});
afterEach(() => s.close());

const report = (who: string, target: object, more = {}) =>
  s.as(who)('/reports', { target, reason: 'spam', ...more });
const queue = async () => (await s.as('mod')('/moderation')).body;
const act = (key: string, action: string) => s.as('mod')(`/moderation/${key}`, { action });
const names = async (who: string | null) =>
  (await s.as(who)('/games/slam/boards/best')).body.rows.map((r: any) => r.name);
const ballot = async (who: string) =>
  (await s.as(who)('/games/slam/boards/crowd/entries')).body.entries;

it('groups reports about a game and hides and restores it', async () => {
  const target = { kind: 'game', game: 'slam' };
  expect((await s.as(null)('/reports', { target, reason: 'spam' })).status).toBe(401);
  expect((await report('maker', target)).status).toBe(403);
  expect((await report('ann', target, { reason: 'meh' })).status).toBe(400);
  expect((await report('ann', { kind: 'game', game: 'nope' })).status).toBe(404);
  await report('ann', target, { note: 'Ads everywhere' });
  await report('ann', target);
  await report('bob', target);
  expect((await s.as('ann')('/moderation')).status).toBe(403);

  const [c] = (await queue()).cases;
  expect(c).toMatchObject({ count: 2, subject: { kind: 'game', title: 'Slam', hideable: true } });
  expect(c.reports.map((r: any) => r.note)).toContain('Ads everywhere');
  await act(c.subject.key, 'hide');
  let q = await queue();
  expect(q.cases).toEqual([]);
  expect(q.hidden[0]).toMatchObject({ subject: { hidden: true }, by: { name: 'Mod' } });
  await act(c.subject.key, 'restore');
  q = await queue();
  expect(q.hidden).toEqual([]);

  await report('cat', target);
  await act(c.subject.key, 'dismiss');
  expect((await queue()).cases).toEqual([]);
});

it('handles entries from ballots and standings', async () => {
  await s.play('bob', 'slam', ['enter', 'rude']);
  const [e] = await ballot('ann');
  // An unranked ballot entry can't be probed by author.
  expect(
    (await report('ann', { kind: 'entry', game: 'slam', board: 'crowd', player: s.ids.bob }))
      .status,
  ).toBe(404);
  expect(
    (await report('ann', { kind: 'entry', game: 'slam', board: 'crowd', entry: e.id })).status,
  ).toBe(200);
  const [c] = (await queue()).cases;
  expect(c.subject).toMatchObject({ kind: 'entry', entry: 'rude', player: { name: 'Bob' } });
  await act(c.subject.key, 'hide');
  expect(await ballot('ann')).toEqual([]);
  await act(c.subject.key, 'restore');
  expect(await ballot('ann')).toHaveLength(1);

  // Hiding from the leaderboard lands in the same list.
  await s.as('mod')('/games/slam/boards/best/hide', { player: s.ids.bob });
  const [h] = (await queue()).hidden;
  expect(h.subject).toMatchObject({ title: 'Best', value: 4 });
  await act(h.subject.key, 'restore');
  expect(await names(null)).toEqual(['Bob']);
});

it('hides and restores a player', async () => {
  await s.play('bob', 'slam', ['enter', 'rude']);
  const target = { kind: 'player', player: s.ids.bob };
  await report('ann', target);
  const [c] = (await queue()).cases;
  await act(c.subject.key, 'hide');

  expect(await names(null)).toEqual([]);
  expect(await ballot('ann')).toEqual([]);
  expect((await s.as('ann')(`/players/${s.ids.bob}`)).status).toBe(404);
  expect((await s.as('ann')(`/players/${s.ids.bob}/matches`)).status).toBe(404);
  expect((await s.as('mod')(`/players/${s.ids.bob}`)).body.hidden).toBe(true);
  const bob = s.as('bob');
  expect((await bob('/session')).body.actor.hidden).toBe(true);
  expect((await bob('/matches', { game: 'slam' })).status).toBe(403);
  expect((await bob('/account/name', { name: 'Robert' })).status).toBe(403);
  expect((await report('bob', { kind: 'player', player: s.ids.ann })).status).toBe(403);
  expect((await bob('/account')).status).toBe(200);

  await act(c.subject.key, 'restore');
  expect(await names(null)).toEqual(['Bob']);
  expect((await bob('/account/name', { name: 'Robert' })).status).toBe(200);
  const self = { target: { kind: 'player', player: s.ids.mod }, hidden: true };
  expect((await s.as('mod')('/moderation/act', self)).status).toBe(400);
});

it('keeps blocked players out of sight', async () => {
  await s.play('bob', 'slam', ['enter', 'longer']);
  await s.play('cat', 'slam', ['enter', 'hi']);
  const ann = s.as('ann');
  expect((await ann(`/blocks/${s.ids.ann}`, { blocked: true })).status).toBe(403);
  await ann(`/blocks/${s.ids.bob}`, { blocked: true });
  expect((await ann('/blocks')).body).toMatchObject([{ id: s.ids.bob, name: 'Bob' }]);
  expect(await names('ann')).toEqual(['Cat']);
  expect((await ann('/games/slam/boards/best?limit=1')).body.rows[0].name).toBe('Cat');
  expect(await names('cat')).toEqual(['Bob', 'Cat']);
  expect((await ballot('ann')).map((e: any) => e.entry)).toEqual(['hi']);

  await report('ann', { kind: 'game', game: 'slam' }, { block: true });
  expect((await ann('/games')).body).toEqual([]);
  await ann(`/blocks/${s.ids.maker}`, { blocked: false });
  expect((await ann('/games')).body).toHaveLength(1);

  await s.remove('bob');
  expect((await ann('/blocks')).body).toEqual([]);
});

it('keeps the author of an anonymous entry hidden', async () => {
  await s.play('bob', 'slam', ['enter', 'rude']);
  const [e] = await ballot('ann');
  const target = { kind: 'entry', game: 'slam', board: 'crowd', entry: e.id };
  expect((await report('ann', target, { block: true })).status).toBe(400);
  expect((await report('ann', target)).body).toEqual({ ok: true });
  await s.as('ann')(`/blocks/${s.ids.bob}`, { blocked: true });
  expect(await ballot('ann')).toEqual([]);
});

it('moderates voting rounds and their examples', async () => {
  const club = '/games/slam/boards/club';
  for (const who of ['ann', 'bob', 'cat']) await s.play(who, 'slam', ['enter', who]);
  const see = async (who: string) => (await s.as(who)(`${club}/entries`)).body.entries;
  const find = async (text: string) => (await see('ann')).find((e: any) => e.entry === text);
  const bob = await find('bob');
  const sample = await find('sample');
  await s.as('ann')(`${club}/entries/${bob.id}`, { value: 4 });
  await s.as('ann')(`${club}/entries/${sample.id}`, { value: 3 });

  // Blocking hides rated entries too.
  await s.as('ann')(`/blocks/${s.ids.bob}`, { blocked: true });
  expect((await see('ann')).map((e: any) => e.entry)).toEqual(['cat', 'sample']);
  expect((await s.as('ann')(club)).body.rows.map((r: any) => r.name)).toEqual(['Example']);

  await s.as('mod')(`${club}/hide`, { entry: bob.id });
  expect((await queue()).hidden[0]).toMatchObject({
    subject: { player: { name: 'Bob' } },
    by: { name: 'Mod' },
  });

  const at = { kind: 'entry', game: 'slam', board: 'club' };
  expect((await report('ann', { ...at, entry: sample.id })).status).toBe(200);
  expect((await report('cat', { ...at, player: '~example-0' })).status).toBe(200);
  const [c] = (await queue()).cases;
  expect(c).toMatchObject({
    count: 2,
    subject: { example: true, player: null, entry: 'sample', hideable: true },
  });
  expect((await act(c.subject.key, 'hide')).status).toBe(200);
  expect(await find('sample')).toBeUndefined();
  expect((await queue()).hidden).toHaveLength(2);
  await act(c.subject.key, 'restore');
  expect(await find('sample')).toBeDefined();
  await s.as('mod')(`${club}/hide`, { entry: sample.id });
  expect((await queue()).hidden).toHaveLength(2);
});

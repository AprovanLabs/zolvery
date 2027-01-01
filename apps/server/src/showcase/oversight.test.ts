import { afterEach, beforeEach, expect, it } from 'vitest';
import { periodKey, platformDay } from 'zolvery/runtime';
import { holds } from '../boards/oversight';
import { BLOCKS, blockedBy } from '../core/app';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import showcase from '.';
import { creative, seeding } from './testing';

const games = {
  rate: creative({ votes: { style: 'rate', entrantsOnly: false, showcase: 3 } }),
  riddle: creative({
    examples: () => [{ entry: 'House riddle', secret: 'dog' }],
    votes: { style: 'play', unit: 'fooled' },
    deal: {
      count: 3,
      secret: (s: any) => `secret ${s.line}`,
      judge: (s: any) => s.dealt.map(() => 1),
    },
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
const { boards, def, ranking, put, judge, past, linkOf, rows } = seeding(() => a);
beforeEach(async () => {
  a = await arena(games, ['ann', 'bo', 'cy', 'di', 'ed'], [moderation, showcase]);
});
afterEach(() => a.close());

const base = '/games/rate/boards/today';
const sheet = async (who: string) => (await a.as(who)(`${base}/entries`)).body;
const target = (entry: string, game = 'rate') => ({ kind: 'entry', game, board: 'today', entry });
const report = (who: string, entry: string, more = {}) =>
  a.as(who)('/reports', { target: target(entry), reason: 'personal', ...more });
const age = () => a.app.store.run('UPDATE players SET created = 0');
const cases = async () => (await a.as('mod')('/moderation')).body.cases;
const row = async (id: string) => (await rows('board_entries')).find((r) => r.id === id);

it('scales the reports needed to hold an entry', () => {
  expect(holds(2.5, 0)).toBe(false);
  expect(holds(3, 10)).toBe(true);
  expect(holds(5, 100)).toBe(false);
  expect(holds(10, 100)).toBe(true);
});

it('keeps a reported entry from its reporter', async () => {
  const e = await put('rate', 'ann', 'Rude');
  expect((await sheet('bo')).entries[0].id).toBe(e);
  expect((await report('bo', e)).status).toBe(200);
  expect((await a.as('bo')(`${base}/entries/${e}`, { value: 1 })).status).toBe(404);
  expect((await sheet('bo')).entries).toEqual([]);
  expect((await sheet('cy')).entries[0].id).toBe(e);

  const day = await past('rate');
  const old = await put('rate', 'ann', 'Old', day);
  const other = await put('rate', 'cy', 'Other', day);
  await judge('rate', old, day, [3, 3]);
  await judge('rate', other, day, [2, 2]);
  await boards().oversight.review([old, other], true);
  await report('bo', old);
  const ids = async (who: string) => (await a.as(who)(base)).body.rows.map((r: any) => r.id);
  expect(await ids('bo')).toEqual([other]);
  expect(await ids('di')).toEqual([old, other]);
  expect((await a.as('bo')(`/entries/${old}`)).status).toBe(404);
  expect((await a.as('bo')(`${base}/showcase`)).body.entries.map((x: any) => x.id)).toEqual([
    other,
  ]);
});

it('holds an entry several people report until a moderator decides', async () => {
  await age();
  await a.app.store.run('UPDATE players SET created = ? WHERE id = ?', Date.now(), a.ids.di);
  const e = await put('rate', 'ann', 'Rude');
  await report('bo', e);
  await report('cy', e);
  // A new account counts half.
  await report('di', e);
  expect((await row(e)).hidden).toBe(0);
  await report('ed', e);
  expect((await sheet('mod')).entries).toEqual([]);
  const mine = await sheet('ann');
  expect(mine).toMatchObject({ own: null, ownHidden: true, ownGone: 'held' });
  expect(mine.ownLink).toContain(e);

  const queue = (await a.as('mod')('/moderation')).body;
  expect(queue.hidden).toEqual([]);
  expect(queue.cases).toHaveLength(1);
  expect(queue.cases[0]).toMatchObject({ count: 4, subject: { held: true, hidden: false } });
  await a.as('mod')(`/moderation/${queue.cases[0].subject.key}`, { action: 'dismiss' });
  expect((await sheet('ann')).own).toBe('Rude');
  expect(await cases()).toEqual([]);
  // Cleared entries stay up, and stay away from those who reported them.
  await report('mod', e);
  expect((await row(e)).hidden).toBe(0);
  expect((await sheet('bo')).entries).toEqual([]);
});

it('lets a moderator hide a held entry', async () => {
  await age();
  const e = await put('rate', 'ann', 'Rude');
  for (const who of ['bo', 'cy', 'di']) await report(who, e);
  const [c] = await cases();
  expect(c.subject.held).toBe(true);
  await a.as('mod')(`/moderation/${c.subject.key}`, { action: 'hide' });
  const queue = (await a.as('mod')('/moderation')).body;
  expect(queue.cases).toEqual([]);
  expect(queue.hidden[0].subject).toMatchObject({ hidden: true });
  expect((await sheet('ann')).ownGone).toBeUndefined();
  expect((await a.as('ann')(`/entries/${e}/withdraw`, {})).status).toBe(409);
});

it('blocks an anonymous author without naming them', async () => {
  const e = await put('rate', 'ann', 'Rude');
  expect((await a.as('ann')('/blocks', { target: target(e) })).status).toBe(403);
  expect((await a.as('bo')('/blocks', { target: { kind: 'player', player: 'x' } })).status).toBe(
    400,
  );
  expect((await a.as('bo')('/blocks', { target: target(e) })).status).toBe(200);
  expect((await report('cy', e, { block: true })).status).toBe(200);
  expect((await sheet('bo')).entries).toEqual([]);
  expect((await sheet('cy')).entries).toEqual([]);

  const [b] = (await a.as('bo')('/blocks')).body;
  expect(b).toMatchObject({ name: 'A player you blocked', anonymous: true });
  expect(b.id).not.toBe(a.ids.ann);
  // Nothing outside boards gives the author away.
  expect((await blockedBy(a.app, a.ids.bo)).size).toBe(0);
  expect(await a.app.services.get(BLOCKS).apart(a.ids.bo, a.ids.ann)).toBe(false);
  await a.as('bo')(`/blocks/${a.ids.ann}`, { blocked: false });
  expect((await a.as('bo')('/blocks')).body).toHaveLength(1);
  await a.as('bo')(`/blocks/${encodeURIComponent(b.id)}`, { blocked: false });
  expect((await a.as('bo')('/blocks')).body).toEqual([]);

  // Results reveal the author.
  await a.app.store.run('UPDATE mod_blocks SET veil = 1');
  expect((await a.as('cy')('/blocks')).body).toMatchObject([{ id: a.ids.ann, name: 'Ann' }]);
  expect((await blockedBy(a.app, a.ids.cy)).has(a.ids.ann)).toBe(true);
});

it('blocks an example on a ballot as it would an author', async () => {
  await put('rate', 'ann', 'Mine', platformDay(), { examples: ['House one', 'House two'] });
  const one = (await sheet('ann')).entries[0].id;
  expect((await a.as('ann')('/blocks', { target: target(one) })).status).toBe(200);
  const two = (await sheet('ann')).entries[0].id;
  expect(two).not.toBe(one);
  expect((await report('ann', two, { block: true })).status).toBe(200);
  expect((await sheet('ann')).entries).toEqual([]);
  expect(await cases()).toHaveLength(1);

  const list = (await a.as('ann')('/blocks')).body;
  expect(list).toMatchObject([
    { name: 'A player you blocked', anonymous: true },
    { name: 'A player you blocked', anonymous: true },
  ]);
  for (const b of list)
    await a.as('ann')(`/blocks/${encodeURIComponent(b.id)}`, { blocked: false });
  expect((await a.as('ann')('/blocks')).body).toEqual([]);
  expect((await sheet('ann')).entries.map((e: any) => e.id)).toEqual([one]);

  // Results name examples, and the block leaves the list.
  await a.as('ann')('/blocks', { target: target(one) });
  await a.app.store.run("UPDATE board_reactions SET value = 1 WHERE kind = 'blocked'");
  expect((await a.as('ann')('/blocks')).body).toEqual([]);
  expect((await sheet('ann')).entries).toEqual([]);
});

it('lets authors withdraw their entries for good', async () => {
  await a.play('ann', 'riddle', ['enter', 'Whiskers']);
  const link = await linkOf('riddle', 'ann');
  const e = (await boards().sharing.idOf('riddle', await def('riddle'), a.ids.ann, platformDay()))!;
  const c = (await a.as('bo')('/matches', { game: 'riddle', challenge: link })).body;
  await a.as('cy')('/reports', { target: target(e, 'riddle'), reason: 'spam' });

  expect((await a.as(null)(`/entries/${link}/withdraw`, {})).status).toBe(401);
  expect((await a.as('bo')(`/entries/${link}/withdraw`, {})).status).toBe(404);
  expect((await a.as('ann')(`/entries/${link}/withdraw`, {})).status).toBe(200);
  expect((await a.as('ann')(`/entries/${link}/withdraw`, {})).status).toBe(200);
  expect(await row(e)).toMatchObject({ entry: 'null', secret: null, share_key: null });
  expect((await a.as('bo')(`/entries/${link}`)).status).toBe(404);
  expect((await a.as('bo')(`/matches/${c.id}`)).status).toBe(404);
  expect(await cases()).toEqual([]);
  expect((await a.as('ann')('/games/riddle/boards/today/entries')).body).toMatchObject({
    own: null,
    ownHidden: true,
    ownGone: 'withdrawn',
  });
  const board = await def('riddle');
  await expect(boards().hide('riddle', board, a.ids.ann, false)).rejects.toThrow();
  // The place in the round stays used.
  await put('riddle', 'ann', 'Again');
  expect((await rows('board_entries')).filter((r) => r.player === a.ids.ann)).toHaveLength(1);
});

it('removes a hidden player’s votes from open rounds', async () => {
  const e = await put('rate', 'ann', 'Now');
  await sheet('bo');
  await a.as('bo')(`${base}/entries/${e}`, { value: 3 });
  await sheet('cy');
  await a.as('cy')(`${base}/entries/${e}`, { value: 1 });
  const day = await past('rate');
  const old = await put('rate', 'ann', 'Then', day);
  await a.app.store.run(
    'INSERT INTO board_votes (entry, voter, value, at) VALUES (?, ?, 2, ?)',
    old,
    a.ids.bo,
    Date.now(),
  );
  // A judgment still waiting to be counted goes too.
  const board = await def('riddle');
  const period = periodKey('day', platformDay())!;
  const r = await put('riddle', 'ann', 'Riddle');
  await ranking().apply({
    game: 'riddle',
    board,
    period,
    match: 'm',
    durationMs: 0,
    dealtFrom: period,
    entries: [
      {
        board: 'today',
        seat: 0,
        kind: 'votes',
        entry: null,
        player: a.ids.bo,
        dealing: [r],
        judged: [1],
      },
    ],
  });

  const act = { target: { kind: 'player', player: a.ids.bo }, hidden: true };
  expect((await a.as('mod')('/moderation/act', act)).status).toBe(200);
  await ranking().settle();
  expect(await row(e)).toMatchObject({ votes: 1, total: 1 });
  expect(await row(r)).toMatchObject({ votes: 0 });
  expect((await rows('board_votes')).filter((v) => v.voter === a.ids.bo)).toMatchObject([
    { entry: old },
  ]);
});

it('pauses entries and judging in one game', async () => {
  const e = await put('rate', 'ann', 'Now');
  const link = await linkOf('rate', 'ann');
  const m = await a.play('cy', 'rate');
  expect((await a.as('bo')('/games/rate/pause', { paused: true })).status).toBe(403);
  expect((await a.as('mod')('/games/rate/pause', { paused: true })).status).toBe(200);
  expect((await a.as('mod')('/showcase/review')).body.games).toMatchObject([
    { game: 'rate', paused: true },
    { game: 'riddle', paused: false },
  ]);
  expect(await sheet('bo')).toMatchObject({ paused: true, open: false, entries: [] });
  expect((await a.as('bo')('/games/rate/boards')).body[0].paused).toBe(true);
  expect((await a.as('bo')(`${base}/entries/${e}`, { value: 1 })).status).toBe(409);
  expect((await a.as('bo')(`/entries/${link}`)).status).toBe(404);
  expect((await a.as('ann')(`/entries/${link}`)).status).toBe(200);
  await a.as('cy')(`/matches/${m.id}/moves`, { move: ['enter', 'Late'], seq: 0 });
  expect((await sheet('cy')).own).toBeNull();

  await a.as('mod')('/games/rate/pause', { paused: false });
  expect((await sheet('bo')).entries[0].id).toBe(e);
  await a.play('di', 'rate', ['enter', 'Back']);
  expect((await sheet('di')).own).toBe('Back');
});

it('shows moderators every entry of a round', async () => {
  await a.play('ann', 'rate', ['enter', 'One']);
  const two = await put('rate', 'bo', 'Two');
  const three = await put('rate', 'cy', 'Three');
  await report('di', two);
  await boards().hide('rate', await def('rate'), a.ids.cy, true);
  await boards().oversight.review([two], false);
  expect((await a.as('ann')(`${base}/sheet`)).status).toBe(403);
  const got = (await a.as('mod')(`${base}/sheet`)).body;
  expect(got).toMatchObject({ day: platformDay(), prompt: 'A prompt' });
  expect(got.entries).toHaveLength(3);
  expect(got.entries[0]).toMatchObject({ id: two, author: 'Bo', reports: 1, shown: false });
  expect(got.entries.find((x: any) => x.id === three).state).toBe('hidden');
  expect((await a.as('mod')(`${base}/sheet?day=${await past('rate')}`)).body.entries).toEqual([]);
});

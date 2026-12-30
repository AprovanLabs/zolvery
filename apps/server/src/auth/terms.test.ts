import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type Action,
  type Actor,
  can,
  needsTerms,
  offered,
  SHARING,
  TERMS_VERSION,
  termsText,
} from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { signIn } from './testing';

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
    crowd: { title: 'Crowd', entry: (s) => s.line, votes: { range: [1, 5], perPlayer: 5 } },
  },
});
const race = defineGame({
  name: 'Race',
  seats: [2, 3],
  setup: () => ({ turn: 0 }),
  turn: (s) => s.turn,
  moves: {
    go(s) {
      s.turn = 1 - s.turn;
    },
  },
});

let s: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  s = await arena({ slam: game, race }, ['ann', 'bob'], [tables, moderation]);
});
afterEach(() => s.close());

/** Makes it look as though the player accepted an earlier version. */
const outdate = (who: string) =>
  s.app.store.run('UPDATE players SET terms = -1 WHERE id = ?', s.ids[who]);
const refused = { status: 403, body: { code: 'terms' } };
const accept = (who: string, version: unknown = TERMS_VERSION) =>
  s.as(who)('/account/terms', { version });

it('raises the version when the text changes', () => {
  // After editing the terms, raise TERMS_VERSION and record the new hash here.
  const known: Record<number, string> = { 1: 'ffecf9d4be4f' };
  const hash = createHash('sha256').update(JSON.stringify(termsText())).digest('hex').slice(0, 12);
  expect(hash).toBe(known[TERMS_VERSION]);
});

it('includes facts only once they are supplied', () => {
  const bare = JSON.stringify(termsText({ operator: null, minimumAge: null, governingLaw: null }));
  expect(bare).not.toMatch(/null|undefined|governed/);
  const full = JSON.stringify(
    termsText({ operator: 'Example Co', minimumAge: 16, governingLaw: 'Exampleland' }),
  );
  for (const part of ['Example Co', 'at least 16', 'laws of Exampleland'])
    expect(full).toContain(part);
});

it('gates sharing in can() and leaves safety and account actions open', () => {
  const me: Actor = { id: 'a', name: 'A', maker: true, moderator: false, terms: { version: 1 } };
  const mine = { ownerId: 'a' };
  for (const action of SHARING) {
    const r = action === 'vote.cast' ? {} : mine;
    expect([action, can(me, action, r), needsTerms(me, action, r)]).toEqual([action, false, true]);
    expect(offered(me, action, r)).toBe(true);
    expect(can({ ...me, terms: undefined }, action, r)).toBe(true);
  }
  const open: Action[] = ['account.edit', 'game.play', 'game.delete', 'table.leave', 'ai.report'];
  for (const action of open) expect(can(me, action, mine)).toBe(true);
  expect(can(me, 'player.report', { ownerId: 'b' })).toBe(true);
  expect(can(me, 'player.block', { ownerId: 'b' })).toBe(true);
  // Someone refused anyway isn't asked for the terms.
  expect(needsTerms({ ...me, hidden: true }, 'game.rank')).toBe(false);
  expect(needsTerms({ ...me, scope: 'drafts' }, 'game.publish', mine)).toBe(false);
  expect(needsTerms({ ...me, scope: 'publish' }, 'game.publish', mine)).toBe(true);
});

it('asks new players to accept the current version', async () => {
  const p = await signIn(s, 'new', { terms: false });
  expect(p.actor.terms).toEqual({ version: TERMS_VERSION });
  s.cookies.new = p.cookie;
  expect(await s.as('new')('/account/name', { name: 'Newbie' })).toMatchObject(refused);
  expect((await s.as(null)('/account/terms', { version: TERMS_VERSION })).status).toBe(401);
  expect((await accept('new', 'yes')).status).toBe(400);
  expect((await accept('new', TERMS_VERSION + 1)).status).toBe(409);
  expect((await accept('new')).status).toBe(200);
  expect((await s.as('new')('/session')).body.actor.terms).toBeUndefined();
  expect((await s.as('new')('/account/name', { name: 'Newbie' })).status).toBe(200);
});

it('refuses every way of sharing until changed terms are accepted', async () => {
  await s.play('bob', 'slam', ['enter', 'hello']);
  const [entry] = (await s.as('ann')('/games/slam/boards/crowd/entries')).body.entries;
  const vote = () => s.as('ann')(`/games/slam/boards/crowd/entries/${entry.id}`, { value: 4 });
  const match = await s.play('ann', 'slam');
  const move = () => s.as('ann')(`/matches/${match.id}/moves`, { move: ['enter', 'hi'], seq: 0 });
  const table = (await s.as('ann')('/tables', { game: 'race' })).body;

  outdate('ann');
  outdate('maker');
  expect((await s.as('ann')('/session')).body.actor.terms).toEqual({
    version: TERMS_VERSION,
    again: true,
  });
  expect(await s.as('ann')('/matches', { game: 'slam' })).toMatchObject(refused);
  expect(await move()).toMatchObject(refused);
  expect(await vote()).toMatchObject(refused);
  expect(await s.as('ann')('/tables', { game: 'race' })).toMatchObject(refused);
  expect(await s.as('ann')(`/tables/${table.id}/start`, {})).toMatchObject(refused);
  expect(await s.as('ann')('/account/name', { name: 'Annie' })).toMatchObject(refused);
  const content = `/games/slam/content/${platformDay()}`;
  expect(await s.as('maker')(content, { content: 1 }, 'PUT')).toMatchObject(refused);

  // Reading, leaving, and reporting still work.
  expect((await s.as('ann')(`/matches/${match.id}`)).status).toBe(200);
  expect((await s.as('maker')('/games/slam/content')).status).toBe(200);
  expect((await s.as('ann')(`/tables/${table.id}/leave`, {})).status).toBe(200);
  const target = { kind: 'player', player: s.ids.bob };
  expect((await s.as('ann')('/reports', { target, reason: 'spam' })).status).toBe(200);

  await accept('ann');
  expect((await vote()).status).toBe(200);
  expect((await move()).body.ok).toBe(true);
});

it('lets a player delete their account without accepting', async () => {
  outdate('ann');
  await s.remove('ann');
});

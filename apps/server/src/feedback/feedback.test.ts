import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Actor, can, FEEDBACK, type FeedbackList, GUEST } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import feedback from '.';
import { jpegSize } from './jpeg';

const game = defineGame({ name: 'Quick', setup: () => ({}), moves: { go() {} } });
const limits = { ...BUDGET.feedback };

let s: Awaited<ReturnType<typeof arena>>;
afterEach(async () => {
  Object.assign(BUDGET.feedback, limits);
  await s?.close();
});

/** The outline of a JPEG: start, frame header, filler, end. */
const jpeg = (w = 40, h = 30, fill = 0, pad = 8) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]),
    Buffer.from([0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]),
    Buffer.alloc(pad, fill),
    Buffer.from([0xff, 0xd9]),
  ]);
const b64 = (b: Buffer) => b.toString('base64');

async function start(limitClients = false) {
  const pub = fakePublishing();
  s = await arena({ own: game, theirs: game }, ['ann'], [pub.feature, feedback], {}, limitClients);
  const own = (await s.app.catalog.get('own'))!;
  own.ownerId = null;
  const msg = (more: object = {}) => ({
    text: 'The board is cut off',
    version: own.version,
    viewport: { width: 390, height: 844, scale: 3 },
    ...more,
  });
  const send = (who: string | null, more?: object, slug = 'own') =>
    s.as(who)(`/games/${slug}/feedback`, msg(more));
  const list = async (q = '') => (await s.as('mod')(`/feedback${q}`)).body as FeedbackList;
  const files = () => {
    const dir = join(s.app.config.dataDir, 'feedback');
    return existsSync(dir)
      ? readdirSync(dir, { recursive: true }).filter((f) => String(f).length > 64)
      : [];
  };
  return { pub, own, send, list, files };
}

it('takes feedback about first-party games only', async () => {
  const { send } = await start();
  const ann: Actor = { id: 'a', name: 'A', maker: false, moderator: false };
  const guest: Actor = { ...ann, guest: { until: 1 } };
  for (const a of [GUEST, ann, guest]) {
    expect(can(a, 'game.feedback', { ownerId: null })).toBe(true);
    expect(can(a, 'game.feedback', { ownerId: 'a' })).toBe(false);
    expect(can(a, 'game.feedback')).toBe(false);
  }
  expect(can({ ...ann, hidden: true }, 'game.feedback', { ownerId: null })).toBe(false);
  expect((await send('ann', {}, 'theirs')).status).toBe(403);
  expect((await send(null, {}, 'theirs')).status).toBe(401);
  expect((await send('ann', {}, 'nope')).status).toBe(404);
  await s.app.services.get(PLAYERS).setHidden(s.ids.ann, true);
  expect((await send('ann')).status).toBe(403);
});

it('stores feedback for moderators alone', async () => {
  const { own, send, list, files } = await start();
  expect((await send('ann', { text: '  Nice\r\ngame ', shot: b64(jpeg()) })).status).toBe(200);
  const old = 'f'.repeat(32);
  expect((await send(null, { version: old })).status).toBe(200);

  expect((await s.as('ann')('/feedback')).status).toBe(403);
  expect((await s.as(null)('/feedback')).status).toBe(401);
  const { items, total, more } = await list();
  expect([total, more]).toEqual([2, null]);
  expect(items[0]).toMatchObject({ version: old, current: false, by: null, shot: null });
  expect(items[1]).toMatchObject({
    game: { slug: 'own', name: 'Quick' },
    version: own.version,
    current: true,
    viewport: { width: 390, height: 844, scale: 3 },
    text: 'Nice\ngame',
    by: { id: s.ids.ann, name: 'Ann' },
  });

  const get = (who: string) =>
    fetch(s.url + items[1].shot, { headers: { cookie: s.cookies[who] } });
  expect((await get('ann')).status).toBe(403);
  const res = await get('mod');
  expect(res.headers.get('content-type')).toBe('image/jpeg');
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg());

  expect((await s.as('ann')(`/feedback/${items[1].id}/delete`, {})).status).toBe(403);
  expect((await s.as('mod')(`/feedback/${items[1].id}/delete`, {})).status).toBe(200);
  expect((await list()).total).toBe(1);
  expect(files()).toHaveLength(0);
});

it('refuses bad and oversized feedback', async () => {
  const { pub, send, list } = await start();
  const theirs = 'e'.repeat(32);
  pub.releases.set(theirs, { slug: 'theirs', number: 1 });
  for (const bad of [
    { text: '   ' },
    { text: 5 },
    { text: 'x'.repeat(FEEDBACK.textMax + 1) },
    { version: 'v1' },
    { version: theirs },
    { viewport: null },
    { viewport: { width: 0, height: 10, scale: 1 } },
    { viewport: { width: 10, height: 10, scale: 'x' } },
    { shot: b64(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')) },
    { shot: 7 },
  ])
    expect((await send('ann', bad)).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
  expect((await send('ann', { shot: b64(jpeg(FEEDBACK.shotSide + 1, 10)) })).status).toBe(413);
  expect((await send('ann', { shot: b64(jpeg(10, 10, 0, FEEDBACK.shotBytes)) })).status).toBe(413);
  expect((await send('ann', { shot: 'A'.repeat(limits.bodyBytes) })).status).toBe(413);
  expect((await list()).total).toBe(0);
  expect(jpegSize(jpeg(300, 200))).toEqual({ width: 300, height: 200 });
  expect(jpegSize(jpeg().subarray(0, 20))).toBeNull();
});

it('limits how much feedback arrives', async () => {
  const { send } = await start();
  Object.assign(BUDGET.feedback, { perPlayerDay: 2, anonymousPerDay: 1, perDay: 4 });
  expect((await send(null)).status).toBe(200);
  expect((await send(null)).status).toBe(429);
  expect((await send('ann')).status).toBe(200);
  expect((await send('ann')).status).toBe(200);
  expect((await send('ann')).status).toBe(429);
  expect((await send('mod')).status).toBe(200);
  expect((await send('mod')).status).toBe(429);
});

it('limits feedback from one address', async () => {
  const { send } = await start(true);
  for (let i = 0; i < limits.perClientHour; i++) expect((await send(null)).status).toBe(200);
  expect((await send(null)).status).toBe(429);
});

it('pages through feedback and drops the oldest', async () => {
  const { send, list, files } = await start();
  Object.assign(BUDGET.feedback, { page: 2, kept: 3 });
  for (let i = 0; i < 4; i++) await send('ann', { text: `n${i}`, shot: b64(jpeg(9, 9, i)) });
  const first = await list();
  expect(first.items.map((f) => f.text)).toEqual(['n3', 'n2']);
  expect(first.total).toBe(3);
  const rest = await list(`?before=${first.more}`);
  expect([rest.items.map((f) => f.text), rest.more]).toEqual([['n1'], null]);
  expect(files()).toHaveLength(3);

  BUDGET.feedback.keptBytes = jpeg().length * 2;
  await s.app.store.run('UPDATE feedback SET at = 0 WHERE text = ?', 'n3');
  await send('ann', { text: 'n4', shot: b64(jpeg(9, 9, 4)) });
  expect((await list()).items.map((f) => f.text)).toEqual(['n4', 'n2']);
  expect((await list()).total).toBe(2);
  expect(files()).toHaveLength(2);
});

it('deletes feedback with its sender or its game', async () => {
  const { pub, send, list, files } = await start();
  await send('ann', { shot: b64(jpeg()) });
  await send(null, { shot: b64(jpeg()) });
  await send('ann', { shot: b64(jpeg(9, 9)) });
  await s.remove('ann');
  expect((await list()).total).toBe(1);
  await expect.poll(() => files().length).toBe(1);
  await pub.retire('own');
  expect((await list()).total).toBe(0);
  await expect.poll(() => files().length).toBe(0);
});

it('records reported mistakes with the day played', async () => {
  const { send, list } = await start();
  const daily = defineGame({
    name: 'Daily',
    daily: { content: () => 'x' },
    setup: () => ({}),
    moves: { go() {} },
  } as any);
  const g = await s.publish('daily', daily);
  g.ownerId = null;
  const m = await s.play('ann', 'daily');
  await send('ann');
  const report = (who: string | null) =>
    send(who, { version: g.version, mistake: { match: m.id } }, 'daily');
  expect((await report('ann')).status).toBe(200);
  expect((await report('mod')).status).toBe(200);
  expect((await send('ann', { mistake: 'yes' })).status).toBe(400);
  const only = await list('?mistakes=1');
  expect(only.total).toBe(2);
  expect(only.items.map((i) => i.mistake)).toEqual([{ day: null }, { day: platformDay() }]);
  expect((await list()).items[2].mistake).toBeUndefined();
});

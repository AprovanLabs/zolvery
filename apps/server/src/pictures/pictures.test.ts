import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type ModerationQueue, PICTURE, picturePath, TERMS_VERSION } from 'zolvery/platform';
import { cookieFrom, rewrite, signIn } from '../auth/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { decodeSquare, encodeSquare, pngChunk } from '../core/png';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { rally } from '../tables/testing';
import pictures from '.';
import { PICTURES, PIXELS_SIDE } from './service';

const limits = { ...BUDGET.pictures };
let s: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  s = await arena({ rally }, ['ann', 'bob'], [tables, moderation, pictures]);
});
afterEach(async () => {
  Object.assign(BUDGET.pictures, limits);
  await s.close();
});

const SIDE = PICTURE.side;
const flat = (v = 90) => Buffer.alloc(SIDE * SIDE * 3, v);
const b64 = (v = 90) => encodeSquare(flat(v), SIDE).toString('base64');
const put = (who: string | null, image: unknown = b64()) =>
  s.as(who)('/account/picture', { image });
const add = async (who: string, v = 90): Promise<string> => {
  const r = await put(who, b64(v));
  expect(r.status).toBe(200);
  return r.body.picture;
};
const seen = async (who: string | null) =>
  (await s.as(who)(`/pictures?players=${s.ids.ann},${s.ids.bob}`)).body;
const get = (id: string, who?: string) =>
  fetch(s.url + picturePath(id), { headers: who ? { cookie: s.cookies[who] } : {} });
const files = () => {
  const dir = join(s.app.config.dataDir, 'pictures');
  return existsSync(dir)
    ? readdirSync(dir, { recursive: true }).filter((f) => String(f).length > 64)
    : [];
};
const fileOf = (hash: string) => join(s.app.config.dataDir, 'pictures', hash.slice(0, 2), hash);
const small = (side: number) => Buffer.alloc(side * side * 3, 90);

it('adds, replaces, and removes a picture', async () => {
  expect((await s.as('ann')('/account/picture')).body).toEqual({ picture: null });
  const first = await add('ann');
  expect(await seen(null)).toEqual({ [s.ids.ann]: first });
  const res = await get(first);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(decodeSquare(Buffer.from(await res.arrayBuffer()), SIDE)).toEqual(flat());

  const second = await add('ann', 200);
  expect(second).not.toBe(first);
  expect((await get(first)).status).toBe(404);
  // The PNG and the pixels kept for drawing.
  expect(files()).toHaveLength(2);

  expect((await s.as('ann')('/account/picture/remove', {})).body).toEqual({ picture: null });
  expect(await seen(null)).toEqual({});
  expect(files()).toHaveLength(0);
});

it('keeps a shared file until nobody uses it', async () => {
  await add('ann');
  const bobs = await add('bob');
  await s.as('ann')('/account/picture/remove', {});
  expect((await get(bobs)).status).toBe(200);
  expect(await s.app.services.get(PICTURES).pixels(bobs)).not.toBeNull();
});

it('strips metadata and trailing bytes', async () => {
  const clean = encodeSquare(flat(), SIDE);
  const dirty = Buffer.concat([
    clean.subarray(0, 33),
    pngChunk('tEXt', Buffer.from('Location\0secret')),
    pngChunk('eXIf', Buffer.from('secret')),
    clean.subarray(33),
    Buffer.from('secret'),
  ]);
  const { body } = await put('ann', dirty.toString('base64'));
  const stored = Buffer.from(await (await get(body.picture)).arrayBuffer());
  expect(stored).toEqual(clean);
  const { pixels } = (await s.app.store.get<{ pixels: string }>('SELECT pixels FROM pictures'))!;
  expect(inflateSync(readFileSync(fileOf(pixels))).includes('secret')).toBe(false);
});

it('refuses bad uploads', async () => {
  expect((await put('ann', 5)).status).toBe(400);
  expect((await put('ann', Buffer.from('<svg/>').toString('base64'))).status).toBe(400);
  const small = encodeSquare(Buffer.alloc(300), 10).toString('base64');
  expect((await put('ann', small)).status).toBe(400);
  expect((await put('ann', Buffer.alloc(PICTURE.bytes + 10).toString('base64'))).status).toBe(413);
  const many = Array(PICTURE.batch + 1)
    .fill('x')
    .join(',');
  expect((await s.as(null)(`/pictures?players=${many}`)).status).toBe(400);
  expect(files()).toHaveLength(0);
});

it('needs an account and the terms to add, but not to remove', async () => {
  expect((await put(null)).status).toBe(401);
  const late = await signIn(s, 'late', { terms: false });
  s.cookies.late = late.cookie;
  expect(await put('late')).toMatchObject({ status: 403, body: { code: 'terms' } });

  const res = await fetch(`${s.url}/api/tables/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ game: 'rally', name: 'gus', terms: TERMS_VERSION }),
  });
  s.cookies.gus = cookieFrom(res, 'session')!;
  expect((await put('gus')).status).toBe(403);

  await add('ann');
  await rewrite(s, 'UPDATE players SET terms = -1 WHERE id = ?', s.ids.ann);
  expect((await put('ann')).body.code).toBe('terms');
  expect((await s.as('ann')('/account/picture/remove', {})).status).toBe(200);
});

it('limits uploads and storage', async () => {
  await add('bob');
  BUDGET.pictures.keptBytes = 1;
  expect((await put('ann')).status).toBe(503);
  await add('bob', 10);
  BUDGET.pictures.keptBytes = limits.keptBytes;
  for (let i = 2; i < limits.perHour; i++) await add('bob', i);
  expect((await put('bob')).status).toBe(429);
});

it('deletes the picture with the account', async () => {
  const id = await add('ann');
  await s.remove('ann');
  expect((await get(id)).status).toBe(404);
  await expect.poll(() => files().length).toBe(0);
});

it('gives other features the public picture and its pixels', async () => {
  const svc = s.app.services.get(PICTURES);
  expect(await svc.of(s.ids.ann)).toBeNull();
  const id = await add('ann');
  expect(await svc.of(s.ids.ann)).toBe(id);
  // Read from the copy stored at upload, without the PNG.
  const { blob, bytes } = (await s.app.store.get<{ blob: string; bytes: number }>(
    'SELECT blob, bytes FROM pictures',
  ))!;
  expect(bytes).toBeGreaterThan(readFileSync(fileOf(blob)).length);
  rmSync(fileOf(blob));
  expect(await svc.pixels(id)).toEqual(small(PIXELS_SIDE));
  expect(await svc.pixels(id, 60)).toEqual(small(60));

  const next = await add('ann', 90);
  expect(await svc.pixels(id)).toBeNull();
  await s.app.services.get(PLAYERS).setHidden(s.ids.ann, true);
  expect(await svc.of(s.ids.ann)).toBeNull();
  expect(await svc.pixels(next)).toBeNull();
  expect(await seen('bob')).toEqual({});
  expect((await get(next)).status).toBe(404);
  expect((await get(next, 'mod')).status).toBe(200);
  expect((await put('ann')).status).toBe(403);
});

it('keeps pictures from those who blocked their owner', async () => {
  const id = await add('ann');
  await s.as('bob')(`/blocks/${s.ids.ann}`, { blocked: true });
  expect(await seen('bob')).toEqual({});
  expect((await get(id, 'bob')).status).toBe(404);
  expect(await seen(null)).toEqual({ [s.ids.ann]: id });
});

it('takes reports and lets moderators remove and restore', async () => {
  const id = await add('ann');
  const target = { kind: 'picture', picture: id };
  const report = (who: string) => s.as(who)('/reports', { target, reason: 'offensive' });
  const queue = async () => (await s.as('mod')('/moderation')).body as ModerationQueue;
  expect((await report('ann')).status).toBe(403);
  expect((await report('bob')).status).toBe(200);
  const [{ subject }] = (await queue()).cases;
  expect(subject).toMatchObject({
    kind: 'picture',
    title: 'Ann',
    picture: id,
    player: { id: s.ids.ann },
    hideable: true,
  });

  await s.as('mod')(`/moderation/${subject.key}`, { action: 'hide' });
  expect(await seen('bob')).toEqual({});
  expect(await seen('ann')).toEqual({});
  expect((await get(id, 'bob')).status).toBe(404);
  expect((await get(id, 'mod')).status).toBe(200);
  expect((await report('bob')).status).toBe(404);
  expect((await s.as('ann')('/account/picture')).body).toEqual({ picture: null, removed: true });
  expect((await put('ann', b64(5))).status).toBe(403);
  expect((await queue()).hidden[0].subject.picture).toBe(id);

  await s.as('mod')(`/moderation/${subject.key}`, { action: 'restore' });
  expect(await seen('bob')).toEqual({ [s.ids.ann]: id });

  await s.as('mod')('/moderation/act', { target, hidden: true });
  await s.as('ann')('/account/picture/remove', {});
  expect(files()).toHaveLength(0);
  expect((await put('ann')).status).toBe(403);
  expect((await queue()).hidden[0].subject).toMatchObject({ hidden: true, gone: false });
  await s.as('mod')(`/moderation/${subject.key}`, { action: 'restore' });
  expect((await queue()).hidden).toEqual([]);
  await add('ann');
});

it('marks a report about a replaced picture as gone', async () => {
  const id = await add('ann');
  await s.as('bob')('/reports', { target: { kind: 'picture', picture: id }, reason: 'spam' });
  const next = await add('ann', 20);
  const [{ subject }] = ((await s.as('mod')('/moderation')).body as ModerationQueue).cases;
  expect(subject).toMatchObject({ gone: true, hideable: false });
  expect((await s.as('mod')(`/moderation/${subject.key}`, { action: 'hide' })).status).toBe(404);
  expect(await seen(null)).toEqual({ [s.ids.ann]: next });
});

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createGuest, defineGame } from 'zolvery/guest';
import { dayRef } from 'zolvery/platform';
import { addDays, directRules, platformDay } from 'zolvery/runtime';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { builtCatalog } from '../core/catalog';
import { testServer } from '../core/testing';
import matches from '.';
import { MATCHES } from './service';

const version = 'd'.repeat(32);
const today = platformDay();
const tomorrow = addDays(today, 1);
const data: Record<string, unknown> = {
  'sets/one': { answer: 'any' },
  [`daily/${today}`]: { answer: 'today' },
  [`daily/${tomorrow}`]: { answer: 'tomorrow' },
};
const game = defineGame({
  name: 'Quiz',
  daily: { optional: true },
  data: true,
  setup: ({ content }) => ({ answer: content.answer as string }),
  moves: { done() {} },
  view: () => ({}),
});

let dir: string;
let s: Awaited<ReturnType<typeof testServer>>;
let player: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'zolvery-data-'));
  const at = join(dir, version);
  await mkdir(join(at, 'data', 'sets'), { recursive: true });
  await mkdir(join(at, 'data', 'daily'));
  for (const [k, v] of Object.entries(data))
    await writeFile(join(at, 'data', `${k}.json`), JSON.stringify(v));
  await writeFile(join(at, 'data.json'), JSON.stringify({ 'sets/one': data['sets/one'] }));
  await writeFile(join(at, 'rules.js'), version);
  const manifest = await directRules(game).call('describe', {});
  await writeFile(
    join(dir, 'index.json'),
    JSON.stringify([
      {
        slug: 'quiz',
        version,
        author: 'Zolvery',
        ownerId: null,
        icon: null,
        iconType: null,
        manifest,
        frame: `/f/${version}`,
        frameHeaders: {},
        rules: `/g/${version}/rules.js`,
        guide: null,
        data: true,
      },
    ]),
  );
  const guest = createGuest(game, Object.keys(data).sort());
  s = await testServer([auth, matches, boards], {
    catalog: await builtCatalog(dir, null),
    executor: { run: (_, [op, input]) => JSON.parse(JSON.stringify(guest(op as any, input))) },
  });
  player = (await signIn(s, 'ann', { name: 'Ann' })).id;
});
afterAll(async () => {
  await s.close();
  await rm(dir, { recursive: true, force: true });
});

it('serves data files, and dated ones from their day on', async () => {
  expect((await s.call('/api/games/quiz')).body.data).toBe(true);
  const res = await fetch(`${s.url}/g/${version}/data/sets/one`);
  expect(res.headers.get('cache-control')).toMatch(/public.*immutable/);
  expect(await res.json()).toEqual({ answer: 'any' });
  expect((await s.call(`/g/${version}/data.json`)).body).toEqual({ 'sets/one': data['sets/one'] });
  expect((await s.call(`/g/${version}/data/daily/${today}`)).body).toEqual({ answer: 'today' });
  for (const key of [`daily/${tomorrow}`, 'none', '..%2F..%2Findex', 'sets/..%2F..%2F..%2Findex'])
    expect((await s.call(`/g/${version}/data/${key}`)).status).toBe(404);
});

it('starts matches with loaded data, after uploaded content', async () => {
  const m = s.app.services.get(MATCHES);
  const detail = (await s.app.catalog.get('quiz'))!;
  const seats = [{ player, name: 'Ann' }];
  const daily = await m.create({ game: detail, seats, daily: true });
  expect(daily.match?.content).toEqual({ answer: 'today' });
  const other = await m.create({ game: detail, seats, daily: false, ranked: false });
  expect(other.match?.content).toEqual({ answer: 'any' });
  expect((await m.trial(detail, tomorrow)).content).toEqual({ answer: 'tomorrow' });
  await m.content.set(detail, tomorrow, { answer: 'private' });
  expect(await m.series.find(detail, dayRef('quiz', tomorrow))).toEqual({
    content: { answer: 'private' },
  });
});

import { expect, request, test } from '@playwright/test';
import { turnPath } from 'zolvery/platform';
import { cleanUp, maker, release, signIn, source, unique } from './people';

const tag = (html: string, key: string) =>
  new RegExp(`property="${key}" content="([^"]*)"`).exec(html)?.[1] ?? '';

test('a shared turn shows the board and opens the table', async ({
  page,
  request: api,
  baseURL,
}) => {
  const [ada, bo] = [unique('ada'), unique('bo')];
  const other = await request.newContext({ baseURL });
  await signIn(page.request, ada);
  await signIn(other, bo);
  const post = async (who: typeof api, path: string, data: object = {}) =>
    (await who.post(`/api${path}`, { data })).json();
  const t = await post(page.request, '/tables', { game: 'tic-tac-toe', pace: 'unhurried' });
  const on = await post(other, `/tables/${t.id}/join`);
  const mover = on.match.observation.turn[0] === on.match.observation.me ? other : page.request;
  const r = await post(mover, `/matches/${on.match.id}/moves`, { move: ['mark', 4], seq: 0 });
  expect(r.ok).toBe(true);

  const path = turnPath(t.id, on.match.id, 1);
  const html = await (await api.get(path)).text();
  expect(tag(html, 'og:title')).toBe(`${mover === other ? ada : bo}&#39;s turn in Tic Tac Toe`);
  const image = tag(html, 'og:image');
  expect(image).toContain(`/preview/table/${t.id}/`);
  await page.goto(image);
  expect(await page.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200);

  await page.goto(path);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await other.dispose();
});

test('games have pictures and private games stay private', async ({
  page,
  request: api,
  baseURL,
}) => {
  const html = await (await api.get('/play/tic-tac-toe')).text();
  expect(tag(html, 'og:image')).toContain('/preview/game/');
  expect((await api.get(tag(html, 'og:image'))).headers()['content-type']).toBe('image/png');

  await maker(page, baseURL!);
  const g = await release(page, { 'game.tsx': source('Quiet Corner') });
  const hidden = await (await page.request.get(`/play/${g.slug}`)).text();
  expect(tag(hidden, 'og:title')).toBe('Zolvery');
  expect(hidden).not.toContain('Quiet Corner');
  await cleanUp(page);
});

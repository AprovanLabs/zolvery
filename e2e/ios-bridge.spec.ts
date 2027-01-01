import { existsSync, readFileSync } from 'node:fs';
import { expect, type Page, request, test } from '@playwright/test';
import { signIn, unique } from './people';

// The script the iOS app injects (apps/ios/Shared/bridge.js) depends on how the
// site talks to the server. This keeps the two in step.
const script = 'apps/ios/Shared/bridge.js';
const bridge = existsSync(script) ? readFileSync(script, 'utf8') : '';
test.skip(!bridge, 'The iOS app no longer injects this script');

type Heard = { type: string; [k: string]: any };

async function host(page: Page, origin: string, chat = true) {
  const heard: Heard[] = [];
  await page.exposeFunction('__heard', (s: string) => void heard.push(JSON.parse(s)));
  await page.addInitScript(
    `window.__zolveryHost = ${JSON.stringify({ origin, chat })};
     window.webkit = { messageHandlers: { zolvery: { postMessage: (s) => window.__heard(s) } } };
     ${bridge}`,
  );
  const find = (ok: (h: Heard) => boolean) =>
    expect.poll(() => heard.find(ok) ?? null).not.toBeNull();
  return { heard, find };
}

const cell = (page: Page, col: number) =>
  page.frameLocator('iframe').getByRole('button', { name: new RegExp(`^Column ${col}, row 1,`) });

test('tells the iOS app where a table stands @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { heard, find } = await host(page, baseURL!);
  await signIn(page.request, unique('ada'));
  const bo = await request.newContext({ baseURL });
  await signIn(bo, unique('bo'));

  const open = await page.request.post('/api/tables', {
    data: { game: 'four-in-a-row', casual: true, direct: false, pace: 'unhurried' },
  });
  expect(open.ok()).toBe(true);
  const { id } = await open.json();
  await page.goto(`/table/${id}`);
  await find((h) => h.type === 'route' && h.path === `/table/${id}`);
  await find((h) => h.type === 'session' && !!h.id);
  await find((h) => h.type === 'table' && h.table.status === 'waiting');

  // Only the socket can bring this.
  await bo.post(`/api/tables/${id}/join`, { data: {} });
  await find((h) => h.type === 'table' && h.table.status === 'playing');
  await find((h) => h.type === 'ready');

  await cell(page, 4).click();
  await find((h) => h.type === 'moved');
  const { match } = heard.find((h) => h.type === 'moved')!;
  expect(match.seq).toBe(1);
  expect(match.turn).not.toContain(match.me);
  expect(match.winners).toBeNull();

  await bo.post(`/api/tables/${id}/forfeit`, { data: { match: match.id } });
  await find((h) => h.type === 'table' && h.table.match?.winners?.[0] === match.me);

  await page.evaluate(() => navigator.share({ url: location.href }));
  await find((h) => h.type === 'share' && h.url.endsWith(`/table/${id}`));

  expect(JSON.stringify(heard)).not.toContain('"state"');
  expect(errors).toEqual([]);
  await bo.dispose();
});

test('reports a guest joining and a missing table', async ({ page, baseURL }) => {
  const { find } = await host(page, baseURL!);
  const ada = await request.newContext({ baseURL });
  await signIn(ada, unique('ada'));
  const { id } = await (
    await ada.post('/api/tables', { data: { game: 'four-in-a-row', direct: false } })
  ).json();
  await page.goto(`/table/${id}`);
  await page.getByLabel('Your name').fill(unique('gus'));
  await page.getByRole('button', { name: 'Join table' }).click();
  await find((h) => h.type === 'auth');
  await find((h) => h.type === 'table' && h.action === 'guest');
  // A short link opens the address the app knows.
  await page.goto(`/t/${id}/abc1`);
  await expect(page).toHaveURL(`/table/${id}`);
  await page.goto('/table/missing');
  await find((h) => h.type === 'unavailable' && h.status === 404);
  await ada.dispose();
});

test('opens invitations from the chat lobby on the server', async ({ page, baseURL }) => {
  const { heard, find } = await host(page, baseURL!);
  await signIn(page.request, unique('cy'));
  await page.goto('/play/four-in-a-row?mode=online');
  await page.getByRole('button', { name: 'Invite a friend' }).click();
  await find((h) => h.type === 'table' && h.action === 'open' && h.table.ahead);
  const { id } = heard.find((h) => h.action === 'open')!.table;
  const t = await (await page.request.get(`/api/tables/${id}`)).json();
  expect(t).toMatchObject({ casual: true, direct: false, pace: 'unhurried' });

  // The app sends the invitation and later moves itself.
  await cell(page, 4).click();
  await find((h) => h.type === 'moved');
  await expect(page.getByRole('region', { name: 'Invite' })).toHaveCount(0);
  const bo = await request.newContext({ baseURL });
  await signIn(bo, unique('bo'));
  await bo.post(`/api/tables/${id}/join`, { data: {} });
  await find((h) => h.type === 'table' && h.table.players.length === 2 && !h.table.ahead);
  await expect(page.getByRole('button', { name: 'Forfeit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send your move' })).toHaveCount(0);
  await bo.dispose();

  await page.goto('/play/hearts?mode=online');
  await page.getByRole('button', { name: 'Invite friends', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Invite your friends' })).toBeVisible();
  await expect(page.getByRole('button', { name: /invite$/ })).toHaveCount(1);
});

test('stays silent on any other origin', async ({ page }) => {
  const { heard } = await host(page, 'https://zolvery.com');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(heard).toEqual([]);
});

test('lets the iOS app turn only for games that play sideways', async ({ page, baseURL }) => {
  const { heard, find } = await host(page, baseURL!, false);
  await page.goto('/play/tic-tac-toe?mode=local');
  await find((h) => h.type === 'ready');
  expect(heard.some((h) => h.type === 'orientation')).toBe(false);
  await page.goto('/play/above-your-eyes?mode=local');
  await find((h) => h.type === 'orientation' && h.turns === true);
  await page.locator('.topbar a.back').click();
  // Back leads to the setup screen first.
  await page.locator('.topbar a.back[href="/"]').click();
  await find((h) => h.type === 'orientation' && h.turns === false);
});

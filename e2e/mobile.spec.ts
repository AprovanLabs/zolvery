import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { auth, signIn } from '../apps/server/src/auth/testing';
import boards from '../apps/server/src/boards';
import { createApp } from '../apps/server/src/core/app';
import { builtCatalog } from '../apps/server/src/core/catalog';
import { loadConfig } from '../apps/server/src/core/config';
import routes from '../apps/server/src/core/routes';
import { openStore } from '../apps/server/src/core/store';
import { spawnWorker } from '../apps/server/src/core/worker';
import favorites from '../apps/server/src/favorites';
import matches from '../apps/server/src/matches';
import mobile from '../apps/server/src/mobile';
import pictures from '../apps/server/src/pictures';
import { hearGreetings, reused, waiting } from './ahead';
import { boardsServer } from './boards-server';
import { splitOrigins } from './origins';
import { outage } from './outage';
import { closePanel, gameAction, openPanel, readRules, rulesOf } from './people';

test.use({ serviceWorkers: 'allow' });

const CERT = Array(32).fill('AB').join(':');
const GAME = '/play/tic-tac-toe?mode=local';

/** A server of its own, so a test can take it down or ship a new build. */
async function serve(split = true) {
  const dir = mkdtempSync(join(tmpdir(), 'zolvery-pwa-'));
  cpSync('dist/web', join(dir, 'web'), { recursive: true });
  const origins = split ? await splitOrigins() : null;
  const env = { ZOLVERY_DEV: '1', DATA_DIR: dir, ANDROID_CERT_SHA256: CERT, ...origins?.env };
  const config = loadConfig(env, dir);
  const made = await createApp(
    config,
    [routes, auth, matches, boards, mobile, favorites, pictures],
    {
      spawn: () =>
        spawnWorker(pathToFileURL(resolve('dist/worker.mjs')), resolve('dist/quickjs.wasm')),
      store: openStore(':memory:'),
      catalog: await builtCatalog(resolve('dist/games'), config.frameOrigin),
    },
  );
  const { reach } = outage(made.server);
  await new Promise<void>((r) => made.server.listen(origins?.port ?? 0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(made.server.address() as AddressInfo).port}`;
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return {
    url,
    frames: config.frameOrigin ?? '',
    reach,
    async cookie(name: string) {
      const [key, value] = (await signIn({ ...made, url, call }, name)).cookie.split('=');
      return { name: key, value, url };
    },
    release() {
      const html = readFileSync(join(dir, 'web/index.html'), 'utf8');
      const id = /name="zolvery-build" content="(\w+)"/.exec(html)![1];
      for (const f of ['index.html', 'sw.js']) {
        const p = join(dir, 'web', f);
        writeFileSync(p, readFileSync(p, 'utf8').replaceAll(id, 'feedfacecafe0000'));
      }
    },
    async close() {
      await made.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let s: Awaited<ReturnType<typeof serve>>;
test.beforeEach(async () => {
  s = await serve();
});
test.afterEach(() => s?.close());

const outer = (page: Page) => page.locator('.game-frame iframe');
const CACHED = /\/f\/cache\?show=/;
const direct = (page: Page) => page.frameLocator('.game-frame iframe');
/** The game's view as the cache on the frame origin shows it. */
const cached = (page: Page) => direct(page).frameLocator('iframe');
const cell = (page: Page, view = direct) =>
  view(page).getByRole('button', { name: /Row 1, column 1/ });
const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller);
const build = (page: Page) => page.locator('meta[name="zolvery-build"]').getAttribute('content');

/** Every stored path and the text of stored API data. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const out: { path: string; text: string }[] = [];
    for (const name of await caches.keys()) {
      const c = await caches.open(name);
      for (const r of await c.keys()) {
        const path = new URL(r.url).pathname;
        out.push({ path, text: path.startsWith('/__') ? await (await c.match(r))!.text() : '' });
      }
    }
    return out;
  });
const saved = (page: Page, slug = 'tic-tac-toe') =>
  expect.poll(async () => (await stored(page)).some((e) => e.text.includes(slug))).toBe(true);

/** Frames stored on the frame origin. With `clear`, evicts them. */
async function held(context: BrowserContext, clear = false) {
  const p = await context.newPage();
  await p.goto(`${s.frames}/f/cache`);
  const out = await p.evaluate(
    async ([name, clear]) => {
      if (clear) await caches.delete(name);
      if (!(await caches.has(name))) return [];
      return (await (await caches.open(name)).keys()).map((r) => r.url);
    },
    [`patchwork-frames ${s.url}`, clear] as const,
  );
  await p.close();
  return out;
}

test('is installable and serves asset links', async ({ page, request }) => {
  await page.goto(s.url);
  await controlled(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(s.url + href)).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await request.get(s.url + icon.src)).ok()).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
  const links = await (await request.get(`${s.url}/.well-known/assetlinks.json`)).json();
  expect(links[0].target.sha256_cert_fingerprints).toEqual([CERT]);
});

test('plays saved games offline without keeping private data @phone', async ({ page, context }) => {
  await context.addCookies([await s.cookie('secretada')]);
  await page.goto(s.url + GAME);
  await expect(cell(page)).toBeVisible();
  await expect(outer(page)).toHaveAttribute('src', new RegExp(`^${s.frames}/f/[0-9a-f]{32}$`));
  await saved(page);
  await page.goto(`${s.url}/account`);
  await expect(page.getByText('secretada@example.test')).toBeVisible();

  const entries = await stored(page);
  expect(entries.filter((e) => e.path.startsWith('/api'))).toEqual([]);
  expect(JSON.stringify(entries)).not.toContain('secretada');
  expect(await held(context)).toHaveLength(1);

  // Saved games don't depend on the browser's HTTP cache.
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  s.reach(false);
  await context.setOffline(true);
  await page.goto(s.url);
  await expect(page.getByText("You're offline")).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Saved on this device' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Account|Sign in/ })).toHaveCount(0);
  await page.locator('a[href="/play/tic-tac-toe"]', { hasText: 'Tic Tac Toe' }).click();
  await expect(page.getByText('Playing offline')).toBeVisible();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(outer(page)).toHaveAttribute('src', CACHED);
  await expect(direct(page).locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  await cell(page, cached).click();
  await expect(cell(page, cached)).toHaveAccessibleName(/X$/);

  // Reconnecting leaves the match alone.
  s.reach(true);
  await context.setOffline(false);
  await expect(page.getByText("You're back online.")).toBeVisible({ timeout: 15_000 });
  await expect(cell(page, cached)).toHaveAccessibleName(/X$/);
  await page.getByRole('button', { name: 'Go online' }).click();
  await expect(page.getByText("You're back online.")).toHaveCount(0);
  await expect(cell(page)).toBeVisible();
});

test('loads a game ahead of its match offline and across origins @phone', async ({
  page,
  context,
}) => {
  await hearGreetings(page);
  await page.goto(s.url + GAME);
  await expect(cell(page)).toBeVisible();
  await expect(outer(page)).toHaveAttribute('src', new RegExp(`^${s.frames}/f/[0-9a-f]{32}$`));
  await saved(page);

  const newcomer = () => page.evaluate(() => localStorage.setItem('zolvery.known', '[]'));
  await newcomer();
  await page.reload();
  await expect(rulesOf(page)).toBeVisible();
  await waiting(page);
  await readRules(page);
  expect(await reused(page)).toBe(true);

  await newcomer();
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  s.reach(false);
  await context.setOffline(true);
  await page.goto(s.url + GAME);
  await expect(page.getByText('Playing offline')).toBeVisible();
  await expect(rulesOf(page)).toBeVisible();
  await expect(outer(page)).toHaveAttribute('src', CACHED);
  await waiting(page);
  await readRules(page);
  expect(await reused(page)).toBe(true);
  await cell(page, cached).click();
  await expect(cell(page, cached)).toHaveAccessibleName(/X$/);

  // A returning player offline gets the same frame.
  await page.reload();
  await expect(cell(page, cached)).toHaveAccessibleName(/X$/);
});

test("loads a saved game's data offline", async ({ page, context }) => {
  const games = [
    ['crowflight', '.z-map-land'],
    ['table-for-three', '.s-host'],
  ];
  for (const [slug, mark] of games) {
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    await expect(direct(page).locator(mark).first()).toBeAttached();
    await saved(page, slug);
  }
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  s.reach(false);
  await context.setOffline(true);
  for (const [slug, mark] of games) {
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    await expect(outer(page)).toHaveAttribute('src', CACHED);
    await expect(cached(page).locator(mark).first()).toBeAttached();
  }
});

test('explains what is missing offline @phone', async ({ page, context }) => {
  await page.goto(s.url);
  await controlled(page);
  await page.getByRole('link', { name: 'Offline games', exact: true }).click();
  await expect(page.getByText('No games saved yet')).toBeVisible();
  s.reach(false);
  await context.setOffline(true);
  await page.goto(`${s.url}/make`);
  await expect(page.getByText('This page needs a connection')).toBeVisible();
  await page.goto(`${s.url}/play/tic-tac-toe`);
  await expect(page.getByText('Not saved for offline')).toBeVisible();
  await page.getByRole('link', { name: 'See all games' }).click();
  await expect(page.getByText('No games saved yet')).toBeVisible();
});

const save = (page: Page) => page.getByRole('button', { name: 'Save offline' });
const kept = (page: Page) => page.getByRole('button', { name: 'Saved', exact: true });

test('saves and removes a game @phone', async ({ page, context }) => {
  await page.goto(`${s.url}/play/tic-tac-toe`);
  await expect(
    page.locator('.entry-head').getByRole('button', { name: 'Save offline' }),
  ).toBeInViewport();
  const panel = await openPanel(page);
  await expect(panel.getByRole('button', { name: 'Save offline' })).toHaveCount(0);
  await closePanel(page);
  await save(page).click();
  await expect(kept(page)).toHaveAttribute('aria-pressed', 'true');
  await page.goto(`${s.url}/offline`);
  await expect(page.getByRole('heading', { name: /Saved/ })).toBeVisible();
  expect(await held(context)).toHaveLength(1);
  await page.getByRole('button', { name: 'Remove Tic Tac Toe', exact: true }).click();
  await expect(page.getByText('No games saved yet')).toBeVisible();
  expect(await held(context)).toEqual([]);
});

test('saves and stops keeping a game in the Android app @phone', async ({ page }) => {
  const asked = page.waitForRequest('**/api/games/tic-tac-toe?app=android');
  await page.goto(`${s.url}/play/tic-tac-toe?shell=android`);
  await asked;
  await save(page).click();
  await expect(kept(page)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await kept(page).click();
  await expect(save(page)).toHaveAttribute('aria-pressed', 'false');
});

test('explains a game that could not be saved @phone', async ({ page }) => {
  await page.goto(`${s.url}/play/tic-tac-toe`);
  await expect(save(page)).toBeVisible();
  s.reach(false);
  await save(page).click();
  const failed = page.getByRole('dialog', { name: "Couldn't save this game" });
  await expect(failed).toBeVisible();
  s.reach(true);
  await failed.getByRole('link', { name: 'Manage offline games' }).click();
  await expect(page).toHaveURL(/\/offline$/);
  await expect(page.getByText('No games saved yet')).toBeVisible();
});

test('recovers a saved game the browser evicted @phone', async ({ page, context }) => {
  await page.goto(s.url + GAME);
  await expect(cell(page)).toBeVisible();
  await saved(page);
  await held(context, true);

  s.reach(false);
  await context.setOffline(true);
  await page.goto(s.url + GAME);
  await expect(page.getByText('The saved copy of this game is missing')).toBeVisible();

  s.reach(true);
  await context.setOffline(false);
  await expect.poll(() => held(context), { timeout: 20_000 }).toHaveLength(1);
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(cell(page)).toBeVisible();
});

test('plays saved games offline on one origin', async ({ page, context }) => {
  await s.close();
  s = await serve(false);
  await page.goto(s.url + GAME);
  await expect(cell(page)).toBeVisible();
  await saved(page);
  s.reach(false);
  await context.setOffline(true);
  await page.goto(s.url + GAME);
  await expect(page.getByText('Playing offline')).toBeVisible();
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
});

test('offers an update and applies it on request', async ({ page }) => {
  await page.goto(s.url + GAME);
  await controlled(page);
  const before = await build(page);
  s.release();
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  await expect(page.getByText('A new version is ready.')).toBeVisible();
  expect(await build(page)).toBe(before);
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.locator('meta[name="zolvery-build"]')).toHaveAttribute(
    'content',
    'feedfacecafe0000',
  );
  await expect
    .poll(() =>
      page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting),
    )
    .toBe(false);
  await expect(page.getByText('A new version is ready.')).toHaveCount(0);
});

test('takes an update quietly when the page already has it', async ({ page }) => {
  await page.goto(s.url);
  await controlled(page);
  s.release();
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const r = (await navigator.serviceWorker.getRegistration())!;
        return (
          !r.waiting &&
          !r.installing &&
          (await caches.keys()).includes('zolvery-app-feedfacecafe0000')
        );
      }),
    )
    .toBe(true);
  await expect(page.getByText('A new version is ready.')).toHaveCount(0);
});

test.describe('with online matches', () => {
  let b: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    b = await boardsServer({ split: true });
  });
  test.afterAll(() => b?.close());
  test.beforeEach(async ({ context }) => {
    b.reach(true);
    await context.addCookies([await b.cookie('ada')]);
  });
  const round = (page: Page, n: number, view = direct) => view(page).getByText(`Round ${n} of 3`);
  const bank = (page: Page, view = direct) =>
    view(page).getByRole('button', { name: /^Bank/ }).click();

  test('falls back to practice when an online match is out of reach @phone', async ({
    page,
    context,
  }) => {
    const slug = b.add('dice');
    const url = `${b.url}/play/${slug}?mode=daily`;
    await page.goto(url);
    await expect(page.getByText('One attempt a day')).toBeVisible();
    await bank(page);
    await expect(round(page, 2)).toBeVisible();
    await saved(page, slug);

    // The page loads, then the connection drops before the match opens.
    b.cutAt((req) => req.method === 'POST' && req.url === '/api/matches');
    await page.goto(url);
    await expect(page.getByText('Playing offline')).toBeVisible();
    await expect(page.getByText('Not ranked')).toBeVisible();
    await expect(round(page, 1, cached)).toBeVisible();
    await bank(page, cached);
    await expect(round(page, 2, cached)).toBeVisible();

    // A link to the daily match opens practice offline too, where it was left.
    await context.setOffline(true);
    await page.goto(url);
    await expect(page.getByText('Playing offline')).toBeVisible();
    await expect(round(page, 2, cached)).toBeVisible();

    b.reach(true);
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Go online' }).click({ timeout: 15_000 });
    await expect(page.getByText('One attempt a day')).toBeVisible();
    await expect(round(page, 2)).toBeVisible();
  });

  test('falls back when a proxy answers 503 for the server', async ({ page }) => {
    const slug = b.add('dice');
    const url = `${b.url}/play/${slug}?mode=daily`;
    await page.goto(url);
    await expect(page.getByText('One attempt a day')).toBeVisible();
    await saved(page, slug);

    b.cutAt((req) => req.method === 'POST' && req.url === '/api/matches', true);
    await page.goto(url);
    await expect(page.getByText('Playing offline')).toBeVisible();
    await expect(round(page, 1, cached)).toBeVisible();

    await page.goto(b.url);
    await expect(page.getByRole('heading', { name: 'Saved on this device' })).toBeVisible();
    b.reach(true);
    await page.goto(url);
    await expect(page.getByText('One attempt a day')).toBeVisible();
  });

  test('keeps an interrupted match and offers practice @phone', async ({ page, context }) => {
    const slug = b.add('dice');
    await page.goto(`${b.url}/play/${slug}?mode=daily`);
    await bank(page);
    await expect(round(page, 2)).toBeVisible();
    await saved(page, slug);

    b.reach(false);
    await bank(page);
    const offer = page.getByRole('button', { name: 'Play offline' });
    await expect(offer).toBeVisible();
    await expect(page.locator('.play-refusal')).toBeVisible();
    await expect(round(page, 2)).toBeVisible();

    b.reach(true);
    await expect(page.getByText('One attempt a day')).toBeVisible({ timeout: 15_000 });
    await expect(round(page, 2)).toBeVisible();

    b.reach(false);
    await context.setOffline(true);
    await offer.click();
    await expect(page.getByText('Playing offline')).toBeVisible();
    await expect(round(page, 1, cached)).toBeVisible();
  });

  test('offers saving in the top bar of a game with no setup screen @phone', async ({ page }) => {
    const slug = await b.custom(`
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'One Tap',
  setup: () => ({ done: false }),
  moves: { tap(s) { s.done = true; } },
  end: (s) => (s.done ? { winners: [0], label: 'Done' } : null),
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('tap')}>Tap once</Button></Board>;
}`);
    await page.goto(`${b.url}/play/${slug}`);
    await expect(direct(page).getByRole('button', { name: 'Tap once' })).toBeVisible();
    await (await gameAction(page, 'Save offline')).click();
    await expect(kept(page)).toHaveAttribute('aria-pressed', 'true');
  });

  test('keeps games that disallow local play online only @phone', async ({ page, context }) => {
    const slug = b.add('poem');
    await b.content(slug, 'A private prompt');
    const url = `${b.url}/play/${slug}`;
    await page.goto(url);
    await expect(direct(page).getByText('Prompt: A private prompt')).toBeVisible();
    await saved(page, slug);
    await expect(page.getByRole('button', { name: 'Save offline' })).toHaveCount(0);
    await openPanel(page);
    await expect(page.getByRole('button', { name: 'Save offline' })).toHaveCount(0);
    await closePanel(page);
    const entries = await stored(page);
    expect(entries.find((e) => e.path === '/__library')?.text).not.toContain(slug);
    expect(JSON.stringify(entries)).not.toContain('A private prompt');

    b.reach(false);
    await context.setOffline(true);
    await expect(page.getByText('Reconnect to keep playing')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play offline' })).toHaveCount(0);

    await page.goto(`${url}?mode=local`);
    await expect(page.getByText('This game needs a connection')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);

    b.reach(true);
    await context.setOffline(false);
    await expect(direct(page).getByText('Prompt: A private prompt')).toBeVisible({
      timeout: 15_000,
    });
  });
});

import {
  type Browser,
  type BrowserContext,
  expect,
  type FrameLocator,
  type Page,
  test,
} from '@playwright/test';
import type { View } from '../games/wrongpond/rules';
import { choose, fits, saved, signIn, unique } from './people';

const COLS = 8;
const KEYS: Record<number, string> = {
  [-COLS]: 'ArrowUp',
  [COLS]: 'ArrowDown',
  [-1]: 'ArrowLeft',
  1: 'ArrowRight',
};

async function table(page: Page, browser: Browser, baseURL: string, n: number) {
  const others: BrowserContext[] = [];
  const errors: string[] = [];
  for (let i = 1; i < n; i++)
    others.push(await browser.newContext({ baseURL, viewport: page.viewportSize() }));
  const pages = [page, ...(await Promise.all(others.map((c) => c.newPage())))];
  for (const [i, p] of pages.entries()) {
    p.on('pageerror', (e) => errors.push(e.message));
    await signIn(p.request, unique(['ada', 'bo', 'cy'][i]));
  }
  await page.goto('/play/wrongpond?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const link = await page.getByLabel('Invite link').inputValue();
  const id = link.split('/').pop();
  await choose(page, 'Length', 'short');
  await choose(page, 'Mistakes on the map', '3');
  for (const p of pages.slice(1)) {
    await p.goto(link);
    await p.getByRole('button', { name: 'Join table' }).click();
  }
  await page.getByRole('button', { name: `Start with ${n} players` }).click();
  const games = pages.map((p) => p.frameLocator('iframe'));
  const look = async (i: number) => {
    const { match } = await (await pages[i].request.get(`/api/tables/${id}`)).json();
    return match?.observation as { state: View; me: number } | undefined;
  };
  /** The true route of round `r`, who guides it, and who draws. */
  const round = async (r: number) => {
    const now = await Promise.all(
      pages.map((_, i) =>
        saved(
          () => look(i),
          (o) => o?.state.rounds.length === r,
        ).then((o) => o!),
      ),
    );
    const guide = now.findIndex((o) => o.me === o.state.guide);
    return {
      guide,
      route: now[guide].state.route!,
      drawers: now.map((_, i) => i).filter((i) => i !== guide),
    };
  };
  const close = async () => {
    for (const c of others) await c.close();
  };
  return { pages, games, round, errors, close };
}

const cell = (g: FrameLocator, i: number) => g.locator(`[data-cell="${i}"]`);
const button = (g: FrameLocator, name: string) => g.getByRole('button', { name, exact: true });
const tip = (g: FrameLocator) => g.locator('[data-cursor]');

async function walk(g: FrameLocator, route: number[]) {
  await cell(g, route[0]).focus();
  for (let k = 1; k < route.length; k++) {
    await tip(g).press(KEYS[route[k] - route[k - 1]]);
    await expect(cell(g, route[k])).toHaveAttribute('data-cursor', 'true');
  }
}

async function drag(page: Page, g: FrameLocator, route: number[]) {
  await g.getByRole('group', { name: 'Valley' }).scrollIntoViewIfNeeded();
  const mid = async (i: number) => {
    const b = (await cell(g, i).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  await page.mouse.move(...(await mid(route[0])));
  await page.mouse.down();
  for (const i of route.slice(1)) await page.mouse.move(...(await mid(i)), { steps: 4 });
  await page.mouse.up();
}

async function next(g: FrameLocator) {
  const b = button(g, 'Next round');
  // A press right after the reveal is ignored.
  await expect(async () => {
    if (await b.isVisible()) await b.click({ timeout: 1000 });
    await expect(b).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

test('guides a friend along a secret route @phone', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const t = await table(page, browser, baseURL!, 2);
  try {
    const { guide, route, drawers } = await t.round(0);
    const lead = t.games[guide];
    const draw = t.games[drawers[0]];
    await expect(lead.getByRole('heading', { name: 'Talk them along this route' })).toBeVisible();
    await expect(draw.getByRole('heading', { name: 'Draw the route you hear' })).toBeVisible();
    await expect(lead.locator('[aria-label*="finish"]')).toHaveCount(1);
    await expect(draw.locator('[aria-label*="finish"], [aria-label*="true route"]')).toHaveCount(0);

    await button(lead, 'Hide').click();
    await expect(lead.getByRole('group', { name: 'Valley' })).toBeHidden();
    await button(lead, 'Show').click();
    await expect(lead.getByRole('group', { name: 'Valley' })).toBeVisible();

    await expect(button(draw, 'Done')).toBeDisabled();
    await draw.locator('.wp-mark').first().locator('..').click();
    await expect(draw.getByText(/Go around the/)).toBeVisible();

    await drag(t.pages[drawers[0]], draw, route.slice(0, 5));
    await expect(cell(draw, route[4])).toHaveAttribute('data-cursor', 'true');
    await button(draw, 'Undo').click();
    await expect(cell(draw, route[0])).toHaveAttribute('data-cursor', 'true');

    // Tapping the end of a straight leg draws the whole leg.
    await cell(draw, route[2]).click();
    await expect(cell(draw, route[1])).toHaveAttribute('aria-label', /drawn route/);
    await cell(draw, route[1]).click();
    await expect(cell(draw, route[1])).toHaveAttribute('data-cursor', 'true');
    await button(draw, 'Clear').click();
    await expect(cell(draw, route[0])).toHaveAttribute('data-cursor', 'true');

    await walk(draw, route);
    expect(await fits(t.pages[drawers[0]])).toBe(true);
    await button(draw, 'Done').click();

    for (const g of t.games) {
      await expect(g.getByRole('heading', { name: '10 out of 10' })).toBeVisible();
      await expect(g.locator('.wp-wrongs b')).toHaveCount(3);
    }
    expect(await fits(page)).toBe(true);
    await next(lead);
    await next(draw);

    const second = await t.round(1);
    expect(second.guide).toBe(drawers[0]);
    await expect(lead.getByRole('heading', { name: 'Draw the route you hear' })).toBeVisible();
    await walk(lead, second.route);
    await tip(lead).press('Enter');
    await expect(page.getByText('Found the way with 20 points')).toBeVisible();
    await t.games[0].getByRole('group', { name: 'Round' }).getByRole('button').first().click();
    await expect(t.games[0].getByText('Round 1 of 2')).toBeVisible();
    expect(t.errors).toEqual([]);
  } finally {
    await t.close();
  }
});

test('compares the routes of several followers', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const t = await table(page, browser, baseURL!, 3);
  try {
    const { guide, route, drawers } = await t.round(0);
    const [a, b] = drawers.map((i) => t.games[i]);
    await walk(a, route);
    await walk(b, route.slice(0, 7));
    await button(a, 'Done').click();
    await expect(a.getByRole('heading', { name: 'Your route is in' })).toBeVisible();
    await expect(t.games[guide].getByRole('img', { name: '1 of 2 ready' })).toBeVisible();
    // Another player's move leaves this route alone.
    await expect(cell(b, route[6])).toHaveAttribute('data-cursor', 'true');
    await button(b, 'Done').click();

    const whose = t.games[guide].getByRole('group', { name: 'Whose route' });
    await expect(whose).toContainText('1 of 2');
    await button(t.games[guide], 'Next route').click();
    await expect(whose).toContainText('2 of 2');
    await button(t.games[guide], 'Previous route').click();
    await expect(whose).toContainText('1 of 2');
    await next(t.games[guide]);
    await expect(t.games[guide].getByText('Round 2 of 2')).toBeVisible();
    expect(t.errors).toEqual([]);
  } finally {
    await t.close();
  }
});

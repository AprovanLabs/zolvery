import { expect, type Page, test } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { choose, signIn, unique } from './people';
import {
  begin,
  field,
  forfeit,
  frameOf,
  middle,
  playing,
  press,
  spot,
  watchErrors,
} from './realtime';

const flag = (page: Page, side = 0) => frameOf(page).locator(`[data-flag="${side}"]`);
const base = (page: Page, side: number) => frameOf(page).locator(`[data-base="${side}"]`);
const mine = (page: Page, side = 0) => frameOf(page).locator(`[data-on="${side}"]`);
const timer = (page: Page, name: string) => frameOf(page).locator(`[data-timer="${name}"]`);
const terrain = (page: Page) => frameOf(page).locator('[data-map]');
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });

async function tap(page: Page, name: string | RegExp) {
  const hand = await press(page, await middle(button(page, name)));
  await hand.up();
}

/** Remembers that this player's runner dashed, since a dash is brief. */
const watchDash = (page: Page) =>
  field(page).evaluate((el) => {
    new MutationObserver(() => {
      if (el.querySelector('[data-on][data-dash]')) (window as any).dashed = true;
    }).observe(el, { attributes: true, subtree: true, attributeFilter: ['data-dash'] });
  });
const dashed = (page: Page) => field(page).evaluate(() => !!(window as any).dashed);

test('runs, dashes, and switches in Capture the Flag @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/capture-the-flag?mode=local');
  await begin(page);
  const box = (await field(page).boundingBox())!;
  expect(box.height > box.width).toBe(isMobile);
  const pads = (await button(page, 'Switch').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  const own = await middle(base(page, 0));
  const other = await middle(base(page, 1));
  if (isMobile) expect(own.y).toBeGreaterThan(other.y);
  else expect(own.x).toBeLessThan(other.x);
  await expect(timer(page, 'match')).toContainText(/2:[23]\d/);
  expect(Number(await terrain(page).getAttribute('data-map'))).toBeGreaterThan(0);
  await expect(frameOf(page).locator('[data-solid]').first()).toBeAttached();

  await expect(flag(page)).toHaveAttribute('data-phase', 'play');
  await watchDash(page);
  // Switch to the defender at the back, out of the way of the opening rush.
  const hand = await press(page, await middle(frameOf(page).locator('[data-player="2"]')));
  await hand.up();
  await expect(mine(page)).toHaveAttribute('data-player', '2');

  const before = await middle(mine(page));
  if (isMobile) {
    const from = await spot(page, 0.5, 0.75);
    const drag = await press(page, from);
    await drag.to({ x: from.x + 40, y: from.y });
    await expect.poll(async () => (await middle(mine(page))).x).toBeGreaterThan(before.x + 12);
    await drag.up();
    await tap(page, /Dash|Tag/);
  } else {
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await middle(mine(page))).y).toBeLessThan(before.y - 15);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Space');
  }
  await expect.poll(() => dashed(page)).toBe(true);
  await expect(timer(page, 'dash')).toContainText(/[12]s/);

  await expect(frameOf(page).locator('[data-next]')).toBeAttached();
  if (isMobile) await tap(page, 'Switch');
  else await page.keyboard.press('q');
  await expect(mine(page)).not.toHaveAttribute('data-player', '2');
  expect(errors).toEqual([]);
});

test('plays Capture the Flag with the mouse', async ({ page }) => {
  await page.goto('/play/capture-the-flag?mode=local');
  await begin(page);
  await expect(flag(page)).toHaveAttribute('data-phase', 'play');
  await watchDash(page);
  const mate = await middle(frameOf(page).locator('[data-player="2"]'));
  await page.mouse.click(mate.x, mate.y);
  await expect(mine(page)).toHaveAttribute('data-player', '2');
  const before = await middle(mine(page));
  await page.mouse.move(before.x + 20, before.y - 90, { steps: 3 });
  await expect.poll(async () => (await middle(mine(page))).y).toBeLessThan(before.y - 20);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => dashed(page)).toBe(true);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await expect(mine(page)).not.toHaveAttribute('data-player', '2');
});

test('plays Capture the Flag on the classic field', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/capture-the-flag');
  await choose(page, 'Field', 'classic');
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(frameOf(page).locator('[data-terrain="classic"]').first()).toBeAttached();
  await expect(frameOf(page).locator('[data-solid]')).toHaveAttribute('data-solid', 'hedge');
  expect(errors).toEqual([]);
});

test('keeps one player beside permanent teammates in Capture the Flag', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/capture-the-flag');
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await expect(page.getByText('Call asks computer teammates')).toBeVisible();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(flag(page)).toHaveAttribute('data-phase', 'play');
  await expect(button(page, 'Call')).toBeVisible();
  const on = await mine(page).getAttribute('data-player');
  await page.keyboard.press('e');
  await expect(frameOf(page).locator(`[data-ask="${on}"]`)).toBeAttached();
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', on!);
  expect(errors).toEqual([]);
});

async function table(page: Page, guest: Page, settings: object) {
  await signIn(page.request, unique('ada'));
  const bo = unique('bo');
  await signIn(guest.request, bo);
  const r = await page.request.post('/api/tables', {
    data: { game: 'capture-the-flag', settings },
  });
  expect(r.ok()).toBe(true);
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(tablePath(id));
  await guest.getByRole('button', { name: 'Join table' }).click();
  return bo;
}

test('plays Capture the Flag online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await table(page, guest, { goal: '2' });
  await page.getByRole('button', { name: 'Start game' }).click();
  await Promise.all([playing(page), playing(guest)]);
  // Each player defends the left end.
  for (const [p, side] of [
    [page, 0],
    [guest, 1],
  ] as const) {
    expect((await middle(base(p, side))).x).toBeLessThan((await middle(base(p, 1 - side))).x);
    await expect(timer(p, 'match')).toContainText(/[12]:\d\d/);
  }
  // Both players get the same field.
  const map = await terrain(page).getAttribute('data-map');
  expect(Number(map)).toBeGreaterThan(0);
  await expect(terrain(guest)).toHaveAttribute('data-map', map!);
  await expect(flag(guest)).toHaveAttribute('data-phase', 'play');
  await guest.keyboard.press('q');
  await expect(mine(guest, 1)).not.toHaveAttribute('data-player', '3');
  await forfeit(guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await other.close();
});

test('keeps one player beside a friend in Capture the Flag', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = await table(page, guest, {});
  await guest.getByRole('button', { name: 'Switch to Blue' }).click();
  const blue = page.getByRole('list', { name: 'Blue' });
  await expect(blue).toContainText('1 computer teammate');
  await page.getByRole('button', { name: /Keep permanent/ }).click();
  await expect(blue).toContainText('Permanent teammate');
  await page.getByRole('button', { name: 'Start game' }).click();
  await Promise.all([playing(page), playing(guest)]);
  await expect(mine(guest, 0)).toBeAttached();
  await expect(frameOf(page).locator('.z-seats')).toContainText(`You, ${bo}`);
  await expect(field(page).locator('[data-tag]')).toHaveText(/^bo/);
  await expect(flag(page)).toHaveAttribute('data-phase', 'play');
  await expect(button(guest, 'Call')).toBeVisible();
  const mate = await mine(guest, 0).getAttribute('data-player');
  await guest.keyboard.press('e');
  await expect(frameOf(page).locator(`[data-ask="${mate}"]`)).toBeAttached();
  await forfeit(page);
  await expect(guest.getByText('forfeited')).toBeVisible();
  expect(errors).toEqual([]);
  await other.close();
});

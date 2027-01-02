import { expect, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';
import {
  begin,
  field,
  forfeit,
  frameOf,
  middle,
  press,
  seatLive,
  spot,
  watchErrors,
} from './realtime';

const player = (page: Page, i = 0) => frameOf(page).locator(`[data-player="${i}"]`);
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });
const underWay = (page: Page) =>
  expect(frameOf(page).locator('[data-phase]')).toHaveAttribute('data-phase', 'play');

async function tap(page: Page, name: string | RegExp) {
  const hand = await press(page, await middle(button(page, name)));
  await hand.up();
}

/** Remembers brief moments of seat `i`: a dash, its streak, a throw, and a bonk. */
const watch = (page: Page, i = 0) =>
  field(page).evaluate((el, i) => {
    const seen: Record<string, boolean> = {};
    (window as any).seen = seen;
    new MutationObserver(() => {
      if (el.querySelector(`[data-player="${i}"][data-dash]`)) seen.dash = true;
      if (el.querySelector(`[data-streak="${i}"]`)) seen.streak = true;
      if (el.querySelector('[data-zip]')) seen.zip = true;
      if (el.querySelector(`[data-spinner="${i}"]`)) seen.throw = true;
      if (el.querySelector(`[data-out="${i}"]`)) seen.out = true;
    }).observe(el, { attributes: true, childList: true, subtree: true });
  }, i);
const saw = (page: Page, what: string) =>
  expect.poll(() => field(page).evaluate((_, w) => !!(window as any).seen[w], what)).toBe(true);

test('runs, throws, and dashes in Whirlabout @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/whirlabout?mode=local');
  await begin(page);
  const box = (await field(page).boundingBox())!;
  expect(box.height > box.width).toBe(isMobile);
  const pads = (await button(page, 'Dash').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(frameOf(page).locator('[data-timer="match"]')).toContainText(/2:[23]\d/);
  await expect(frameOf(page).locator('.z-seats [data-key]')).toHaveCount(2);

  await underWay(page);
  await watch(page);
  const before = await middle(player(page));
  if (isMobile) {
    await tap(page, 'Throw');
    await saw(page, 'throw');
    const from = await spot(page, 0.5, 0.75);
    const drag = await press(page, from);
    await drag.to({ x: from.x + 40, y: from.y });
    await expect.poll(async () => (await middle(player(page))).x).toBeGreaterThan(before.x + 10);
    await drag.up();
    await tap(page, 'Dash');
  } else {
    await page.keyboard.press('Space');
    await saw(page, 'throw');
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await middle(player(page))).y).toBeLessThan(before.y - 15);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('e');
  }
  await saw(page, 'dash');
  await saw(page, 'streak');
  expect(errors).toEqual([]);
});

test('plays four in the orchard with the mouse', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/whirlabout');
  await choose(page, 'Players', '4');
  await choose(page, 'Arena', 'orchard');
  await startGame(page);
  await begin(page);
  await expect(frameOf(page).locator('[data-arena="orchard"]')).toBeAttached();
  await expect(frameOf(page).locator('[data-player]')).toHaveCount(4);
  await underWay(page);
  await watch(page);
  const before = await middle(player(page));
  await page.mouse.move(before.x + 10, before.y - 90, { steps: 3 });
  await expect.poll(async () => (await middle(player(page))).y).toBeLessThan(before.y - 20);
  await page.mouse.down();
  await page.mouse.up();
  await saw(page, 'throw');
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await saw(page, 'dash');
  expect(errors).toEqual([]);
});

test('plays Whirlabout online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'whirlabout', {
    settings: { arena: 'clover', length: 'short' },
    start: true,
  });
  await expect(frameOf(t.guest).locator('[data-me]')).toHaveAttribute('data-player', '1');
  await underWay(page);
  await watch(page, 1);
  await watch(t.guest, 1);
  await t.guest.keyboard.press('e');
  await saw(page, 'dash');
  // Walk up to the guest and bonk them.
  await page.keyboard.down('ArrowRight');
  await expect(frameOf(page).locator('[data-to="1"]')).toBeAttached();
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('Space');
  await saw(t.guest, 'out');
  await expect(frameOf(t.guest).getByRole('img', { name: '2 of 6' })).toBeVisible();
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

test('bonks a rival with a dash online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'whirlabout', {
    settings: { arena: 'clover', length: 'short' },
    start: true,
  });
  await underWay(page);
  await watch(page, 1);
  await watch(t.guest, 1);
  await page.keyboard.down('ArrowRight');
  await t.guest.keyboard.down('ArrowLeft');
  await expect(frameOf(page).locator('[data-zip-mark]')).toBeAttached();
  await page.keyboard.press('e');
  await saw(t.guest, 'zip');
  await page.keyboard.up('ArrowRight');
  await t.guest.keyboard.up('ArrowLeft');
  await expect(frameOf(t.guest).getByRole('img', { name: '2 of 6' })).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

import { expect, type Page, test } from '@playwright/test';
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

const ball = (page: Page, i = 0) => frameOf(page).locator(`[data-ball="${i}"]`);
const mine = (page: Page, seat = 0) => frameOf(page).locator(`[data-on="${seat}"]`);
const button = (page: Page, name: string) => frameOf(page).getByRole('button', { name });

/** Remembers each flight a ball makes, since each is brief. */
const watch = (page: Page, i = 0) =>
  ball(page, i).evaluate((el) => {
    const seen: string[] = [];
    (window as any).flights = seen;
    new MutationObserver(() => {
      const f = el.getAttribute('data-flight');
      if (f) seen.push(f);
    }).observe(el, { attributes: true, attributeFilter: ['data-flight'] });
  });
const flights = (page: Page) => ball(page).evaluate(() => (window as any).flights as string[]);

async function open(page: Page) {
  await page.goto('/play/dodgeball?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
}

test('grabs a ball and throws it in Dodgeball @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await open(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const pads = (await button(page, 'Catch').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(frameOf(page).locator('[data-ball]')).toHaveCount(3);
  await watch(page);

  if (isMobile) {
    const from = await spot(page, 0.3, 0.9);
    const hand = await press(page, from);
    await hand.to({ x: from.x, y: from.y - 50 });
    await expect(ball(page)).toHaveAttribute('data-has', '0');
    await hand.up();
  } else {
    await page.keyboard.down('ArrowRight');
    await expect(ball(page)).toHaveAttribute('data-has', '0');
    await page.keyboard.up('ArrowRight');
  }
  await expect(frameOf(page).locator('[data-timer="hold"]').first()).toContainText('s');
  await expect(frameOf(page).locator('[data-aim]')).toBeAttached();

  if (isMobile) {
    const hold = await press(page, await middle(button(page, 'Throw')));
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(250);
    await hold.up();
  } else {
    await page.keyboard.down('Space');
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(250);
    await page.keyboard.up('Space');
  }
  await expect.poll(() => flights(page)).not.toHaveLength(0);
  await expect(button(page, 'Catch')).toBeVisible();
  expect(errors).toEqual([]);
});

test('dodges and switches players in Dodgeball @phone', async ({ page, isMobile }) => {
  await open(page);
  const before = await middle(mine(page));
  if (isMobile) {
    const tap = await press(page, await middle(button(page, 'Dodge')));
    await tap.up();
    await expect
      .poll(async () => Math.abs((await middle(mine(page))).x - before.x))
      .toBeGreaterThan(20);
  } else {
    await page.keyboard.press('e');
    await expect
      .poll(async () => Math.abs((await middle(mine(page))).y - before.y))
      .toBeGreaterThan(30);
  }
  await expect(frameOf(page).locator('[data-next]')).toBeAttached();
  if (isMobile) {
    const tap = await press(page, await middle(button(page, 'Switch')));
    await tap.up();
  } else await page.keyboard.press('q');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
  const hand = await press(page, await middle(frameOf(page).locator('[data-player="0"]')));
  await hand.up();
  await expect(mine(page)).toHaveAttribute('data-player', '0');
});

test('keeps one player beside permanent teammates in Dodgeball', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/dodgeball');
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await expect(button(page, 'Dodge')).toBeVisible();
  await expect(button(page, 'Switch')).toHaveCount(0);
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  await expect(ball(page, 1)).not.toHaveAttribute('data-has', '-1', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('plays Dodgeball with the mouse', async ({ page }) => {
  await open(page);
  await watch(page);
  const to = await middle(ball(page));
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await expect(ball(page)).toHaveAttribute('data-has', '0');
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect.poll(() => flights(page)).not.toHaveLength(0);
});

test('plays Dodgeball online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'dodgeball', {
    settings: { goal: '6' },
    start: true,
  });
  // Each player defends the left end.
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const) {
    const own = await middle(frameOf(p).locator(`[data-end="${seat}"]`));
    const other = await middle(frameOf(p).locator(`[data-end="${1 - seat}"]`));
    expect(own.x).toBeLessThan(other.x);
  }
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.down('ArrowRight');
  await expect(ball(t.guest)).toHaveAttribute('data-has', '0');
  await page.keyboard.up('ArrowRight');
  await t.guest.keyboard.press('q');
  await expect(mine(t.guest, 1)).not.toHaveAttribute('data-player', '3');
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

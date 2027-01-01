import { expect, type Page, test } from '@playwright/test';
import { begin, field, forfeit, frameOf, middle, press, seatLive, watchErrors } from './realtime';

const ball = (page: Page) => frameOf(page).locator('[data-ball]');
const mine = (page: Page, side = 0) => frameOf(page).locator(`[data-on="${side}"]`);
const aim = (page: Page) => frameOf(page).locator('[data-aim] circle');
const button = (page: Page, name: string) => frameOf(page).getByRole('button', { name });

/** Remembers every kind of flight the ball makes, since each is brief. */
const watchFlights = (page: Page) =>
  ball(page).evaluate((el) => {
    const seen: string[] = [];
    (window as any).flights = seen;
    new MutationObserver(() => {
      const f = el.getAttribute('data-flight');
      if (f && seen.at(-1) !== f) seen.push(f);
    }).observe(el, { attributes: true, attributeFilter: ['data-flight'] });
  });
const flights = (page: Page) => ball(page).evaluate(() => (window as any).flights as string[]);

async function open(page: Page) {
  await page.goto('/play/volleyball?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
}

test('aims and times a serve in Volleyball @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await open(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const pads = (await button(page, 'Serve').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(frameOf(page).locator('[data-timer="match"]')).toContainText(/\d:\d\d/);
  await expect(frameOf(page).locator('[data-timer="serve"]')).toContainText(/Serve \ds/);

  const before = await middle(aim(page));
  if (isMobile) {
    // Drag toward the middle of the court.
    const from = { x: court.x + court.width / 2, y: court.y + court.height * 0.7 };
    const way = before.x < from.x ? 1 : -1;
    const hand = await press(page, from);
    await hand.to({ x: from.x + way * 40, y: from.y });
    await expect
      .poll(async () => ((await middle(aim(page))).x - before.x) * way)
      .toBeGreaterThan(15);
    await hand.up();
    const hold = await press(page, await middle(button(page, 'Serve')));
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(300);
    await hold.up();
  } else {
    const way = before.y < court.y + court.height / 2 ? 1 : -1;
    const key = way > 0 ? 'ArrowDown' : 'ArrowUp';
    await page.keyboard.down(key);
    await expect
      .poll(async () => ((await middle(aim(page))).y - before.y) * way)
      .toBeGreaterThan(15);
    await page.keyboard.up(key);
    await page.keyboard.down('Space');
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(300);
    await page.keyboard.up('Space');
  }
  await expect.poll(() => flights(page)).toContain('serve');
  await expect(frameOf(page).locator('[data-timer="serve"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('floats a serve and switches players in Volleyball @phone', async ({ page, isMobile }) => {
  await open(page);
  const tap = async (name: string, key: string) => {
    if (!isMobile) return page.keyboard.press(key);
    const hand = await press(page, await middle(button(page, name)));
    await hand.up();
  };
  await tap('Float', 'e');
  await expect.poll(() => flights(page)).toContain('serve');
  await expect(button(page, 'Switch')).toBeVisible();
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  await tap('Switch', 'q');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
});

test('plays Volleyball with the mouse', async ({ page }) => {
  await open(page);
  const court = (await field(page).boundingBox())!;
  const to = { x: court.x + court.width * 0.75, y: court.y + court.height * 0.6 };
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await expect.poll(async () => Math.abs((await middle(aim(page))).x - to.x)).toBeLessThan(12);
  await page.mouse.down();
  await page.waitForTimeout(420);
  await page.mouse.up();
  await expect.poll(() => flights(page)).toContain('serve');
  const before = await middle(mine(page));
  await page.mouse.move(before.x + 150, court.y + court.height * 0.25, { steps: 3 });
  await expect.poll(async () => (await middle(mine(page))).y).toBeLessThan(before.y - 20);
});

test('rallies in Volleyball online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'volleyball', {
    settings: { goal: '5' },
    start: true,
  });
  const { guest } = t;
  // Each player defends the left end.
  for (const [p, side] of [
    [page, 0],
    [guest, 1],
  ] as const) {
    const own = await middle(mine(p, side));
    const net = await middle(frameOf(p).locator('[data-net]'));
    expect(own.x).toBeLessThan(net.x);
  }
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(guest);
  const target = await middle(frameOf(page).locator('[data-player="3"]'));
  await page.mouse.click(target.x, target.y, { button: 'right' });
  await expect(frameOf(guest).locator('[data-for="me"]')).toBeAttached();
  await guest.keyboard.press('Space');
  await expect(button(guest, 'Set')).toBeVisible();
  await expect(mine(guest, 1)).not.toHaveAttribute('data-player', '3');
  await guest.keyboard.press('Space');
  await expect(button(guest, 'Spike')).toBeVisible();
  await expect(aim(guest)).toBeAttached();
  await guest.keyboard.press('e');
  await expect.poll(() => flights(guest)).toEqual(['serve', 'pass', 'lob']);
  await forfeit(guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

test('keeps one player beside permanent teammates in Volleyball', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/volleyball');
  await expect(page.getByText('You and 2 computer teammates')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect(button(page, 'Dash')).toBeVisible();
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  expect(errors).toEqual([]);
});

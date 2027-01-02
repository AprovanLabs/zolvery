import { expect, type Page, test } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { signIn, unique } from './people';
import {
  begin,
  field,
  forfeit,
  frameOf,
  middle,
  playing,
  press,
  seatLive,
  spot,
  watchErrors,
} from './realtime';

const ball = (page: Page) => frameOf(page).locator('[data-ball]');
const mine = (page: Page, seat = 0) => frameOf(page).locator(`[data-on="${seat}"]`);
const has = async (page: Page) => Number(await ball(page).getAttribute('data-has'));
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });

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

test('passes and times a shot in Soccer @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/soccer?mode=local');
  await begin(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const pads = (await button(page, 'Shoot').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  await expect(frameOf(page).locator('[data-timer="match"]')).toContainText(/\d:\d\d/);
  await expect(frameOf(page).locator('[data-timer="hold"]')).toContainText(/\d+s/);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
  const before = await middle(mine(page));
  if (isMobile) {
    const from = await spot(page, 0.3, 0.8);
    const hand = await press(page, from);
    await hand.to({ x: from.x + 40, y: from.y });
    await expect.poll(async () => (await middle(mine(page))).x).toBeGreaterThan(before.x + 15);
    await hand.up();
    const tap = await press(page, await middle(button(page, 'Pass')));
    await tap.up();
  } else {
    await page.keyboard.down('ArrowDown');
    await expect.poll(async () => (await middle(mine(page))).y).toBeGreaterThan(before.y + 15);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.press('e');
  }
  await expect.poll(() => flights(page)).toContain('pass');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
  await expect.poll(() => has(page)).toBeGreaterThan(0);
  if (isMobile) {
    const hold = await press(page, await middle(button(page, 'Shoot')));
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(300);
    await hold.up();
  } else {
    await page.keyboard.down('Space');
    await expect(frameOf(page).locator('[data-meter]')).toBeAttached();
    await page.waitForTimeout(300);
    await page.keyboard.up('Space');
  }
  await expect.poll(async () => (await flights(page)).join()).toMatch(/shot|quick/);
  await expect(button(page, 'Switch')).toBeVisible();
  expect(errors).toEqual([]);
});

test('switches players in Soccer @phone', async ({ page, isMobile }) => {
  await page.goto('/play/soccer?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  const hand = await press(page, await middle(frameOf(page).locator('[data-player="1"]')));
  await hand.up();
  await expect(mine(page)).toHaveAttribute('data-player', '1');
  await expect.poll(() => has(page)).toBe(1);
  if (isMobile) {
    const tap = await press(page, await middle(button(page, 'Shoot')));
    await tap.up();
  } else await page.keyboard.press('Space');
  await expect(frameOf(page).locator('[data-next]')).toBeAttached();
  const was = await mine(page).getAttribute('data-player');
  if (isMobile) {
    const tap = await press(page, await middle(button(page, 'Switch')));
    await tap.up();
  } else await page.keyboard.press('q');
  await expect(mine(page)).not.toHaveAttribute('data-player', was!);
});

test('keeps one player beside permanent teammates in Soccer @phone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/soccer');
  await expect(page.getByText('You and 2 computer teammates')).toBeVisible();
  await expect(page.getByText('3 computer opponents')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await expect(mates.getByRole('button', { name: /Switch into them/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(page)).not.toBe(0);
  await expect(button(page, /Call|Dash/)).toBeVisible();
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  expect(errors).toEqual([]);
});

test('plays Soccer with the mouse', async ({ page }) => {
  await page.goto('/play/soccer?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
  const before = await middle(mine(page));
  await page.mouse.move(before.x, before.y - 80, { steps: 3 });
  await expect.poll(async () => (await middle(mine(page))).y).toBeLessThan(before.y - 20);
  const mate = await middle(frameOf(page).locator('[data-player="2"]'));
  await page.mouse.click(mate.x, mate.y, { button: 'right' });
  await expect(mine(page)).toHaveAttribute('data-player', '2');
  await expect.poll(() => has(page)).toBe(2);
  const open = await spot(page, 0.3, 0.8);
  await page.mouse.move(open.x, open.y);
  await page.mouse.down();
  await page.waitForTimeout(450);
  await page.mouse.up();
  await expect.poll(async () => (await flights(page)).join()).toMatch(/shot|quick/);
});

test('plays Soccer online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'soccer', {
    settings: { goal: '3' },
    start: true,
  });
  // Each player defends the left end.
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const) {
    const own = await middle(frameOf(p).locator(`[data-goal="${seat}"]`));
    const other = await middle(frameOf(p).locator(`[data-goal="${1 - seat}"]`));
    expect(own.x).toBeLessThan(other.x);
  }
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(t.guest)).toBeGreaterThan(0);
  const was = await mine(t.guest, 1).getAttribute('data-player');
  await t.guest.keyboard.press('q');
  await expect(mine(t.guest, 1)).not.toHaveAttribute('data-player', was!);
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

test('teams up with a friend in Soccer', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  const r = await page.request.post('/api/tables', { data: { game: 'soccer' } });
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(tablePath(id));
  await guest.getByRole('button', { name: 'Join table' }).click();
  await guest.getByRole('button', { name: 'Switch to Blue' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();

  await Promise.all([playing(page), playing(guest)]);
  await expect(mine(guest, 0)).toBeAttached();
  await expect(frameOf(page).locator('.z-seats')).toContainText(`You, ${bo}`);
  await expect(field(page).locator('[data-tag]')).toHaveText(/^bo/);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await expect(button(guest, 'Call')).toBeVisible();
  await expect(button(guest, 'Cut')).toBeVisible();
  const mate = await mine(guest, 0).getAttribute('data-player');
  await guest.keyboard.press('e');
  await expect(frameOf(page).locator(`[data-ask="${mate}"]`)).toBeAttached();
  await page.keyboard.press('e');
  await expect.poll(() => has(guest)).toBe(Number(mate));
  await expect(button(page, 'Call')).toBeVisible();
  await forfeit(page);
  await expect(guest.getByText('forfeited')).toBeVisible();
  expect(errors).toEqual([]);
  await other.close();
});

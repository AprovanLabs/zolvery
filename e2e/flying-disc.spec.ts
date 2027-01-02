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

const disc = (page: Page) => frameOf(page).locator('[data-disc]');
const mine = (page: Page, seat = 0) => frameOf(page).locator(`[data-on="${seat}"]`);
const aim = (page: Page) => frameOf(page).locator('[data-aim]');
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });

/** Remembers every kind of flight the disc makes, since each is brief. */
const watchFlights = (page: Page) =>
  disc(page).evaluate((el) => {
    const seen: string[] = [];
    (window as any).flights = seen;
    new MutationObserver(() => {
      const f = el.getAttribute('data-flight');
      if (f && seen.at(-1) !== f) seen.push(f);
    }).observe(el, { attributes: true, attributeFilter: ['data-flight'] });
  });
const flights = (page: Page) => disc(page).evaluate(() => (window as any).flights as string[]);
const aimY = async (page: Page) => Number(await aim(page).getAttribute('data-y'));

async function tap(page: Page, name: string) {
  const hand = await press(page, await middle(button(page, name)));
  await hand.up();
}

test('aims and throws in Flying Disc @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/flying-disc?mode=local');
  await begin(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const pads = (await button(page, 'Throw').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  await expect(disc(page)).toHaveAttribute('data-phase', 'play');
  await expect(frameOf(page).locator('[data-timer="stall"]')).toContainText(/\ds/);
  await watchFlights(page);
  const before = await middle(mine(page));
  if (isMobile) {
    const from = await spot(page, 0.5, 0.75);
    const hand = await press(page, from);
    await hand.to({ x: from.x + 40, y: from.y });
    await expect.poll(() => aimY(page)).toBeGreaterThan(500);
    await hand.up();
    expect(Math.abs((await middle(mine(page))).x - before.x)).toBeLessThan(3);
    await tap(page, 'Curve');
  } else {
    await page.keyboard.down('ArrowDown');
    await expect.poll(() => aimY(page)).toBeGreaterThan(500);
    await page.keyboard.up('ArrowDown');
    expect(Math.abs((await middle(mine(page))).y - before.y)).toBeLessThan(3);
    await page.keyboard.press('e');
  }
  await expect.poll(() => flights(page)).toContain('curve');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
  expect(errors).toEqual([]);
});

test('switches players on defense in Flying Disc @phone', async ({ page, isMobile }) => {
  test.setTimeout(45_000);
  await page.goto('/play/flying-disc?mode=local');
  await begin(page);
  await expect(disc(page)).toHaveAttribute('data-phase', 'play');
  // Holding on too long hands the disc over.
  await expect(frameOf(page).locator('[data-next]')).toBeAttached({ timeout: 15_000 });
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  if (isMobile) await tap(page, 'Switch');
  else await page.keyboard.press('q');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
});

test('keeps one player beside permanent teammates in Flying Disc', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/flying-disc');
  await expect(page.getByText('You and 2 computer teammates')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(disc(page)).toHaveAttribute('data-phase', 'play');
  const own = await mine(page).getAttribute('data-player');
  await page.keyboard.press('Space');
  await expect(button(page, /Call|Dive|Dash/)).toBeVisible();
  await page.keyboard.press('e');
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', own!);
  expect(errors).toEqual([]);
});

test('plays Flying Disc with the mouse', async ({ page }) => {
  await page.goto('/play/flying-disc?mode=local');
  await begin(page);
  await expect(disc(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
  const to = await spot(page, 0.4, 0.85);
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await expect.poll(() => aimY(page)).toBeGreaterThan(400);
  await page.mouse.click(to.x, to.y);
  await expect.poll(() => flights(page)).toContain('pass');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
});

test('plays Flying Disc online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'flying-disc', {
    settings: { goal: '5' },
    start: true,
  });
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const) {
    const own = await middle(frameOf(p).locator(`[data-zone="${seat}"]`));
    const other = await middle(frameOf(p).locator(`[data-zone="${1 - seat}"]`));
    expect(own.x).toBeLessThan(other.x);
  }
  await expect(disc(page)).toHaveAttribute('data-phase', 'play');
  const was = await mine(t.guest, 1).getAttribute('data-player');
  await t.guest.keyboard.press('q');
  await expect(mine(t.guest, 1)).not.toHaveAttribute('data-player', was!);
  await page.keyboard.press('Space');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

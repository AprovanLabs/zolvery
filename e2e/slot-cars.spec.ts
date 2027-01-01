import { expect, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';
import { begin, field, frameOf, press, seatLive, spot, watchErrors } from './realtime';

const car = (page: Page, seat: number) => frameOf(page).locator(`[data-car="${seat}"]`);
const gone = async (page: Page, seat: number) =>
  Number(await car(page, seat).getAttribute('data-d'));

test('races Slot Cars against the computer @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/slot-cars?mode=local');
  await begin(page);
  const track = (await field(page).boundingBox())!;
  expect(track.height > track.width).toBe(isMobile);
  await expect.poll(() => gone(page, 1)).toBeGreaterThan(50);
  expect(await gone(page, 0)).toBe(0);

  const hand = await press(page, await spot(page, 0.5, 0.6));
  await expect.poll(() => gone(page, 0)).toBeGreaterThan(100);
  // Held flat out, the car leaves the track in a bend.
  await expect(frameOf(page).locator('.z-arena-call')).toHaveText('Off the track');
  await hand.up();
  await expect(car(page, 0)).not.toHaveAttribute('data-off');
  if (!isMobile) {
    const d = await gone(page, 0);
    await page.keyboard.down('Space');
    await expect.poll(() => gone(page, 0)).toBeGreaterThan(d + 50);
    await page.keyboard.up('Space');
  }
  expect(errors).toEqual([]);
});

test('races four cars over the crossover', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/slot-cars');
  await choose(page, 'Players', '4');
  await choose(page, 'Track', 'eight');
  await startGame(page);
  await begin(page);
  await expect(frameOf(page).locator('[data-car]')).toHaveCount(4);
  // Past the bridge.
  await expect.poll(() => gone(page, 3)).toBeGreaterThan(800);
  expect(errors).toEqual([]);
});

test('races on a new track @phone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/slot-cars');
  await choose(page, 'Track', 'new');
  await startGame(page);
  await begin(page);
  await expect.poll(() => gone(page, 1)).toBeGreaterThan(50);
  const hand = await press(page, await spot(page, 0.5, 0.6));
  await expect.poll(() => gone(page, 0)).toBeGreaterThan(100);
  await expect(frameOf(page).locator('.z-arena-call')).toHaveText('Off the track');
  await hand.up();
  expect(errors).toEqual([]);
});

test('races online over a slow connection', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'slot-cars', {
    settings: { laps: '3', track: 'hook' },
    lag: 60,
    start: true,
  });
  await t.guest.keyboard.down('Space');
  await expect.poll(() => gone(page, 1)).toBeGreaterThan(100);
  await t.guest.keyboard.up('Space');
  expect(await gone(t.guest, 0)).toBe(0);

  // The host feathers the throttle to the finish.
  await frameOf(page)
    .locator('body')
    .evaluate(() => {
      let on = false;
      setInterval(() => {
        on = !on;
        dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: ' ' }));
      }, 250);
    });
  await expect.poll(() => gone(t.guest, 0)).toBeGreaterThan(100);
  for (const p of [page, t.guest])
    await expect(p.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 60_000 });
  const end = (await t.table()).match.observation;
  expect(end.result.winners).toEqual([0]);
  await expect(field(t.guest)).toHaveAttribute('aria-label', /1st, lap 3 of 3\. You 2nd/);
  expect(errors).toEqual([]);
  await t.close();
});

import { expect, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';
import {
  begin,
  field,
  forfeit,
  frameOf,
  hideHost,
  middle,
  playing,
  press,
  pressAs,
  seatLive,
  watchErrors,
} from './realtime';

const table = (page: Page) => frameOf(page).locator('[data-phase]');
const pucks = (page: Page, side: number) => frameOf(page).locator(`[data-side="${side}"]`);
const shots = async (page: Page) => Number(await table(page).getAttribute('data-shots'));

/** Takes hold of a puck and pulls it back toward the player's own end. */
async function pullBack(page: Page, side = 0) {
  await expect(table(page)).toHaveAttribute('data-phase', 'play');
  const b = (await field(page).boundingBox())!;
  const tall = b.height > b.width;
  const at = await middle(pucks(page, side).first());
  const hand = await press(page, { x: at.x, y: at.y });
  await hand.to(tall ? { x: at.x, y: at.y + 90 } : { x: at.x - 110, y: at.y });
  await expect(frameOf(page).locator(`[data-held][data-side="${side}"]`)).toBeVisible();
  await expect(frameOf(page).locator('[data-aim]')).toBeAttached();
  return hand;
}

/** Which way the aim line points on screen, as a unit vector. */
const aimOf = (page: Page) =>
  frameOf(page)
    .locator('[data-aim] line')
    .first()
    .evaluate((l: SVGLineElement) => {
      const m = l.getScreenCTM()!;
      const a = new DOMPoint(l.x1.baseVal.value, l.y1.baseVal.value).matrixTransform(m);
      const b = new DOMPoint(l.x2.baseVal.value, l.y2.baseVal.value).matrixTransform(m);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
    });

/** Checks that the aim follows a finger numbered as an iPhone may number it. */
async function steer(page: Page, side = 0) {
  await expect(table(page)).toHaveAttribute('data-phase', 'play');
  const b = (await field(page).boundingBox())!;
  const tall = b.height > b.width;
  // The puck in the middle of this side.
  const at = await middle(frameOf(page).locator(`[data-puck="${side * 5 + 4}"]`));
  const hand = await pressAs(page, -1525662976, at);
  for (const across of [0, -0.6, 0.6]) {
    const back = { x: tall ? across : -1, y: tall ? 1 : across };
    await hand.to({ x: at.x + back.x * 60, y: at.y + back.y * 60 });
    const d = Math.hypot(back.x, back.y);
    await expect
      .poll(async () => {
        const aim = await aimOf(page);
        return Math.hypot(aim.x + back.x / d, aim.y + back.y / d);
      })
      .toBeLessThan(0.1);
  }
  await hand.to(at);
  await expect(frameOf(page).locator('[data-aim]')).toHaveCount(0);
  await hand.up();
  await expect(frameOf(page).locator(`[data-held][data-side="${side}"]`)).toHaveCount(0);
  expect(await shots(page)).toBe(0);
}

test('slings pucks against the computer @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/sling-puck?mode=local');
  await begin(page);
  const b = (await field(page).boundingBox())!;
  expect(b.height > b.width).toBe(isMobile);
  await expect(frameOf(page).locator('[data-puck]')).toHaveCount(10);
  const mine = await middle(pucks(page, 0).first());
  const theirs = await middle(pucks(page, 1).first());
  if (isMobile) expect(mine.y).toBeGreaterThan(theirs.y);
  else expect(mine.x).toBeLessThan(theirs.x);

  await steer(page);
  const hand = await pullBack(page);
  await hand.up();
  await expect.poll(() => shots(page)).toBe(1);
  await expect(frameOf(page).getByRole('timer')).not.toHaveText('50s');

  if (!isMobile) {
    await page.keyboard.press('q');
    await expect(frameOf(page).locator('[data-pick]')).toBeAttached();
    await page.keyboard.down(' ');
    await expect(frameOf(page).locator('[data-aim]')).toBeAttached();
    await page.keyboard.up(' ');
    await expect.poll(() => shots(page)).toBe(2);
  }
  expect(errors).toEqual([]);
});

test('ends a round when one side clears', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/play/sling-puck');
  await choose(page, 'First to', '1');
  await startGame(page);
  await begin(page);
  await expect(frameOf(page).locator('.z-arena-call')).toBeVisible({ timeout: 70_000 });
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 15_000 });
});

test('plays online over a slow connection', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'sling-puck', {
    settings: { goal: '1' },
    lag: 60,
  });
  const mine = await middle(pucks(t.guest, 1).first());
  expect(mine.x).toBeLessThan((await middle(pucks(t.guest, 0).first())).x);

  // A finger lifted while the match waits for the other player lets go of its puck.
  await expect(table(t.guest)).toHaveAttribute('data-phase', 'play');
  const at = await middle(frameOf(t.guest).locator('[data-puck="9"]'));
  const held = frameOf(page).locator('[data-held][data-side="1"]');
  const finger = await pressAs(t.guest, 7, at);
  await finger.to({ x: at.x - 60, y: at.y + 30 });
  await expect(held).toBeVisible();
  await hideHost(page, true);
  await expect(frameOf(t.guest).getByText(/^Waiting for /)).toBeVisible();
  await finger.up();
  await hideHost(page, false);
  await playing(t.guest);
  await expect(held).toHaveCount(0);
  await expect(frameOf(t.guest).locator('[data-aim]')).toHaveCount(0);

  await steer(t.guest, 1);

  // Each player sees the other draw back.
  const a = await pullBack(page, 0);
  const b = await pullBack(t.guest, 1);
  await expect(frameOf(page).locator('[data-held][data-side="1"]')).toBeVisible();
  await expect(frameOf(t.guest).locator('[data-held][data-side="0"]')).toBeVisible();
  await a.up();
  await b.up();
  await expect.poll(() => shots(page)).toBe(1);
  await expect.poll(() => shots(t.guest)).toBe(1);
  await expect(frameOf(page).locator('[data-held]')).toHaveCount(0);

  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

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

const player = (page: Page, seat: number) => frameOf(page).locator(`[data-player="${seat}"]`);
const ball = (page: Page) => frameOf(page).locator('[data-ball]');
const num = async (page: Page, seat: number, axis: 'x' | 'y') =>
  Number(await player(page, seat).getAttribute(`data-${axis}`));

/** Runs toward the far end of one sideline, or the other. */
async function runTo(page: Page, side: number) {
  const b = (await field(page).boundingBox())!;
  const at = await (b.height > b.width ? spot(page, side, 0.7) : spot(page, 0.3, side));
  const hand = await press(page, at);
  await hand.to({ x: at.x + 1, y: at.y + 1 });
  return hand;
}

/** Parks a player in a corner by the net, out of the way of most balls. */
const dodge = (page: Page) =>
  frameOf(page)
    .locator('body')
    .evaluate(() => {
      const svg = document.querySelector('.z-arena-svg')!;
      const r = svg.getBoundingClientRect();
      svg.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'mouse',
          clientX: r.left + r.width * 0.45,
          clientY: r.top + 5,
        }),
      );
    });

test('plays Tennis against the computer @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/tennis?mode=local');
  await begin(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const mine = await middle(player(page, 0));
  const theirs = await middle(player(page, 1));
  if (isMobile) expect(mine.y).toBeGreaterThan(theirs.y);
  else expect(mine.x).toBeLessThan(theirs.x);

  await expect(ball(page)).toHaveAttribute('data-phase', 'rally');
  const hand = await runTo(page, 0.1);
  await expect.poll(() => num(page, 0, 'y')).toBeLessThan(150);
  await hand.up();
  if (!isMobile) {
    await page.keyboard.down('ArrowDown');
    await expect.poll(() => num(page, 0, 'y')).toBeGreaterThan(250);
    await page.keyboard.up('ArrowDown');
  }
  expect(errors).toEqual([]);
});

test('scores a point in a tiebreak', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/play/tennis');
  await choose(page, 'Match', '0');
  await startGame(page);
  await begin(page);
  await expect(field(page)).toHaveAttribute('aria-label', /You 0\. Bot 0$/);
  await dodge(page);
  await expect(frameOf(page).locator('.z-arena-call')).toBeVisible({ timeout: 40_000 });
  await expect(field(page)).not.toHaveAttribute('aria-label', /You 0\. Bot 0$/);
});

test('plays online over a slow connection', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'tennis', {
    settings: { format: '1' },
    lag: 60,
  });
  const mine = await middle(player(t.guest, 1));
  expect(mine.x).toBeLessThan((await middle(player(t.guest, 0))).x);

  // Each player sees the other move.
  const a = await runTo(page, 0.5);
  await expect.poll(() => num(t.guest, 0, 'y')).toBeCloseTo(270, -2);
  await a.up();
  const b = await runTo(t.guest, 0.05);
  await expect.poll(() => num(page, 1, 'y')).toBeGreaterThan(400);
  await b.up();

  // Both players see the same point won.
  await dodge(page);
  await dodge(t.guest);
  const seen = async (p: Page) => (await field(p).getAttribute('aria-label'))!.match(/\d+/g)!;
  await expect
    .poll(async () => (await seen(page)).join(' '), { timeout: 40_000 })
    .not.toBe('0 0 0 0');
  const scores = await seen(page);
  await expect.poll(() => seen(t.guest)).toEqual(scores);
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

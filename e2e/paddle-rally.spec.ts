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

const paddle = (page: Page, seat: number) => frameOf(page).locator(`[data-paddle="${seat}"]`);
const ball = (page: Page) => frameOf(page).locator('[data-ball]');
const y = async (page: Page, seat: number) => Number(await paddle(page, seat).getAttribute('y'));

/** Moves the paddle to one side of the court. */
async function slide(page: Page, side: number) {
  const b = (await field(page).boundingBox())!;
  const at = await (b.height > b.width ? spot(page, side, 0.6) : spot(page, 0.4, side));
  const hand = await press(page, at);
  await hand.to({ x: at.x + 1, y: at.y + 1 });
  return hand;
}

/** Keeps the paddle out of the ball's way. */
const dodge = (page: Page) =>
  frameOf(page)
    .locator('body')
    .evaluate(() => {
      const svg = document.querySelector('.z-arena-svg')!;
      setInterval(() => {
        const r = svg.getBoundingClientRect();
        const b = document.querySelector('[data-ball]');
        if (!b) return;
        const low = Number(b.getAttribute('cy')) < 300;
        svg.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerType: 'mouse',
            clientX: r.left + 50,
            clientY: low ? r.bottom - 5 : r.top + 5,
          }),
        );
      }, 100);
    });

test('plays Paddle Rally against the computer @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/paddle-rally?mode=local');
  await begin(page);
  const court = (await field(page).boundingBox())!;
  expect(court.height > court.width).toBe(isMobile);
  const mine = await middle(paddle(page, 0));
  const theirs = await middle(paddle(page, 1));
  // Your own paddle is on the left, or below on a phone.
  if (isMobile) expect(mine.y).toBeGreaterThan(theirs.y);
  else expect(mine.x).toBeLessThan(theirs.x);

  const hand = await slide(page, 0.1);
  await expect
    .poll(async () => {
      const p = await middle(paddle(page, 0));
      return isMobile ? (p.x - court.x) / court.width : (p.y - court.y) / court.height;
    })
    .toBeLessThan(0.25);
  await hand.up();
  if (!isMobile) {
    await page.keyboard.down('ArrowDown');
    await expect.poll(() => y(page, 0)).toBeGreaterThan(300);
    await page.keyboard.up('ArrowDown');
  }
  const x = await ball(page).getAttribute('cx');
  await expect.poll(() => ball(page).getAttribute('cx')).not.toBe(x);
  expect(errors).toEqual([]);
});

test('finishes a short match', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/play/paddle-rally');
  await choose(page, 'First to', '3');
  await startGame(page);
  await begin(page);
  await dodge(page);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(frameOf(page).getByRole('button', { name: 'Start' })).toBeVisible();
});

test('plays online over a slow connection', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'paddle-rally', {
    settings: { goal: '3' },
    lag: 60,
  });
  const mine = await middle(paddle(t.guest, 1));
  expect(mine.x).toBeLessThan((await middle(paddle(t.guest, 0))).x);

  // Each player sees the other move.
  const a = await slide(page, 0.05);
  await expect.poll(() => y(t.guest, 0)).toBeLessThan(10);
  await a.up();
  const b = await slide(t.guest, 0.05);
  await expect.poll(() => y(page, 1)).toBeGreaterThan(470);
  await b.up();

  await dodge(page);
  await dodge(t.guest);
  for (const p of [page, t.guest])
    await expect(p.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 60_000 });
  const end = (await t.table()).match.observation;
  expect(end.result.winners).toHaveLength(1);
  const score = async (p: Page) => (await field(p).getAttribute('aria-label'))!.match(/\d+/g);
  const seen = await score(page);
  expect(seen![end.result.winners[0]]).toBe('3');
  await expect.poll(() => score(t.guest)).toEqual(seen);
  expect(errors).toEqual([]);
  await t.close();
});

test('plays online through the server', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const t = await seatLive(page, browser, baseURL!, 'paddle-rally', { relay: true });
  const hand = await slide(t.guest, 0.9);
  await expect.poll(() => y(page, 1)).toBeLessThan(10);
  await hand.up();
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  await t.close();
});

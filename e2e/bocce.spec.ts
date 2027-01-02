import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const court = (page: Page) => frame(page).getByRole('application', { name: 'Bocce court' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Throw power' });
const ball = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const left = (page: Page, side: number) => frame(page).locator('.bocce-left').nth(side);
const tally = (page: Page, side: number) => frame(page).locator(`[data-tally="${side}"]`);
const OPENING = 'Aim near the pallino. The guide shows halfway.';

async function fits(page: Page) {
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/bocce?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await fits(page);
  return errors;
}

async function mid(page: Page, n?: number) {
  const b = (await (n === undefined ? court(page) : ball(page, n)).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function toss(page: Page, key?: string) {
  await expect(court(page)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await power(page).focus();
  if (key) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
}

async function skip(page: Page) {
  await expect(court(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
}

/** How far the guide must turn to face the pallino, and the distance to it. */
const read = (page: Page) =>
  court(page).evaluate((svg) => {
    const nums = (s: string | null) => (s ?? '').match(/-?[\d.]+/g)!.map(Number);
    const [x, y, ex, ey] = nums(svg.querySelector('.bocce-reach path')!.getAttribute('d'));
    const [vx, vy] = nums(svg.querySelector('[data-ball="0"]')!.getAttribute('transform'));
    const up = svg.parentElement!.hasAttribute('data-turned');
    const [jx, jy] = up ? [1000 - vy, vx] : [vx, vy];
    const half = svg.querySelector('.bocce-half') ? Math.hypot(ex - x, ey - y) : 0;
    return {
      turn: Math.atan2(jy - y, jx - x) - Math.atan2(ey - y, ex - x),
      far: Math.hypot(jx - x, jy - y),
      half,
    };
  });

/** Throws a ball to stop just short of the pallino. */
async function draw(page: Page) {
  await expect(court(page)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  const { far } = await read(page);
  await power(page).focus();
  for (let i = 0; i < 40; i++) {
    const by = (far - 60) / 2 - (await read(page)).half;
    if (Math.abs(by) < 8) break;
    const key = by > 0 ? 'ArrowUp' : 'ArrowDown';
    await page.keyboard.press(Math.abs(by) > 30 ? key : `Shift+${key}`);
  }
  await page.keyboard.press('Enter');
}

test('aims, rolls, and lobs against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const t = await mid(page);
  expect(t.b.height > t.b.width).toBe(isMobile);
  await expect(frame(page).locator('.z-shots .z-hidden').last()).toContainText('Pallino at');

  // A press along the line moves the ball there.
  const p = await mid(page, 1);
  await page.mouse.click(p.x + (isMobile ? 50 : 0), p.y + (isMobile ? 0 : 60));
  const q = await mid(page, 1);
  expect(isMobile ? q.x - p.x : q.y - p.y).toBeCloseTo(isMobile ? 50 : 60, -1);

  // A press on the pallino aims at it.
  const j = await mid(page, 0);
  await page.mouse.click(j.x, j.y);
  await expect.poll(async () => Math.abs((await read(page)).turn)).toBeLessThan(0.01);

  const bar = (await power(page).boundingBox())!;
  const x = bar.x + bar.width / 2;
  await page.mouse.move(x, bar.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, bar.y + 20 + Math.max(80, bar.height * 0.72) * 0.3, { steps: 6 });
  await page.mouse.up();
  await expect(court(page)).toHaveAttribute('data-rolling', 'true');
  await expect(left(page, 0)).toHaveAttribute('data-left', '3');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await court(page).getAttribute('data-rolling')) await court(page).click();
    await expect(court(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(ball(page, 5)).toBeVisible();

  const lob = frame(page).getByRole('button', { name: 'Lob' });
  await lob.click();
  await expect(lob).toHaveAttribute('aria-pressed', 'true');
  await toss(page);
  await expect(left(page, 0)).toHaveAttribute('data-left', '2');
  await expect(court(page)).toHaveAttribute('data-live', 'true', { timeout: 20000 });
  await expect(frame(page).getByRole('button', { name: 'Roll' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(errors).toEqual([]);
});

test('scores a round in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await draw(page);
  await skip(page);
  await expect(tally(page, 0)).toHaveText('+1');
  await expect(status(page)).toContainText("Player 2's turn.");
  // The side behind throws all four.
  for (let i = 0; i < 4; i++) {
    await toss(page, 'Home');
    await skip(page);
    await expect(left(page, 1)).toHaveAttribute('data-left', String(3 - i));
  }
  await expect(frame(page).locator('.bocce-ring')).toBeVisible();
  await expect(status(page)).toHaveText("Player 1's turn. Player 1 holds 1 point. Add another.");
  for (let i = 0; i < 3; i++) {
    await toss(page, 'Home');
    await skip(page);
  }
  await expect(status(page)).toHaveText(
    /^Player 1 scores \d points?\. Player 1's turn\. Throw first\.$/,
  );
  await expect(frame(page).locator('.bocce-bar')).toContainText('Round 2');
  expect(errors).toEqual([]);
});

test('plays doubles with four @phone', async ({ page, isMobile }) => {
  await page.goto('/play/bocce');
  await choose(page, 'Players', '4');
  await choose(page, 'Opponents', 'person');
  await startGame(page);
  await expect(frame(page).locator('.z-seat')).toHaveCount(2);
  await fits(page);
  // A soft throw from the edge leaves the middle open.
  const p = await mid(page, 1);
  const t = await mid(page);
  if (isMobile) await page.mouse.click(t.b.x + 20, p.y);
  else await page.mouse.click(p.x, t.b.y + 20);
  await court(page).focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
  await toss(page, 'Home');
  await skip(page);
  await expect(left(page, 0)).toHaveAttribute('data-left', '3');
  await expect(status(page)).toContainText("Player 2's turn.");
  await draw(page);
  await skip(page);
  await expect(status(page)).toContainText("Player 3's turn.");
});

test('plays Bocce at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'bocce', false, true);
  await expect(court(guest)).not.toHaveAttribute('data-live');
  await toss(page);
  await expect(court(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(tally(guest, 0)).toHaveText('+1');
  await expect(left(guest, 0)).toHaveAttribute('data-left', '3');
  await close();
});

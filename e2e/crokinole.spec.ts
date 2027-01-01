import { expect, type Page, test } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { choose, seatTwo, signIn, startGame, toSetup, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const board = (page: Page) => frame(page).getByRole('application', { name: 'Crokinole board' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Flick power' });
const disc = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const OPENING = 'Pull the power bar down. The guide shows halfway.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/crokinole?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await fits(page);
  return errors;
}

async function fits(page: Page) {
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function mid(page: Page, n?: number) {
  const b = (await (n === undefined ? board(page) : disc(page, n)).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function flick(page: Page, key?: string) {
  await expect(board(page)).toHaveAttribute('data-live', 'true');
  await power(page).focus();
  if (key) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
}

/** The open-board guide: how far it must turn to face the center, and its length. */
const read = (page: Page) =>
  frame(page)
    .locator('.z-guide')
    .evaluate((g) => {
      const bar = g.querySelector('.z-guide-half line');
      const [x, y, ex, ey] = ['x1', 'y1', 'x2', 'y2'].map((k) =>
        Number(g.querySelector('.z-guide-reach line')!.getAttribute(k)),
      );
      const turn = Math.atan2(500 - y, 500 - x) - Math.atan2(ey - y, ex - x);
      return {
        turn: Math.atan2(Math.sin(turn), Math.cos(turn)),
        half: bar ? Math.hypot(ex - x, ey - y) : 0,
      };
    });

/** Aims an open shot at the center and sets it to run `d`. */
async function aim(page: Page, d: number) {
  await expect(board(page)).toHaveAttribute('data-live', 'true');
  const t = await mid(page);
  await page.mouse.click(t.x, t.y);
  await expect.poll(async () => Math.abs((await read(page)).turn)).toBeLessThan(0.01);
  await power(page).focus();
  for (let i = 0; i < 60; i++) {
    const by = d / 2 - (await read(page)).half;
    if (Math.abs(by) < 6) break;
    const key = by > 0 ? 'ArrowUp' : 'ArrowDown';
    await page.keyboard.press(Math.abs(by) > 30 ? key : `Shift+${key}`);
  }
}

async function skip(page: Page) {
  await expect(board(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
}

test('places and flicks a disc against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const t = await mid(page);
  const p = await mid(page, 0);
  expect(p.y).toBeGreaterThan(t.y);
  expect(Math.abs((await read(page)).turn)).toBeGreaterThan(0.06);

  // A press near the hole aims at that spot without snapping to the center.
  await page.mouse.click(t.x + 12, t.y);
  await expect.poll(async () => (await read(page)).turn).toBeCloseTo(-Math.atan2(12, p.y - t.y), 2);

  // A press on the starting line moves the disc there.
  const r = p.y - t.y;
  await page.mouse.click(t.x + r * 0.6, t.y + r * 0.8);
  const q = await mid(page, 0);
  expect(q.x - p.x).toBeGreaterThan(r * 0.5);
  expect(Math.hypot(q.x - t.x, q.y - t.y)).toBeCloseTo(r, -1);
  await page.mouse.click(t.x, t.y);
  await expect(frame(page).locator('.z-hidden[aria-live]')).toContainText('toward a hole');

  const bar = (await power(page).boundingBox())!;
  const x = bar.x + bar.width / 2;
  await page.mouse.move(x, bar.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, bar.y + 20 + Math.max(80, bar.height * 0.72) * 0.3, { steps: 6 });
  await page.mouse.up();
  await expect(board(page)).toHaveAttribute('data-rolling', 'true');
  await expect(frame(page).locator('.crok-left').first()).toHaveAttribute('title', '5 left');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await board(page).getAttribute('data-rolling')) await board(page).click();
    await expect(board(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(disc(page, 2)).toBeVisible();
  expect(errors).toEqual([]);
});

test('scores a round in a shared game', async ({ page }) => {
  const errors = await open(page);
  await toSetup(page);
  await choose(page, 'Opponent', 'person');
  await choose(page, 'Play to', '100');
  await startGame(page);
  await flick(page);
  await skip(page);
  await expect(disc(page, 0)).toBeVisible();
  await expect(status(page)).toHaveText("Player 2's turn. Hit an opposing disc.");
  await expect(frame(page).locator('.crok-now b').first()).toHaveText('15');
  for (let i = 1; i < 12; i++) {
    await flick(page, 'Home');
    await skip(page);
  }
  await expect(status(page)).toHaveText(
    /^Player 1 scores \d+\. Player 2's turn\. Reach the inner ring\. The guide shows halfway\.$/,
  );
  await expect(frame(page).locator('.crok-score').first()).not.toHaveText('0');
  await expect(frame(page).locator('.crok-bar')).toContainText('Round 2');
  expect(errors).toEqual([]);
});

test('plays doubles with four @phone', async ({ page }) => {
  await page.goto('/play/crokinole');
  await choose(page, 'Players', '4');
  await choose(page, 'Opponents', 'person');
  await startGame(page);
  const seats = frame(page).locator('.z-seat');
  await expect(seats).toHaveCount(4);
  await fits(page);
  const color = (i: number) =>
    seats.nth(i).evaluate((el) => (el as HTMLElement).style.getPropertyValue('--z-seat'));
  expect(await color(2)).toBe(await color(0));
  expect(await color(1)).not.toBe(await color(0));

  const t = await mid(page);
  await flick(page, 'Home');
  await skip(page);
  await expect(status(page)).toHaveText(
    "Short of the inner ring. Player 2's turn. Reach the inner ring. The guide shows halfway.",
  );
  // Play passes to the left.
  expect((await mid(page, 1)).x).toBeLessThan(t.x - t.b.width / 4);
});

test('plays Crokinole at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'crokinole', false, true);
  await expect(frame(guest).locator('.z-seat[aria-current="true"]')).toHaveCount(1);
  await expect(board(guest)).not.toHaveAttribute('data-live');
  await aim(page, 495);
  await flick(page);
  await expect(board(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(frame(guest).locator('.crok-now b').first()).toHaveText('20');
  // Each player sits at the bottom.
  expect((await mid(guest, 1)).y).toBeGreaterThan((await mid(guest)).y);
  await close();
});

test('teams up with a friend in Crokinole', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  const r = await page.request.post('/api/tables', { data: { game: 'crokinole' } });
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(tablePath(id));
  await guest.getByRole('button', { name: 'Join table' }).click();
  await guest.getByRole('button', { name: 'Switch to Blue' }).click();
  await expect(page.getByRole('list', { name: 'Blue' })).toContainText(bo);
  await page.getByRole('button', { name: 'Start with 2 computer players' }).click();
  for (const p of [page, guest]) {
    await expect(p.locator('.game-frame[data-ready]')).toBeVisible();
    const seats = frame(p).locator('.z-seat');
    await expect(seats).toHaveCount(4);
    const color = (i: number) =>
      seats.nth(i).evaluate((el) => (el as HTMLElement).style.getPropertyValue('--z-seat'));
    expect(await color(2)).toBe(await color(0));
    expect(await color(1)).not.toBe(await color(0));
  }
  await expect(status(page)).toHaveText('Your partner sits opposite. The guide shows halfway.');
  await flick(page);
  // Partners sit opposite, each seeing the board from their own side.
  await expect(disc(guest, 0)).toBeVisible({ timeout: 10000 });
  expect((await mid(guest, 0)).y).toBeLessThan((await mid(guest)).y);
  await other.close();
});

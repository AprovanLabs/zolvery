import { expect, type Locator, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const table = (page: Page) => frame(page).getByRole('application', { name: 'Pool table' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Shoot power' });
const aim = (page: Page) => frame(page).locator('.z-hidden[aria-live]');
const ball = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const OPENING = 'Pull the power bar down and let go to break.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/pool?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function middle(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

/** Shoots softly away from the rack, which is always a foul. */
async function foul(page: Page) {
  const cue = await middle(ball(page, 0));
  const rack = await middle(ball(page, 8));
  const d = Math.hypot(rack.x - cue.x, rack.y - cue.y);
  await page.mouse.click(cue.x - ((rack.x - cue.x) / d) * 70, cue.y - ((rack.y - cue.y) / d) * 70);
  await expect(aim(page)).toContainText('toward the side');
  await power(page).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
}

test('breaks and plays Pool against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  await expect(frame(page).locator('[data-ball]')).toHaveCount(16);
  const t = await middle(table(page));
  expect(t.b.height > t.b.width).toBe(isMobile);

  const spin = frame(page).getByRole('button', { name: /^Spin/ });
  await spin.click();
  await expect(spin).toHaveAccessibleName('Spin: Follow');

  const bar = await middle(power(page));
  // A press without a pull shoots nothing.
  await page.mouse.click(bar.x, bar.b.y + 20);
  await expect(status(page)).toHaveText(OPENING);
  await drag(page, bar.x, bar.b.y + 20, 0, bar.b.height * 0.6);
  await expect(table(page)).toHaveAttribute('data-rolling', 'true');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await table(page).getAttribute('data-rolling')) await table(page).click();
    await expect(table(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(status(page)).not.toHaveText(OPENING);
  expect(errors).toEqual([]);
});

test('aims, fouls, and places the cue ball in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(aim(page)).toContainText('Aiming 90 degrees');

  const fine = frame(page).getByRole('slider', { name: 'Fine aim' });
  const f = await middle(fine);
  await drag(page, f.x - 60, f.y, 120, 0);
  await expect(aim(page)).toContainText('Aiming 96 degrees');

  await foul(page);
  await expect(status(page)).toHaveText('Player 1 missed every ball. Drag the cue ball anywhere.');
  const cue = await middle(ball(page, 0));
  await drag(page, cue.x, cue.y, 200, 60);
  const moved = await middle(ball(page, 0));
  expect(moved.x - cue.x).toBeCloseTo(200, -1);
  expect(moved.y - cue.y).toBeCloseTo(60, -1);

  await table(page).focus();
  await page.keyboard.press('n');
  await expect(aim(page)).toContainText(/toward Ball \d+/);
  expect(errors).toEqual([]);
});

const degrees = async (page: Page) =>
  Number(/Aiming (\d+) degrees/.exec((await aim(page).textContent()) ?? '')![1]);

/** Waits for the table to settle the given way up, with everything on screen. */
async function lies(page: Page, upright: boolean) {
  let last = '';
  await expect
    .poll(
      async () => {
        const b = (await table(page).boundingBox())!;
        const s = (await status(page).boundingBox())!;
        const view = page.viewportSize()!;
        const now = JSON.stringify([b, s]);
        const still = now === last;
        last = now;
        return still && b.height > b.width === upright && s.y + s.height <= view.height;
      },
      { intervals: [300] },
    )
    .toBe(true);
  const view = page.viewportSize()!;
  for (const c of [
    power(page),
    frame(page).getByRole('slider', { name: 'Fine aim' }),
    frame(page).getByRole('button', { name: /^Spin/ }),
  ]) {
    const b = (await c.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(view.width);
    expect(b.y + b.height).toBeLessThanOrEqual(view.height);
  }
}

test('turns upright on portrait screens and aims the same way', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  for (const [width, height] of [
    [390, 664],
    [820, 1180],
    [1280, 720],
  ]) {
    const upright = height > width;
    await page.setViewportSize({ width, height });
    await lies(page, upright);
    const cue = await middle(ball(page, 0));
    const rack = await middle(ball(page, 8));
    if (upright) expect(rack.y).toBeLessThan(cue.y - 100);
    else expect(rack.x).toBeGreaterThan(cue.x + 100);

    // A press to the right of the cue ball aims right on screen.
    await page.mouse.click(cue.x + 60, cue.y);
    await expect.poll(() => degrees(page)).toBe(90);
    await page.mouse.click(cue.x, cue.y - 60);
    await expect.poll(() => degrees(page)).toBe(0);

    // Dragging the cue ball follows the pointer.
    const [dx, dy] = upright ? [-30, 20] : [-20, 30];
    await drag(page, cue.x, cue.y, dx, dy);
    const moved = await middle(ball(page, 0));
    expect(moved.x - cue.x).toBeCloseTo(dx, -1);
    expect(moved.y - cue.y).toBeCloseTo(dy, -1);
    await drag(page, moved.x, moved.y, -dx, -dy);

    // The fine aim turns clockwise whichever way it stands.
    await page.mouse.click(cue.x + 60, cue.y);
    await expect.poll(() => degrees(page)).toBe(90);
    const fine = await middle(frame(page).getByRole('slider', { name: 'Fine aim' }));
    if (fine.b.height > fine.b.width) await drag(page, fine.x, fine.y + 50, 0, -100);
    else await drag(page, fine.x - 50, fine.y, 100, 0);
    await expect.poll(() => degrees(page)).toBe(95);
  }
  await page.setViewportSize({ width: 390, height: 664 });
  await lies(page, true);
  await foul(page);
  await expect(status(page)).toHaveText('Player 1 missed every ball. Drag the cue ball anywhere.');
  await lies(page, true);
  expect(errors).toEqual([]);
});

test('aims by touch on an upright table @phone', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium');
  const errors = await open(page);
  await lies(page, true);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  const cue = await middle(ball(page, 0));
  await send('touchStart', cue.x - 70, cue.y);
  await send('touchEnd');
  await expect.poll(() => degrees(page)).toBe(270);
  // Dragging up on the left of the cue ball turns the aim clockwise.
  await send('touchStart', cue.x - 70, cue.y);
  for (let i = 1; i <= 8; i++) await send('touchMove', cue.x - 70, cue.y - i * 8);
  await send('touchEnd');
  await expect.poll(() => degrees(page)).toBeGreaterThan(285);
  expect(await degrees(page)).toBeLessThan(340);
  expect(errors).toEqual([]);
});

test('plays nine-ball', async ({ page }) => {
  await page.goto('/play/pool');
  await choose(page, 'Game', 'nine');
  await startGame(page);
  await expect(frame(page).locator('[data-ball]')).toHaveCount(10);
  await expect(aim(page)).toContainText('toward Ball 1');
});

test('plays Pool at an online table', async ({ page, browser, baseURL }) => {
  const { ada, close, guest } = await seatTwo(page, browser, baseURL!, 'pool');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await foul(page);
  await expect(status(guest)).toHaveText(`${ada} missed every ball. Drag the cue ball anywhere.`, {
    timeout: 10000,
  });
  await expect(table(guest)).toHaveAttribute('data-live', 'true');
  await close();
});

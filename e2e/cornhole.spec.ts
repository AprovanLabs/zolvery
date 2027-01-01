import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const table = (page: Page) => frame(page).getByRole('application', { name: 'Cornhole lane' });
const tally = (page: Page, seat: number) => frame(page).locator(`[data-tally="${seat}"]`);
const left = (page: Page, seat: number) => frame(page).locator('[data-left]').nth(seat);
const OPENING = 'Drag toward the board and let go to throw.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/cornhole?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

/** Drags `ahead` pixels toward the board. */
async function drag(page: Page, ahead: number) {
  const b = (await table(page).boundingBox())!;
  const up = b.height > b.width;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(up ? x : x + ahead, up ? y - ahead : y, { steps: 6 });
  await page.mouse.up();
}

/** Throws with the opening aim, which lands on the middle of the board. */
async function toss(page: Page) {
  await expect(table(page)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await table(page).focus();
  await page.keyboard.press('Enter');
}

test('throws a bag against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  await expect(frame(page).getByRole('slider', { name: 'Throw power' })).toBeVisible();
  const b = (await table(page).boundingBox())!;
  expect(b.height > b.width).toBe(isMobile);

  // Dragging backward throws nothing.
  await drag(page, -60);
  await expect(status(page)).toHaveText(OPENING);

  await drag(page, 100);
  await expect(table(page)).toHaveAttribute('data-rolling', 'true');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await table(page).getAttribute('data-rolling')) await table(page).click();
    await expect(table(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(left(page, 0)).toHaveAttribute('data-left', '3');
  await expect(left(page, 1)).toHaveAttribute('data-left', '3');

  const lob = frame(page).getByRole('button', { name: 'Lob' });
  await lob.click();
  await expect(lob).toHaveAttribute('aria-pressed', 'true');
  await toss(page);
  await expect(left(page, 0)).toHaveAttribute('data-left', '2');
  expect(errors).toEqual([]);
});

test('settles a round in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await toss(page);
  await expect(left(page, 0)).toHaveAttribute('data-left', '3');
  await expect(table(page)).toHaveAttribute('data-live', 'true');
  await expect(tally(page, 0)).toHaveText('1');

  // Arrows steer the mark.
  const guide = frame(page).locator('.corn-guide');
  const across = async () => Number(await guide.getAttribute('data-x'));
  await table(page).focus();
  await expect(async () => {
    if ((await across()) === 130) await page.keyboard.press('ArrowLeft');
    await expect.poll(across, { timeout: 500 }).toBeLessThan(130);
  }).toPass();
  await page.keyboard.press('ArrowRight');
  await expect.poll(across).toBe(130);

  await expect(async () => {
    await table(page).focus();
    await page.keyboard.press('2');
    await expect(frame(page).getByRole('button', { name: 'Lob' })).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 500 },
    );
  }).toPass();

  for (let i = 1; i < 8; i++) {
    await toss(page);
    if (i < 7) await expect(left(page, i % 2)).toHaveAttribute('data-left', `${3 - (i >> 1)}`);
    else await expect(table(page)).toHaveAttribute('data-rolling', 'true');
    await page.keyboard.press('Escape');
  }
  await expect(status(page)).toHaveText(/(scores \d+ points?|Points cancel out|Nobody scores)\./);
  await expect(frame(page).locator('.corn-round')).toHaveText('Round 2');
  await expect(left(page, 0)).toHaveAttribute('data-left', '4');
  await expect(tally(page, 0)).toHaveText('0');
  // Only one side can score in a round.
  await expect(frame(page).getByRole('img', { name: '0 of 7' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Cornhole at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'cornhole');
  await expect(status(guest)).toHaveText('Waiting…');
  await toss(page);
  await expect(table(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(tally(guest, 0)).toHaveText('1');
  await close();
});

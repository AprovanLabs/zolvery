import { expect, type Page, test } from '@playwright/test';
import { COURTS, rangeOf, sureShot } from '../games/basketball/hoop';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const court = (page: Page) => frame(page).getByRole('application', { name: 'Basketball court' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Shoot power' });
const spotButton = (page: Page, n: number) =>
  frame(page).getByRole('button', { name: n === 1 ? '1 pt' : `${n} pts`, exact: true });
const OPENING = 'Drag back anywhere and let go to shoot.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/basketball?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

/** Drags back the way that sinks the surest shot from `spot`. */
async function sink(page: Page, spot: number) {
  const name = await frame(page).locator('.hoops-name').textContent();
  const c = COURTS.find((c) => c.name === name)!;
  const s = sureShot(c, spot);
  const [lo, hi] = rangeOf(c, spot);
  const b = (await court(page).boundingBox())!;
  const reach = Math.max(130, Math.min(220, Math.max(b.width, b.height) * 0.32));
  const far = 16 + ((s.power / 1000 - lo) / (hi - lo)) * reach;
  const len = Math.hypot(s.x, s.y);
  const x = b.x + b.width * 0.6;
  const y = b.y + b.height * 0.3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - (s.x / len) * far, y - (s.y / len) * far, { steps: 6 });
  await expect(power(page)).toHaveAttribute('data-pulling', 'true');
  await page.mouse.up();
  await expect(court(page)).toHaveAttribute('data-rolling', 'true');
}

/** The weakest shot, which always misses. */
async function airball(page: Page) {
  await power(page).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(court(page)).toHaveAttribute('data-rolling', 'true');
}

async function settle(page: Page) {
  await expect(async () => {
    if (await court(page).getAttribute('data-rolling')) await court(page).click();
    await expect(court(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

test('picks a spot and scores by dragging back @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const before = await court(page).boundingBox();

  // The marks under the floor pick a spot too.
  await frame(page).locator('.hoops-mark').nth(1).click();
  await expect(spotButton(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await spotButton(page, 1).click();
  await expect(spotButton(page, 1)).toHaveAttribute('aria-pressed', 'true');

  await sink(page, 0);
  await expect(status(page)).toContainText(/Swish! \+2|It drops! \+1/, { timeout: 8000 });
  await settle(page);
  await expect(frame(page).locator('.z-seat-score').first()).not.toHaveText('0');
  expect(await court(page).boundingBox()).toEqual(before);

  await airball(page);
  await expect(status(page)).toContainText('Your turn.', { timeout: 15000 });
  await expect(frame(page).locator('.hoops-sub')).toContainText('Shot 3/10');
  expect(errors).toEqual([]);
});

test('passes the ball after two shots', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await court(page).focus();
  await page.keyboard.press('3');
  await expect(spotButton(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await airball(page);
  await settle(page);
  await expect(spotButton(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await airball(page);
  await expect(status(page)).toContainText("Player 2's turn.");
  await expect(spotButton(page, 1)).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('finishes a solo shootout', async ({ page }) => {
  await page.goto('/play/basketball');
  await choose(page, 'Players', '1');
  await choose(page, 'Shots', '6');
  await startGame(page);
  await expect(frame(page).locator('.z-stats')).toContainText('1/6');
  await sink(page, 0);
  await settle(page);
  await expect(frame(page).locator('.z-stat').nth(2)).toContainText('+1');
  for (let i = 1; i < 5; i++) {
    await airball(page);
    await expect(frame(page).locator('.z-stat').nth(1)).toContainText(`${i + 2}/6`, {
      timeout: 8000,
    });
  }
  await expect(status(page)).toContainText('Last shot!');
  await airball(page);
  await expect(status(page)).toHaveText('1 of 6 baskets.', { timeout: 8000 });
  await expect(frame(page).locator('.hoops-card')).toContainText('Best streak');
});

test('plays Basketball at an online table', async ({ page, browser, baseURL }) => {
  const { ada, close, guest } = await seatTwo(page, browser, baseURL!, 'basketball', false, true);
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await airball(page);
  await settle(page);
  await airball(page);
  await expect(status(guest)).toContainText('Your turn.', { timeout: 10000 });
  await expect(court(guest)).toHaveAttribute('data-live', 'true');
  await close();
});

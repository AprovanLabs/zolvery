import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/all-fives?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByText('First to 100')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const hand = (game: FrameLocator) => game.locator('.z-hand .z-card');
const can = (game: FrameLocator) => game.locator('.z-hand button:enabled');
const laid = (game: FrameLocator) => game.locator('.z-dom-laid');
const spot = (game: FrameLocator) => game.locator('.z-dom-end').first();
const over = (game: FrameLocator) => game.locator('.f-hands');

async function pick(game: FrameLocator) {
  const tile = can(game).first();
  await tile.waitFor({ timeout: 15_000 });
  if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click();
}

async function turn(game: FrameLocator) {
  await pick(game);
  const before = await laid(game).count();
  await spot(game).click();
  await expect
    .poll(async () => (await over(game).count()) || (await laid(game).count()) > before)
    .toBeTruthy();
}

test('plays All Fives against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await pick(game);
  // The bot may have gone first and left nothing that fits, so more were drawn.
  expect(await hand(game).count()).toBeGreaterThanOrEqual(7);
  await expect(status).toHaveText(/That makes|fits both ends|Your turn/);
  // Nothing may fit on the next turn, and then more dominoes are drawn at once.
  const chosen = game.locator('.z-hand [aria-pressed="true"]');
  const [name] = ((await chosen.getAttribute('aria-label')) ?? '').split(',');
  const played = game.locator(`.z-hand [aria-label^="${name}"]`);
  await expect(played).toHaveCount(1);
  await turn(game);
  await expect(played).toHaveCount(0);
  await expect.poll(() => laid(game).count(), { timeout: 15_000 }).toBeGreaterThan(1);
  await expect(can(game).first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('plays All Fives by keyboard through a round', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors } = await open(page);
  await reconfigure(page, 'Play to', '50');
  await expect(game.getByText('First to 50')).toBeVisible();

  const auto = game.getByRole('switch', { name: 'Auto-draw' });
  await can(game).first().waitFor({ timeout: 15_000 });
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'false');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'true');
  await can(game).first().focus();
  await page.keyboard.press('Escape');
  await expect(spot(game)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await spot(game).focus();
  const before = await laid(game).count();
  await page.keyboard.press('Enter');
  await expect.poll(() => laid(game).count()).toBeGreaterThan(before);

  for (let i = 0; i < 40; i++) {
    await expect(can(game).first().or(over(game))).toBeVisible({ timeout: 20_000 });
    if (await over(game).isVisible()) break;
    await turn(game);
  }
  await expect(over(game)).toContainText('pip');
  const next = game.getByRole('button', { name: 'Next round' });
  if (await next.isVisible()) {
    await next.click();
    await expect(hand(game)).toHaveCount(7);
  } else await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays All Fives at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ada, bo, host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'all-fives',
    false,
    true,
  );
  await expect(hand(host)).toHaveCount(7);
  await expect(hand(away)).toHaveCount(7);
  await expect(host.getByRole('status')).toContainText(/You start|Waiting…/);
  const sides = [
    { game: host, name: ada },
    { game: away, name: bo },
  ];
  if (!(await can(host).count())) sides.reverse();
  for (const i of [0, 1]) {
    const [now, other] = [sides[i], sides[1 - i]];
    await expect(other.game.getByRole('status')).toContainText('Waiting…');
    await expect(other.game.locator('.z-seat[aria-current="true"]')).toContainText(now.name);
    await turn(now.game);
    await expect(laid(other.game)).toHaveCount(i + 1);
  }
  await close();
});

import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

const end = (game: FrameLocator) => game.getByRole('button', { name: 'End turn' });
const ready = (game: FrameLocator) => game.locator('.sf-ready');
const steps = (game: FrameLocator) => game.locator('.sf-go');
const offer = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name}\\b`) });
const purse = (game: FrameLocator) => game.locator('.sf-purse');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/scrambleford?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(end(game)).toBeEnabled({ timeout: 15_000 });
  return { game, errors };
}

/** Buys an offer, which takes a second tap on a touch screen. */
async function buy(game: FrameLocator, name: string, touch: boolean) {
  if (!touch) return offer(game, name).click();
  await offer(game, name).tap();
  await expect(game.getByText('Tap again to buy.')).toBeVisible();
  await offer(game, name).tap();
}

test('explores, builds, and plays a match to the end @phone', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  const { game, errors } = await open(page);
  await expect(game.locator('.z-cell')).toHaveCount(100);
  await expect(purse(game)).toHaveAccessibleName(/^[46] coins, 1 more each turn/);
  const coins = Number(((await purse(game).getAttribute('aria-label')) ?? '').split(' ')[0]);
  const fog = game.locator('.sf-fog');
  const dark = await fog.count();
  expect(dark).toBeGreaterThan(60);
  await expect(game.locator('.sf-unit')).toHaveCount(1);
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  await offer(game, 'Guard').click();
  await expect(game.getByText('Move the unit off this town first.')).toBeVisible();
  await offer(game, 'Rider').click();
  await expect(game.getByText('Learn Riding to hire riders.')).toBeVisible();
  await offer(game, 'Trails').click();
  await expect(game.getByText('Learn Riding first.')).toBeVisible();
  await game.getByRole('button', { name: 'Town', exact: true }).click();

  await ready(game).click();
  await expect(steps(game).first()).toBeVisible();
  const village = game.locator('[aria-label*=", claim,"]');
  const claims = (await village.count()) > 0;
  await (claims ? village : steps(game)).first().click();
  await expect(steps(game)).toHaveCount(0);
  if (claims) {
    await expect(game.locator('.z-seat').first()).toContainText('2 towns');
    expect(await fog.count()).toBeLessThan(dark);
  }

  await buy(game, 'Guard', isMobile);
  await expect(game.getByText('Units 2/')).toBeVisible();
  await expect(purse(game)).toHaveAccessibleName(new RegExp(`^${coins - 2} coins`));
  if (coins === 4) {
    await offer(game, 'Grow').click();
    await expect(game.getByText('Growing costs 4 coins.')).toBeVisible();
  }

  await game.getByText('Field guide').click();
  await expect(game.getByText('Every unit gets 2 more health.')).toBeVisible();
  await game.getByText('Field guide').click();

  const next = async (round: number) => {
    await end(game).click();
    await expect(game.getByText(`Round ${round}/12`)).toBeVisible({ timeout: 15_000 });
    await expect(end(game)).toBeEnabled({ timeout: 15_000 });
  };
  await next(2);
  await next(3);
  await offer(game, 'Grow').click();
  await game.getByRole('button', { name: 'Back', exact: true }).click();
  await offer(game, 'Grow').click();
  await offer(game, 'Market').click();
  await expect(game.locator('[aria-label*="Your town, level 2, market"]')).toHaveCount(1);

  const again = page.getByRole('button', { name: 'Play again' });
  const over = game.getByText(/Last band standing|Won with|Tied at/);
  for (let round = 3; round <= 12; round++) {
    await expect(end(game).or(over)).toBeVisible({ timeout: 20_000 });
    if (await over.count()) break;
    await end(game).click();
    await expect(game.getByText(`Round ${round}/12`)).toHaveCount(0, { timeout: 20_000 });
  }
  await expect(over).toBeVisible();
  await expect(fog).toHaveCount(0);
  await expect(again).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays four on islands by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '4');
  await choose(page, 'Map', 'islands');
  await choose(page, 'Length', '10');
  await startGame(page);
  await expect(game.locator('.z-cell')).toHaveCount(121);
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.getByText('Round 1/10')).toBeVisible();
  await expect(end(game)).toBeEnabled({ timeout: 15_000 });
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  await ready(game).focus();
  await page.keyboard.press('n');
  await expect(steps(game).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(steps(game)).toHaveCount(0);
  await page.keyboard.press('n');
  await steps(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(steps(game)).toHaveCount(0);
  await page.keyboard.press('e');
  await expect(game.getByText('Round 2/10')).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('two people take turns online', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'scrambleford', false, true);
  await expect(host.locator('.z-cell')).toHaveCount(100);
  await expect(away.locator('.z-cell')).toHaveCount(100);
  await expect(end(host).or(host.getByRole('button', { name: 'Waiting…' }))).toBeVisible();
  const first = (await end(host).count()) ? host : away;
  const second = first === host ? away : host;
  await expect(end(first)).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Waiting…' })).toBeDisabled();
  await expect(second.locator('.sf-unit')).toHaveCount(1);
  await offer(first, 'Grow').click();
  await offer(first, 'Lookout').click();
  await expect(first.locator('[aria-label*="town, level 2"]')).toHaveCount(1);
  await expect(second.locator('.z-seat-score', { hasText: '2' })).toHaveCount(1);
  await expect(second.locator('[aria-label*="town, level 2"]')).toHaveCount(0);
  await end(first).click();
  await expect(end(second)).toBeEnabled();
  await ready(second).click();
  await steps(second).first().click();
  await expect(steps(second)).toHaveCount(0);
  await end(second).click();
  await expect(first.getByText('Round 2/12')).toBeVisible();
  await close();
});

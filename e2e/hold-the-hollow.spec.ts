import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const cards = (game: FrameLocator) => hand(game).getByRole('button');
const offers = (game: FrameLocator) =>
  game.getByRole('group', { name: 'New cards' }).getByRole('button');
const keeper = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name},`) });
const end = (game: FrameLocator) => game.getByRole('button', { name: /^End (hour|turn)/ });
const targets = (game: FrameLocator) => game.locator('.hh-target');
const steps = (game: FrameLocator) => game.locator('.hh-go');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/hold-the-hollow?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(keeper(game, 'Flint')).toBeEnabled();
  return { game, errors };
}

async function learn(game: FrameLocator) {
  await offers(game).first().click();
  await game.getByRole('button', { name: /^Learn / }).click();
  await expect(end(game)).toBeEnabled();
}

/** Plays every card that can be played on its first target. */
async function spend(game: FrameLocator) {
  for (let i = 0; i < (await cards(game).count()); i++) {
    const card = cards(game).nth(i);
    const name = (await card.getAttribute('aria-label')) ?? '';
    if (/Resting|Back soon|Can't be used/.test(name)) continue;
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    if (await targets(game).count()) await targets(game).first().click();
    else await card.click();
    await expect(card).toHaveAccessibleName(/Resting/);
  }
}

test('defends the hollow alone to the end @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await keeper(game, 'Sorrel').click();
  await expect(cards(game)).toHaveCount(3);
  await expect(game.locator('[aria-label^="Cottage"]')).toHaveCount(2);
  await expect(game.getByRole('status').filter({ hasText: 'Frost is coming.' })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  await cards(game).first().click();
  await expect(game.getByText('Melt 2 frost. Tap a marked spot.')).toBeVisible();
  await game.getByRole('button', { name: 'Put back' }).click();
  await expect(targets(game)).toHaveCount(0);
  await cards(game).first().click();
  await targets(game).first().click();
  await expect(cards(game).first()).toHaveAccessibleName(/Resting/);
  await expect(game.getByRole('img', { name: '2 embers' })).toBeVisible();

  await steps(game).first().click();
  await expect(steps(game)).toHaveCount(0);
  await end(game).click();
  await expect(offers(game)).toHaveCount(2);
  await learn(game);
  await expect(cards(game)).toHaveCount(4);
  await expect(cards(game).first()).toHaveAccessibleName(/Back soon/);
  await spend(game);

  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 30 && !(await again.isVisible()); i++) {
    if (await offers(game).count()) await learn(game);
    const stop = game.getByRole('button', { name: /^End (hour|anyway)/ });
    if (await stop.count()) await stop.click();
    await page.waitForTimeout(300);
  }
  await expect(again).toBeVisible();
  await expect(page.locator('.play-result strong')).toHaveText(/hollow froze|long night won/);
  await expect(game.getByText('more frost would have brought the dawn')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays beside two computer keepers by keyboard @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '3');
  await expect(
    page.locator('.options').getByLabel('Teammate skill', { exact: true }),
  ).toBeVisible();
  await startGame(page);
  await keeper(game, 'Burdock').click();
  await expect(cards(game)).toHaveCount(3);
  await expect(game.locator('.hh-pawn')).toHaveCount(3);
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  await cards(game).first().focus();
  await page.keyboard.press('1');
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('1');
  await targets(game).last().focus();
  await page.keyboard.press('Enter');
  await expect(cards(game).first()).toHaveAccessibleName(/Resting/);
  await page.keyboard.press('e');
  await expect(offers(game)).toHaveCount(2, { timeout: 30_000 });
  await learn(game);
  await expect(cards(game)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('defends the hollow together online', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'hold-the-hollow',
    false,
    true,
  );
  await expect(keeper(host, 'Flint')).toBeVisible();
  const first = (await keeper(host, 'Flint').isEnabled()) ? host : away;
  const second = first === host ? away : host;
  await keeper(first, 'Flint').click();
  await expect(keeper(second, 'Flint')).toBeDisabled();
  await keeper(second, 'Burdock').click();
  await expect(end(first)).toBeEnabled();
  await expect(second.getByRole('button', { name: 'Waiting…' })).toBeDisabled();
  await steps(first).first().click();
  await expect(second.getByText('Flint walks.').first()).toBeVisible();
  await end(first).click();
  await expect(end(second)).toBeEnabled();
  await cards(second).first().click();
  await targets(second).last().click();
  await expect(first.getByLabel(/shield 2/).first()).toBeVisible();
  await end(second).click();
  await expect(offers(second)).toHaveCount(2);
  await close();
});

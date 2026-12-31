import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const cards = (game: FrameLocator) => hand(game).locator('.z-card');
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const pile = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name}`) });
const tap = { position: { x: 10, y: 16 } };

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/quick-canasta?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(11);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

async function turn(game: FrameLocator) {
  await expect(game.getByRole('button', { name: 'Draw', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  const before = await cards(game).count();
  await pile(game, 'Deck').click();
  await expect(cards(game)).toHaveCount(before + 1);
  const lay = game.getByRole('button', { name: /^Lay down \d+ cards?$/ });
  if (await lay.count()) {
    await lay.click();
    await expect(lay).toHaveCount(0);
    await expect(
      game.getByRole('group', { name: 'Your sets' }).locator('.z-cardgroup').first(),
    ).toBeVisible();
  }
  const left = await cards(game).count();
  await cards(game).last().click(tap);
  await game.getByRole('button', { name: /^(Discard \S+|Go out \+\d+)$/ }).click();
  await expect(cards(game)).toHaveCount(left - 1);
}

test('plays Quick Canasta against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(mine(game)).toContainText('Your turn. Draw');
  await expect(cards(game).first()).toHaveAccessibleName(/^Two of/);
  for (let i = 0; i < 3; i++) await turn(game);
  await expect(mine(game).or(game.locator('.qc-recap'))).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('chooses a wild card and shows the scoring', async ({ page }) => {
  const { game, errors } = await open(page);
  await game.getByRole('button', { name: 'Draw', exact: true }).click();
  await expect(cards(game)).toHaveCount(12);
  await cards(game).first().click(tap);
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(mine(game)).toContainText('wild card');
  await cards(game).first().click(tap);
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'false');
  await game.getByText('Scoring', { exact: true }).click();
  await expect(game.getByText('Each card left in hand')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Quick Canasta at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'quick-canasta');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  await expect(cards(away)).toHaveCount(11);
  await pile(host, 'Deck').click();
  await expect(away.getByRole('status')).toHaveText(`${ada} drew a card.`);
  // A wild card on top keeps the pile where it is.
  await cards(host).first().click(tap);
  await host.getByRole('button', { name: 'Discard 2' }).click();
  await expect(mine(away)).toContainText(`${ada} discarded`);
  await pile(away, 'Discard pile').click();
  await expect(away.getByRole('status')).toContainText('wild card on top');
  await turn(away);
  await expect(mine(host)).toContainText('Draw');
  await close();
});

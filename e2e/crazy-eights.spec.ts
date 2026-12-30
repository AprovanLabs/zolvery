import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/crazy-eights?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(hand(game).locator('.z-card')).toHaveCount(7);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');

/** Plays one move once it is this player's turn. */
async function act(game: FrameLocator) {
  await expect(mine(game)).toBeVisible({ timeout: 15_000 });
  const cards = hand(game).locator('button:enabled');
  const said = (await mine(game).textContent())!;
  const before = await game.locator('.z-seat-score').allTextContents();
  if (said.includes('Draw from the pile')) await game.locator('button.z-pile').click();
  else if (said.includes('pile is empty')) await game.getByRole('button', { name: 'Pass' }).click();
  else {
    const card = cards.first();
    const eight = (await card.getAttribute('aria-label'))!.startsWith('Eight');
    const last = (await hand(game).locator('.z-card').count()) === 1;
    await card.click({ position: { x: 10, y: 30 } });
    if (eight && !last) await game.getByRole('button', { name: /^Hearts,/ }).click();
  }
  if (!said.includes('pile is empty'))
    await expect(game.locator('.z-seat-score')).not.toHaveText(before);
}

test('plays Crazy Eights against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(game.getByRole('status')).toHaveText(
    /^Your turn\. Match |^Nothing matches\. Draw from the pile\.$/,
  );
  await expect(game.getByRole('img', { name: /^Played cards: / })).toBeVisible();
  for (let i = 0; i < 4; i++) await act(game);
  await expect(mine(game)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('offers a match to 100 points with four players', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(hand(game).locator('.z-card')).toHaveCount(5);
  await reconfigure(page, 'Length', 'hundred');
  await expect(game.getByText('First to 100')).toBeVisible();
  await expect(game.locator('.z-seat')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('plays Crazy Eights at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'crazy-eights',
    false,
    true,
  );
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  await expect(hand(away).locator('.z-card')).toHaveCount(7);
  await act(host);
  if (await host.getByText('You drew a card').count()) await act(host);
  await expect(mine(away)).toBeVisible();
  await act(away);
  await close();
});

import { expect, type Locator, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/carryover?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(9);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    hand,
    errors,
    playable: hand.locator('button:enabled'),
    status: game.getByRole('status'),
  };
}

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });

test('plays a trick of Carryover against the bot @phone', async ({ page }) => {
  const { game, hand, playable, errors, status } = await open(page);
  await expect(status).toHaveText('Your lead. Pick a card.');
  await expect(game.getByRole('img', { name: 'Prize 5 points' })).toBeVisible();

  await tap(playable.first());
  await expect(hand.locator('.z-card')).toHaveCount(8);
  const last = game.getByRole('group', { name: 'Last trick' });
  await expect(last).toBeVisible({ timeout: 10_000 });
  await expect(status).toContainText('took 5 points');
  await expect(game.getByRole('listitem', { name: /^Trick 1: .* took 5$/ })).toBeVisible();

  // The bot leads the second trick.
  await expect(game.getByRole('group', { name: 'Trick', exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(status).toHaveText(/Follow|play any card/);
  await tap(playable.first());
  await expect(hand.locator('.z-card')).toHaveCount(7);
  expect(errors).toEqual([]);
});

test('plays Carryover by keyboard and offers longer matches', async ({ page }) => {
  const { game, hand, playable, errors, status } = await open(page);
  await playable.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(playable.nth(1)).toBeFocused();
  await expect(status).toContainText('If this wins');
  await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(8);
  await expect(playable.first()).toBeFocused({ timeout: 10_000 });

  const name = (await playable.first().getAttribute('aria-label'))!;
  const ranks = 'Ten _ Two Three Four Five Six Seven Eight Nine'.split(' ');
  await page.keyboard.press(String(ranks.indexOf(name.split(' ')[0])));
  await expect(hand.locator('.z-card')).toHaveCount(7);

  await reconfigure(page, 'Length', 'four');
  await expect(game.getByText('Hand 1 of 4')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Carryover at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/carryover?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  await expect(away.getByRole('status')).toHaveText(`${ada} leads…`);
  const mine = host.getByRole('group', { name: 'Your hand' }).locator('.z-card');
  const theirs = away.getByRole('group', { name: 'Your hand' }).locator('.z-card');
  await expect(theirs).toHaveCount(9);
  const names = (l: Locator) =>
    l.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(new Set([...(await names(mine)), ...(await names(theirs))]).size).toBe(18);

  await tap(mine.first());
  await expect(away.getByRole('status')).toHaveText(/Follow|play any card/);
  await tap(away.locator('button.z-card:enabled').first());
  await expect(host.getByRole('group', { name: 'Last trick' })).toBeVisible();
  await other.close();
});

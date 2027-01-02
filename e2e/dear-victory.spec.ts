import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

const cards = (l: Locator) =>
  l.locator('.z-card').evaluateAll((els) => els.map((e) => Number(e.textContent)));

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/dear-victory?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(10);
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

const taken = (game: FrameLocator) => game.getByRole('listitem', { name: /took/ });

test('gives the winning card of Dear Victory to the loser @phone', async ({ page }) => {
  const { game, hand, playable, errors, status } = await open(page);
  await expect(status).toHaveText('Your lead. Pick a card.');
  const rival = game.getByRole('group', { name: /'s hand$/ });
  const mine = await cards(hand);
  const theirs = await cards(rival);
  expect(new Set([...mine, ...theirs]).size).toBe(20);

  // Either way, the winner's card changes hands.
  await playable.first().click();
  await expect(taken(game)).toHaveCount(1, { timeout: 10_000 });
  await expect(status).toHaveText(/Your turn\./, { timeout: 10_000 });
  const won = Number(await game.locator('.z-card[data-mark]').textContent());
  const after = await cards(hand);
  if (won === mine[0]) expect(after).toEqual(mine.slice(1));
  else expect(after).toEqual([...mine.slice(1), won].sort((a, b) => a - b));

  await playable.last().click();
  await expect(taken(game)).toHaveCount(2);
  await expect(status).toContainText('Your lead.');
  expect(errors).toEqual([]);
});

test('plays Dear Victory by keyboard', async ({ page }) => {
  const { game, hand, playable, errors, status } = await open(page);
  await playable.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(playable.nth(1)).toBeFocused();
  await expect(status).toContainText('higher than');
  await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(9);
  await expect(taken(game)).toHaveCount(1, { timeout: 10_000 });
  await expect(playable.first()).toBeFocused({ timeout: 10_000 });
  await expect(status).toContainText('Your turn.');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText(/Wins|Gives up/);
  expect(errors).toEqual([]);
});

test('plays two rounds of Dear Victory on one device', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page);
  await toSetup(page);
  await choose(page, 'Opponent', 'person');
  await choose(page, 'Length', 'two');
  await startGame(page);
  await expect(game.getByText('Round 1 of 2')).toBeVisible();
  const next = game.locator('button.z-card:enabled').first();
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 10; i++) {
      await next.click();
      await expect(status).toContainText('answers');
      await next.click();
      await expect(taken(game)).toHaveCount(i + 1);
    }
    if (round === 0) {
      await game.getByRole('button', { name: 'Start round 2' }).click();
      await expect(game.getByText('Round 2 of 2')).toBeVisible();
      await expect(status).toContainText('leads. Pick a card.');
    }
  }
  await expect(status).toHaveText('All 86 points are taken.');
  await expect(game.getByText('Total')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Dear Victory at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'dear-victory');
  const mine = host.getByRole('group', { name: 'Your hand' });
  const theirs = away.getByRole('group', { name: 'Your hand' });
  await expect(theirs.locator('.z-card')).toHaveCount(10);
  await expect(host.getByRole('status')).toContainText('Your lead.');
  await expect(theirs.locator('button:enabled')).toHaveCount(0);
  const a = await cards(mine);
  const b = await cards(theirs);
  expect(await cards(away.getByRole('group', { name: /'s hand$/ }))).toEqual(a);

  await mine.locator('button:enabled').last().click();
  await expect(away.getByRole('status')).toContainText('Your turn.');
  await theirs.locator('button:enabled').first().click();
  await expect(taken(host)).toHaveCount(1);
  await expect(away.getByRole('status')).toContainText('Your lead.');
  expect(await cards(theirs)).toEqual([...b.slice(1), a[9]].sort((x, y) => x - y));
  expect(await cards(mine)).toEqual(a.slice(0, 9));
  await close();
});

import {
  type Browser,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { choose, reconfigure, signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/briscola-chiamata?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.locator('.z-card')).toHaveCount(8);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, hand, errors, status: game.getByRole('status') };
}

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });
const playable = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('button:enabled');

// The highest bid ends the auction at once.
async function win(game: FrameLocator) {
  await game.getByRole('button', { name: 'Bid 101' }).click();
  await game.getByRole('button', { name: 'Confirm 101' }).click();
  await expect(game.getByRole('heading', { name: 'Call a card' })).toBeVisible();
}
const confirmCall = (game: FrameLocator) => game.locator('.bc-call .z-bid-actions button');

test('bids, calls, and plays a hand of Briscola Chiamata @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, hand, errors, status } = await open(page);
  await expect(game.getByRole('list', { name: 'Scores' }).getByRole('listitem')).toHaveCount(5);
  await expect(game.getByRole('button', { name: 'Confirm 61' })).toBeEnabled();
  const top = (await status.boundingBox())!.y;
  const steady = async () =>
    expect(Math.abs((await status.boundingBox())!.y - top)).toBeLessThan(4);

  await win(game);
  await steady();
  await game
    .getByRole('group', { name: 'Trump suit' })
    .getByRole('button', { name: /^Hearts/ })
    .click();
  await expect(game.locator('.z-bid-about')).toHaveText('Trump will be hearts.');
  await confirmCall(game).click();
  await expect(status).toHaveText('Your lead. Take 101 together.');
  await expect(game.getByRole('img', { name: /^Called card and trump: .*hearts/i })).toBeVisible();
  await steady();

  for (let left = 8; left > 0; left--) {
    await expect(playable(game).first()).toBeVisible({ timeout: 10_000 });
    await expect(hand.locator('.z-card')).toHaveCount(left);
    await tap(playable(game).first());
    await expect(hand.locator('.z-card')).toHaveCount(left - 1);
  }
  const recap = game.locator('.z-hand-recap');
  await expect(recap.getByRole('row')).toHaveCount(6, { timeout: 10_000 });
  await expect(recap).toContainText('Partner');
  await expect(status).toHaveText('2 hands to go.');
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(game.locator('.z-bar')).toContainText('Hand 2 of 3');
  await expect(hand.locator('.z-card')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('passes in Briscola Chiamata by keyboard', async ({ page }) => {
  const { game, hand, errors } = await open(page);
  await reconfigure(page, 'Length', '2');
  await expect(game.locator('.z-bar')).toContainText('Hand 1 of 2');
  const bids = game.locator('.z-bids button');
  await bids.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(bids.nth(1)).toBeFocused();
  await game.getByRole('button', { name: 'Pass' }).focus();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('list', { name: 'Card points taken' })).toContainText('Caller', {
    timeout: 10_000,
  });
  await expect(playable(game).first()).toBeVisible({ timeout: 10_000 });
  await playable(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(7);
  expect(errors).toEqual([]);
});

/** Seats two people at an online table and fills it with computer players. */
async function online(page: Page, browser: Browser, baseURL: string) {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/briscola-chiamata?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByRole('heading', { name: /^Players 2 of/ })).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await page.getByRole('button', { name: /^Start with/ }).click();
  for (const p of [page, guest]) await expect(p.locator('.game-frame[data-ready]')).toBeVisible();
  return {
    host: page.frameLocator('iframe'),
    away: guest.frameLocator('iframe'),
    close: () => other.close(),
  };
}

test('two people share an online Briscola Chiamata table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await online(page, browser, baseURL!);
  await win(host);
  await expect(away.getByRole('heading', { name: '101 points to take' })).toBeVisible();
  await confirmCall(host).click();
  await expect(away.getByRole('list', { name: 'Card points taken' })).toContainText('Caller');
  await expect(
    away.getByRole('heading', { name: /Stop the bid|You're the partner/ }),
  ).toBeVisible();
  await tap(playable(host).first());
  await expect(away.locator('.z-trick [data-played]').first()).toBeVisible();
  await expect(playable(away).first()).toBeVisible({ timeout: 10_000 });
  await tap(playable(away).first());
  await expect(away.getByRole('group', { name: 'Your hand' }).locator('.z-card')).toHaveCount(7);
  await close();
});

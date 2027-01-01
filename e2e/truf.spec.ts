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
  await page.goto('/play/truf?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(13);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, hand, errors, status: game.getByRole('status') };
}

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });
const playable = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('button:enabled');

async function bid(game: FrameLocator) {
  await tap(playable(game).first());
  await game.getByRole('button', { name: /^Confirm \d+ in / }).click();
}

/** Waits for the first card to play, settling a total of 13 on the way. */
async function toPlay(game: FrameLocator) {
  const shift = game.getByRole('button', { name: 'Move bids +1, Chase' });
  const mode = game.locator('.tf-mode');
  await expect(mode.or(shift.and(game.locator(':enabled')))).toBeVisible({ timeout: 10_000 });
  if (await shift.isVisible()) {
    await shift.click();
    await game.getByRole('button', { name: 'Chase at +1' }).click();
  }
  await expect(mode).toBeVisible();
}

test('bids and plays a hand of Truf @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, hand, errors, status } = await open(page);
  await expect(game.getByRole('list', { name: 'Scores' }).getByRole('listitem')).toHaveCount(3);
  await expect(game.getByRole('button', { name: 'Choose a bid' })).toBeDisabled();

  await game.locator('.z-bids:not([data-suits]) button:enabled').first().click();
  await game.locator('.z-bids[data-suits] button:enabled').first().click();
  await expect(status).toHaveText(/^Top bid makes \w+ trump\.$/);
  await expect(hand.locator('button[aria-pressed="true"]')).toHaveCount(1);
  await game.getByRole('button', { name: /^Confirm \d+ in / }).click();
  await toPlay(game);
  await expect(game.locator('.z-bar')).toContainText('trump');

  for (let left = 13; left > 0; left--) {
    await expect(playable(game).first()).toBeVisible({ timeout: 10_000 });
    await expect(hand.locator('.z-card')).toHaveCount(left);
    await tap(playable(game).first());
    await expect(hand.locator('.z-card')).toHaveCount(left - 1);
  }
  const recap = game.locator('.z-hand-recap');
  await expect(recap.getByRole('row')).toHaveCount(4, { timeout: 10_000 });
  await expect(status).toHaveText('2 hands to go.');
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(game.locator('.z-bar')).toContainText('Hand 2 of 3');
  await expect(hand.getByRole('button')).toHaveCount(13);
  expect(errors).toEqual([]);
});

test('plays Truf by keyboard at a table of four', async ({ page }) => {
  const { game, hand, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.getByRole('list', { name: 'Scores' }).getByRole('listitem')).toHaveCount(4);
  const cards = hand.getByRole('button');
  await cards.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await game.getByRole('button', { name: /^Confirm \d+ in / }).focus();
  await page.keyboard.press('Enter');
  await toPlay(game);
  await expect(playable(game).first()).toBeVisible({ timeout: 10_000 });
  await playable(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(12);
  expect(errors).toEqual([]);
});

/** Seats two people at an online table and fills it with computer players. */
async function online(page: Page, browser: Browser, baseURL: string, seats: number) {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/truf?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByRole('heading', { name: /^Players 2 of/ })).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Players in total', String(seats));
  await page.getByRole('button', { name: /^Start with/ }).click();
  for (const p of [page, guest]) await expect(p.locator('.game-frame[data-ready]')).toBeVisible();
  return {
    host: page.frameLocator('iframe'),
    away: guest.frameLocator('iframe'),
    close: () => other.close(),
  };
}

test('two people bid in Truf at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await online(page, browser, baseURL!, 3);
  await bid(host);
  await expect(host.getByRole('heading', { name: /You bid/ })).toBeVisible();
  await expect(away.getByRole('heading', { name: 'Your secret bid' })).toBeVisible();
  await bid(away);
  const settled = (g: FrameLocator) =>
    g.locator('.tf-mode').or(g.locator('.z-bids button:enabled').first());
  await expect(host.getByRole('heading', { name: /You bid/ })).toHaveCount(0);
  await expect
    .poll(async () => (await settled(host).count()) + (await settled(away).count()))
    .toBeGreaterThan(0);
  await toPlay((await settled(host).count()) ? host : away);
  await expect(away.locator('.tf-mode')).toBeVisible();
  await expect(host.locator('.tf-mode')).toBeVisible();
  await close();
});

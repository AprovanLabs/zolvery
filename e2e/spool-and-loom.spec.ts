import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, reconfigure, signIn, unique } from './people';

const cards = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).getByRole('button');
const keep = (game: FrameLocator) => game.getByRole('button', { name: /^Keep / });
const rows = (game: FrameLocator) => game.locator('.sl-who');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/spool-and-loom?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(6);
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

test('plays Spool and Loom to the end @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  const hint = game.getByRole('status');
  await expect(rows(game)).toHaveCount(3);
  await expect(hint).toContainText('Choose a card to keep.');
  await expect(game.getByRole('button', { name: 'Choose a card' })).toBeDisabled();
  const first = await game.getByText(/^Pass to/).textContent();

  for (let round = 1; round <= 2; round++) {
    await expect(game.getByText(`Round ${round} of 2`)).toBeVisible();
    if (round === 2) {
      await page.mouse.move(0, 0);
      await expect(hint).toContainText('Round 2 passes the other way.');
      await expect(game.getByText(/^Pass to/)).not.toHaveText(first!);
    }
    for (let left = 6; left >= 2; left--) {
      await expect(cards(game)).toHaveCount(left);
      const card = cards(game).first();
      await card.click();
      await expect(card).toHaveAttribute('aria-pressed', 'true');
      await expect(game.locator('.sl-cell[data-preview]')).toHaveCount(1);
      // A second press on the card keeps it too.
      if (left % 2) await card.click();
      else await keep(game).click();
    }
  }
  await expect(game.getByText('Final scores')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats five and plays by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '5');
  await expect(rows(game)).toHaveCount(5);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await cards(game).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(keep(game)).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(keep(game)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(cards(game)).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('waits for another player at an online table', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  await page.goto('/play/spool-and-loom?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await choose(page, 'Computer players', 'medium');
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByText(bo).first()).toBeVisible();
  await page.getByRole('button', { name: 'Start with 1 computer player' }).click();

  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  await expect(cards(away)).toHaveCount(6);
  // A card lifted here stays lifted while the other player chooses.
  await cards(away).nth(2).click();
  await cards(host).first().click();
  await keep(host).click();
  await expect(host.getByRole('status')).toContainText(`Waiting for ${bo}`);
  await expect(away.locator('.sl-ready')).toHaveCount(1);
  await expect(cards(away).nth(2)).toHaveAttribute('aria-pressed', 'true');
  await keep(away).click();
  await expect(cards(host)).toHaveCount(5);
  await expect(cards(away)).toHaveCount(5);
  await other.close();
});

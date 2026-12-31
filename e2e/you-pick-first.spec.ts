import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/you-pick-first?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const shapes = (game: FrameLocator) => game.getByRole('button', { name: /^Move / });
const offer = (game: FrameLocator) => game.getByRole('button', { name: 'Offer piles' });
const pile = (game: FrameLocator, side = 'left') =>
  game.getByRole('button', { name: new RegExp(`^Take ${side} pile:`) });

async function splitOnce(game: FrameLocator) {
  await shapes(game).first().click();
  await offer(game).click();
}

test('splits and picks against the bot in You Pick First @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Split these into two piles.');
  await expect(offer(game)).toHaveCount(0);
  const shape = shapes(game).first();
  await (isMobile ? shape.tap() : shape.click());
  await expect(game.getByRole('button', { name: /to the left pile/ })).toHaveCount(1);
  await (isMobile ? offer(game).tap() : offer(game).click());

  await expect(status).toHaveText('Your turn. Pick a pile to keep.', { timeout: 10_000 });
  await expect(game.getByText('Split 2 of 8')).toBeVisible();
  if (isMobile) {
    await pile(game).tap();
    await expect(status).toHaveText('Tap again to take this pile.');
    await pile(game).tap();
  } else {
    await pile(game).hover();
    await expect(game.locator('[data-ghosted]').first()).toBeVisible();
    await pile(game).click();
  }
  await expect(status).toHaveText('Your turn. Split these into two piles.');
  await expect(game.getByText('Split 3 of 8')).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes You Pick First by dragging and keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toHaveText("Player 1's turn. Split these into two piles.");

  const from = (await shapes(game).first().boundingBox())!;
  const to = (await game.locator('[data-pile="1"]').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(game.getByRole('button', { name: /to the left pile/ })).toHaveCount(1);

  await game.locator('[data-pile="0"] button').first().focus();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('button', { name: /to the left pile/ })).toHaveCount(2);
  await expect(game.locator('[data-pile="1"] button:focus')).toHaveCount(1);
  await offer(game).focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText("Player 2's turn. Pick a pile to keep.");
  await pile(game, 'right').focus();
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Player 2 took the right pile');

  for (let i = 2; i <= 8; i++) {
    await expect(game.getByText(`Split ${i} of 8`)).toBeVisible();
    await expect(shapes(game)).toHaveCount(4);
    await page.keyboard.press('1');
    await expect(offer(game)).toBeVisible();
    await offer(game).click();
    await expect(pile(game)).toBeVisible();
    await page.keyboard.press('2');
  }
  await expect(status).toHaveText(/wins \d+ to \d+|A draw/);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toHaveText("Player 1's turn. Split these into two piles.");
  expect(errors).toEqual([]);
});

test('plays You Pick First at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'you-pick-first');
  await expect(t.away.getByRole('status')).toHaveText(`${t.ada} is playing…`);
  await splitOnce(t.host);
  await expect(t.away.getByRole('status')).toHaveText('Your turn. Pick a pile to keep.');
  await pile(t.away).click();
  await splitOnce(t.away);
  await expect(t.host.getByRole('status')).toHaveText('Your turn. Pick a pile to keep.');
  await t.close();
});

import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const cards = (game: FrameLocator) => hand(game).getByRole('button');
const act = (game: FrameLocator) => game.locator('.z-battle-action button');
const targets = (game: FrameLocator) => game.locator('.z-lane-place[data-target]');
const allies = (game: FrameLocator) => game.locator('.z-lane-place:not([data-empty])');
// Allies name their grit. The cheapest come first, so the first is affordable.
const ally = (game: FrameLocator) =>
  hand(game)
    .getByRole('button', { name: /grit \d/ })
    .first();

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/gate-and-gorge?mode=local');
  const game = page.frameLocator('iframe');
  await expect(game.getByText('Choose a deck')).toBeVisible();
  await game.getByRole('button', { name: /^Tinkers/ }).click();
  return { game, errors };
}

async function ready(game: FrameLocator) {
  await expect(act(game)).toBeEnabled({ timeout: 15_000 });
}

async function place(game: FrameLocator) {
  await ally(game).click();
  await expect(targets(game)).toHaveCount(3);
  await targets(game).first().click();
  await expect(game.locator('.z-lane-place[data-side="near"]:not([data-empty])')).toHaveCount(1);
}

test('builds a deck and plays Gate and Gorge against the bot @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await game.getByRole('button', { name: 'Edit deck' }).click();
  await game.getByRole('button', { name: 'Remove Tin Mouse' }).click();
  await expect(game.getByText('15/16')).toBeVisible();
  await expect(game.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await game.getByRole('button', { name: 'Add Pack Mule' }).click();
  await game.getByRole('button', { name: 'Done' }).click();
  await game.getByRole('button', { name: 'Play your deck' }).click();

  await expect(cards(game)).toHaveCount(4);
  await ready(game);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await place(game);
  await expect(game.getByText('Arriving')).toBeVisible();
  await act(game).click();
  await expect(game.getByText('Arriving')).toHaveCount(0);
  await ready(game);
  await expect(game.getByText(/Round 2\/10/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Gate and Gorge by dragging and by keyboard to the end', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await game.getByRole('button', { name: 'Play Tinkers' }).click();
  await ready(game);

  const from = (await ally(game).boundingBox())!;
  const to = (await game.locator('.z-lane-place[data-side="near"]').nth(1).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(targets(game)).toHaveCount(3);
  await page.mouse.up();
  await expect(game.locator('.z-lane-place[data-side="near"]:not([data-empty])')).toHaveCount(1);

  await cards(game).first().focus();
  await page.keyboard.press('1');
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cards(game).first()).toHaveAttribute('aria-pressed', 'false');

  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 10; i++) {
    const live = game.locator('.z-battle-action button:enabled');
    await expect
      .poll(async () => (await again.count()) + (await live.count()), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    if (await again.count()) break;
    const round = (await game.getByText(/Round \d+\/10/).textContent())!;
    await page.keyboard.press('a');
    await expect(game.getByText(round)).toHaveCount(0);
  }
  await expect(again).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('plays Gate and Gorge at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'gate-and-gorge');
  for (const game of [host, away]) await game.getByRole('button', { name: /^Tinkers/ }).click();
  await host.getByRole('button', { name: 'Play Tinkers' }).click();
  await expect(host.getByText(/Waiting for your rival/)).toBeVisible();
  await away.getByRole('button', { name: 'Play Tinkers' }).click();
  await expect(cards(host)).toHaveCount(4);
  await expect(cards(away)).toHaveCount(4);

  await expect(host.locator('.z-lane-side[aria-current="true"]')).toBeVisible();
  const [first, second] = (await act(host).isEnabled()) ? [host, away] : [away, host];
  await ready(first);
  await place(first);
  await expect(allies(second)).toHaveCount(1);
  await act(first).click();
  await ready(second);
  await place(second);
  await expect(allies(first)).toHaveCount(2);
  await close();
});

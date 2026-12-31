import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/oven-hours?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const shelf = game.locator('button.oh-offer');
  await expect(shelf).toHaveCount(5);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    shelf,
    errors,
    status: game.getByRole('status'),
    turn: (n: number) => game.locator('.z-stat').first().getByText(`${n}/14`, { exact: true }),
    coming: game.getByRole('group', { name: 'Cards coming next turn' }).locator('[data-mark]'),
    drawn: game.getByRole('group', { name: 'Cards drawn this turn' }).getByRole('img'),
  };
}

/** Buys the dearest card in reach each turn until closing. */
const playOut = (game: FrameLocator) =>
  game.locator('body').evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 15));
    const turn = () => document.querySelector('.z-stat b')?.textContent;
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.z-controls button')];
    for (let i = 0; i < 20; i++) {
      const shelf = [...document.querySelectorAll<HTMLElement>('button.oh-offer')];
      if (!shelf.length) return;
      const before = turn();
      const card = shelf.filter((c) => !c.querySelector('[data-short]')).pop();
      if (card) {
        card.click();
        await tick();
        card.click();
      } else buttons().pop()!.click();
      for (let k = 0; k < 300 && turn() === before; k++) await tick();
    }
  });

const END = /Baked \d+ points?/;

test('buys, skips, and closes Oven Hours @phone', async ({ page }) => {
  const { game, shelf, errors, status, turn, coming, drawn } = await open(page);
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(turn(1)).toBeVisible();
  await expect(drawn).toHaveCount(4);
  await expect(undo).toBeDisabled();
  await expect(game.getByRole('button', { name: 'Buy' })).toBeDisabled();

  await shelf.last().click();
  await expect(game.getByRole('button', { name: /Need \d more/ })).toBeDisabled();
  await shelf.last().click();
  await expect(status).toContainText(/more coins?/);
  await expect(turn(1)).toBeVisible();

  const name = (await shelf.first().getAttribute('aria-label'))!.split(',')[0];
  await shelf.first().click();
  await expect(shelf.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText(name);
  await expect(coming).toHaveAttribute('aria-label', new RegExp(`^${name}`));
  await game.getByRole('button', { name: /Buy for \d/ }).click();
  await expect(turn(2)).toBeVisible();
  await expect(drawn.first()).toHaveAttribute('aria-label', new RegExp(`^${name}`));
  await expect(game.getByText('Your deck: 7 cards')).toBeVisible();

  await undo.click();
  await expect(turn(1)).toBeVisible();
  await game.getByRole('button', { name: 'Skip' }).click();
  await expect(turn(2)).toBeVisible();
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('Try');

  await playOut(game);
  await expect(page.getByText(END)).toBeVisible();
  await expect(shelf).toHaveCount(0);
  await expect(game.getByText('Total')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Oven Hours by keyboard', async ({ page }) => {
  const { shelf, errors, turn } = await open(page);
  await shelf.first().focus();
  await page.keyboard.press('Enter');
  await expect(shelf.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(shelf.first()).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(turn(2)).toBeVisible();
  await page.keyboard.press('s');
  await expect(turn(3)).toBeVisible();
  await page.keyboard.press('u');
  await expect(turn(2)).toBeVisible();
  await page.keyboard.press('1');
  await expect(shelf.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(turn(3)).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Oven Hours', async ({ page }) => {
  await signIn(page.request, unique('oh'));
  const { game, shelf, turn } = await open(page, 'daily');
  await expect(game.getByRole('button', { name: 'Hint' })).toHaveCount(0);
  await shelf.first().click();
  await shelf.first().click();
  await expect(turn(2)).toBeVisible();
  await expect(game.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await playOut(game);
  await expect(page.getByText(END)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's bakery/ })).toBeVisible();
});

import { expect, type FrameLocator, test } from '@playwright/test';

/** Follows hints for up to `steps` moves. */
function follow(game: FrameLocator, steps: number) {
  return game.locator('body').evaluate(async (_, steps) => {
    const tick = () => new Promise((r) => setTimeout(r, 10));
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    // Presses made while a move is on its way are dropped, so keep pressing.
    const press = async (q: string, ok: () => boolean) => {
      for (let i = 0; i < 300 && !ok(); i++) {
        const el = find(q);
        if (el && i % 30 === 0) {
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 1 }));
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        }
        await tick();
      }
      if (!ok()) throw new Error('A hinted move failed');
    };
    const moves = () => find('.z-bar > span')!.textContent;
    for (let i = 0; i < steps; i++) {
      if (!find('[data-tool="hint"]')) return;
      const before = moves();
      await press('[data-tool="hint"]', () => !!find('[data-hint]'));
      await press('[data-hint]', () => moves() !== before);
    }
  }, steps);
}

test('deals, undoes, and follows hints in Spider Solitaire @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/spider-solitaire?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.sp-col')).toHaveCount(10);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await game.getByRole('button', { name: /^Stock, 2 left/ }).click();
  await expect(game.getByText('1 deal left')).toBeVisible();
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.getByText('2 deals left')).toBeVisible();

  await game.getByRole('button', { name: /^Column 1,/ }).focus();
  await page.keyboard.press('2');
  await expect(game.locator('.z-pile[aria-pressed="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(game.locator('.z-pile[aria-pressed="true"]')).toHaveCount(0);

  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(game.getByRole('status')).toContainText('Try');
  await follow(game, 10);
  await expect(game.getByText('11 moves')).toBeVisible();

  await game.getByRole('button', { name: 'Start over' }).click();
  await game.getByRole('button', { name: 'Start over' }).click();
  await expect(game.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(errors).toEqual([]);
});

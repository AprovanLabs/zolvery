import { expect, type FrameLocator, test } from '@playwright/test';
import { playPaced } from './pace';

/** Follows hints for up to `steps` moves. */
function follow(game: FrameLocator, steps: number) {
  return playPaced(
    game,
    async (pace, steps) => {
      const tick = () => new Promise((r) => setTimeout(r, 10));
      const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)];
      // Presses made while a move is on its way are dropped, so keep pressing.
      const press = async (el: () => HTMLElement | undefined, ok: () => boolean) => {
        for (let i = 0; i < 300 && !ok(); i++) {
          if (i % 30 === 0) el()?.click();
          await tick();
        }
        if (!ok()) throw new Error('A hinted move failed');
      };
      const board = () =>
        all('.z-pile')
          .map((p) => p.getAttribute('aria-label')!.replace(', hinted', ''))
          .join();
      for (let i = 0; i < steps; i++) {
        const hint = () => all('[data-tool="hint"]')[0];
        if (!hint()) return;
        await press(hint, () => all('[data-hint] button').length > 0);
        const [a, b] = all('[data-hint] button');
        const before = board();
        await pace();
        if (b)
          await press(
            () => a,
            () => a.getAttribute('aria-pressed') === 'true',
          );
        await press(
          () => b ?? a,
          () => board() !== before,
        );
      }
    },
    steps,
  );
}

test('draws, undoes, and clears Pyramid Solitaire with hints @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/pyramid-solitaire?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.py-spot')).toHaveCount(28);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await game.getByRole('button', { name: /^Draw, 24 left/ }).click();
  await expect(game.getByRole('button', { name: /^Waste:/ })).toBeVisible();
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.getByRole('button', { name: /^Draw, 24 left/ })).toBeVisible();

  const first = game.locator('.py-spot button').first();
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(first).not.toBeFocused();

  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(game.getByRole('status')).toContainText('Try');
  await follow(game, 120);
  await expect(page.getByText(/^Pyramid cleared with \d+ hints?/)).toBeVisible();
  expect(errors).toEqual([]);
});

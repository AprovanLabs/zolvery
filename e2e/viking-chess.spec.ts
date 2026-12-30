import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/viking-chess?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const board = game.getByRole('group', { name: 'Hnefatafl board' });
  const at = (name: string) => board.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
  const slide = async (from: string, to: string) => {
    await at(from).click();
    await at(to).click();
  };
  return { game, board, at, slide, status: game.getByRole('status'), errors };
}

test('plays Viking Chess against a bot @phone', async ({ page, isMobile }) => {
  const { game, board, at, status, errors } = await open(page);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(status).toHaveText('Your turn. Trap the king.');
  await expect(at('f6')).toHaveAccessibleName('f6, throne, king');
  await expect(at('f6')).toBeDisabled();

  await at('d11').click();
  await expect(at('d11')).toHaveAttribute('aria-pressed', 'true');
  await expect(at('d9')).toHaveAccessibleName('d9, move here');
  await expect(at('a11')).toBeDisabled();
  await at('d9').click();
  await expect(at('d9')).toHaveAccessibleName('d9, attacker');
  await expect(board.locator('[data-tone="soft"]')).toHaveCount(2);
  await expect(status).toHaveText(/Trap the king\.$/, { timeout: 10_000 });
  await expect(at('d9')).not.toHaveAttribute('data-tone', 'soft');

  if (isMobile) await page.getByRole('button', { name: /^(Details|Scores)$/ }).click();
  await page.getByLabel('First player').selectOption('defend');
  await expect(game.locator('.z-seat').first()).toContainText('Defenders');
  await expect(status).toHaveText('Your turn. Get the king to a corner.', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('draws a shared game of Viking Chess by repetition', async ({ page }) => {
  const { at, slide, status, errors } = await open(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status).toHaveText("Player 1's turn. Trap the king.");

  await at('d11').focus();
  await page.keyboard.press('Enter');
  await expect(at('d11')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(at('d11')).not.toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(at('d10')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText("Player 2's turn. Get the king to a corner.");

  await slide('f8', 'f9');
  for (let i = 0; i < 2; i++) {
    await slide('d10', 'd11');
    await slide('f9', 'f8');
    if (i === 0) {
      await slide('d11', 'd10');
      await slide('f8', 'f9');
    }
  }
  await expect(status).toHaveText('The same position came up three times.');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toHaveText("Player 1's turn. Trap the king.");
  expect(errors).toEqual([]);
});

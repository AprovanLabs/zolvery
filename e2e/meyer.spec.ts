import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/meyer?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

test('claims a roll and sees the cup lifted @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText('Only you can see it');
  await expect(game.getByRole('img', { name: /only you see them/ })).toBeVisible();
  await game
    .getByRole('group', { name: 'Kind of roll' })
    .getByRole('button', { name: '21' })
    .click();
  await game.getByRole('button', { name: 'Claim Meyer' }).click();
  await expect(status).toContainText(/loses? a life/, { timeout: 15_000 });
  await expect(game.getByText(/^(Bluff|True): \d\d$/)).toBeVisible();
  await game.getByRole('button', { name: 'Next round' }).click();
  await expect(game.getByText('Round 2')).toBeVisible();
  expect(errors).toEqual([]);
});

test('answers a claim', async ({ page }) => {
  const { game, errors, status } = await open(page);
  const lift = game.getByRole('button', { name: 'Lift cup' });
  const next = game.getByRole('button', { name: 'Next round' });
  const claim = game.getByRole('button', { name: /^Claim / });
  for (let i = 0; i < 8; i++) {
    await expect(claim.or(lift).or(next)).toBeVisible({ timeout: 15_000 });
    if (await lift.isVisible()) {
      await expect(game.getByRole('img', { name: 'Dice hidden under the cup' })).toBeVisible();
      const pass = game.getByRole('button', { name: 'Pass unseen' });
      if (i < 7 && (await pass.isVisible())) {
        await pass.click();
        await expect(status).toContainText('Claim higher without looking');
        await claim.click();
      } else await lift.click();
      await expect(next).toBeVisible({ timeout: 15_000 });
      break;
    }
    if (await next.isVisible()) {
      await next.click();
      continue;
    }
    await game.getByRole('group', { name: 'Kind of roll' }).getByRole('button').first().click();
    await game
      .getByRole('group', { name: 'Claim', exact: true })
      .getByRole('button')
      .first()
      .click();
    await claim.click();
    await expect(claim).toBeHidden();
  }
  expect(errors).toEqual([]);
});

import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, isMobile: boolean, seats: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/blackjack?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const panel = page.getByRole('button', { name: /^(Details|Scores)$/ });
  if (isMobile) await panel.click();
  await page.getByLabel('Seats').selectOption(seats);
  if (isMobile && (await panel.getAttribute('aria-expanded')) === 'true') await panel.click();
  await expect(game.locator('.b-others li')).toHaveCount(Number(seats) - 1);
  const overflow = () => game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  return { game, errors, overflow };
}

test('plays a solo match of Blackjack to the end @phone', async ({ page, isMobile }) => {
  const { game, errors } = await open(page, isMobile, '1');
  const status = game.getByRole('status');
  const stake = game.getByLabel('Points to stake');
  await expect(status).toHaveText('Stake some points to deal.');
  await expect(game.getByText(/Play points only/)).toBeVisible();
  await expect(game.getByRole('button', { name: 'Sit out' })).toHaveCount(0);

  await stake.fill('500');
  await game.getByRole('button', { name: 'Deal' }).click();
  await expect(status).toHaveText('Stake a whole number from 1 to 100');

  const over = page.getByRole('button', { name: 'Play again' });
  const deal = game.getByRole('button', { name: /^Deal/ });
  const stand = game.getByRole('button', { name: 'Stand' });
  let checked = false;
  for (let hand = 1; hand <= 10; hand++) {
    await game.getByRole('button', { name: /^All \d+$/ }).click();
    if (isMobile) await deal.click();
    else await stake.press('Enter');
    const next = game.getByText(`Stake for hand ${hand + 1} of 10`);
    await expect(stand.or(next).or(game.getByText(/Everyone started/))).toBeVisible();
    if (await stand.isVisible()) {
      await expect(game.getByRole('img', { name: 'Face-down card' })).toBeVisible();
      await expect(game.getByRole('button', { name: 'Double' })).toBeDisabled();
      if (isMobile || checked) await stand.click();
      else await page.keyboard.press('s');
      checked = true;
    }
    await expect(next.or(game.getByText(/Everyone started/))).toBeVisible();
    await expect(game.getByRole('img', { name: 'Face-down card' })).toHaveCount(0);
    if (await game.getByText(/Everyone started/).isVisible()) break;
  }
  await expect(page.getByText(/Finished with \d+ points?|Out of points/)).toBeVisible();
  await over.click();
  await expect(status).toHaveText('Stake some points to deal.');
  expect(errors).toEqual([]);
});

test('shares the Blackjack table with bots @phone', async ({ page, isMobile }) => {
  const { game, errors, overflow } = await open(page, isMobile, '4');
  await game.getByRole('button', { name: 'Sit out' }).click();
  await expect(game.getByRole('status')).toHaveText('You sat that hand out.', {
    timeout: 20_000,
  });
  await expect(game.locator('.b-others .b-tag')).toHaveCount(3);
  await game.getByRole('button', { name: '25', exact: true }).click();
  await game.getByRole('button', { name: 'Deal for 25' }).click();
  const stand = game.getByRole('button', { name: 'Stand' });
  const next = game.getByText('Stake for hand 3 of 10');
  // Stand shows, disabled, while bots act first.
  const ready = game.locator('button:enabled', { hasText: 'Stand' });
  await expect(ready.or(next)).toBeVisible({ timeout: 20_000 });
  expect(await overflow()).toBeLessThanOrEqual(0);
  if (await stand.isVisible()) await game.getByRole('button', { name: 'Double' }).click();
  await expect(next).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

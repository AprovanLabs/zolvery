import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/samewind?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const courses = (game: FrameLocator) => game.getByRole('button', { name: /sail here/ });

test('sails against the bot in Samewind @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Sail straight. The wind carries both boats.');
  const target = courses(game).first();
  const [, mine, theirs] = (await target.getAttribute('aria-label'))!.match(
    /catch (\d+) and give (\d+)/,
  )!;
  const preview = `You catch ${mine} and Bot catches ${theirs}.`;
  if (isMobile) {
    await target.tap();
    await expect(status).toHaveText(`${preview} Tap again to sail.`);
    await target.tap();
  } else {
    await target.hover();
    await expect(status).toHaveText(preview);
    await target.click();
  }
  await expect(game.getByRole('img', { name: 'Sails left: 5 of 6' })).toHaveCount(2, {
    timeout: 10_000,
  });
  await page.mouse.move(0, 0);
  await expect(status).toContainText(/Bot caught \d+ and you caught \d+/);
  expect(errors).toEqual([]);
});

test('finishes Samewind by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toContainText("Player 1's turn.");
  await game.getByRole('button', { name: /^b1, Player 1's boat/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(status).toContainText(/Player 1 catches \d+ and Player 2 catches \d+/);

  const again = page.getByRole('button', { name: 'Play again' });
  const boats = () =>
    game
      .locator('[aria-label*="boat"]')
      .evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')).join());
  for (let i = 0; i < 12 && !(await again.isVisible()); i++) {
    const before = await boats();
    await courses(game).last().focus();
    await page.keyboard.press('Enter');
    await expect.poll(boats).not.toBe(before);
  }
  await again.click();
  await page.mouse.move(0, 0);
  await expect(status).toContainText('The wind carries both boats.');
  expect(errors).toEqual([]);
});

test('plays Samewind at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'samewind');
  await expect(t.away.getByRole('status')).toHaveText(`${t.ada} is playing…`);
  await courses(t.host).first().click();
  await expect(t.away.getByRole('status')).toContainText(`${t.ada} caught`);
  await courses(t.away).first().click();
  await expect(t.host.getByRole('status')).toContainText(`${t.bo} caught`);
  await t.close();
});

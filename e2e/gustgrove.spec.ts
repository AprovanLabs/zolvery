import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/gustgrove?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const gusts = (game: FrameLocator) =>
  game.getByRole('button', { name: /^Gust .*, grows/, disabled: false });
const made = (game: FrameLocator) => game.locator('.gg-offer').getAttribute('data-made');

test('grows a grove against the bot in Gustgrove @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Pick a gust to spread your grove.');
  await expect(game.getByRole('list', { name: 'Coming gusts' }).getByRole('listitem')).toHaveCount(
    3,
  );
  const pick = gusts(game).first();
  const sprout = game.getByRole('img', { name: /would grow here/ });
  if (isMobile) {
    await pick.tap();
    await expect(status).toHaveText('Grows 1 tree. Tap again to blow.');
    await expect(sprout).toHaveCount(1);
    await pick.tap();
  } else {
    await pick.hover();
    await expect(status).toHaveText('Grows 1 tree.');
    await expect(sprout).toHaveCount(1);
    await pick.click();
  }
  await expect(game.getByRole('img', { name: 'Gusts left: 6 of 7' })).toHaveCount(2, {
    timeout: 10_000,
  });
  await page.mouse.move(0, 0);
  await expect(status).toContainText('Bot grew 1 tree.');
  await expect(game.getByRole('img', { name: /Bot's new tree/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('finishes Gustgrove between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toContainText("Player 1's turn.");
  await gusts(game).first().focus();
  await expect(status).toHaveText('Grows 1 tree.');
  await page.keyboard.press('Enter');
  await expect.poll(() => made(game)).toBe('1');
  await page.keyboard.press('2');
  await expect.poll(() => made(game)).toBe('2');

  for (let i = 2; i < 13; i++) {
    await gusts(game).first().click();
    await expect.poll(() => made(game)).toBe(String(i + 1));
  }
  await gusts(game).first().click();
  await expect(status).toHaveText('Every gust has blown.');
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.mouse.move(0, 0);
  await expect(status).toContainText('Pick a gust to spread your grove.');
  expect(errors).toEqual([]);
});

test('plays Gustgrove at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'gustgrove');
  await expect(t.away.getByRole('status')).toHaveText('Waiting…');
  // Each player sees the same gust from their own side.
  const flip: Record<string, string> = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const label = (await gusts(t.host).first().getAttribute('aria-label'))!;
  const [, way, far] = label.match(/^Gust (\w+) (\d)/)!;
  await expect(
    t.away.getByRole('button', { name: `Gust ${flip[way]} ${far}` }).first(),
  ).toBeVisible();
  await gusts(t.host).first().click();
  await expect(t.away.getByRole('status')).toContainText(`${t.ada} grew 1 tree.`);
  await gusts(t.away).first().click();
  await expect(t.host.getByRole('status')).toContainText(`${t.bo} grew 1 tree.`);
  await t.close();
});

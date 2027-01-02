import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, signIn, startGame, toSetup, unique } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const recap = (game: FrameLocator) => game.locator('.g-table .g-recap .g-left');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/goita?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

/** Takes one turn: plays a pair of pieces. */
async function act(game: FrameLocator) {
  for (;;) {
    await expect(mine(game).or(recap(game)).first()).toBeVisible({ timeout: 25_000 });
    if (await recap(game).count()) {
      const score = game.locator('.g-bar');
      const before = await score.textContent();
      await game.getByRole('button', { name: 'Next hand' }).click();
      // The next deal may score at once too.
      await expect
        .poll(async () => !(await recap(game).count()) || (await score.textContent()) !== before)
        .toBe(true);
      continue;
    }
    const keep = game.getByRole('button', { name: 'Play on' });
    if (await keep.count()) {
      await keep.click();
      await expect(keep).toHaveCount(0);
      continue;
    }
    break;
  }
  const held = await hand(game).locator('.z-card').count();
  const free = hand(game).locator('button:enabled:not([aria-pressed="true"])');
  if (!(await hand(game).locator('[aria-pressed="true"]').count())) {
    await free.first().click();
    await expect(hand(game).locator('[aria-pressed="true"]')).toHaveCount(1);
  }
  await free.last().click();
  await expect.poll(() => hand(game).locator('.z-card').count()).toBeLessThan(held);
}

test('plays Goita with bots @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(game.getByText('to 150')).toBeVisible();
  await expect(game.locator('.z-seat').getByText('partner')).toBeVisible();
  for (let i = 0; i < 3; i++) await act(game);
  await expect(game.locator('.z-bout').or(recap(game)).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('offers a shorter game', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Length', '80');
  await startGame(page);
  await expect(game.getByText('to 80')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Goita online with bots in the other seats', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/goita?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByRole('button', { name: /^Move .* to Blue$/ })).toBeVisible();
  await choose(page, 'Computer players', 'easy');
  await page.getByRole('button', { name: 'Start with 2 computer players' }).click();
  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  for (const g of [host, away]) await expect(g.locator('.z-seat')).toHaveCount(4);
  const ready = async () =>
    (await mine(host).count()) +
    (await mine(away).count()) +
    (await recap(host).count()) +
    (await recap(away).count());
  await expect.poll(ready, { timeout: 30_000 }).toBeGreaterThan(0);
  if (await mine(host).count()) await act(host);
  else if (await mine(away).count()) await act(away);
  else {
    for (const g of [host, away]) await g.getByRole('button', { name: 'Next hand' }).click();
    await expect(host.getByText('Waiting for the others…')).toHaveCount(0);
  }
  await other.close();
});

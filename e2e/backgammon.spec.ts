import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/backgammon?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const can = (game: FrameLocator) => game.locator('.b-can');
const end = (game: FrameLocator) => game.getByRole('button', { name: /End turn|Win the game/ });

async function playOut(game: FrameLocator) {
  for (let i = 0; i < 4 && !(await end(game).isEnabled()); i++) {
    await can(game).first().click();
    await game.locator('[data-mark]').first().click();
  }
  await end(game).click();
}

test('plays a turn of Backgammon against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(can(game).first()).toBeVisible({ timeout: 10_000 });
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeDisabled();
  await expect(end(game)).toBeDisabled();

  await can(game).first().click();
  await expect(status).toHaveText('Pick where it goes.');
  await game.locator('[data-mark]').first().click();
  await expect(game.locator('.z-die[data-spent]').first()).toBeVisible();
  await undo.click();
  await expect(game.locator('.z-die[data-spent]')).toHaveCount(0);

  await playOut(game);
  await expect(undo).toBeDisabled();
  await expect(can(game).first()).toBeVisible({ timeout: 10_000 });
  await expect(game.locator('.b-was').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Backgammon by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toHaveText(/Player [12] wins the opening roll/);
  const first = (await status.textContent())!.slice(0, 8);

  const from = can(game).first();
  await from.focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Pick where it goes.');
  await page.keyboard.press('Escape');
  await expect(game.locator('[data-mark]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  const to = game.locator('[data-mark]').first();
  const target = Number(await to.getAttribute('data-cell'));
  let at = Number(
    await page.frames()[1].evaluate(() => document.activeElement?.getAttribute('data-cell')),
  );
  while (at !== target) {
    const key =
      Math.floor(at / 14) < Math.floor(target / 14)
        ? 'ArrowDown'
        : Math.floor(at / 14) > Math.floor(target / 14)
          ? 'ArrowUp'
          : at < target
            ? 'ArrowRight'
            : 'ArrowLeft';
    await page.keyboard.press(key);
    at = Number(
      await page.frames()[1].evaluate(() => document.activeElement?.getAttribute('data-cell')),
    );
  }
  await page.keyboard.press('Enter');
  await expect(game.locator('.z-die[data-spent]').first()).toBeVisible();
  await page.keyboard.press('u');
  await expect(game.locator('.z-die[data-spent]')).toHaveCount(0);

  await playOut(game);
  await expect(status).toContainText(first === 'Player 1' ? "Player 2's turn" : "Player 1's turn");
  expect(errors).toEqual([]);
});

test('doubles in a Backgammon match', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await reconfigure(page, 'Match', '3');
  await expect(game.getByText('First to 3')).toBeVisible();
  await playOut(game);
  await game.getByRole('button', { name: 'Double to 2' }).click();
  await expect(status).toContainText('doubles to 2. Take it?');
  await game.getByRole('button', { name: 'Take at 2' }).click();
  await expect(game.locator('.b-cube')).toContainText('Player');
  await expect(can(game).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of Backgammon', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toHaveText(/Player [12] wins the opening roll/);
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 400 && !(await again.isVisible()); i++) {
    await frame.evaluate(async () => {
      const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
      const end = () =>
        [...document.querySelectorAll('button')].find((b) =>
          /End turn|Win the game/.test(b.textContent ?? ''),
        );
      for (let k = 0; k < 4 && end()?.disabled; k++) {
        document.querySelector<HTMLElement>('.b-can')?.click();
        await tick();
        (
          document.querySelector<HTMLElement>('.b-tray[data-mark]') ??
          document.querySelector<HTMLElement>('[data-mark]')
        )?.click();
        await tick();
      }
      end()?.click();
      await tick(40);
    });
  }
  await expect(page.getByText(/Player [12] won/)).toBeVisible();
  await expect(game.getByRole('button', { name: /tray, 15 borne off/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('plays Backgammon at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ada, bo, host, away, close } = await seatTwo(page, browser, baseURL!, 'backgammon');
  await expect(host.getByRole('status')).toContainText(/win the opening roll|Waiting…/);
  const hostFirst = (await can(host).count()) > 0;
  const sides = [
    { game: host, name: ada },
    { game: away, name: bo },
  ];
  if (!hostFirst) sides.reverse();
  for (let i = 0; i < 2; i++) {
    const [now, next] = [sides[i], sides[1 - i]];
    await expect(can(now.game).first()).toBeVisible();
    await expect(can(next.game)).toHaveCount(0);
    await playOut(now.game);
    await expect(next.game.locator('.b-was').first()).toBeVisible();
    await expect(can(next.game).first()).toBeVisible();
    await expect(now.game.getByRole('status')).toContainText('Waiting…');
    await expect(now.game.locator('.z-seat[aria-current="true"]')).toContainText(next.name);
  }
  await close();
});

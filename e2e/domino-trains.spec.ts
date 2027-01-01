import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/domino-trains?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByText('Round 1 of 3')).toBeVisible();
  return { game, errors, status: game.getByRole('status') };
}

const fits = async (game: FrameLocator) =>
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
const hand = (game: FrameLocator) => game.locator('.z-hand .z-card');
const can = (game: FrameLocator) => game.locator('.z-hand button:enabled');
const laid = (game: FrameLocator) => game.locator('.dt-tile');
const spot = (game: FrameLocator) => game.locator('.dt-lane[data-target] .dt-row').last();
const over = (game: FrameLocator) => game.locator('.dt-over');

async function pick(game: FrameLocator) {
  const tile = can(game).first();
  await tile.waitFor({ timeout: 20_000 });
  if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click();
  await expect(spot(game)).toBeVisible();
}

async function turn(game: FrameLocator) {
  await pick(game);
  const [name] = (
    (await game.locator('.z-hand [aria-pressed="true"]').getAttribute('aria-label')) ?? ''
  ).split(',');
  await spot(game).click();
  await expect(game.locator(`.z-hand [aria-label^="${name}"]`)).toHaveCount(0);
}

async function finish(game: FrameLocator) {
  for (let i = 0; i < 40; i++) {
    await expect(can(game).first().or(over(game))).toBeVisible({ timeout: 20_000 });
    if (await over(game).isVisible()) break;
    await turn(game);
  }
  await expect(over(game)).toBeVisible();
}

test('plays Domino Trains against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await fits(game);
  await expect(game.locator('.dt-lane')).toHaveCount(3);
  await pick(game);
  expect(await hand(game).count()).toBeGreaterThanOrEqual(10);
  await expect(status).toHaveText(/Pick a train|Play it on|Go again|You drew/);
  await turn(game);
  await expect.poll(() => laid(game).count()).toBeGreaterThan(0);
  await expect(can(game).first()).toBeVisible({ timeout: 20_000 });
  await fits(game);
  expect(errors).toEqual([]);
});

test('plays a round by keyboard and starts the next', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors } = await open(page);
  await pick(game);
  await can(game).first().focus();
  await page.keyboard.press('Escape');
  await expect(spot(game)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await spot(game).focus();
  const before = await laid(game).count();
  await page.keyboard.press('Enter');
  await expect.poll(() => laid(game).count()).toBeGreaterThan(before);
  await finish(game);
  await game.getByRole('button', { name: 'Next round' }).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();
  await expect(game.getByRole('img', { name: 'Hub, double 8' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays one round with six players @phone', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '6');
  await choose(page, 'Rounds', '1');
  await startGame(page);
  await expect(game.locator('.dt-lane')).toHaveCount(7);
  await fits(game);
  await finish(game);
  await expect(game.locator('.dt-hands li')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Domino Trains at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'domino-trains',
    false,
    true,
  );
  await expect(host.locator('.dt-lane')).toHaveCount(3);
  await expect(away.locator('.dt-lane')).toHaveCount(3);
  // Either side may open stuck and have to draw.
  let mover = host;
  await expect
    .poll(
      async () => {
        mover = (await can(host).count()) ? host : away;
        return can(mover).count();
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
  const other = mover === host ? away : host;
  await expect(other.getByRole('status')).toContainText('Waiting…');
  await turn(mover);
  await expect(laid(other)).toHaveCount(1);
  await close();
});

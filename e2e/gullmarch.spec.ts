import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { choose, fits, seatTwo, signIn, startGame, toSetup, unique } from './people';

const map = (game: FrameLocator) => game.getByRole('group', { name: 'Map' });
const mine = (game: FrameLocator) => map(game).getByRole('button', { name: /, Your,/ });
const targets = (game: FrameLocator) => map(game).getByRole('button', { name: /, take for/ });
const arrive = (game: FrameLocator) => game.getByText(/Place \d+ troops on your land/);
const end = (game: FrameLocator) => game.getByRole('button', { name: 'End turn' });

// Cells overlap on the map, so a press goes to the middle of the territory.
async function press(cell: Locator) {
  await cell.click({ force: true });
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/gullmarch?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(arrive(game)).toBeVisible({ timeout: 20_000 });
  return { game, errors };
}

/** Places recruits where they can take something. */
async function muster(game: FrameLocator) {
  for (let i = 0; i < (await mine(game).count()); i++) {
    await press(mine(game).nth(i));
    await expect(end(game)).toBeVisible();
    if (await targets(game).count()) return;
  }
  throw new Error('Nothing to take');
}

/** Ends the turn unless it has ended by itself. */
async function finish(game: FrameLocator) {
  if (await end(game).isVisible()) await end(game).click();
}

const symmetric = (page: Page) => page.getByRole('switch', { name: 'Symmetric map' });
const both = (page: Page) => page.getByRole('switch', { name: 'Win from both sides' });
const swap = (game: FrameLocator) => game.getByRole('button', { name: 'Swap sides and play' });

/** Places recruits and ends the turn. */
async function pass(game: FrameLocator) {
  await expect(arrive(game)).toBeVisible({ timeout: 30_000 });
  await press(mine(game).first());
  await end(game).click();
  await expect(end(game)).toBeHidden();
}

const homes = async (game: FrameLocator) =>
  (await mine(game).evaluateAll((all) => all.map((c) => c.getAttribute('aria-label') ?? '')))
    .map((l) => l.split(',')[0])
    .sort();

test('raises troops and takes land in Gullmarch @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  expect(await fits(page)).toBe(true);
  await expect(mine(game)).toHaveCount(3);
  await expect(game.getByText(/Round 1 of 8/)).toBeVisible();
  await expect(game.getByRole('img', { name: '3 of 11' })).toHaveCount(2);
  const before = await map(game).boundingBox();

  await press(mine(game).first());
  await expect(mine(game).first()).toHaveAttribute('aria-pressed', 'true');
  await game.getByRole('button', { name: 'Move troops' }).click();
  await expect(game.getByText('Choose where to move them.')).toBeVisible();
  await expect(map(game).getByRole('button', { name: /, move here/ })).toHaveCount(2);
  await game.getByRole('button', { name: 'Cancel' }).click();
  await press(mine(game).first());
  await expect(arrive(game)).toBeVisible();

  await expect(end(game)).toBeHidden();
  await press(
    map(game)
      .getByRole('button', { name: /, free,/ })
      .first(),
  );
  await expect(game.getByRole('status')).toHaveText(/extra troop|harbor/);

  await muster(game);
  await expect(game.getByText(/3 moves left/)).toBeVisible();
  await press(targets(game).first());
  await expect(mine(game)).toHaveCount(4);
  expect(await map(game).boundingBox()).toEqual(before);
  await finish(game);
  await expect(game.getByText(/Round 2 of 8/)).toBeVisible({ timeout: 30_000 });
  await expect(arrive(game)).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('plays Gullmarch by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await mine(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(end(game)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(arrive(game)).toBeVisible();
  await muster(game);
  await targets(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(mine(game)).toHaveCount(4);
  await finish(game);
  await expect(game.getByText(/Round 2 of 8/)).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('gives two players matching halves of the map', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await expect(symmetric(page)).toBeChecked();
  await expect(both(page)).not.toBeChecked();
  await choose(page, 'Map', 'isthmus');
  await startGame(page);
  const cells = map(game).getByRole('button');
  await expect(cells).toHaveCount(16);
  await expect(map(game).getByRole('button', { name: /, pass,/ })).toHaveCount(2);
  await expect(map(game).getByRole('button', { name: /, harbor,/ })).toHaveCount(4);
  await expect(map(game).getByRole('button', { name: /, mountains,/ })).toHaveCount(4);
  await muster(game);
  await press(targets(game).first());
  await expect(mine(game)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('fills a map of islands for four players', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '4');
  await choose(page, 'Map', 'islands');
  await startGame(page);
  await expect(map(game).getByRole('button')).toHaveCount(24);
  await expect(map(game).locator('.z-terr-face[data-own]')).not.toHaveCount(0);
  expect(await map(game).locator('.z-terr-cross').getAttribute('d')).toBeTruthy();
  expect(errors).toEqual([]);
});

test('plays Gullmarch at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'gullmarch', false, true);
  await expect(map(host).getByRole('button')).toHaveCount(16);
  await expect(map(away).getByRole('button')).toHaveCount(16);
  const [first, second] = (await arrive(host).isVisible()) ? [host, away] : [away, host];
  await expect(arrive(first)).toBeVisible();
  await muster(first);
  await press(targets(first).first());
  await expect(mine(first)).toHaveCount(4);
  await finish(first);
  await expect(arrive(second)).toBeVisible();
  await close();
});

test('plays an uneven map from both sides against the computer @phone', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors } = await open(page);
  await toSetup(page);
  await expect(page.getByText(/faster win, then land margin, then troops/)).toBeVisible();
  await choose(page, 'Map', 'isthmus');
  await symmetric(page).uncheck();
  await both(page).check();
  await startGame(page);
  await expect(game.getByText(/Game 1 of 2. A 1–1 split goes to the faster win/)).toBeVisible();
  // Uneven maps for two have three harbors.
  await expect(map(game).getByRole('button', { name: /, harbor,/ })).toHaveCount(3);
  expect(await fits(page)).toBe(true);
  await expect(arrive(game)).toBeVisible({ timeout: 20_000 });
  const home = await homes(game);

  for (let k = 0; k < 8; k++) {
    await expect(arrive(game).or(swap(game))).toBeVisible({ timeout: 30_000 });
    if (await swap(game).isVisible()) break;
    await pass(game);
  }
  await expect(swap(game)).toBeVisible({ timeout: 30_000 });
  await expect(game.getByRole('status')).toHaveText(/won game 1/);
  await expect(game.getByText(/Game 2 of 2: You need/)).toBeVisible();
  await swap(game).click();

  await expect(arrive(game)).toBeVisible({ timeout: 30_000 });
  await expect(game.getByText(/Round 1 of 8/)).toBeVisible();
  await expect(game.getByText('1 win', { exact: true })).toBeVisible();
  for (const name of await homes(game)) expect(home).not.toContain(name);
  expect(errors).toEqual([]);
});

test('plays both sides at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const ada = unique('ada');
  await signIn(page.request, ada);
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/gullmarch?mode=online');
  await both(page).check();
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await page.getByRole('button', { name: 'Start with 2 players' }).click();
  const [host, away] = [page.frameLocator('iframe'), guest.frameLocator('iframe')];
  for (const g of [host, away]) await expect(g.getByText(/Game 1 of 2/)).toBeVisible();
  await expect(arrive(host)).toBeVisible();
  const [hostHome, awayHome] = [await homes(host), await homes(away)];

  for (let k = 0; k < 8; k++) {
    await pass(host);
    await pass(away);
  }
  await expect(away.getByRole('status')).toHaveText('You won game 1 after 8 rounds.');
  await expect(host.getByText(/Game 2 of 2: You need/)).toBeVisible();
  await swap(host).click();
  await swap(away).click();
  // The second game swaps sides and turn order.
  await expect(arrive(away)).toBeVisible();
  expect(await homes(away)).toEqual(hostHome);
  expect(await homes(host)).toEqual(awayHome);

  // The host takes one territory and wins the second game by more.
  await pass(away);
  await expect(arrive(host)).toBeVisible();
  await muster(host);
  await press(targets(host).first());
  await expect(mine(host)).toHaveCount(4);
  await finish(host);
  for (let k = 1; k < 8; k++) {
    await pass(away);
    await pass(host);
  }
  await expect(page.getByText('You won', { exact: true })).toBeVisible();
  await expect(guest.getByText(`${ada} won`, { exact: true })).toBeVisible();
  for (const g of [host, away])
    await expect(g.getByRole('status')).toHaveText(
      /Split 1–1, decided by a margin of [12] territor/,
    );
  await other.close();
});

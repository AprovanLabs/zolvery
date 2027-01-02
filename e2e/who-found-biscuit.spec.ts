import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { answers, type Case, finder, read } from '../games/who-found-biscuit/case';
import { ground } from '../games/who-found-biscuit/parks';
import { nameOf, placeName, spoken } from '../games/who-found-biscuit/words';
import { choose, signIn, startGame, toSetup, unique } from './people';
import { drag, ranked } from './sheet';

const bank = new Map<string, Case>();
for (const line of readFileSync('games/who-found-biscuit/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)) {
  const c = read(line);
  bank.set([ground(c.park).name, ...c.said.map((_, k) => spoken(c, k))].join('|'), c);
}

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/who-found-biscuit?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  return inspect(page, errors);
}

async function inspect(page: Page, errors: string[]) {
  const game = page.frameLocator('iframe');
  const said = game.getByRole('list', { name: 'Statements' }).getByRole('button');
  await expect(said.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const lines = await said.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const c = bank.get([(await game.locator('h2').textContent())!, ...lines].join('|'))!;
  expect(c).toBeTruthy();
  const at = answers(c)[0];
  const who = (i: number) => game.locator(`[data-who="${i}"]`);
  const spot = (x: number) => game.locator(`[data-spot="${x}"]`);
  const isAt = (i: number, x = at[i]) =>
    expect(who(i)).toHaveAccessibleName(`${nameOf(c, i)}, ${placeName(c, x)}`);
  const tap = async (i: number, x = at[i]) => {
    await who(i).click();
    await spot(x).click({ position: { x: 30, y: 8 } });
  };
  const finish = async () => {
    for (let i = 0; i < at.length; i++) await tap(i);
    await expect(game.getByText(`${nameOf(c, finder(c, at))} found Biscuit!`)).toBeVisible();
  };
  return {
    game,
    c,
    at,
    said,
    who,
    spot,
    isAt,
    tap,
    finish,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('places witnesses in Who Found Biscuit @phone', async ({ page }) => {
  const g = await open(page);
  const { c, at, who, spot, isAt, tap, status, button } = g;
  await expect(status).toContainText('Tap or drag');

  await drag(page, [who(0), spot(at[0])]);
  await isAt(0);
  await who(0).click();
  await who(0).click();
  await expect(who(0)).toHaveAccessibleName(nameOf(c, 0));
  await button('Undo').click();
  await isAt(0);
  await button('Clear').click();

  await button('Notes').click();
  await tap(1);
  await expect(spot(at[1])).toHaveAccessibleName(new RegExp(`notes ${nameOf(c, 1)}`));
  await button('Notes').click();

  await spot(at[1]).click({ position: { x: 30, y: 8 } });
  await expect(status).toContainText('who was there?');
  await who(1).click();
  await isAt(1);

  await g.said.first().click();
  await expect(g.said.first()).toHaveAttribute('aria-pressed', 'true');

  const other = at.findIndex((x) => x !== at[0]);
  await button('Clear').click();
  await tap(0, at[other]);
  await button('Check').click();
  await expect(who(0)).toHaveAccessibleName(/wrong/);
  await button('Hint').click();
  await isAt(0);
  for (let i = 1; i < at.length; i++) await tap(i);
  await expect(page.getByText('Solved medium Who Found Biscuit with 2 hints')).toBeVisible();
  await expect(g.game.getByText(/found Biscuit!/)).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('solves a hard case in a generated park of Who Found Biscuit @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Difficulty', 'hard');
  await startGame(page);
  let g = await inspect(page, errors);
  // Half the cases are set in generated parks.
  for (let k = 0; k < 20 && typeof g.c.park === 'number'; k++) {
    await toSetup(page);
    await startGame(page);
    g = await inspect(page, errors);
  }
  expect(typeof g.c.park).toBe('string');
  expect(g.at).toHaveLength(6);
  const park = ground(g.c.park);
  await expect(g.game.getByRole('group', { name: `Map of ${park.name}` })).toBeVisible();
  await expect(g.game.locator('[data-spot]')).toHaveCount(park.places.length);
  await expect(g.game.locator('.b-scene')).toHaveCount(park.scenery.length);
  await g.finish();
  await expect(page.getByText('Solved hard Who Found Biscuit')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Who Found Biscuit by keyboard', async ({ page }) => {
  const { c, at, who, spot, isAt, errors } = await open(page);
  await spot(at[0]).focus();
  await page.keyboard.press(nameOf(c, 0)[0].toLowerCase());
  await expect(who(0)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await isAt(0);
  await page.keyboard.press(nameOf(c, 0)[0].toLowerCase());
  await page.keyboard.press('Backspace');
  await expect(who(0)).toHaveAccessibleName(nameOf(c, 0));
  expect(errors).toEqual([]);
});

test('ranks a daily Who Found Biscuit', async ({ page }) => {
  await signIn(page.request, unique('wfb'));
  const g = await open(page, 'daily');
  await g.finish();
  await ranked(page);
});

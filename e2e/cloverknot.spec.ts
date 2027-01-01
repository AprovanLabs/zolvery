import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { cloversIn, patch, pointsFor } from '../games/cloverknot/patch';
import { findPlays, tieredWords } from '../packages/kit/src/play/crossword';
import { reconfigure, seatTwo } from './people';

const words = tieredWords(readFileSync('games/cloverknot/words.txt', 'utf8'), 3, 5);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/cloverknot?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('status')).toContainText('Tap a square to start a word.');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const square = (game: FrameLocator, i: number) => game.locator(`[data-cell="${i}"]`);
const letters = (game: FrameLocator) => game.getByRole('group', { name: 'Letters' });
const free = (game: FrameLocator, l: string) =>
  letters(game).getByRole('button', { name: l.toUpperCase(), exact: true, pressed: false }).first();
const placed = (game: FrameLocator) => game.getByRole('button', { name: /, placed/ });

async function read(game: FrameLocator) {
  const cells = await game
    .locator('[data-cell]')
    .evaluateAll((els) =>
      els.map((e) => [Number(e.getAttribute('data-cell')), e.getAttribute('aria-label')!] as const),
    );
  const board = patch.blank.split('');
  const clovers: number[] = [];
  for (const [i, label] of cells) {
    const l = label.split(', ')[1];
    if (l?.length === 1) board[i] = l.toLowerCase();
    else if (label.includes('clover')) clovers.push(i);
  }
  const rack = (await letters(game).getByRole('button').allInnerTexts()).join('').toLowerCase();
  return { board: board.join(''), clovers, rack };
}

async function best(game: FrameLocator) {
  const { board, clovers, rack } = await read(game);
  const find = (list: typeof words.common) =>
    findPlays(patch, board, rack, list, {
      accept: words,
      nodes: 100_000,
      score: (p) => pointsFor(p, clovers) + cloversIn(p, clovers) * 0.1,
    })[0];
  const p = find(words.common) ?? find(words);
  return { ...p, points: pointsFor(p, clovers), rack, board };
}

async function lay(game: FrameLocator, press: (l: Locator) => Promise<void>) {
  const p = await best(game);
  const way = p.words[0].way;
  const first = square(game, p.tiles[0][0]);
  await press(first);
  if (!(await first.getAttribute('aria-label'))!.endsWith(way)) await press(first);
  for (const [, l] of p.tiles) await press(free(game, l));
  await expect(placed(game)).toHaveCount(p.tiles.length);
  return p;
}

test('grows a crossword against the bot in Cloverknot @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  const play = game.getByRole('button', { name: /^Play/ });
  await expect(play).toBeDisabled();

  // A letter picked first waits for its square.
  const { rack, board } = await read(game);
  const spot = patch.cells.find((i) => !patch.letter(board, i))!;
  await press(free(game, rack[0]));
  await expect(status).toContainText('Now tap a square');
  await press(square(game, spot));
  await expect(placed(game)).toHaveCount(1);
  await expect(play).toBeDisabled();
  await press(square(game, spot));
  await expect(placed(game)).toHaveCount(0);

  const p = await lay(game, press);
  await expect(status).toContainText(`scores ${p.points}.`);
  await press(game.getByRole('button', { name: 'Take back letters' }));
  await expect(placed(game)).toHaveCount(0);
  await lay(game, press);
  await expect(play).toHaveText(`Play +${p.points}`);
  await press(play);
  await expect(game.locator('.ck-points').first()).toHaveText(String(p.points));
  await expect(game.locator('.ck-round')).toContainText('2/8', { timeout: 15_000 });
  await expect(status).toContainText('Bot ', { timeout: 10_000 });
  await expect(game.getByRole('button', { name: 'Swap' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('types, drags, and swaps letters in Cloverknot', async ({ page }) => {
  const { game, errors, status } = await open(page);
  const p = await best(game);
  const way = p.words[0].way;
  const first = square(game, p.tiles[0][0]);
  await first.click();
  if (!(await first.getAttribute('aria-label'))!.endsWith(way)) await first.click();
  // Types the word through the letters it crosses.
  const [from, to] = [p.tiles[0][0], p.tiles[p.tiles.length - 1][0]];
  const { word, cells } = p.words[0];
  const typed = word.slice(cells.indexOf(from), cells.indexOf(to) + 1);
  await page.keyboard.type(typed);
  await expect(status).toContainText(`scores ${p.points}.`);
  await page.keyboard.press('Backspace');
  await expect(placed(game)).toHaveCount(p.tiles.length - 1);
  await page.keyboard.type(typed.at(-1)!);
  await page.keyboard.press('Enter');
  await expect(game.locator('.ck-round')).toContainText('2/8', { timeout: 15_000 });
  const swap = game.getByRole('button', { name: 'Swap' });
  await expect(swap).toBeEnabled();

  const { rack, board } = await read(game);
  const open2 = patch.cells.filter((i) => !patch.letter(board, i));
  const drag = async (from: Locator, to: Locator) => {
    const a = (await from.boundingBox())!;
    const b = (await to.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  await drag(free(game, rack[0]), square(game, open2[0]));
  await expect(square(game, open2[0])).toHaveAttribute('aria-label', /placed/);
  await drag(square(game, open2[0]), square(game, open2[1]));
  await expect(square(game, open2[1])).toHaveAttribute('aria-label', /placed/);
  await drag(square(game, open2[1]), letters(game));
  await expect(placed(game)).toHaveCount(0);

  await swap.click();
  await expect(status).toContainText('Pick the letters to swap.');
  await game.getByRole('button', { name: 'Cancel' }).click();
  await swap.click();
  await game.getByRole('button', { name: 'All' }).click();
  await game.getByRole('button', { name: 'Swap 8' }).click();
  await expect(game.locator('.ck-round')).toContainText('3/8', { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('seats four players in Cloverknot', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.locator('.ck-round')).toContainText('1/5');
  expect(errors).toEqual([]);
});

test('plays Cloverknot at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'cloverknot', false, true);
  await expect(t.away.getByRole('status')).toHaveText('Waiting…');
  const p = await lay(t.host, (l) => l.click());
  await t.host.getByRole('button', { name: /^Play/ }).click();
  await expect(t.away.getByRole('status')).toContainText(`${t.ada} played`);
  await expect(t.away.getByRole('button', { name: /just played/ })).toHaveCount(p.tiles.length);
  await t.away.getByRole('button', { name: 'Swap' }).click();
  await t.away.getByRole('button', { name: 'All' }).click();
  await t.away.getByRole('button', { name: 'Swap 8' }).click();
  await expect(t.host.getByRole('status')).toContainText(`${t.bo} swapped letters.`);
  await t.close();
});

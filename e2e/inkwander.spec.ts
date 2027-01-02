import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { MOST, SPARE, page as sheet, spanOf } from '../games/inkwander/page';
import { withoutLetters } from '../packages/kit/src/play/bag';
import {
  type CrossPlay,
  type FoundPlay,
  findPlays,
  tieredWords,
} from '../packages/kit/src/play/crossword';
import { choose, startGame } from './people';
import { begin, frameOf, seatLive, watchErrors } from './realtime';

const words = tieredWords(readFileSync('games/inkwander/words.txt', 'utf8'), 3, 5);

const square = (game: FrameLocator, i: number) => game.locator(`[data-cell="${i}"]`);
const rack = (game: FrameLocator) => game.getByRole('group', { name: 'Letters' });
const free = (game: FrameLocator, l: string) =>
  rack(game).getByRole('button', { name: l.toUpperCase(), exact: true, pressed: false }).first();
const placed = (game: FrameLocator) => game.getByRole('button', { name: /, placed/ });
const status = (game: FrameLocator) => game.locator('.iw-status');
const drawButton = (game: FrameLocator) => game.getByRole('button', { name: /^Draw/ });
const swapButton = (game: FrameLocator) => game.getByRole('button', { name: /^Swap/ });
const score = (game: FrameLocator, seat: number) => game.locator('.z-seat-score').nth(seat);

async function open(page: Page) {
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/inkwander?mode=local');
  await begin(page);
  return { game: frameOf(page), errors };
}

async function read(game: FrameLocator) {
  const labels = await game
    .locator('[data-cell]')
    .evaluateAll((els) =>
      els.map((e) => [Number(e.getAttribute('data-cell')), e.getAttribute('aria-label')!] as const),
    );
  const blots = labels.filter(([, l]) => l.includes('ink blot')).map(([i]) => i);
  const hand = (await rack(game).getByRole('button').allInnerTexts()).join('').toLowerCase();
  const next = (await game.locator('.iw-offer b').innerText()).toLowerCase();
  return { blots, hand, next };
}

const filled = (b: string) => sheet.cells.filter((i) => b[i] !== '.');
const worth = (p: CrossPlay, blots: number[]) =>
  -spanOf(blots, filled(p.board)) * 4 - p.tiles.length;

function firstWord(hand: string, blots: number[]) {
  return findPlays(sheet, sheet.blank, hand, words.common, {
    accept: words,
    cover: blots,
    longest: 5,
    nodes: 60_000,
    score: (p) => worth(p, blots),
  })[0];
}

/** A crossword that finishes the race with these letters, or null. */
function solve(hand: string, blots: number[]): FoundPlay[] | null {
  let budget = 60;
  const dive = (board: string, left: string, path: FoundPlay[]): FoundPlay[] | null => {
    const far = spanOf(blots, filled(board));
    if (!far && left.length <= SPARE) return path;
    if (budget-- <= 0 || far > left.length + 1) return null;
    const plays = findPlays(sheet, board, left, words, {
      cover: blots,
      most: 4,
      longest: 6,
      nodes: 20_000,
      score: (p) => {
        const after = spanOf(blots, filled(p.board));
        const rest = left.length - p.tiles.length;
        if (after) return after >= far ? -Infinity : (far - after) * 4 - p.tiles.length;
        return 50 + p.tiles.length * 3 - rest;
      },
    });
    for (const p of plays) {
      let rest = left;
      for (const [, l] of p.tiles) rest = rest.replace(l, '');
      const got = dive(p.board, rest, [...path, p]);
      if (got) return got;
    }
    return null;
  };
  return dive(sheet.blank, hand, []);
}

async function lay(game: FrameLocator, p: FoundPlay, press: (l: Locator) => Promise<void>) {
  const way = p.words[0].way;
  const first = square(game, p.tiles[0][0]);
  const aimed = async () => (await first.getAttribute('aria-label'))!.includes('next letter');
  if (!(await aimed())) await press(first);
  if (!(await first.getAttribute('aria-label'))!.endsWith(way)) await press(first);
  for (const [, l] of p.tiles) await press(free(game, l));
}

test('builds, draws, and swaps in Inkwander @phone', async ({ page, isMobile }) => {
  const { game, errors } = await open(page);
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  const { blots, hand, next } = await read(game);
  expect(blots).toHaveLength(4);
  await expect(status(game)).toHaveText('Tap a square, then add letters.');

  const p = firstWord(hand, blots);
  await lay(game, p, press);
  await expect(placed(game)).toHaveCount(p.tiles.length);
  const got = blots.filter((b) => p.board[b] !== '.').length;
  await expect(score(game, 0)).toHaveAttribute('aria-label', `${got} of 4`);

  // Taking everything back can be undone.
  await press(game.getByRole('button', { name: 'Take back letters' }));
  await expect(placed(game)).toHaveCount(0);
  await press(game.getByRole('button', { name: 'Put letters back' }));
  await expect(placed(game)).toHaveCount(p.tiles.length);

  await press(drawButton(game));
  await expect(rack(game).getByRole('button')).toHaveCount(hand.length + 1);
  expect((await read(game)).hand).toBe(hand + next);
  await expect(placed(game)).toHaveCount(p.tiles.length);

  await press(swapButton(game));
  await expect(status(game)).toContainText('Pick a letter to swap');
  await press(game.getByRole('button', { name: 'Cancel' }));
  const before = await read(game);
  await press(swapButton(game));
  await press(free(game, next));
  await expect(game.getByRole('timer', { name: 'Wait after swapping' })).toContainText(/\ds/);
  await expect(placed(game)).toHaveCount(0);
  await expect(drawButton(game)).toBeEnabled({ timeout: 10_000 });
  const after = (await read(game)).hand;
  expect(after).toBe(hand + before.next);
  await expect(placed(game)).toHaveCount(p.tiles.length);
  expect(errors).toEqual([]);
});

test('types words and marks wrong ones in Inkwander', async ({ page }) => {
  const { game, errors } = await open(page);
  const { blots, hand } = await read(game);
  const p = firstWord(hand, blots);
  const first = square(game, p.tiles[0][0]);
  await first.click();
  if (!(await first.getAttribute('aria-label'))!.endsWith(p.words[0].way)) await first.click();
  await page.keyboard.type(p.words[0].word);
  await expect(placed(game)).toHaveCount(p.tiles.length);
  await page.keyboard.press('Escape');
  await expect(placed(game)).toHaveCount(p.tiles.length);
  await page.keyboard.press('Backspace');
  await expect(placed(game)).toHaveCount(p.tiles.length - 1);
  await game.getByRole('button', { name: 'Take back letters' }).click();

  let bad = '';
  for (const a of hand)
    for (const b of hand)
      for (const c of hand) {
        const w = a + b + c;
        if (!bad && !words.has(w) && withoutLetters(hand, w) !== null) bad = w;
      }
  const start = square(game, 0);
  await start.click();
  if (!(await start.getAttribute('aria-label'))!.endsWith('across')) await start.click();
  await page.keyboard.type(bad);
  await page.keyboard.press('Enter');
  await expect(status(game)).toHaveText(`${bad.toUpperCase()} isn't in the word list.`);
  await page.keyboard.press('q');
  await expect(status(game)).toHaveText('No Q left to use.');
  await page.keyboard.press('+');
  await expect(rack(game).getByRole('button')).toHaveCount(hand.length + 1);
  expect(errors).toEqual([]);
});

test('wins a race of Inkwander', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/inkwander');
  await choose(page, 'Ink blots', '3');
  await startGame(page);
  await begin(page);
  const game = frameOf(page);
  let { blots, hand } = await read(game);
  expect(blots).toHaveLength(3);
  let way = solve(hand, blots);
  while (!way && hand.length < MOST) {
    await drawButton(game).click();
    await expect(rack(game).getByRole('button')).toHaveCount(hand.length + 1);
    ({ hand } = await read(game));
    way = solve(hand, blots);
  }
  expect(way).not.toBeNull();
  // Part of the last word may already finish the race.
  const tiles = way!.flatMap((p) => p.tiles);
  const ends = tiles.findIndex((_, k) => {
    const b = sheet.lay(sheet.blank, tiles.slice(0, k + 1));
    return (
      hand.length - k - 1 <= SPARE &&
      blots.every((i) => b[i] !== '.') &&
      !sheet.check(b, words).problem
    );
  });
  for (const [i, l] of tiles.slice(0, ends + 1)) {
    await square(game, i).click();
    await free(game, l).click();
  }
  await expect(status(game)).toHaveText('You finish first!');
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-cross-tile')).toHaveCount(ends + 1);
  await game.getByRole('group', { name: 'Pages' }).getByRole('button').nth(1).click();
  await expect(
    game.getByRole('group', { name: 'Pages' }).getByRole('button').nth(1),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('races another player online in Inkwander', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const t = await seatLive(page, browser, baseURL!, 'inkwander', { start: true });
  const host = frameOf(page);
  const guest = frameOf(t.guest);
  const a = await read(host);
  const b = await read(guest);
  expect(b.blots).toEqual(a.blots);
  const p = firstWord(b.hand, b.blots);
  await lay(guest, p, (l) => l.click());
  const got = b.blots.filter((i) => p.board[i] !== '.').length;
  await expect(score(host, 1)).toHaveAttribute('aria-label', `${got} of 4`);
  await expect(placed(host)).toHaveCount(0);
  await drawButton(guest).click();
  await expect(rack(guest).getByRole('button')).toHaveCount(b.hand.length + 1);
  await expect(host.locator('.z-seat-note').nth(1)).toHaveText(
    `${b.hand.length + 1 - p.tiles.length} left`,
  );
  await t.close();
});

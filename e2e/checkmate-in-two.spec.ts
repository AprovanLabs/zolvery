import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { chessPosition, chessSquare } from '../packages/kit/src/play/chess';
import { signIn, unique } from './people';

const PROMOTED: Record<string, string> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

function layout(fen: string) {
  const pos = chessPosition(fen);
  const out: string[] = [];
  for (let i = 0; i < 64; i++) {
    const p = pos.piece(i);
    if (p) out.push(`${chessSquare(i)}, ${p.side ? 'black' : 'white'} ${p.kind}`);
  }
  return out.sort().join('|');
}

const bank = readFileSync('games/checkmate-in-two/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((row) => {
    const [text, line] = row.split('=');
    return { fen: text.split(' ').slice(0, 4).join(' '), line: line.split(' ') };
  });

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/checkmate-in-two?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const sq = (name: string) => game.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
  await expect(button('Give up')).toBeEnabled();
  const labels = await game
    .locator('.z-cell')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const seen = labels
    .filter((l) => l.includes(','))
    .map((l) => l.split(', ').slice(0, 2).join(', '))
    .sort()
    .join('|');
  const black = await game.getByText('Black to move').isVisible();
  const { fen, line } = bank.find(
    (p) => p.fen.split(' ')[1] === (black ? 'b' : 'w') && layout(p.fen) === seen,
  )!;
  const move = async (m: string) => {
    await sq(m.slice(0, 2)).click();
    await sq(m.slice(2, 4)).click();
    if (m[4]) await button(`Promote to ${PROMOTED[m[4]]}`).click();
  };
  const wrong = chessPosition(fen)
    .moves()
    .filter((m) => m.name !== line[0] && !m.promote)
    .map((m) => m.name);
  const tries = (n: number) => game.getByRole('img', { name: `Tries left: ${n} of 3` });
  return { game, status, button, sq, move, line, wrong, tries, errors };
}

test('misses, takes a hint, and solves Checkmate in Two @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const g = await open(page);
  expect(
    await g.game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(g.tries(3)).toBeVisible();
  const board = g.game.locator('.z-chess');
  const top = () => board.evaluate((el) => (el as HTMLElement).offsetTop);
  const was = await top();

  await g.move(g.wrong[0]);
  await expect(g.status).toHaveText('Not that one. 2 tries left.');
  await expect(g.tries(2)).toBeVisible();

  await g.button('Hint').click();
  await expect(g.status).toContainText('Spend a try');
  await g.button('Use hint').click();
  await expect(g.sq(g.line[0].slice(0, 2))).toHaveAccessibleName(/hint/);
  await expect(g.button('Hint')).toBeDisabled();

  await g.move(g.line[0]);
  await expect(g.status).toContainText('Finish it.');
  await expect(g.game.getByText('Now checkmate')).toBeVisible();
  expect(Math.abs((await top()) - was)).toBeLessThan(2);

  await g.move(g.line[2]);
  await expect(page.getByText('Solved in 3 tries')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(g.tries(3)).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('shows the solution after giving up', async ({ page }) => {
  const g = await open(page);
  await g.button('Give up').click();
  await g.button('Keep trying').click();
  await g.button('Give up').click();
  await g.button('Show solution').click();
  await expect(g.game.getByText('That was the solution')).toBeVisible({ timeout: 15_000 });
  await expect(g.status).toContainText('#');
  await expect(page.getByText('Gave up').first()).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Checkmate in Two', async ({ page }) => {
  await signIn(page.request, unique('cm'));
  const g = await open(page, 'daily');
  await g.move(g.line[0]);
  await expect(g.status).toContainText('Finish it.');
  await g.move(g.line[2]);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest tries/ })).toBeVisible();
});

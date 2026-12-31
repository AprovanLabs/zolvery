import { expect, type Page, test } from '@playwright/test';
import { type Guess, score } from '../games/bulls-and-cows/code';
import { signIn, unique } from './people';

const CODES: string[] = [];
for (let n = 0; n < 10000; n++) {
  const c = String(n).padStart(4, '0');
  if (new Set(c).size === 4) CODES.push(c);
}

const mark = (a: string, b: string) => {
  const g: Guess = score(a, b);
  return g.bulls * 5 + g.cows;
};

/** The candidate whose worst answer leaves the fewest codes. */
function choose(left: string[]) {
  let best = left[0];
  let least = Infinity;
  for (const c of left.slice(0, 60)) {
    const sizes = new Map<number, number>();
    for (const d of left) sizes.set(mark(c, d), (sizes.get(mark(c, d)) ?? 0) + 1);
    const worst = Math.max(...sizes.values());
    if (worst < least) [best, least] = [c, worst];
  }
  return best;
}

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/bulls-and-cows?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const rows = game.getByRole('list', { name: 'Guesses' }).getByRole('listitem');
  const key = (k: string) => game.getByRole('button', { name: new RegExp(`^${k}(,|$)`) });
  await expect(key('Guess')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const crack = async (enter: (code: string) => Promise<void>) => {
    let left = CODES;
    for (let n = 0; n < 8; n++) {
      const code = n ? choose(left) : '0123';
      await enter(code);
      await expect(rows).toHaveCount(n + 1);
      const [, bulls, cows] = (await rows.nth(n).getAttribute('aria-label'))!
        .match(/(\d) bulls?, (\d) cows?/)!
        .map(Number);
      if (bulls === 4) return n + 1;
      left = left.filter((c) => mark(code, c) === bulls * 5 + cows);
    }
    return 0;
  };
  return { game, rows, key, crack, errors, status: game.getByRole('status') };
}

test('cracks a code in Bulls and Cows @phone', async ({ page }) => {
  const { game, key, crack, errors, status } = await open(page);
  await expect(status).toContainText('four different digits');
  await key('Guess').click();
  await expect(status).toHaveText('Enter four digits');
  await key('1').click();
  await key('1').click();
  await expect(status).toHaveText('1 is already in this guess');
  await key('Delete').click();

  const n = await crack(async (code) => {
    for (const d of code) await key(d).click();
    await key('Guess').click();
  });
  expect(n).toBeGreaterThan(0);
  await expect(page.getByText(/Cracked in \d guess/)).toBeVisible();
  await expect(status).toContainText('You cracked');
  await expect(game.getByRole('button', { name: 'Guess' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('runs out of guesses in Bulls and Cows', async ({ page }) => {
  const { rows, status } = await open(page);
  const enter = async (code: string, n: number) => {
    await page.keyboard.type(code);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(n);
  };
  await enter('0123', 1);
  // Codes that can't be right, given the first answer.
  const [, bulls, cows] = (await rows.first().getAttribute('aria-label'))!
    .match(/(\d) bulls?, (\d) cows?/)!
    .map(Number);
  if (bulls === 4) return;
  const misses = CODES.filter((c) => {
    const g = score('0123', c);
    return c !== '0123' && (g.bulls !== bulls || g.cows !== cows);
  }).slice(0, 7);
  for (const [k, c] of misses.entries()) await enter(c, k + 2);
  await expect(page.getByText('Out of guesses')).toBeVisible();
  await expect(status).toHaveText(/^The code was \d{4}\.$/);
});

test('ranks a daily Bulls and Cows', async ({ page }) => {
  await signIn(page.request, unique('bc'));
  const { crack } = await open(page, 'daily');
  await crack(async (code) => {
    await page.keyboard.type(code);
    await page.keyboard.press('Enter');
  });
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest guesses/ })).toBeVisible();
});

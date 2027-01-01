import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, slug: string, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/${slug}?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-table')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

/** Follows hints in Klondike or FreeCell for up to `steps` moves. */
function follow(game: FrameLocator, steps: number) {
  return game.locator('body').evaluate(async (_, steps) => {
    const tick = () => new Promise((r) => setTimeout(r, 10));
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 300 && !ok(); i++) await tick();
      return ok();
    };
    const press = (el: HTMLElement) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 1 }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    };
    const moves = () => find('.z-bar > span')!.textContent;
    for (let i = 0; i < steps; i++) {
      const hint = find('[data-tool="hint"]') as HTMLButtonElement | null;
      if (!hint) return;
      const before = moves();
      if (!find('[data-hint]')) press(hint);
      if (!(await until(() => !!find('[data-hint]')))) return;
      const card = find('[data-hint]')!;
      const target = find('.z-pile[data-target]');
      press(card);
      if (target && moves() === before) {
        await until(() => !!find('[aria-pressed="true"]') || moves() !== before);
        if (moves() === before) press(target);
      }
      if (!(await until(() => moves() !== before))) throw new Error('A hinted move failed');
    }
  }, steps);
}

test('draws, follows hints, and undoes in Klondike Solitaire @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'klondike-solitaire');
  await game.getByRole('button', { name: /^Stock, 24 left/ }).click();
  await expect(game.getByRole('button', { name: /^Stock, 23 left/ })).toBeVisible();
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.getByRole('button', { name: /^Stock, 24 left/ })).toBeVisible();

  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('Try');
  await follow(game, 12);
  await expect(game.getByText('13 moves')).toBeVisible();

  await game.getByRole('button', { name: 'Start over' }).click();
  await game.getByRole('button', { name: 'Start over' }).click();
  await expect(game.getByRole('button', { name: /^Stock, 24 left/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('drags, uses keys, and follows hints in FreeCell @phone', async ({ page }) => {
  const { game, errors } = await open(page, 'freecell');
  const col = game.getByRole('button', { name: /^Column 1:/ });
  const cell = game.getByRole('button', { name: /^Free cell 1:/ });
  const before = await col.getAttribute('aria-label');
  await col.locator('.z-card').last().dragTo(cell);
  await expect(cell).not.toHaveAttribute('aria-label', /empty/);
  await cell.focus();
  await page.keyboard.press('u');
  await expect(col).toHaveAttribute('aria-label', before!);

  await page.keyboard.press('2');
  await expect(game.locator('.z-pile[aria-pressed="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(game.locator('.z-pile[aria-pressed="true"]')).toHaveCount(0);

  await follow(game, 10);
  await expect(game.getByText('11 moves')).toBeVisible();
  expect(errors).toEqual([]);
});

/**
 * Milliseconds between moves when playing out a whole game. The host drops
 * whatever a frame sends past 60 messages a second, and sounds take up to 15.
 */
const PACE = 50;

async function clearPeaks(game: FrameLocator) {
  await game.locator('body').evaluate(async (_, pace) => {
    const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    const pick = () => find('[data-fits] button') ?? find('.tp-foot button');
    // Every move changes the score or the count left in the stock.
    const seen = () => find('.z-stats')!.textContent + find('.tp-foot')!.textContent;
    for (let next = pick(); next; next = pick()) {
      const before = seen();
      next.click();
      await tick(pace);
      for (let k = 0; pick() && seen() === before; k++) {
        if (k === 300) throw new Error('The board stalled');
        await tick();
      }
    }
  }, PACE);
  const finish = game.getByRole('button', { name: /^Finish with/ });
  if (await finish.isVisible()) await finish.click();
}

test('plays Three Peaks to the end @phone', async ({ page }) => {
  const { game, errors } = await open(page, 'three-peaks');
  await game.locator('[data-fits] button').first().click();
  await expect(game.locator('.tp-spot')).toHaveCount(27);
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.locator('.tp-spot')).toHaveCount(28);
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(game.locator('[data-hint]')).toHaveCount(1);
  await clearPeaks(game);
  await expect(page.getByText(/\d+ points?, .*cleared/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('clears a board of Mahjong Solitaire @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors, status } = await open(page, 'mahjong-solitaire');
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toHaveText('Try the marked pair.');
  const marked = game.locator('.ms-spot[data-held] button');
  await expect(marked).toHaveCount(2);
  await marked.first().click();
  await expect(status).toContainText('Find the match');
  await game.locator('.ms-spot[data-held] button:not([aria-pressed="true"])').click();
  await expect(game.getByRole('img', { name: /^Cleared: 2 of/ })).toBeVisible();
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.getByRole('img', { name: /^Cleared: 0 of/ })).toBeVisible();

  await game.locator('body').evaluate(async (_, pace) => {
    const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
    const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)];
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 300 && !ok(); i++) await tick();
      if (!ok()) throw new Error('The board stalled');
    };
    while (all('.ms-spot').length) {
      const n = all('.ms-spot').length;
      all('[data-tool="hint"]')[0].click();
      await until(() => all('.ms-spot[data-held] button').length === 2);
      const [a, b] = all('.ms-spot[data-held] button');
      a.click();
      await until(() => a.getAttribute('aria-pressed') === 'true');
      b.click();
      await tick(pace);
      await until(() => all('.ms-spot').length < n);
    }
  }, PACE);
  await expect(page.getByText(/^Cleared with \d+ hints/)).toBeVisible();
  expect(errors).toEqual([]);
});

async function fillGrid(game: FrameLocator) {
  await game.locator('body').evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 10));
    const count = () => document.querySelectorAll('.ps-cell button').length;
    for (let n = count(); n > 0; n = count()) {
      document.querySelector<HTMLElement>('.ps-cell button')!.click();
      for (let k = 0; k < 300 && count() === n; k++) await tick();
    }
  });
}

test('places cards in Poker Squares @phone', async ({ page }) => {
  const { game, errors } = await open(page, 'poker-squares');
  const first = game.getByRole('button', { name: /^Row 1, column 1/ });
  await first.click();
  await expect(game.getByRole('img', { name: '24 cards left' })).toBeVisible();
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(game.getByRole('img', { name: '25 cards left' })).toBeVisible();
  await game.getByRole('button', { name: /^Next card/ }).dragTo(first);
  await expect(game.getByRole('img', { name: '24 cards left' })).toBeVisible();
  await fillGrid(game);
  await expect(page.getByText(/^Scored \d+ points/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily game of Poker Squares', async ({ page }) => {
  await signIn(page.request, unique('squares'));
  const { game } = await open(page, 'poker-squares', 'daily');
  await expect(game.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await fillGrid(game);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's deal/ })).toBeVisible();
});

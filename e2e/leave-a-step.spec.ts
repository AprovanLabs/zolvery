import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/leave-a-step?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const pieces = (game: FrameLocator) => game.getByRole('button', { name: /can move/ });
const targets = (game: FrameLocator) => game.getByRole('button', { name: /step here/ });
const raised = (game: FrameLocator) => game.getByRole('button', { name: /level \d/ });

/** A movable piece and a free square of ground beside it, away from `avoid`. */
async function lane(game: FrameLocator, avoid: number[] = []) {
  const cells = await game
    .locator('[data-cell]')
    .evaluateAll((l) =>
      l.map((e) => [Number(e.getAttribute('data-cell')), e.getAttribute('aria-label')!] as const),
    );
  const label = new Map(cells);
  for (const [i, text] of cells) {
    if (!text.includes('can move')) continue;
    for (const j of [i - 5, i + 5, i - 1, i + 1, i - 6, i - 4, i + 4, i + 6]) {
      if (Math.abs((j % 5) - (i % 5)) > 1) continue;
      const to = label.get(j) ?? '';
      if (to.includes('ground') && !to.includes('piece') && !avoid.includes(j)) return [i, j];
    }
  }
  throw new Error('No free lane');
}

async function stepOnce(game: FrameLocator) {
  if (!(await targets(game).count())) await pieces(game).first().click();
  await targets(game).first().click();
}

test('climbs against the bot in Leave a Step @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Pick a piece. The square it leaves will rise.');
  const piece = pieces(game).first();
  const at = await piece.getAttribute('data-cell');
  await (isMobile ? piece.tap() : piece.click());
  await expect(status).toHaveText('Choose where to step.');
  expect(await raised(game).count()).toBeGreaterThanOrEqual(3);
  const to = game.getByRole('button', { name: /ground, step here/ }).first();
  if (isMobile) await to.tap();
  else {
    await to.hover();
    await expect(status).toHaveText('Step to the ground. Leave level 1 behind.');
    await to.click();
  }
  await expect(game.locator(`[data-cell="${at}"]`)).toHaveAttribute('aria-label', /level 1/);
  await expect(status).toHaveText('Your turn. Pick a piece to move.', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('finishes Leave a Step by dragging and keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toContainText("Player 1's turn.");
  await expect(game.getByRole('button', { name: /Player 1's piece/ })).toHaveCount(2);

  await pieces(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Choose where to step.');
  await page.keyboard.press('Escape');
  await expect(targets(game)).toHaveCount(0);

  const before = await raised(game).count();
  const [at, next] = await lane(game);
  const back = game.locator(`[data-cell="${at}"]`);
  const there = game.locator(`[data-cell="${next}"]`);
  const from = (await back.boundingBox())!;
  const to = (await there.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(status).toContainText("Player 2's turn.");
  await expect(raised(game)).toHaveCount(before + 1);

  // Walking back and forth between two squares builds straight to the top.
  const [a, b] = (await lane(game, [at, next])).map((i) => game.locator(`[data-cell="${i}"]`));
  const walk = async (x: typeof a, y: typeof a) => {
    await expect(x).toHaveAttribute('aria-label', /can move/);
    await x.focus();
    await page.keyboard.press('Enter');
    await expect(y).toHaveAttribute('aria-label', /step here/);
    await y.focus();
    await page.keyboard.press('Enter');
    await expect(y).toHaveAttribute('aria-label', /piece/);
  };
  await walk(a, b);
  for (let i = 0; i < 3; i++) {
    await walk(there, back);
    await walk(b, a);
    await walk(back, there);
    await walk(a, b);
  }
  await walk(there, back);
  await expect(status).toHaveText('Player 1 reached level 4.');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('The square it leaves will rise.');
  expect(errors).toEqual([]);
});

test('plays Leave a Step at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'leave-a-step');
  await expect(t.away.getByRole('status')).toHaveText('Waiting…');
  await stepOnce(t.host);
  await expect(t.away.getByRole('status')).toContainText('Your turn.');
  await stepOnce(t.away);
  await expect(t.host.getByRole('status')).toContainText('Your turn.');
  await t.close();
});

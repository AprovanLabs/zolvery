import { expect, type FrameLocator, test } from '@playwright/test';
import type { View } from '../games/lattaque/rules';
import { saved, seatTwo } from './people';

const cell = (game: FrameLocator, i: number) => game.locator(`[data-cell="${i}"]`);
const where = async (game: FrameLocator, name: RegExp) =>
  Number(await game.getByRole('button', { name }).first().getAttribute('data-cell'));

test("arranges an army and plays L'Attaque against the bot @phone", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/lattaque?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(status).toHaveText(/Arrange your army/);
  await expect(game.getByRole('button', { name: /Your / })).toHaveCount(9);
  await expect(game.getByRole('button', { name: /lake/ })).toHaveCount(2);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await game.getByRole('button', { name: 'Shuffle' }).click();
  const flag = await where(game, /Your flag/);
  await cell(game, flag).click();
  await expect(status).toHaveText('Choose another square in the back row.');
  await cell(game, flag - 6).click();
  await expect(status).toHaveText('The flag stays in the back row.');
  await page.keyboard.press('Escape');
  await expect(status).toHaveText(/Arrange your army/);

  const a = await where(game, /Your 5/);
  const b = await where(game, /Your 6/);
  await cell(game, a).click();
  await cell(game, b).click();
  await expect(cell(game, a)).toHaveAccessibleName(/Your 6/);
  await expect(cell(game, b)).toHaveAccessibleName(/Your 5/);

  // Dragging swaps too.
  const drag = async (x: number, y: number) => {
    const p = (await cell(game, x).boundingBox())!;
    const q = (await cell(game, y).boundingBox())!;
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
    await page.mouse.down();
    await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  await drag(a, b);
  await expect(cell(game, a)).toHaveAccessibleName(/Your 5/);
  await drag(b, a);
  await expect(cell(game, a)).toHaveAccessibleName(/Your 6/);

  await game.getByRole('button', { name: 'Start' }).click();
  await expect(game.getByRole('button', { name: /hidden piece/ })).toHaveCount(9);
  await expect(cell(game, a)).toHaveAccessibleName(/Your 6/);
  await expect(status).toHaveText(/Find the flag/);

  const enemy = await where(game, /hidden piece/);
  await cell(game, enemy).click();
  await expect(status).toHaveText(/Never moved/);

  // Some soldier in the front row has room ahead.
  const front = game.getByRole('button', { name: /Your \d/ }).and(game.locator('[data-cell^="2"]'));
  const dots = game.locator('[data-mark="dot"]');
  for (let k = 0; k < (await front.count()) && !(await dots.count()); k++)
    await front.nth(k).click();
  const to = Number(await game.locator('[data-mark="dot"]').first().getAttribute('data-cell'));
  await cell(game, to).click();
  await expect(cell(game, to)).toHaveAccessibleName(/Your \d/);
  await expect(game.getByRole('button', { name: /has moved/ })).toHaveCount(1, {
    timeout: 10_000,
  });
  await game.getByText('Who beats whom').click();
  await expect(game.getByText('The higher number wins.')).toBeVisible();
  expect(errors).toEqual([]);
});

test("captures the flag in L'Attaque online", async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const t = await seatTwo(page, browser, baseURL!, 'lattaque');
  const id = new URL(page.url()).pathname.split('/').pop();
  const pages = [page, t.guest];
  const look = async (i: number) =>
    (await (await pages[i].request.get(`/api/tables/${id}`)).json()).match as {
      id: string;
      observation: { state: View; me: number; seq: number; turn: number[] };
    };
  const send = async (i: number, move: unknown[]) => {
    const m = await look(i);
    const r = await pages[i].request.post(`/api/matches/${m.id}/moves`, {
      data: { move, seq: m.observation.seq },
    });
    expect((await r.json()).ok).toBe(true);
  };
  const host = (await look(0)).observation.me;
  const first = host === 0 ? 0 : 1;
  const second = 1 - first;
  const frames = [t.host, t.away];

  // Seat 0's 6 faces seat 1's flag down the left column, with a 3 in between.
  await send(first, ['deploy', [6, 5, 4, 3, 2, 1, 7, 7, 0, 0, 0, 8]]);
  await expect(frames[first].getByRole('status')).toHaveText('Waiting…');
  await expect(frames[second].getByRole('button', { name: /hidden piece/ })).toHaveCount(0);
  await send(second, ['deploy', [6, 5, 4, 2, 1, 3, 7, 7, 0, 0, 0, 8]]);

  const status = frames[first].getByRole('status');
  await expect(status).toHaveText(/Find the flag/);
  const idle = async (n: number) => {
    await saved(
      () => look(second),
      (m) => m.observation.turn[0] === 1,
    );
    await send(second, ['move', n % 2 ? { from: 17, to: 11 } : { from: 11, to: 17 }]);
  };
  const walk = async (from: number) => {
    await cell(frames[first], from).click();
    await cell(frames[first], from - 6).click();
    await expect(cell(frames[first], from - 6)).toHaveAccessibleName(/Your 6/);
  };
  await walk(24);
  await expect(cell(frames[second], 18)).toHaveAccessibleName(/hidden piece, has moved/);
  await idle(0);
  await walk(18);
  await idle(1);
  await expect(status).toHaveText(/Your turn/);
  await cell(frames[first], 12).click();
  await expect(cell(frames[first], 6)).toHaveAccessibleName(/attack/);
  await cell(frames[first], 6).click();
  await expect(status).toHaveText(/Your 6 beat .*'s 3\./);
  await expect(cell(frames[first], 6)).toHaveAccessibleName(/revealed/);
  await expect(cell(frames[second], 6)).toHaveAccessibleName(/'s 6/);
  await expect(frames[first].getByRole('listitem', { name: '3, lost' })).toBeVisible();
  await idle(0);
  await expect(status).toHaveAttribute('data-turn', 'true');
  await cell(frames[first], 6).focus();
  await pages[first].keyboard.press('Enter');
  await pages[first].keyboard.press('ArrowUp');
  await pages[first].keyboard.press('Enter');
  await expect(page.getByText('Captured the flag')).toBeVisible();
  await expect(frames[second].getByRole('button', { name: /'s flag/ })).toBeVisible();
  await t.close();
});

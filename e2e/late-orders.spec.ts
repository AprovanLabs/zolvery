import { expect, type FrameLocator, test } from '@playwright/test';
import { type Order, route, type View } from '../games/late-orders/rules';
import { seatTwo } from './people';

const cell = (game: FrameLocator, i: number) => game.locator(`[data-cell="${i}"]`);
const blocks = (game: FrameLocator) => game.locator('.z-cell > [data-piece]');
const keep = (game: FrameLocator) => game.getByRole('button', { name: 'Keep current orders' });
const where = async (game: FrameLocator, name: RegExp) =>
  Number(await game.getByRole('button', { name }).first().getAttribute('data-cell'));

test('gives orders against the bot in Late Orders @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/late-orders?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(status).toHaveText('Hold two flags for two rounds. Pick a piece to order.');
  await expect(blocks(game)).toHaveCount(4);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const boss = await where(game, /Your commander/);
  const ahead = boss > 24 ? -7 : 7;
  const from = await where(game, /Your company/);
  await cell(game, from).click();
  await expect(cell(game, from)).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveText('Choose a destination. This order starts now.');
  await game.getByRole('button', { name: 'Cancel' }).click();
  await expect(keep(game)).toBeVisible();

  const to = from + 2 * ahead;
  if (isMobile) {
    await cell(game, from).tap();
    await cell(game, to).tap();
    await expect(status).toHaveText('Starts now, arrives in 2 rounds.');
    await game.getByRole('button', { name: 'Send order' }).tap();
  } else {
    await cell(game, from).click();
    await cell(game, to).hover();
    await expect(status).toHaveText('Starts now, arrives in 2 rounds.');
    await cell(game, to).click();
  }
  await expect(game.getByText('Round 2 of 12')).toBeVisible({ timeout: 10_000 });
  await expect(cell(game, from + ahead)).toHaveAttribute('aria-label', /Your company/);
  await expect(cell(game, to)).toHaveAttribute('aria-label', /destination/);

  await cell(game, from + ahead).click();
  await game.getByRole('button', { name: 'Stop here' }).click();
  await expect(game.getByText('Round 3 of 12')).toBeVisible({ timeout: 10_000 });
  await expect(cell(game, from + ahead)).toHaveAttribute('aria-label', /Your company/);
  expect(errors).toEqual([]);
});

test('plays Late Orders online and reviews the whole map', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const t = await seatTwo(page, browser, baseURL!, 'late-orders');
  const id = new URL(page.url()).pathname.split('/').pop();
  const pages = [page, t.guest];
  const look = async (i: number) =>
    (await (await pages[i].request.get(`/api/tables/${id}`)).json()).match as {
      id: string;
      observation: { state: View; me: number; seq: number };
    };
  const hold: Order = { piece: -1, to: -1 };
  const send = async (i: number, o: Order = hold) => {
    const m = await look(i);
    const r = await pages[i].request.post(`/api/matches/${m.id}/moves`, {
      data: { move: ['order', o], seq: m.observation.seq },
    });
    expect((await r.json()).ok).toBe(true);
  };

  const { observation: start } = await look(0);
  expect(start.state.at.filter((i) => i >= 0)).toHaveLength(4);
  expect(start.state.frames).toBeNull();
  const base = start.me * 4;
  const status = t.host.getByRole('status');

  // The front company takes the middle flag, by keyboard.
  await cell(t.host, start.state.at[base + 2]).focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Choose a destination. This order starts now.');
  await page.keyboard.press('Escape');
  await expect(keep(t.host)).toBeVisible();
  await cell(t.host, start.state.at[base + 2]).focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Choose a destination. This order starts now.');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(status).toHaveText('Starts now, arrives in 2 rounds.');
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Order sent. Waiting…');
  expect((await look(1)).observation.state.order).toBeNull();
  await keep(t.away).click();
  await expect(t.host.getByText('Round 2 of 12')).toBeVisible();

  // The nearer side flag is three or four steps from this company.
  const side = start.state.flags[start.me === 0 ? 0 : 2];
  const walk = route(start.state.at[base + 1], side).length - 1;
  const rounds = walk + 2;
  await cell(t.host, start.state.at[base + 1]).click();
  await cell(t.host, side).click();
  await expect(status).toContainText('Order sent.');
  await send(1);
  await expect(t.host.getByText('Round 3 of 12')).toBeVisible();
  await expect(t.away.getByRole('button', { name: `flag held by ${t.ada}` })).toBeVisible();
  await expect(blocks(t.away)).toHaveCount(5);

  // Out of the commander's range, an order waits a round.
  await cell(t.host, 24).click();
  await expect(status).toHaveText('Far from your commander, so this order starts next round.');

  for (let k = 1; k < walk; k++) {
    await send(0);
    await send(1);
  }
  await expect(t.away.getByRole('status')).toHaveText(`Take a flag this round or ${t.ada} wins.`);
  await keep(t.host).click();
  await expect(status).toContainText('Order sent.');
  await send(1);

  await expect(page.getByText('Held two flags for two rounds')).toBeVisible();
  await expect(blocks(t.host)).toHaveCount(8);
  await expect(t.host.getByText(new RegExp(`^Review: (start|round 1 of ${rounds})`))).toBeVisible();
  await t.host.getByRole('button', { name: 'Pause' }).click();
  for (let k = 0; k < rounds; k++) await page.keyboard.press('ArrowLeft');
  await expect(status).toHaveText('Both sides at the start.');
  await t.host.getByRole('button', { name: 'Next round' }).click();
  await expect(t.host.getByText(`Review: round 1 of ${rounds}`)).toBeVisible();
  await t.host.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(t.host.getByRole('button', { name: 'Replay' })).toBeVisible({ timeout: 10_000 });
  await expect(t.host.getByText(`Review: round ${rounds} of ${rounds}`)).toBeVisible();
  await t.close();
});

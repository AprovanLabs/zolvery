import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Json } from 'zolvery/runtime';
import { entryOf } from '../games/marble-detour/art';
import { type Day, H, NAMES, type Piece, run, unpack, W } from '../games/marble-detour/course';
import { boardsServer } from './boards-server';
import { agree, fits, openPanel } from './people';

const LINES = readFileSync('games/marble-detour/boards.txt', 'utf8').trim().split('\n');
const BANK = LINES.map(unpack);

type At = { x: number; y: number };

async function open(page: Page, url = '/play/marble-detour?mode=local', start?: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' && /scene/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(url);
  if (start) await page.getByRole('button', { name: start }).click();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const field = game.locator('.m-field');
  await expect(field).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const name = await game.locator('.m-head p').innerText();
  const day = BANK.find((d) => d.course.name === name)!;
  const spots = game.locator('.m-spot');
  const button = (n: string) => game.getByRole('button', { name: n, exact: true });
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);

  const where = async (i: number) =>
    spots
      .nth(i)
      .evaluate(
        (el: HTMLElement, [w, h]) => [
          Math.round((Number.parseFloat(el.style.left) * w) / 100),
          Math.round((Number.parseFloat(el.style.top) * h) / 100),
        ],
        [W, H],
      );
  const point = async (x: number, y: number): Promise<At> => {
    const b = (await field.locator('svg').first().boundingBox())!;
    return { x: b.x + (x / W) * b.width, y: b.y + (y / H) * b.height };
  };
  const drag = async (a: At, b: At) => {
    if (!touch) {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 8 });
      await page.mouse.up();
      return;
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let k = 1; k <= 8; k++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
  const pull = async (kind: number, x: number, y: number) => {
    const add = button(`Add ${NAMES[kind].toLowerCase()}`);
    await add.scrollIntoViewIfNeeded();
    const b = (await add.boundingBox())!;
    const to = await point(x, y);
    // A finger carries the piece a little above itself.
    if (touch) to.y += 48;
    await drag({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, to);
  };
  const build = async (pieces: Piece[]) => {
    for (const [i, [kind, x, y, turn]] of pieces.entries()) {
      await pull(kind, x, y);
      await expect(spots).toHaveCount(i + 1);
      for (let round = 0; round < 2; round++) {
        for (let k = 0; k < 5; k++) await page.keyboard.press('q');
        for (let k = 0; k < turn; k++) await page.keyboard.press('e');
        for (let k = 0; k < 16; k++) {
          const [px, py] = await where(i);
          if (px === x && py === y) break;
          if (px !== x && (py === y || k % 2 === 0))
            await page.keyboard.press(px < x ? 'ArrowRight' : 'ArrowLeft');
          else await page.keyboard.press(py < y ? 'ArrowDown' : 'ArrowUp');
        }
      }
      expect(await where(i)).toEqual([x, y]);
    }
  };
  return {
    game,
    field,
    day,
    spots,
    button,
    where,
    point,
    drag,
    pull,
    build,
    errors,
    status: game.getByRole('status'),
    used: (n: number) => game.getByRole('img', { name: `Pieces used: ${n} of 6` }),
  };
}

test('builds, adjusts, and finishes a marble run @phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const t = await open(page);
  await expect(t.status).toContainText('Add a piece');
  await expect(t.button('Undo')).toBeDisabled();
  await expect(t.button('Remove')).toBeDisabled();

  await t.button('Add ramp').click();
  await expect(t.used(1)).toBeVisible();
  await expect(t.spots.first()).toHaveAttribute('aria-pressed', 'true');
  const before = (await t.spots.first().getAttribute('aria-label'))!;
  await t.button('Flip').click();
  await expect(t.spots.first()).not.toHaveAttribute('aria-label', before);
  await t.button('Undo').click();
  await expect(t.spots.first()).toHaveAttribute('aria-label', before);

  const [x, y] = await t.where(0);
  const dx = x < W / 2 ? 60 : -60;
  const dy = y < H / 2 ? 40 : -40;
  await t.drag(await t.point(x, y), await t.point(x + dx, y + dy));
  await expect.poll(() => t.where(0)).not.toEqual([x, y]);

  await t.button('Remove').click();
  await expect(t.used(0)).toBeVisible();

  await t.build(t.day.runs[0]);
  await expect(t.game.getByRole('img', { name: 'Bells rung: 3 of 3' })).toBeVisible();
  await expect(t.status).toContainText('That run works');
  await expect(t.button('Finish')).toHaveCount(0);
  await t.button('Drop marble').click();
  await t.button('Finish').click();
  await expect(page.getByText(/Solved with \d pieces/)).toBeVisible();
  await t.button('See another way').click();
  await expect(t.game.getByText('Another way, 1 of 5')).toBeVisible();
  expect(t.errors).toEqual([]);
});

test('plays Marble Detour by keyboard and watches a run', async ({ page }) => {
  const t = await open(page);
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await expect(t.used(3)).toBeVisible();
  await expect(t.spots.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('n');
  await expect(t.spots.nth(0)).toHaveAttribute('aria-pressed', 'true');
  const [x, y] = await t.where(0);
  await page.keyboard.press(y > H / 2 ? 'ArrowUp' : 'ArrowDown');
  await expect.poll(() => t.where(0)).not.toEqual([x, y]);
  const before = (await t.spots.nth(0).getAttribute('aria-label'))!;
  await page.keyboard.press('f');
  await expect(t.spots.nth(0)).not.toHaveAttribute('aria-label', before);
  const turned = (await t.spots.nth(0).getAttribute('aria-label'))!;
  await page.keyboard.press('e');
  await expect(t.spots.nth(0)).not.toHaveAttribute('aria-label', turned);
  await page.keyboard.press('Delete');
  await expect(t.used(2)).toBeVisible();

  await page.keyboard.press('Space');
  await expect(t.button('Stop')).toBeVisible();
  await expect(t.button('Drop marble')).toBeVisible({ timeout: 12000 });

  for (let k = 0; k < 4; k++) await page.keyboard.press('2');
  await expect(t.used(6)).toBeVisible();
  await page.keyboard.press('1');
  await expect(t.status).toContainText("That's all 6 pieces");
  await expect(t.used(6)).toBeVisible();
  expect(t.errors).toEqual([]);
});

const quickest = (d: Day) =>
  d.runs.reduce((a, b) => (run(d.course, b).time < run(d.course, a).time ? b : a));

/** Checks that a run plays out and can be played again. */
async function plays(where: Locator) {
  const marble = where.locator('svg.z-scene g[transform]');
  const again = where.getByRole('button', { name: 'Play again' });
  // A run starts once it is in view.
  await where.locator('svg.z-scene').evaluate(async (el) => {
    el.scrollIntoView({ block: 'center' });
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  });
  await expect(again).toBeVisible({ timeout: 12000 });
  const landed = await marble.getAttribute('transform');
  await again.click();
  await expect(again).toHaveCount(0);
  await expect.poll(() => marble.getAttribute('transform')).not.toBe(landed);
}

test.describe('with other players', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const today = BANK[3];
  const past = BANK[4];
  const seed = async () => {
    const slug = await s.real('marble-detour');
    await s.content(slug, { board: LINES[3] });
    return slug;
  };

  test("enters a run, rates others' runs, and reads results @phone", async ({ page }) => {
    test.setTimeout(60000);
    const slug = await seed();
    await s.moves(slug, 'mira', [['enter', today.runs[1]]]);
    await s.moves(slug, 'theo', [['enter', today.runs[2]]]);
    const day = s.finished(slug, 'today');
    for (const [i, ps] of past.runs.entries())
      await s.put(slug, 'today', `p${i}`, entryOf(past.course, ps) as Json, {
        day,
        prompt: past.course.name,
      });
    for (const j of [0, 1, 2]) await s.rate(slug, 'today', `j${j}`, (i) => 1 + (i % 3), 99, day);

    await page.context().addCookies([await s.cookie('ann')]);
    const t = await open(page, `${s.url}/play/${slug}?mode=daily`);
    expect(t.day.course.name).toBe(today.course.name);
    await t.build(quickest(today));
    await t.button('Drop marble').click();
    await t.button('Stop').click();
    await t.button('Enter run').click();
    await expect(page.getByText('Marble run entered')).toBeVisible();
    await expect(t.game.getByText(today.course.name)).toBeVisible();
    await expect(t.button('See another way')).toHaveCount(0);

    const ballot = page.getByRole('region', { name: 'How was that run?' });
    await expect(ballot.getByRole('status')).toHaveText(/^1 of \d$/);
    const card = ballot.getByRole('article');
    await expect(card.getByRole('img', { name: /lands in the cup/ })).toBeVisible();
    await expect(card).toContainText(/\d pieces? · \d\.\d s/);
    await expect(card.getByText('Example')).toHaveCount(0);
    await plays(card);
    expect(await fits(page)).toBe(true);
    await ballot.getByRole('button', { name: 'Brilliant' }).click();
    await expect(ballot.getByRole('status')).toHaveText(/^2 of \d$/);
    await expect(card.getByText('Example')).toHaveCount(0);
    await ballot.getByRole('button', { name: 'Clever' }).click();
    await expect(ballot.getByRole('status')).toHaveText(/^3 of \d$/);

    await t.button('Watch my run').click();
    await expect(t.field.locator('g[transform]')).toBeVisible();
    await t.button('Hide my run').click();
    await expect(t.button('Watch my run')).toBeVisible();

    const panel = await openPanel(page);
    await expect(panel.getByText(past.course.name)).toBeVisible();
    await panel.getByRole('link', { name: 'All results' }).click();
    const rows = page.getByRole('list', { name: 'Best marble runs' }).getByRole('listitem');
    await expect(rows).toHaveCount(past.runs.length);
    await expect(rows.first().locator('.board-rank')).toHaveText('1');
    await plays(rows.first());
    expect(await fits(page)).toBe(true);
    await page.getByRole('button', { name: 'Vote', exact: true }).click();
    await expect(page.getByText(today.course.name)).toBeVisible();
    await expect(page.getByText('Your entry')).toBeVisible();
    const own = page.locator('.board-card[data-own]');
    await expect(own.locator('svg.z-scene')).toBeVisible();
    await expect(own.getByRole('button', { name: 'Show more' })).toHaveCount(0);
    expect(t.errors).toEqual([]);
  });

  test('keeps a signed-out run until the visitor signs up', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const slug = await seed();
    await s.moves(slug, 'mira', [['enter', today.runs[1]]]);
    const t = await open(page, `${s.url}/play/${slug}`, "Play today's game");
    expect(t.day.course.name).toBe(today.course.name);
    await t.build(quickest(today));
    await t.button('Drop marble').click();
    await t.button('Enter run').click();
    await expect(page.getByText('Marble run entered')).toBeVisible();
    await expect(page.getByText('Only you can see this entry.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Brilliant' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Create a free account' }).click();
    await page.getByLabel('Test account').fill('newcomer');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Display name').fill('newcomer');
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(t.game.getByText(today.course.name)).toBeVisible();
    const ballot = page.getByRole('region', { name: 'How was that run?' });
    await expect(ballot.getByRole('button', { name: 'Brilliant' })).toBeVisible();
    expect(t.errors).toEqual([]);
  });
});

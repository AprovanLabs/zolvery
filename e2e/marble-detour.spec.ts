import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { H, NAMES, type Piece, unpack, W } from '../games/marble-detour/course';
import { signIn, unique } from './people';

const BANK = readFileSync('games/marble-detour/boards.txt', 'utf8').trim().split('\n').map(unpack);

type At = { x: number; y: number };

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' && /scene/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(`/play/marble-detour?mode=${mode}`);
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

test("enters a run on today's board", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page.request, unique('marble'));
  const t = await open(page, 'daily');
  await t.build(t.day.runs[0]);
  await t.button('Drop marble').click();
  await t.button('Enter run').click();
  await expect(page.getByText('Marble run entered')).toBeVisible();
  await expect(t.button('See another way')).toHaveCount(0);
  expect(t.errors).toEqual([]);
});

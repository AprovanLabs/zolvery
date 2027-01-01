import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const num = (t: string, i: number) => DIGITS.indexOf(t[i]) * 62 + DIGITS.indexOf(t[i + 1]);
const W = 400;
const H = 300;

/** Where each stored painter stood, found by the first landmark on the map. */
const ANSWERS = new Map<string, [number, number]>();
for (const level of ['easy', 'medium', 'hard'])
  for (const f of readdirSync(`games/from-the-easel/data/${level}`))
    for (const text of JSON.parse(
      readFileSync(`games/from-the-easel/data/${level}/${f}`, 'utf8'),
    )) {
      const [stand, marks] = text.split('.');
      const key = (flip: boolean) =>
        marks
          .match(/.{5}/g)
          .map((m: string) => {
            const x = num(m, 1);
            return `${DIGITS.indexOf(m[0])}@${flip ? W - x : x},${num(m, 3)}`;
          })
          .sort()
          .join(' ');
      ANSWERS.set(key(false), [num(stand, 0), num(stand, 2)]);
      ANSWERS.set(key(true), [W - num(stand, 0), num(stand, 2)]);
    }
const KINDS = [
  'tower',
  'windmill',
  'oak',
  'pine',
  'cottage',
  'lighthouse',
  'tent',
  'well',
  'obelisk',
];

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/from-the-easel?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const map = game.locator('.e-map');
  const status = game.getByRole('status');
  const confirm = game.getByRole('button', { name: 'Confirm spot' });
  const next = game.getByRole('button', { name: 'Next painting' });
  await expect(map).toBeVisible();
  const answer = async () => {
    const marks = await map
      .locator('.e-mark')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('data-kind')!, e.getAttribute('data-at')!]),
      );
    const key = marks
      .map(([k, at]) => `${KINDS.indexOf(k)}@${at}`)
      .sort()
      .join(' ');
    return ANSWERS.get(key)!;
  };
  const tap = async ([x, y]: [number, number]) => {
    const box = (await map.boundingBox())!;
    await map.click({ position: { x: (x / W) * box.width, y: (y / H) * box.height } });
  };
  return { game, map, status, confirm, next, answer, tap, errors };
}

test('finds the painter of three paintings @phone', async ({ page }) => {
  const g = await open(page);
  const overflow = await g.game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(g.confirm).toBeDisabled();
  await expect(g.game.getByRole('img', { name: /faced up the map/ })).toBeVisible();
  expect(await g.game.locator('.e-canvas .e-mark').count()).toBeGreaterThanOrEqual(3);

  await g.tap(await g.answer());
  await expect(g.map.locator('.e-wedge')).toBeAttached();
  await g.confirm.click();
  await expect(g.status).toContainText('Right on the spot! +100 points');

  await g.next.click();
  await expect(g.status).toContainText('Tap the map');
  const [x, y] = await g.answer();
  await g.tap([x < W / 2 ? x + 80 : x - 80, y]);
  await g.confirm.click();
  await expect(g.status).toContainText(/paces off/);
  await expect(g.map.locator('.e-pin')).toHaveCount(2);
  await g.game.getByRole('button', { name: 'Your view' }).click();
  await expect(g.game.getByText('From your spot')).toBeVisible();

  await g.next.click();
  await expect(g.game.getByText('From your spot')).toHaveCount(0);
  await g.game.getByRole('button', { name: /Hint/ }).click();
  await expect(g.map.locator('.e-spot')).toHaveCount(5);
  await g.tap(await g.answer());
  await g.confirm.click();
  await expect(g.status).toContainText('+70 points');
  await expect(page.getByText(/\d+ of 300 \(100 · \d+ · 70\)/)).toBeVisible();

  const first = g.game.getByRole('button', { name: 'Painting 1, 100 points' });
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(g.status).toContainText('+100 points');
  expect(g.errors).toEqual([]);
});

test('plays From the Easel by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.map.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(g.map.locator('.e-pin')).toHaveAttribute('transform', 'translate(170 150)');
  await page.keyboard.press('Enter');
  await expect(g.next).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(g.confirm).toBeVisible();
  await g.game.getByRole('button', { name: /Hint/ }).click();
  await expect(g.map.locator('.e-spot')).toHaveCount(5);
  await page.keyboard.press('c');
  await expect(g.map.locator('.e-spot[data-on]')).toHaveText('C');
  expect(g.errors).toEqual([]);
});

test('practices hard paintings and ranks the daily game', async ({ page }) => {
  await signIn(page.request, unique('easel'));
  const g = await open(page, 'daily');
  for (let i = 0; i < 3; i++) {
    if (i) await g.next.click();
    await expect(g.confirm).toBeDisabled();
    await g.tap(await g.answer());
    await g.confirm.click();
  }
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*score/ })).toBeVisible();
  const h = await open(page);
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(h.map.locator('.e-mark')).toHaveCount(8);
  expect([...g.errors, ...h.errors]).toEqual([]);
});

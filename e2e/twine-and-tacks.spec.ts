import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/twine-and-tacks?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const pad = game.getByRole('application', { name: /Drawing board/ });
  await expect(pad).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const status = game.getByRole('status');
  const caught = (n: number) =>
    expect(game.locator('.tt-pad')).toHaveAttribute('data-tacks', String(n));
  const box = (await pad.boundingBox())!;
  const tacks = await pad
    .locator('circle[r="8"]')
    .evaluateAll((all) =>
      all.map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]),
    );
  expect(tacks).toHaveLength(3);
  const at = ([x, y]: number[]) =>
    page.mouse.move(box.x + (x / 320) * box.width, box.y + (y / 320) * box.height, { steps: 6 });
  const draw = async (points: number[][]) => {
    await at(points[0]);
    await page.mouse.down();
    for (const p of points.slice(1)) await at(p);
    await page.mouse.up();
  };
  const subject = (await game.locator('.z-heading h2').textContent())!;
  const final = game.getByRole('img', { name: `Your drawing: ${subject}` });
  return { game, pad, button, status, caught, tacks, at, draw, subject, final, errors };
}

test('draws through three tacks and finishes @phone', async ({ page }) => {
  const g = await open(page);
  const finish = g.button('Finish');
  await expect(finish).toBeDisabled();
  await expect(finish).toBeInViewport();
  await expect(g.status).toContainText('one line through all three tacks');
  const before = await finish.boundingBox();

  // A line along the top edge misses every tack.
  await g.draw([
    [20, 10],
    [300, 10],
  ]);
  await expect(g.status).toContainText('misses 3 tacks');
  await expect(finish).toBeDisabled();

  await g.at(g.tacks[0]);
  await page.mouse.down();
  await g.at(g.tacks[1]);
  await g.caught(2);
  await expect(g.status).toContainText('One tack to go');
  await g.at(g.tacks[2]);
  await g.caught(3);
  await page.mouse.up();
  await expect(finish).toBeEnabled();
  expect(await finish.boundingBox()).toEqual(before);

  // A stray stroke leaves a finished line alone.
  await g.draw([
    [20, 10],
    [300, 10],
  ]);
  await expect(g.status).toContainText('Clear the board');
  await g.caught(3);

  await g.button('Clear').click();
  await g.caught(0);
  await g.button('Undo').click();
  await g.caught(3);

  await finish.click();
  await expect(page.getByText('Practice drawing finished')).toBeVisible();
  await expect(g.final).toBeVisible();
  await g.button('Example 2').click();
  await expect(g.game.getByRole('img', { name: `Example 2: ${g.subject}` })).toBeVisible();
  await g.button('Example 2').click();
  await expect(g.final).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('pins the twine by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.pad.focus();
  for (let i = 1; i <= 3; i++) {
    await page.keyboard.press('t');
    await page.keyboard.press('Space');
    if (i > 1) await g.caught(i);
  }
  await expect(g.button('Finish')).toBeEnabled();
  await page.keyboard.press('Backspace');
  await g.caught(2);
  await page.keyboard.press('Control+z');
  await g.caught(0);
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('t');
    await page.keyboard.press('Enter');
  }
  await g.caught(3);
  await g.button('Finish').focus();
  await page.keyboard.press('Enter');
  await expect(g.final).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('submits a daily drawing', async ({ page }) => {
  await signIn(page.request, unique('twine'));
  const g = await open(page, 'daily');
  await expect(g.game.getByText("Today's subject")).toBeVisible();
  await g.draw([...g.tacks, g.tacks[0]]);
  await expect(g.status).toContainText('one entry a day');
  await page.reload();
  await g.caught(3);
  await g.button('Submit').click();
  await expect(page.getByText('Drawing submitted')).toBeVisible();
  await expect(g.final).toBeVisible();
  await expect(g.button('Example 1')).toHaveCount(0);
  expect(g.errors).toEqual([]);
});

import { expect, type Page, test } from '@playwright/test';
import { g, type Hill, isOpen, shortest } from '../games/scoop-and-spill/hill';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'scoop-and-spill', 'Hillside', mode);
  expect(sheet.labels).toHaveLength(36);
  const hill: Hill = { heights: [], spring: -1, fields: [], cottages: [], scoops: 2 };
  sheet.labels.forEach((l, i) => {
    const [, , kind, height] = l.split(', ');
    hill.heights.push(Number(height.split(' ')[1]));
    if (kind === 'spring') hill.spring = i;
    if (kind === 'field') hill.fields.push(i);
    if (kind === 'cottage') hill.cottages.push(i);
  });
  const way = shortest(hill, 100000)!;
  expect(way).toHaveLength(2);
  const left = (n: number, of = 2) =>
    expect(sheet.game.getByRole('img', { name: `Scoops left: ${n} of ${of}` })).toBeVisible();
  const tap = async (k: number) => {
    await sheet.cells.nth(way[k][0]).click();
    await sheet.cells.nth(way[k][1]).click();
  };
  return { ...sheet, hill, way, left, tap };
}

test('scoops, undoes, and solves Scoop and Spill @phone', async ({ page }) => {
  const { cells, hill, way, left, tap, drag, errors, status, button } = await open(page);
  await expect(status).toContainText('Drag earth');
  await expect(button('Undo')).toBeDisabled();
  await left(2);

  await cells.nth(hill.spring).click();
  await expect(status).toContainText("spring can't");

  const [from, to] = way[0];
  await cells.nth(from).click();
  await expect(status).toContainText('where to put the earth');
  await cells.nth(hill.fields[0]).click();
  await expect(status).toContainText("Fields can't");
  await cells.nth(to).click();
  await left(1);
  await expect(cells.nth(from)).toHaveAccessibleName(/lowered 1/);
  await expect(cells.nth(to)).toHaveAccessibleName(/raised 1/);
  await button('Undo').click();
  await left(2);

  await drag(from, to);
  await left(1);
  await button('Clear').click();
  await left(2);

  await button('Hint').click();
  await left(1);
  await button('Clear').click();
  await left(2);

  // Two wasted scoops leave the player stuck until they undo.
  const ground = g.cells.filter((i) => isOpen(hill, i));
  const a = ground.find((i) => hill.heights[i] > 1)!;
  const b = ground.find((i) => i !== a && hill.heights[i] < 5)!;
  await drag(a, b);
  await left(1);
  await drag(b, a);
  await left(0);
  await expect(status).toContainText('Undo a scoop');
  await cells.nth(a).click();
  await expect(status).toContainText('No scoops left');
  await button('Clear').click();

  await tap(0);
  await drag(...way[1]);
  await expect(page.getByText('Solved medium Scoop and Spill with 1 hint')).toBeVisible();
  for (const f of hill.fields) await expect(cells.nth(f)).toHaveAccessibleName(/watered/);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Drag earth');
  expect(errors).toEqual([]);
});

test('plays Scoop and Spill by keyboard and on hard', async ({ page }) => {
  const { cells, way, left, errors } = await open(page);
  await cells.nth(way[0][0]).focus();
  await page.keyboard.press('Enter');
  await cells.nth(way[0][1]).focus();
  await page.keyboard.press('Enter');
  await left(1);
  await page.keyboard.press('Backspace');
  await left(2);
  await reconfigure(page, 'Difficulty', 'hard');
  await left(3, 3);
  expect(errors).toEqual([]);
});

test('ranks a daily Scoop and Spill', async ({ page }) => {
  await signIn(page.request, unique('ss'));
  const { game, tap } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await tap(0);
  await tap(1);
  await ranked(page);
});

import { expect, type Page, test } from '@playwright/test';
import { DIGITS, read, routeOf, routes, search } from '../games/parcel-miles/post';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const WAYS = ['up', 'right', 'down', 'left'];

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'parcel-miles', 'Town', mode);
  expect(sheet.labels).toHaveLength(49);
  const town = read(
    sheet.labels
      .map((l) => {
        const what = l.split(', ')[2];
        if (what === 'open') return '.';
        return what === 'house' ? '?' : DIGITS[Number(what.slice(6))];
      })
      .join(''),
  );
  const all = routes(town);
  const answer = search(town).list[0];
  const way = town.houses.map((c, h) => {
    const r = routeOf(all, h, answer[c])!;
    return { from: c, to: town.houses[r.to], says: new RegExp(`sends ${WAYS[r.dir]}`) };
  });
  const send = async (k: number) => {
    await sheet.cells.nth(way[k].from).click();
    await sheet.cells.nth(way[k].to).click();
  };
  const finish = async (from = 0) => {
    for (let k = from; k < way.length; k++) await send(k);
  };
  const count = (n: number) =>
    expect(sheet.game.getByRole('img', { name: `Sent: ${n} of 10` })).toBeVisible();
  return { ...sheet, town, all, way, send, finish, count };
}

test('sends parcels and solves Parcel Miles @phone', async ({ page }) => {
  const { cells, town, all, way, send, finish, count, errors, status, button } = await open(page);
  await expect(status).toContainText('Send one parcel');
  await expect(button('Undo')).toBeDisabled();

  await cells.nth(way[0].from).click();
  await expect(cells.nth(way[0].to)).toHaveAccessibleName(/can receive/);
  await cells.nth(way[0].to).click();
  await expect(cells.nth(way[0].from)).toHaveAccessibleName(way[0].says);
  await count(1);
  await button('Check').click();
  await expect(status).toHaveText('No mistakes so far.');
  await button('Undo').click();
  await count(0);

  const k = all.findIndex((l) => l.length > 1);
  const wrong = all[k].find((r) => town.houses[r.to] !== way[k].to)!;
  await cells.nth(way[k].from).click();
  await cells.nth(town.houses[wrong.to]).click();
  await button('Check').click();
  await expect(status).toHaveText('1 parcel is wrong.');
  await button('Hint').click();
  await expect(cells.nth(way[k].from)).toHaveAccessibleName(way[k].says);
  await send(k);
  await count(0);
  await send(0);
  await button('Clear').click();
  await count(0);

  await finish();
  await expect(page.getByText('Solved medium Parcel Miles with 3 hints')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Send one parcel');
  expect(errors).toEqual([]);
});

test('drags parcels in Parcel Miles', async ({ page }) => {
  const { cells, way, count, drag, errors } = await open(page);
  await drag(way[0].from, way[0].to);
  await expect(cells.nth(way[0].from)).toHaveAccessibleName(way[0].says);
  await cells.nth(way[0].from).click({ button: 'right' });
  await count(0);
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(64);
  expect(errors).toEqual([]);
});

test('ranks a daily Parcel Miles', async ({ page }) => {
  await signIn(page.request, unique('pm'));
  const { game, finish } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await finish();
  await ranked(page);
});

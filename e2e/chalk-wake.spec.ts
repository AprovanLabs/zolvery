import { expect, type Page, test } from '@playwright/test';
import {
  headOf,
  lanternAt,
  NEAR,
  type Night,
  options,
  problem,
  search,
} from '../games/chalk-wake/wake';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

/** Rebuilds the night from what the board says at the start. */
function readNight(labels: string[]): Night {
  const n: Night = { hours: 0, caught: -1, barges: [], thefts: [], loops: [] };
  labels.forEach((l, i) => {
    const caught = /skiff caught, wake at hour (\d+)/.exec(l);
    if (caught) {
      n.hours = Number(caught[1]);
      n.caught = i;
    }
    if (l.includes('barge')) n.barges.push(i);
    const theft = /robbed at hour (\d+)/.exec(l);
    if (theft) n.thefts.push({ barge: i, hour: Number(theft[1]) });
    const stop = /patrol (\d+) stop (\d+)/.exec(l);
    if (stop) {
      const k = Number(stop[1]) - 1;
      n.loops[k] ??= [];
      n.loops[k][Number(stop[2]) - 1] = i;
    }
  });
  n.thefts.sort((a, b) => b.hour - a.hour);
  return n;
}

const arrow = (a: number, b: number) =>
  b === a + 1 ? 'ArrowRight' : b === a - 1 ? 'ArrowLeft' : b > a ? 'ArrowDown' : 'ArrowUp';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'chalk-wake', 'Flotilla', mode);
  expect(sheet.labels).toHaveLength(49);
  const night = readNight(sheet.labels);
  const path = [night.caught, ...search(night).list[0]];
  const clock = (h: number) => sheet.game.getByText(`Hour ${h}`, { exact: true });
  const at = (k: number) =>
    expect(sheet.cells.nth(path[k])).toHaveAccessibleName(
      new RegExp(`skiff.*wake at hour ${night.hours - k}`),
    );
  const finish = async (from = 0) => {
    for (let k = from; k < path.length - 1; k++) {
      await page.keyboard.press(arrow(path[k], path[k + 1]));
    }
  };
  return { ...sheet, night, path, clock, at, finish };
}

/** The first place along the wake where a mistaken step can be drawn. */
function slip(night: Night, path: number[]) {
  for (let k = 0; k < path.length - 1; k++) {
    const w = { ...night, steps: path.slice(1, k + 1) };
    const good = options(w);
    const bad = NEAR[headOf(w)].find((i) => !problem(w, i) && !good.includes(i));
    if (bad !== undefined) return { k, bad };
  }
  throw new Error('No mistake is possible');
}

test('traces, undoes, and solves Harbor Thief @phone', async ({ page }) => {
  const { game, cells, night, path, clock, at, trace, status, button, errors } = await open(page);
  const { hours, loops, thefts } = night;
  await expect(clock(hours)).toBeVisible();
  await expect(status).toContainText('Drag back in time');
  await expect(button('Undo')).toBeDisabled();

  const plain = night.barges.find((b) => !thefts.some((t) => t.barge === b));
  if (plain !== undefined) {
    await cells.nth(plain).click();
    await expect(status).toContainText(/beside the skiff|barge is in the way/);
  }

  // A robbed barge shows the lanterns at its hour.
  const early = thefts[thefts.length - 1];
  await cells.nth(early.barge).click();
  await expect(clock(early.hour)).toBeVisible();
  await expect(status).toContainText(`lanterns at hour ${early.hour}`);
  const lamp = lanternAt(loops[0], early.hour);
  if (lamp !== night.caught) await expect(cells.nth(lamp)).toHaveAccessibleName(/lantern/);
  await cells.nth(path[0]).click();
  await expect(clock(hours)).toBeVisible();

  await cells.nth(path[1]).click();
  await at(1);
  await expect(clock(hours - 1)).toBeVisible();
  await expect(cells.nth(lanternAt(loops[0], hours - 1))).toHaveAccessibleName(/lantern/);
  await trace(path.slice(1, 4));
  await at(3);
  await trace([path[3], path[2]]);
  await at(2);
  await button('Undo').click();
  await at(1);
  await cells.nth(path[0]).click();
  await at(0);

  // A mistake is flagged, and the right square replaces it.
  const { k, bad } = slip(night, path);
  if (k) await trace(path.slice(0, k + 1));
  await cells.nth(bad).click();
  await expect(cells.nth(bad)).toHaveAccessibleName(/wrong/);
  await expect(status).toContainText('Try another way');
  await cells.nth(path[k + 1]).click();
  await at(k + 1);
  await button('Clear').click();
  await at(0);

  await button('Hint').click();
  await expect(cells.nth(path[2])).toHaveAccessibleName(/wake at hour/);
  await button('Clear').click();
  await at(0);

  const first = thefts[0];
  const j = hours - first.hour;
  await trace(path.slice(0, j + 1));
  await expect(cells.nth(first.barge)).toHaveAccessibleName(/explained/);
  await expect(
    game.getByRole('button', { name: `Theft at hour ${first.hour}, explained` }),
  ).toBeVisible();
  await trace(path.slice(j));
  await expect(page.getByText('Solved medium Harbor Thief with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(button('Undo')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('plays Harbor Thief by keyboard', async ({ page }) => {
  const { game, cells, night, path, clock, at, finish, errors } = await open(page);
  const early = night.thefts[night.thefts.length - 1];
  await game.getByRole('button', { name: `Theft at hour ${early.hour}`, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(clock(early.hour)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(clock(night.hours)).toBeVisible();

  await cells.nth(path[0]).focus();
  await page.keyboard.press(arrow(path[0], path[1]));
  await at(1);
  await page.keyboard.press(arrow(path[1], path[0]));
  await at(0);
  await page.keyboard.press(arrow(path[0], path[1]));
  await at(1);
  await page.keyboard.press('Backspace');
  await at(0);
  await finish();
  await expect(page.getByText('Solved medium Harbor Thief')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(game.getByRole('button', { name: /skiff caught/ })).toHaveAccessibleName(
    /hour [78]/,
  );
  expect(errors).toEqual([]);
});

test('ranks a daily Harbor Thief', async ({ page }) => {
  await signIn(page.request, unique('cw'));
  const { cells, path, button, finish, status } = await open(page, 'daily');
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await cells.nth(path[1]).click();
  await finish(1);
  await ranked(page);
});

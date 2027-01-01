import { expect, type Page, test } from '@playwright/test';
import {
  type Course,
  finished,
  isSea,
  options,
  search,
  type Valley,
} from '../games/mill-without-a-river/valley';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const MARKS = ['circle', 'triangle', 'square', 'diamond'];
const SIDES = ['top', 'right', 'bottom', 'left'];

function valleyOf(labels: string[]): Valley {
  const land = labels.filter((l) => l.startsWith('Row'));
  const cols = labels.length - land.length;
  const v: Valley = {
    rows: land.length / cols,
    cols,
    heights: [],
    spring: 0,
    bridges: [],
    mills: [],
    pairs: [],
  };
  land.forEach((l, i) => {
    const [, , h, what] = l.split(', ');
    v.heights.push(Number(h.replace('height ', '')));
    if (what === 'spring') v.spring = i;
    else if (what.startsWith('bridge')) v.bridges.push({ at: i, down: what.endsWith('down') });
    else if (what.startsWith('mill'))
      v.mills.push({ at: i, side: SIDES.indexOf(what.split(' ').pop()!) });
    else if (what.endsWith('cottage')) {
      const k = MARKS.indexOf(what.split(' ')[0]);
      if (v.pairs[k]) v.pairs[k][1] = i;
      else v.pairs[k] = [i, i];
    }
  });
  return v;
}

/** Some river that reaches the sea without fitting every clue. */
function wrongWay(v: Valley): number[] {
  let work = 5000;
  const c: Course = { ...v, steps: [] };
  const go = (): boolean => {
    if (--work < 0) return false;
    const next = options(c).sort((a, b) => b - a);
    for (const i of next) {
      c.steps.push(i);
      if (isSea(v, i) ? !finished(c) : go()) return true;
      c.steps.pop();
    }
    return false;
  };
  expect(go()).toBe(true);
  return c.steps;
}

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'mill-without-a-river', 'Valley', mode);
  const v = valleyOf(sheet.labels);
  const path = [v.spring, ...search(v).list[0]];
  const drawn = async (n: number) => {
    await expect(sheet.cells.nth(path[n - 1])).toHaveAccessibleName(new RegExp(`river ${n}$`));
    await expect(sheet.cells.nth(path[n])).not.toHaveAccessibleName(/river \d/);
  };
  const arrow = (a: number, b: number) =>
    b === a + 1 ? 'ArrowRight' : b === a - 1 ? 'ArrowLeft' : b > a ? 'ArrowDown' : 'ArrowUp';
  const follow = async (way: number[]) => {
    await sheet.cells.nth(way[1]).click();
    for (let k = 2; k < way.length; k++) await page.keyboard.press(arrow(way[k - 1], way[k]));
  };
  return { ...sheet, v, path, drawn, arrow, follow, finish: () => follow(path) };
}

test('draws, undoes, and solves Mill Without a River @phone', async ({ page }) => {
  const { cells, v, path, drawn, follow, finish, errors, status, button } = await open(page);
  await expect(status).toContainText('from the spring');
  await expect(button('Undo')).toBeDisabled();

  await cells.nth(v.mills[0].at).click();
  await expect(status).toContainText('wheel side');
  await cells.nth(v.pairs[0][0]).click();
  await expect(status).toContainText('opposite banks');

  await cells.nth(path[1]).click();
  await cells.nth(path[2]).click();
  await drawn(3);
  await button('Undo').click();
  await drawn(2);
  await cells.nth(path[0]).click();
  await drawn(1);

  await follow([v.spring, ...wrongWay(v)]);
  await expect(
    cells.and(page.frameLocator('iframe').locator('[aria-label*="missed"]')).first(),
  ).toBeVisible();
  await button('Clear').click();
  await drawn(1);

  await button('Hint').click();
  await expect(cells.nth(path[2])).toHaveAccessibleName(/river 3$/);
  await button('Clear').click();
  await drawn(1);

  await finish();
  await expect(page.getByText('Solved medium Mill Without a River with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('from the spring');
  expect(errors).toEqual([]);
});

test('draws the river by dragging and by keyboard @phone', async ({ page }) => {
  const { cells, path, drawn, arrow, drag, trace, errors } = await open(page);
  await trace(path.slice(0, 4));
  await drawn(4);
  await drag(path[3], path[2]);
  await drawn(3);
  await page.keyboard.press(arrow(path[2], path[3]));
  await drawn(4);
  await page.keyboard.press('Backspace');
  await drawn(3);
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(30);
  expect(errors).toEqual([]);
});

test('ranks a daily Mill Without a River', async ({ page }) => {
  await signIn(page.request, unique('mw'));
  const { game, button, finish, status } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await finish();
  await ranked(page);
});

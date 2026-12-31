import { expect, type Page, test } from '@playwright/test';
import { options, read, search } from '../games/unslide/ice';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'unslide', 'Pond', mode);
  expect(sheet.labels).toHaveLength(36);
  const text = sheet.labels
    .map((l) => {
      const what = l.split(', ')[2];
      return what === 'rock' ? '#' : what === 'start mark' ? 'o' : what === 'ice' ? '.' : what[6];
    })
    .join('');
  const pond = { ...read(text), steps: [] };
  const way = search(pond).list[0];
  const rewound = (n: number) =>
    expect(sheet.game.getByRole('img', { name: `Rewound: ${n} of 6` })).toBeVisible();
  const tap = async (k: number) => {
    const [stone, to] = way[k];
    await sheet.cells.nth(pond.stops[stone]).click();
    await sheet.cells.nth(to).click();
  };
  const finish = async (from = 0) => {
    for (let k = from; k < way.length; k++) await tap(k);
  };
  return { ...sheet, pond, way, rewound, tap, finish };
}

test('rewinds, undoes, and solves Unslide @phone', async ({ page }) => {
  const { cells, pond, way, rewound, tap, finish, errors, status, button } = await open(page);
  await expect(status).toContainText('Pull each stone back');
  await expect(button('Undo')).toBeDisabled();

  const free = options(pond).map(([k]) => k);
  const stuck = pond.stops.findIndex((_, k) => !free.includes(k));
  if (stuck >= 0) {
    await cells.nth(pond.stops[stuck]).click();
    await expect(status).toContainText("can't go back yet");
  }

  await cells.nth(pond.stops[way[0][0]]).click();
  await expect(status).toContainText('Pick where it came from');
  await expect(cells.nth(way[0][1])).toHaveAccessibleName(/can go here/);
  await cells.nth(way[0][1]).click();
  await rewound(1);
  await expect(cells.nth(way[0][1])).toHaveAccessibleName(/back at its start/);
  await button('Undo').click();
  await rewound(0);

  await tap(0);
  await tap(1);
  await rewound(2);
  await cells.nth(way[0][1]).click();
  await rewound(0);

  await button('Hint').click();
  await rewound(1);
  await button('Clear').click();
  await rewound(0);

  await finish();
  await expect(page.getByText('Solved medium Unslide with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Pull each stone back');
  expect(errors).toEqual([]);
});

test('drags stones back in Unslide', async ({ page }) => {
  const { cells, pond, way, rewound, drag, errors } = await open(page);
  await drag(pond.stops[way[0][0]], way[0][1]);
  await rewound(1);
  await page.keyboard.press('Backspace');
  await rewound(0);
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(49);
  expect(errors).toEqual([]);
});

test('ranks a daily Unslide', async ({ page }) => {
  await signIn(page.request, unique('us'));
  const { game, finish } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await finish();
  await ranked(page);
});

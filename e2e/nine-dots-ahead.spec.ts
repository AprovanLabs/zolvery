import { expect, type Page, test } from '@playwright/test';
import { choices, reach, search, spotAfter } from '../games/nine-dots-ahead/course';
import { signIn, unique } from './people';
import { openSheet } from './sheet';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'nine-dots-ahead', 'Course', mode);
  const start = sheet.labels.findIndex((l) => l.includes('your racer'));
  const map = await sheet.cells.evaluateAll((els) =>
    els.map((e) => (e.classList.contains('nd-off') ? '#' : '.')).join(''),
  );
  const run = search(map, spotAfter(start, [])).run!;
  const moved = (n: number) =>
    expect(sheet.game.locator('.z-stat b').first()).toHaveText(String(n));
  const drive = async (steps: number[], from = 0) => {
    for (const to of steps.slice(from)) await sheet.cells.nth(to).click();
  };
  return { ...sheet, map, start, run, moved, drive };
}

test('drives, undoes, and finishes Nine Dots Ahead @phone', async ({ page }) => {
  const o = await open(page);
  await expect(o.status).toContainText('Pick a dot to set off');
  await expect(o.button('Undo')).toBeDisabled();
  await o.drive(o.run.slice(0, 2));
  await o.moved(2);
  await o.button('Undo').click();
  await o.moved(1);
  await o.cells.nth(o.start).click();
  await o.moved(0);

  // Waste a move, then settle for the longer run.
  let slow: number[] | null = null;
  for (let k = 0; k < o.run.length - 1 && !slow; k++) {
    const done = o.run.slice(0, k);
    for (const to of reach(o.map, spotAfter(o.start, done))) {
      const rest = search(o.map, spotAfter(o.start, [...done, to])).run;
      if (rest && k + rest.length >= o.run.length) {
        slow = [...done, to, ...rest];
        break;
      }
    }
  }
  if (slow) {
    await o.drive(slow);
    await expect(o.status).toContainText('over par');
    await o.button('Finish').click();
    await expect(page.getByText(`Finished in ${slow.length} moves`)).toBeVisible();
  } else {
    await o.drive(o.run);
    await expect(page.getByText(/a perfect run/)).toBeVisible();
  }
  expect(o.errors).toEqual([]);
});

test('steers Nine Dots Ahead by keyboard', async ({ page }) => {
  const o = await open(page);
  await o.cells.nth(o.start).focus();
  const done: number[] = [];
  for (const to of o.run) {
    const c = choices(o.map, spotAfter(o.start, done)).find((x) => x.to === to)!;
    if (c.ar) await page.keyboard.press(c.ar < 0 ? 'ArrowUp' : 'ArrowDown');
    if (c.ac) await page.keyboard.press(c.ac < 0 ? 'ArrowLeft' : 'ArrowRight');
    await page.keyboard.press('Enter');
    done.push(to);
    await o.moved(done.length);
    if (done.length === 1) {
      await page.keyboard.press('u');
      await o.moved(0);
      if (c.ar) await page.keyboard.press(c.ar < 0 ? 'ArrowUp' : 'ArrowDown');
      if (c.ac) await page.keyboard.press(c.ac < 0 ? 'ArrowLeft' : 'ArrowRight');
      await page.keyboard.press('Enter');
      await o.moved(1);
    }
  }
  await expect(page.getByText(`Finished in ${o.run.length} moves, a perfect run`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('ranks a daily Nine Dots Ahead', async ({ page }) => {
  await signIn(page.request, unique('dots'));
  const o = await open(page, 'daily');
  await o.drive(o.run);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest moves/ })).toBeVisible();
});

import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  type Act,
  charge,
  eaten,
  type Garden,
  g,
  nudged,
  parse,
  reach,
  stand,
  WAYS,
} from '../games/cabbage-watch/garden';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const key = (p: Garden) =>
  JSON.stringify([p.goats, p.faces, ...[p.cabbages, p.gardeners].map((l) => [...l].sort())]);
const bank = new Map(
  readFileSync('games/cabbage-watch/puzzles.txt', 'utf8')
    .trim()
    .split(/\n+/)
    .map((l) => {
      const found = parse(l);
      return [key(found.garden), found] as const;
    }),
);

/** Rebuilds the garden from what the board says at the start. */
function readGarden(labels: string[]): Garden {
  const p: Garden = { goats: [], faces: [], cabbages: [], gardeners: [] };
  labels.forEach((l, i) => {
    const goat = /goat (\d) facing (\w+)/.exec(l);
    if (goat) {
      p.goats[Number(goat[1]) - 1] = i;
      p.faces[Number(goat[1]) - 1] = WAYS.indexOf(goat[2]);
    }
    if (l.includes(', cabbage,')) p.cabbages.push(i);
    if (l.includes(', gardener,')) p.gardeners.push(i);
  });
  return p;
}

const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'cabbage-watch', 'Garden', mode);
  const { cells } = sheet;
  expect(sheet.labels).toHaveLength(36);
  const { garden: p, answer } = bank.get(key(readGarden(sheet.labels)))!;
  const tap = (i: number) => cells.nth(i).click();
  const goat = (k: number) =>
    sheet.game.getByRole('button', { name: new RegExp(`goat ${k + 1} facing`) });
  /** Checks that every goat announces where `acts` will send it. */
  const foretold = async (acts: Act[]) => {
    for (const c of charge(p, stand(p, acts))) {
      const fate =
        c.ate >= 0
          ? `will eat the cabbage at ${where(c.ate)}`
          : c.from === c.to
            ? 'stays put'
            : `will stop at ${where(c.to)}`;
      await expect(goat(c.goat)).toHaveAccessibleName(new RegExp(`${fate}(,|$)`));
    }
  };
  const play = async (from = 0, to = answer.length) => {
    for (let k = from; k < to; k++) {
      const [who, dest, nudgedGoat] = answer[k];
      const s = stand(p, answer.slice(0, k));
      await tap(s.gardeners[who]);
      if (dest !== s.gardeners[who]) {
        await tap(dest);
        await expect(cells.nth(dest)).toHaveAccessibleName(/gardener, moved/);
      }
      if (nudgedGoat >= 0) {
        await expect(cells.nth(s.goats[nudgedGoat])).toHaveAccessibleName(/can nudge/);
        await tap(s.goats[nudgedGoat]);
        await expect(cells.nth(nudged(p, s, dest, nudgedGoat))).toHaveAccessibleName(
          new RegExp(`goat ${nudgedGoat + 1} facing`),
        );
      }
    }
  };
  return { ...sheet, p, answer, tap, goat, foretold, play };
}

/** A walk that changes where some goat goes. */
function telling(p: Garden): Act {
  const s = stand(p);
  const before = JSON.stringify(charge(p, s));
  for (const who of p.gardeners.keys()) {
    for (const to of reach(p, s, who).keys()) {
      const a: Act = [who, to, -1];
      if (to !== p.gardeners[who] && JSON.stringify(charge(p, stand(p, [a]))) !== before) return a;
    }
  }
  throw new Error('No walk changes anything');
}

test('moves, previews, and solves Cabbage Watch @phone', async ({ page, isMobile }) => {
  const { p, answer, cells, tap, drag, play, foretold, status, button, errors } = await open(page);
  const lost = eaten(charge(p, stand(p)));
  await expect(status).toContainText('Goats charge in number order');
  await expect(button('Undo')).toBeDisabled();
  await foretold([]);

  // Charging too soon costs cabbages, and going back restores the garden.
  await button('Go').click();
  await expect(status).toContainText(`The goats ate ${lost} cabbages`);
  await button('Go back').click();
  await foretold([]);
  await expect(button('Undo')).toBeDisabled();

  const a = telling(p);
  const [who, to] = a;
  const home = p.gardeners[who];
  await tap(home);
  await expect(cells.nth(to)).toHaveAccessibleName(/can walk here/);
  await tap(p.cabbages[0]);
  await expect(status).toContainText('Gardeners keep off the cabbages');
  if (!isMobile) {
    await cells.nth(to).hover();
    await foretold([a]);
    await expect(cells.nth(home)).toHaveAccessibleName(/gardener, ready/);
  }
  await tap(to);
  await expect(cells.nth(to)).toHaveAccessibleName(/gardener, moved/);
  await page.mouse.move(0, 0);
  await foretold([a]);

  // The last gardener walked can be dragged somewhere else.
  const other = [...reach(p, stand(p), who).keys()].find((i) => i !== home && i !== to)!;
  await drag(to, other);
  await expect(cells.nth(other)).toHaveAccessibleName(/gardener, moved/);
  await button('Undo').click();
  await expect(cells.nth(home)).toHaveAccessibleName(/gardener, ready/);
  await drag(home, to);
  await expect(cells.nth(to)).toHaveAccessibleName(/gardener, moved/);
  await button('Clear').click();
  await expect(button('Undo')).toBeDisabled();

  await button('Hint').click();
  const first = stand(p, answer.slice(0, 1));
  await expect(cells.nth(first.gardeners[answer[0][0]])).toHaveAccessibleName(/gardener, moved/);
  await play(1);
  await page.mouse.move(0, 0);
  await foretold(answer);
  await expect(status).toContainText('Every cabbage is safe');
  await button('Go').click();
  await expect(page.getByText('Solved medium Cabbage Watch with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(button('Undo')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('plays Cabbage Watch by keyboard', async ({ page }) => {
  const { p, cells, play, foretold, status, button, errors } = await open(page);
  const a = telling(p);
  const [who, to] = a;
  const home = p.gardeners[who];
  await cells.nth(home).focus();
  await page.keyboard.press('Enter');
  await expect(cells.nth(to)).toHaveAccessibleName(/can walk here/);
  await page.keyboard.press('Escape');
  await expect(cells.nth(to)).not.toHaveAccessibleName(/can walk here/);
  await page.keyboard.press('Enter');
  const rows = g.row(to) - g.row(home);
  const cols = g.col(to) - g.col(home);
  for (let i = 0; i < Math.abs(rows); i++) {
    await page.keyboard.press(rows > 0 ? 'ArrowDown' : 'ArrowUp');
  }
  for (let i = 0; i < Math.abs(cols); i++) {
    await page.keyboard.press(cols > 0 ? 'ArrowRight' : 'ArrowLeft');
  }
  await foretold([a]);
  await page.keyboard.press('Enter');
  await expect(cells.nth(to)).toHaveAccessibleName(/gardener, moved/);
  await page.keyboard.press('Backspace');
  await expect(button('Undo')).toBeDisabled();
  await page.keyboard.press('Escape');

  await play();
  await page.mouse.move(0, 0);
  await expect(status).toContainText('Every cabbage is safe');
  await page.keyboard.press('g');
  await expect(page.getByText('Solved medium Cabbage Watch')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(status).toContainText('Goats charge in number order');
  expect(errors).toEqual([]);
});

test('ranks a daily Cabbage Watch', async ({ page }) => {
  await signIn(page.request, unique('cabbage'));
  const { play, button, status } = await open(page, 'daily');
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await play();
  await button('Go').click();
  await ranked(page);
});

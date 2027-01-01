import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  dictionary,
  endOf,
  isPond,
  isTop,
  movesFrom,
  NEAR,
  parse,
  search,
  spell,
  trace,
} from '../games/spellfoot/valley';
import { signIn, unique } from './people';
import { openSheet } from './sheet';

const words = dictionary(readFileSync('games/spellfoot/words.txt', 'utf8'));
const bank = readFileSync('games/spellfoot/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'spellfoot', 'Valley', mode);
  const { game, cells, labels } = sheet;
  const letters = labels.map((l) => (l.startsWith('Pond') ? '~' : l[0].toLowerCase())).join('');
  const { valley: v, route } = parse(words, bank.find((l) => l.startsWith(`${letters} `))!);
  const say = (p: number[]) => spell(letters, p).toUpperCase();
  const tap = async (p: number[]) => {
    for (const i of p) await cells.nth(i).click();
  };
  const word = (w: string) => game.getByRole('img', { name: `Word ${w}`, exact: true });
  const none = game.getByRole('img', { name: 'No word yet' });
  const used = (n: number) => expect(game.locator('.z-stat b').first()).toHaveText(String(n));
  const walker = (i: number) => expect(cells.nth(i)).toHaveAttribute('aria-label', /your walker/);
  return { ...sheet, v, route, say, tap, word, none, used, walker };
}

/** A path from beside the walker that spells nothing. */
function nonsense(letters: string, from: number): number[] {
  const go = (p: number[]): number[] | null => {
    if (p.length === 4) return words.has(spell(letters, p)) ? null : p;
    for (const j of NEAR[p.length ? endOf(p) : from]) {
      if (isPond(letters, j) || p.includes(j)) continue;
      const found = go([...p, j]);
      if (found) return found;
    }
    return null;
  };
  return go([])!;
}

test('traces, undoes, and crosses in Spellfoot @phone', async ({ page }) => {
  const o = await open(page);
  const { v, route } = o;
  await expect(o.status).toContainText('Drag through letters');
  await expect(o.button('Undo')).toBeDisabled();
  await expect(o.button('Walk')).toBeDisabled();
  await o.walker(v.start);

  await o.cells.nth(0).click();
  await expect(o.status).toContainText('beside your walker');
  await o.cells.nth(v.letters.indexOf('~')).click();
  await expect(o.status).toContainText('Ponds');

  const bad = nonsense(v.letters, v.start);
  await o.tap(bad);
  await expect(o.word(o.say(bad))).toBeVisible();
  await o.button('Walk').click();
  await expect(o.status).toContainText(`${o.say(bad)} isn't in the word list`);
  await o.button('Clear').click();
  await expect(o.none).toBeVisible();

  // Dragging from the walker itself works too.
  await o.trace(route[0][1] === v.start ? route[0] : [v.start, ...route[0]]);
  await o.used(1);
  await o.walker(endOf(route[0]));
  await o.button('Undo').click();
  await o.used(0);
  await o.walker(v.start);

  await o.tap(route[0]);
  await expect(o.status).toContainText('lands on');
  await o.button('Walk').click();
  await o.used(1);
  await o.button('Hint').click();
  await o.used(2);
  for (let k = 2; k < route.length; k++) {
    await o.trace(route[k]);
    await o.used(k + 1);
  }
  await expect(
    page.getByText(`Crossed in ${route.length} words, right on par with 1 hint`),
  ).toBeVisible();
  await expect(o.game.getByRole('img', { name: /^Route / })).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(o.status).toContainText('Drag through letters');
  expect(o.errors).toEqual([]);
});

test('plays Spellfoot by keyboard and settles over par', async ({ page }) => {
  const o = await open(page);
  const { v, route } = o;
  const s = { ...v, steps: [] };
  await o.cells.nth(v.start).focus();
  await page.keyboard.press('q');
  await expect(o.status).toContainText('No letters from here spell Q');

  const w = o.say(route[0]);
  const ways = trace(s, w.toLowerCase());
  await page.keyboard.type(w.toLowerCase());
  await expect(o.word(w)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(o.word(w.slice(0, -1))).toBeVisible();
  await page.keyboard.type(w.slice(-1).toLowerCase());
  if (ways.length > 1) {
    await page.keyboard.press(' ');
    await expect(o.cells.nth(endOf(ways[1]))).toHaveAttribute('aria-label', /letter \d/);
    await page.keyboard.press('Escape');
    await page.keyboard.type(w.toLowerCase());
  }
  await page.keyboard.press('Enter');
  await o.used(1);
  await o.walker(endOf(ways[0]));
  await page.keyboard.press('Backspace');
  await o.used(0);

  // Take a detour, then settle for the longer walk.
  let slow: number[][] | null = null;
  for (let k = 0; k < route.length && !slow; k++) {
    const from = k ? endOf(route[k - 1]) : v.start;
    const low = [...movesFrom(words.common, v.letters, from)].sort((a, b) => b[0] - a[0]);
    for (const [to, p] of low) {
      if (isTop(to)) continue;
      const rest = search(words.common, v.letters, to);
      if (rest && k + rest.length >= route.length) {
        slow = [...route.slice(0, k), p, ...rest];
        break;
      }
    }
  }
  expect(slow).not.toBeNull();
  for (const [k, p] of slow!.entries()) {
    await o.tap(p);
    await o.button('Walk').click();
    await o.used(k + 1);
  }
  await expect(o.status).toContainText('over par');
  await o.button('Finish').click();
  await expect(page.getByText(`Crossed in ${slow!.length} words`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('ranks a daily Spellfoot', async ({ page }) => {
  await signIn(page.request, unique('sf'));
  const o = await open(page, 'daily');
  await o.button('Hint').click();
  await expect(o.status).toContainText('leaderboard');
  await o.button('Cancel').click();
  for (const [k, p] of o.route.entries()) {
    await o.trace(p);
    await o.used(k + 1);
  }
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest words/ })).toBeVisible();
});

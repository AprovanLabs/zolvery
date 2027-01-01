import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { differ, history, type Kind, LAND, moved, parse } from '../games/before-the-orchard/valley';
import { reconfigure, signIn, unique } from './people';
import { drag, openSheet, ranked } from './sheet';

const NAMES: Record<Kind, string> = {
  woods: 'Woods',
  orchard: 'Orchard',
  cutters: 'Woodcutters',
  road: 'Road',
  river: 'River',
};
const key = (kinds: string[], land: string[]) => `${kinds.join()}|${land.join()}`;
const bank = new Map(
  readFileSync('games/before-the-orchard/puzzles.txt', 'utf8')
    .trim()
    .split(/\n+/)
    .map((l) => {
      const found = parse(l);
      const { events, today } = found.valley;
      return [
        key(
          events.map((e) => NAMES[e.kind]),
          today.map((v) => LAND[v]),
        ),
        found,
      ] as const;
    }),
);

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'before-the-orchard', 'Valley', mode);
  const { game, cells, button } = sheet;
  expect(sheet.labels).toHaveLength(49);
  const cards = game.locator('.o-list > li:not([data-ghost]) .o-pick');
  const order = () =>
    cards.evaluateAll((els) =>
      els.map((e) => /^\d\. (\w+)/.exec(e.getAttribute('aria-label')!)![1]),
    );
  const names = await order();
  const { valley, answer } = bank.get(
    key(
      names,
      sheet.labels.map((l) => l.split(', ')[2]),
    ),
  )!;
  const card = (k: number) =>
    game.getByRole('button', { name: new RegExp(`^\\d\\. ${names[k]}\\.`) });
  const expectOrder = (o: number[]) => expect.poll(order).toEqual(o.map((k) => names[k]));
  const marked = (what: string) =>
    cells.evaluateAll(
      (els, w) => els.flatMap((e, i) => (e.getAttribute('aria-label')!.includes(w) ? [i] : [])),
      what,
    );
  /** Drags every event into place. */
  const solve = async (from = 0) => {
    for (let i = from; i < answer.length - 1; i++) {
      const now = await order();
      if (now[i] === names[answer[i]]) continue;
      await drag(page, [card(answer[i]), cards.nth(i)]);
      await expect(cards.nth(i)).toHaveAccessibleName(new RegExp(`${names[answer[i]]}\\.`));
    }
    await expectOrder(answer);
  };
  const start = answer.map((_, k) => k);
  const misses = differ(history(valley.events, start), valley.today);
  return {
    ...sheet,
    button,
    valley,
    answer,
    start,
    names,
    misses,
    cards,
    card,
    expectOrder,
    marked,
    solve,
  };
}

test('outlines, reorders, and solves Before the Orchard @phone', async ({ page }) => {
  const t = await open(page);
  const { valley, answer, start, names, misses, status, button } = t;
  await expect(status).toContainText('Tap an event');
  await expect(button('Undo')).toBeDisabled();

  await t.card(0).click();
  await expect(t.card(0)).toHaveAttribute('aria-pressed', 'true');
  expect(await t.marked('in outline')).toEqual([...valley.events[0].cells].sort((a, b) => a - b));
  await t.card(0).click();
  expect(await t.marked('in outline')).toEqual([]);

  // A wrong history marks what differs, and can be compared with today.
  await button('Play').click();
  await expect(status).toContainText(`${misses.length} squares differ`, { timeout: 15000 });
  expect(await t.marked(', today ')).toEqual(misses);
  const i = misses[0];
  const mine = LAND[history(valley.events, start)[i]];
  await expect(t.cells.nth(i)).toHaveAccessibleName(new RegExp(`, ${mine}, today`));
  await button('Today').click();
  await expect(t.cells.nth(i)).toHaveAccessibleName(
    new RegExp(`, ${LAND[valley.today[i]]}, today`),
  );
  await button('Go back').click();
  await expect(button('Play')).toBeVisible();
  expect(await t.marked(', today ')).toEqual([]);

  await button(`Move ${names[0]} later`).click();
  await t.expectOrder(moved(start, 0, 1));
  await button(`Move ${names[0]} earlier`).click();
  await t.expectOrder(start);
  await drag(page, [t.card(3), t.cards.nth(0)]);
  await t.expectOrder(moved(start, 3, 0));
  await button('Undo').click();
  await t.expectOrder(start);
  await button(`Move ${names[2]} earlier`).click();
  await button('Clear').click();
  await t.expectOrder(start);
  await expect(button('Undo')).toBeDisabled();

  await button('Hint').click();
  await expect(t.cards.first()).toHaveAccessibleName(
    new RegExp(`^1\\. ${names[answer[0]]}\\..*Settled`),
  );
  await expect(button('Undo')).toBeDisabled();
  await t.solve(1);
  await button('Play').click();
  await expect(page.getByText('Solved medium Before the Orchard with 1 hint')).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(button('Undo')).toBeDisabled();
  expect(t.errors).toEqual([]);
});

test('plays Before the Orchard by keyboard', async ({ page }) => {
  const t = await open(page);
  await t.card(0).focus();
  await page.keyboard.press('Enter');
  await expect(t.card(0)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(t.card(0)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(t.card(1)).toBeFocused();

  const later = t.button(`Move ${t.names[0]} later`);
  await later.focus();
  await page.keyboard.press('Enter');
  await t.expectOrder(moved(t.start, 0, 1));
  await expect(later).toBeFocused();
  await page.keyboard.press('Backspace');
  await t.expectOrder(t.start);

  await page.keyboard.press('p');
  await expect(t.status).toContainText('squares differ');
  await page.keyboard.press('Escape');
  await expect(t.button('Play')).toBeVisible();

  await t.solve();
  await page.keyboard.press('p');
  await expect(page.getByText('Solved medium Before the Orchard')).toBeVisible({ timeout: 15000 });
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(t.cards).toHaveCount(4);
  expect(t.errors).toEqual([]);
});

test('ranks a daily Before the Orchard', async ({ page }) => {
  await signIn(page.request, unique('orchard'));
  const t = await open(page, 'daily');
  await t.button('Hint').click();
  await expect(t.status).toContainText('leaderboard');
  await t.button('Cancel').click();
  await t.solve();
  await t.button('Play').click();
  await ranked(page);
});

import { expect, type Page, test } from '@playwright/test';
import { ANIMALS } from '../games/tramplewise/art';
import { Field, grassOf, hasty, search, walk } from '../games/tramplewise/meadow';
import { signIn, unique } from './people';
import { openSheet } from './sheet';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'tramplewise', 'Meadow', mode);
  const { labels, cells, game } = sheet;
  const starts: number[] = [];
  const homes: number[] = [];
  let land = '';
  let cols = 0;
  labels.forEach((l, i) => {
    const a = ANIMALS.findIndex((x) => l.startsWith(x.name));
    if (a >= 0) (l.endsWith('waiting') ? starts : homes)[a] = i;
    land += l.endsWith('pond') ? '~' : l.endsWith('rock') ? '#' : '.';
    cols = Math.max(cols, Number(/column (\d+)/.exec(l)?.[1] ?? 0));
  });
  const m = { rows: labels.length / cols, cols, land, starts, homes };
  const field = new Field(m);
  const { least, rest } = search(field);
  const stat = (k: number) => game.locator('.z-stat b').nth(k);
  const home = (n: number) => expect(stat(2)).toHaveText(`${n}/${starts.length}`);
  const send = async (order: number[]) => {
    for (const a of order) {
      await cells.nth(starts[a]).click();
      await expect(sheet.status).toContainText('Tap again to send');
      await cells.nth(starts[a]).click();
      await expect(cells.nth(homes[a])).toHaveAttribute('aria-label', /home \d of/);
    }
  };
  return { ...sheet, m, field, best: grassOf(m) - least, order: rest, stat, home, send };
}

test('previews, sends, undoes, and finishes Tramplewise @phone', async ({ page }) => {
  const o = await open(page);
  const [first] = o.order;
  await expect(o.status).toContainText('Tap an animal');
  await expect(o.stat(1)).toHaveText(String(o.best));
  await expect(o.button('Undo')).toBeDisabled();

  // The first tap only shows the way, and a tap on the grass puts it away.
  await o.cells.nth(o.m.starts[first]).click();
  await expect(o.status).toContainText('Tap again to send');
  await expect(o.game.locator('[aria-label$="grass on the way"]').first()).toBeVisible();
  await o.home(0);
  await o.cells.nth(o.labels.findIndex((l) => l.endsWith('grass'))).click();
  await expect(o.status).toContainText('Tap an animal');

  // A home answers for its animal too.
  await o.cells.nth(o.m.homes[first]).click();
  await o.button('Send home').click();
  await o.home(1);
  await expect(o.stat(0)).toHaveText(String(walk(o.m, [first]).left));
  await o.button('Undo').click();
  await o.home(0);

  const worse = hasty(o.field);
  await o.send(worse);
  await expect(o.status).toContainText('short of the best');
  await o.button('Finish').click();
  await expect(page.getByText(`Left ${walk(o.m, worse).left} squares of grass`)).toBeVisible();
  await o.button('Best order').click();
  await expect(o.stat(0)).toHaveText(String(o.best));
  await o.button('Your order').click();
  await expect(o.stat(0)).toHaveText(String(walk(o.m, worse).left));
  expect(o.errors).toEqual([]);
});

test('plays Tramplewise by keyboard and takes a hint', async ({ page }) => {
  const o = await open(page);
  await o.button('Hint').click();
  await o.home(1);
  await page.keyboard.press('u');
  await o.home(0);
  for (const [k, a] of o.order.entries()) {
    await o.cells.nth(o.m.starts[a]).focus();
    await page.keyboard.press('Enter');
    await expect(o.status).toContainText('Tap again to send');
    if (!k) {
      await page.keyboard.press('Escape');
      await expect(o.status).toContainText('Tap an animal');
      await page.keyboard.press('Enter');
    }
    await page.keyboard.press('Enter');
    await o.home(k + 1);
  }
  await expect(page.getByText(`Left ${o.best} squares of grass with 1 hint`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('ranks a daily Tramplewise', async ({ page }) => {
  await signIn(page.request, unique('trample'));
  const o = await open(page, 'daily');
  await o.send(o.order);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Most grass left/ })).toBeVisible();
});

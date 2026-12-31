import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

const guestOf = (host: string, p: string) => {
  const parts = p.split(' ');
  if (parts.length === 2) return parts[0] === host ? parts[1] : parts[0];
  return p.startsWith(host) ? p.slice(host.length) : p.slice(0, -host.length);
};
const keyOf = (hosts: string[], guests: string[]) =>
  `${hosts.join()}|${guests.slice().sort().join()}`;
const bank = new Map(
  ['easy', 'medium', 'hard']
    .flatMap((level) => {
      const dir = `games/table-for-three/data/${level}`;
      return readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
    })
    .map((line: string) => {
      const tables = line.split('; ').map((t) => {
        const [host, list] = t.split(': ');
        const phrases = list.split(', ');
        return { host, phrases, guests: phrases.map((p) => guestOf(host, p)) };
      });
      const key = keyOf(
        tables.map((t) => t.host),
        tables.flatMap((t) => t.guests),
      );
      return [key, tables];
    }),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/table-for-three?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const list = game.getByRole('region', { name: 'Waiting guests' });
  const waiting = list.getByRole('button');
  await expect(waiting.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const lower = (l: string[]) => l.map((w) => w.toLowerCase());
  const tables = bank.get(
    keyOf(
      lower(await game.locator('.s-host').allTextContents()),
      lower(await waiting.allTextContents()),
    ),
  )!;
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const guest = (g: string) => list.getByRole('button', { name: g.toUpperCase(), exact: true });
  const seated = (g: string, how = 'seated') => button(`${g.toUpperCase()}, ${how}`);
  const host = (t: number) => button(`Seat guests with ${tables[t].host.toUpperCase()}`);
  const fill = async (plan: string[][]) => {
    for (const g of plan.flat()) await guest(g).click();
  };
  const right = tables.map((t) => t.guests);
  return {
    game,
    waiting,
    tables,
    right,
    button,
    guest,
    seated,
    host,
    fill,
    errors,
    status: game.getByRole('status'),
  };
}

/** The right seating with the first guests of tables `a` and `b` swapped. */
const swap = (plan: string[][], a: number, b: number) =>
  plan.map((l, i) =>
    i === a ? [plan[b][0], ...l.slice(1)] : i === b ? [plan[a][0], ...l.slice(1)] : l,
  );

test('seats guests and checks them in Table for Three @phone', async ({ page }) => {
  const { game, waiting, tables, right, button, guest, seated, host, fill, errors, status } =
    await open(page);
  const [a, b] = [right[0][0], right[1][0]];
  await expect(waiting).toHaveCount(9);
  await expect(status).toContainText(`pair with ${tables[0].host.toUpperCase()}`);
  await expect(button('Check seats')).toBeDisabled();

  await host(1).click();
  await expect(host(1)).toHaveAttribute('aria-pressed', 'true');
  await guest(a).click();
  await expect(
    game.getByRole('region', { name: `${tables[1].host.toUpperCase()} table` }),
  ).toContainText(a.toUpperCase());
  await seated(a).click();
  await expect(waiting).toHaveCount(9);
  await button('Undo').click();
  await expect(seated(a)).toBeVisible();
  await button('Clear').click();
  await expect(host(0)).toHaveAttribute('aria-pressed', 'true');

  await fill(swap(right, 0, 1));
  await expect(status).toContainText('Everyone has a seat');
  await button('Check seats').click();
  await expect(status).toContainText('2 guests are at the wrong table. 3 tries left.');
  await expect(game.getByRole('img', { name: 'Tries left: 3 of 4' })).toBeVisible();
  await expect(button('Check seats')).toBeDisabled();

  await button('Clear').click();
  await fill(swap(right, 1, 2));
  await button('Check seats').click();
  await expect(seated(a, 'confirmed')).toBeDisabled();

  await button('Clear').click();
  await expect(waiting).toHaveCount(2);
  await fill([[], [b], [right[2][0]]]);
  await button('Check seats').click();
  await expect(page.getByText('Seated in 3 tries')).toBeVisible();
  await expect(game.getByText(tables[0].phrases[0].toUpperCase(), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(waiting).toHaveCount(9);
  expect(errors).toEqual([]);
});

test('plays Table for Three by keyboard and runs out of tries', async ({ page }) => {
  const { waiting, right, seated, host, button, status, errors } = await open(page);
  const all = right.flat();
  const type = async (g: string, left: string[]) => {
    let n = 1;
    while (left.some((o) => o !== g && o.startsWith(g.slice(0, n)))) n++;
    await page.keyboard.type(g.slice(0, n));
    if (n > g.length) await page.keyboard.press('Enter');
    await expect(seated(g)).toBeVisible();
  };
  await host(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(host(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('3');
  await expect(host(2)).toHaveAttribute('aria-pressed', 'true');
  await type(all[0], all);
  await page.keyboard.press('Backspace');
  await expect(waiting).toHaveCount(9);
  await page.keyboard.press('1');
  await expect(host(0)).toHaveAttribute('aria-pressed', 'true');

  // Every guest sits at the wrong table each time.
  const wrong = [
    [3, 4, 5, 6, 7, 8, 0, 1, 2],
    [6, 7, 8, 0, 1, 2, 3, 4, 5],
    [3, 4, 6, 7, 8, 0, 1, 2, 5],
    [5, 7, 8, 0, 1, 6, 2, 3, 4],
  ];
  for (const [i, order] of wrong.entries()) {
    if (i) {
      await button('Clear').click();
      // Enter must check the seats even when a tool held keyboard focus.
      await button('Undo').focus();
    }
    const left = all.slice();
    for (const k of order) {
      await type(all[k], left);
      left.splice(left.indexOf(all[k]), 1);
    }
    await page.keyboard.press('Enter');
    if (i < 3) {
      const tries = i === 2 ? 'One try left.' : `${3 - i} tries left.`;
      await expect(status).toContainText(`9 guests are at the wrong table. ${tries}`);
    }
  }
  await expect(page.getByText('Out of tries')).toBeVisible();
  await expect(status).toContainText('where everyone belonged');
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(waiting).toHaveCount(12);
  expect(errors).toEqual([]);
});

test('ranks a daily Table for Three', async ({ page }) => {
  await signIn(page.request, unique('tt'));
  const { game, right, fill, button } = await open(page, 'daily');
  await expect(game.getByText('Today', { exact: true })).toBeVisible();
  await fill(right);
  await button('Check seats').click();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest tries/ })).toBeVisible();
});

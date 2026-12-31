import { type APIRequestContext, expect, test } from '@playwright/test';
import type { SupplyBatch, SupplyPage } from 'zolvery/platform';
import { fits, moderator, signIn, unique } from './people';

const city = (name: string, lon: number) => ({ name, lat: 0, lon });

/** Games that get no shipped batches, so nothing else loads while the test runs. */
const GAMES = {
  desktop: {
    slug: 'either-side',
    name: 'Either Side',
    per: 5,
    content: (prompt: string) => ({
      topic: 'Test',
      prompt,
      unit: 'n',
      target: 35,
      facts: [10, 20, 30, 40, 50, 60].map((value) => ({ name: `F${value}`, value })),
    }),
  },
  phone: {
    slug: 'crowflight',
    name: 'Crowflight',
    per: 3,
    content: (from: string) => ({
      region: 'africa',
      from: city(from, 0),
      to: city('B', 20),
      offer: [10, 5, 15, -10, 30, 40].map((lon) => city(`C${lon}`, lon)),
    }),
  },
};

/** Clears whatever an earlier run left waiting for this game. */
async function clear(api: APIRequestContext, slug: string) {
  for (;;) {
    const p = (await (await api.get(`/api/supply/${slug}`)).json()) as SupplyPage;
    if (!p.items.length) return;
    await api.post(`/api/supply/${slug}/decide`, {
      data: { ids: p.items.map((i) => i.id), state: 'rejected' },
    });
  }
}

// Both tests use the same game.
test.describe.configure({ mode: 'serial' });

test('a moderator imports, reviews, and withdraws puzzles @phone', async ({ page }, info) => {
  const { slug, name, per, content } = GAMES[info.project.name === 'phone' ? 'phone' : 'desktop'];
  const id = unique('batch');
  const batch: SupplyBatch = {
    id,
    game: slug,
    title: 'Test quarter',
    per,
    items: Array.from({ length: per + 1 }, (_, i) => {
      const ask = `Event ${i} of ${id}`;
      return {
        id: `${id}-${i}`,
        ask,
        answer: '1969',
        detail: 'A note shown after the guess.',
        group: `Topic ${i % 3}`,
        level: (i % 3) + 1,
        sources: [{ label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q43653' }],
        content: content(ask),
      };
    }),
  };
  await signIn(page.request, 'e2e-mod');
  await clear(page.request, slug);

  await page.goto('/moderation');
  await page
    .getByRole('navigation', { name: 'Moderation areas' })
    .getByRole('link', { name: /^Puzzles/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Puzzle supply' })).toBeVisible();
  const file = page.getByLabel('Batch files');
  await file.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(page.getByRole('alert')).toContainText('bad.json');
  await file.setInputFiles({
    name: 'good.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(batch)),
  });
  await expect(page.getByText(`Added ${per + 1} items for review.`)).toBeVisible();
  await expect(page.getByText(/Players get built-in puzzles/)).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page
    .getByRole('link', { name: new RegExp(name) })
    .first()
    .click();
  const items = page.locator('.supply-item');
  await expect(items).toHaveCount(per + 1);
  await expect(items.first().getByRole('link', { name: 'Wikidata' })).toHaveAttribute(
    'href',
    'https://www.wikidata.org/wiki/Q43653',
  );
  expect(await fits(page)).toBe(true);
  await items.first().getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('button', { name: `Approve ${per}, reject 1` }).click();
  await expect(page.getByText(/All caught up/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scheduled 1' })).toBeVisible();

  await page.getByRole('button', { name: /^Rejected/ }).click();
  const gone = items.filter({ hasText: `Event 0 of ${id}` });
  await expect(gone.getByRole('button', { name: 'Review again' })).toBeVisible();

  await page.getByRole('button', { name: 'Scheduled 1' }).click();
  const day = page.locator('.supply-day');
  await day.locator('summary').click();
  await expect(day.locator('.supply-item')).toHaveCount(per);
  expect(await fits(page)).toBe(true);
  await day.getByRole('button', { name: 'Withdraw day' }).click();
  await day.getByRole('button', { name: 'Confirm withdraw' }).click();
  await expect(page.getByText('Nothing scheduled yet.')).toBeVisible();
});

test('a moderator reviews a long queue in bulk @phone', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const { slug, per, content } = GAMES[phone ? 'phone' : 'desktop'];
  const id = unique('bulk');
  await signIn(page.request, 'e2e-mod');
  await clear(page.request, slug);
  const batch: SupplyBatch = {
    id,
    game: slug,
    title: 'Long quarter',
    per,
    items: Array.from({ length: 60 }, (_, i) => {
      const ask = `Bulk ${i} of ${id}`;
      return {
        id: `${id}-${i}`,
        ask,
        answer: '1969',
        detail: 'A note shown after the guess.',
        group: i < 30 ? 'Odd' : 'Even',
        level: 1,
        sources: [{ label: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q43653' }],
        content: content(ask),
      };
    }),
  };
  expect((await page.request.post('/api/supply/import', { data: batch })).ok()).toBe(true);

  await page.goto(`/moderation/puzzles/${slug}`);
  const items = page.locator('.supply-item');
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
  await expect(items).toHaveCount(50);
  await page.getByLabel('Items per page').selectOption('25');
  await expect(items).toHaveCount(25);
  await expect(page.getByText('1–25 of 60')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await button('Next page').click();
  await expect(page.getByText('26–50 of 60')).toBeVisible();
  await button('Previous page').click();
  await button('Hide details').click();
  await expect(items.first()).not.toContainText('A note shown');

  await items.nth(0).getByRole('button', { name: 'Reject' }).click();
  await items
    .nth(2)
    .getByRole('button', { name: 'Reject' })
    .click({ modifiers: ['Shift'] });
  await expect(button('Approve 22, reject 3')).toBeVisible();
  await button('Clear marks').click();
  if (!phone) {
    await page.keyboard.press('j');
    await page.keyboard.press('x');
    await expect(button('Approve 24, reject 1')).toBeVisible();
    await page.keyboard.press('k');
    await page.keyboard.press('x');
  }

  await page.getByLabel('Topic').selectOption('Odd');
  await button('Mark 25 to reject').click();
  await button('Decide all 30').click();
  await page.route('**/decide', (r) => r.fulfill({ status: 500, json: { error: 'Busy now' } }));
  await page.getByRole('dialog').getByRole('button', { name: 'Approve 5, reject 25' }).click();
  await expect(page.getByRole('alert')).toContainText('Busy now');
  await expect(items).toHaveCount(25);
  await page.unroute('**/decide');

  await button('Reject 25').click();
  await expect(page.getByRole('status')).toHaveText('Rejected 25');
  await expect(items).toHaveCount(5);
  await button('Undo').click();
  await expect(items).toHaveCount(25);
  await button('Clear filters').click();
  await button('Clear marks').click();

  await page.getByLabel('Search items').fill('no such thing');
  await expect(page.getByText('Nothing matches.')).toBeVisible();
  await page.getByLabel('Search items').fill('even');
  await button('Decide all 30').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve 30' }).click();
  await expect(page.getByText('Approved 30.')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await button('Undo').click();
  await expect(page.getByText('60 to review')).toBeVisible();

  await button('Mark 25 to reject').click();
  await button('Reject 25').click();
  await expect(items).toHaveCount(5);
  await page.getByRole('button', { name: /^Rejected/ }).click();
  await page.getByLabel('Search items').fill(id);
  await page.getByLabel('Select page').check();
  await button('Review again (25)').click();
  await expect(page.getByText('Sent 25 back for review.')).toBeVisible();
  await clear(page.request, slug);
});

test('a player reports a mistake in a daily puzzle', async ({ page, baseURL }) => {
  await signIn(page.request, unique('oops'));
  const m = await (
    await page.request.post('/api/matches', { data: { game: 'name-the-year' } })
  ).json();
  let seq = m.observation.seq;
  for (let i = 0; i < 5; i++) {
    if (i) {
      await page.request.post(`/api/matches/${m.id}/moves`, { data: { move: ['next'], seq } });
      seq++;
    }
    await page.request.post(`/api/matches/${m.id}/moves`, {
      data: { move: ['guess', 1900], seq },
    });
    seq++;
  }
  await page.goto('/play/name-the-year?mode=daily');
  await page.getByRole('button', { name: 'Report a mistake' }).click();
  const form = page.getByRole('dialog', { name: 'Report a mistake' });
  const text = `Wrong year ${unique('m')}`;
  await form.getByLabel("What's wrong?").fill(text);
  await form.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('dialog', { name: 'Thanks for the report' })).toBeVisible();

  const mod = await moderator(baseURL!);
  await page.context().clearCookies();
  await page.context().addCookies((await mod.storageState()).cookies);
  await page.goto('/moderation/puzzles');
  const item = page.getByRole('listitem').filter({ hasText: text });
  await expect(item).toContainText('Mistake');
  await item.getByRole('link', { name: /^Puzzle for/ }).click();
  await expect(page.getByText(/used a built-in or uploaded puzzle/)).toBeVisible();
  await mod.dispose();
});

import { expect, type Page, request, test } from '@playwright/test';
import { addDays, platformDay } from 'zolvery/runtime';
import { billingServer } from './billing-server';
import { boardsServer } from './boards-server';
import { fits, openPanel, signIn as signInAs } from './people';

const WORDS = `
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Word of the Day',
  daily: { content: 'authored' },
  setup: ({ content }) => {
    if (typeof content !== 'string') throw new Error('The word must be text');
    return { word: content, done: false };
  },
  moves: { done(s) { s.done = true; } },
  end: (s) => (s.done ? { winners: [0], label: 'Finished' } : null),
  boards: { today: { title: 'Today', period: 'day', score: () => 1 } },
});
export default function View({ state, move, myTurn }) {
  return <Board width={440}>
    <p>Word: {state.word}</p>
    {myTurn && <Button primary onClick={() => move('done')}>Finish</Button>}
  </Board>;
}`;

const SEEDED = `
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'One Roll',
  daily: { distinct: 5 },
  setup: ({ random }) => ({ n: random.die(), done: false }),
  moves: { done(s) { s.done = true; } },
  end: (s) => (s.done ? { winners: [0], label: 'Finished' } : null),
  boards: { today: { title: 'Today', period: 'day', score: (s) => s.n } },
});
export default function View({ state, move, myTurn }) {
  return <Board width={440}>
    <p>Rolled {state.n}</p>
    {myTurn && <Button primary onClick={() => move('done')}>Finish</Button>}
  </Board>;
}`;

const panel = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Add past days' }) });
const press = (page: Page, name: string | RegExp) =>
  panel(page).getByRole('button', { name, exact: true }).click();

test.describe('built-in and uploaded days', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());
  const signIn = async (page: Page, name: string) =>
    page.context().addCookies([await s.cookie(name)]);

  test('adds built-in days up to the limit @phone', async ({ page }) => {
    const slug = await s.custom(SEEDED);
    const start = addDays(platformDay(), -3);
    s.archive.startOn(slug, start);
    const added = addDays(start, -1);

    await signIn(page, 'ann');
    await page.goto(`${s.url}/boards/${slug}/content`);
    await expect(page.getByRole('heading', { name: 'No daily content' })).toBeVisible();

    await signIn(page, 'mod');
    await page.goto(`${s.url}/play/${slug}`);
    await openPanel(page);
    await page.getByRole('link', { name: 'Add past days' }).click();
    const count = panel(page).getByLabel('Days to add (up to 5)');
    await count.fill('3');
    await press(page, 'Preview');
    await expect(panel(page).getByText(/^3 days:/)).toBeVisible();
    expect(await fits(page)).toBe(true);
    await press(page, 'Cancel');
    await expect(panel(page).getByText(/^3 days:/)).toHaveCount(0);
    await press(page, 'Preview');
    await press(page, 'Add 3 days');
    await expect(panel(page).getByText(/^Added 3 days/)).toBeVisible();
    await expect(panel(page).getByText(/3 of 5 days added/)).toBeVisible();
    await press(page, 'Preview');
    await press(page, 'Add 2 days');
    await expect(panel(page).getByText('This game has reached its limit of 5 days.')).toBeVisible();

    await panel(page).getByRole('link', { name: 'See past days' }).click();
    await page.locator(`a[href$="day=${start}"]`).click();
    await expect(page.getByText(/^Replay of /)).toBeVisible();
    await openPanel(page);
    await expect(page.getByText("Replays don't change these results.")).toBeVisible();

    await page.goto(`${s.url}/play/${slug}?mode=archive&day=${added}`);
    await expect(page.getByText(/^Replay of /)).toBeVisible();
    await openPanel(page);
    await expect(page.getByRole('link', { name: 'Add past days' })).toBeVisible();
    await expect(page.getByText("Replays don't change these results.")).toHaveCount(0);
  });

  test('uploads titled days from the moderation page @phone', async ({ page }) => {
    const slug = await s.custom(WORDS);
    await signIn(page, 'mod');
    await page.goto(`${s.url}/moderation/puzzles`);
    await page.route('**/backfill', (r) => r.fulfill({ status: 500, json: { error: 'Busy now' } }));
    await panel(page).getByLabel('Game').selectOption(slug);
    await expect(panel(page).getByText('Busy now')).toBeVisible();
    await page.unroute('**/backfill');
    await press(page, 'Try again');
    await expect(panel(page).getByText(/The archive is empty/)).toBeVisible();

    const text = panel(page).getByLabel('Puzzles, newest day first');
    await text.fill('river\n{');
    await expect(panel(page).getByRole('alert')).toContainText("Puzzle 2 isn't valid JSON");
    await text.fill('river\n{"a":1}');
    await press(page, 'Preview');
    await expect(panel(page).getByRole('alert')).toContainText('Puzzle 2');
    await expect(panel(page).getByRole('alert')).toContainText('The word must be text');

    await text.fill('river\nstone');
    await panel(page).getByText('Add titles (optional)').click();
    await panel(page).getByLabel('Title for puzzle 1').fill('By the water');
    await press(page, 'Preview');
    await expect(panel(page).getByText(/^2 days:/)).toBeVisible();
    expect(await fits(page)).toBe(true);
    await press(page, 'Add 2 days');
    await expect(panel(page).getByText(/^Added 2 days/)).toBeVisible();
    await panel(page).getByText('Uploaded past days (2)').click();
    expect(await fits(page)).toBe(true);
    await panel(page)
      .getByRole('button', { name: /^Withdraw/ })
      .last()
      .click();
    await expect(panel(page).getByText('Uploaded past days (1)')).toBeVisible();

    await signIn(page, 'ann');
    await page.goto(`${s.url}/archive/${slug}`);
    await page.getByRole('link', { name: /By the water/ }).click();
    await expect(page.getByText(/^Replay of .* · By the water/)).toBeVisible();
    await expect(page.frameLocator('iframe').getByText('Word: river')).toBeVisible();
    expect(await fits(page)).toBe(true);
  });
});

test.describe('generated days', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  test.beforeAll(async () => {
    s = await billingServer({
      ZOLVERY_FLAGS: '',
      ZOLVERY_AI_FAKE: '1',
      ZOLVERY_GENERATE_BUDGET: '2',
      ZOLVERY_GENERATE_APPROVAL: '1',
      ZOLVERY_GENERATE_GAMES: 'crossword',
      ZOLVERY_BACKFILL_BUDGET: '5',
    });
  });
  test.afterAll(() => s?.close());

  test('generates a batch within a limit and approves it @phone', async ({ page }) => {
    const api = await request.newContext({ baseURL: s.url });
    await signInAs(api, 'e2e-mod');
    await page.context().addCookies((await api.storageState()).cookies);
    await api.dispose();
    await page.goto(`${s.url}/boards/crossword/content`);
    await press(page, 'Generate');
    await expect(panel(page).getByText(/\$5\.00 left for all games/)).toBeVisible();
    await panel(page)
      .getByLabel(/Days to add/)
      .fill('2');
    await panel(page).getByLabel('Spending limit in dollars').fill('1');
    await press(page, 'Preview');
    await expect(panel(page).getByText(/Spending stops at \$1\.00/)).toBeVisible();
    expect(await fits(page)).toBe(true);
    await press(page, 'Generate 2 days');
    await expect(panel(page).getByText('2 of 2 days generated')).toBeVisible({ timeout: 20_000 });
    await expect(panel(page).getByText('Needs approval')).toHaveCount(2);
    expect(await fits(page)).toBe(true);
    await press(page, 'Approve all 2 days');
    await expect(panel(page).getByText('In the archive')).toHaveCount(2);
    await panel(page).getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(panel(page).getByText('Withdrawn')).toBeVisible();
  });
});

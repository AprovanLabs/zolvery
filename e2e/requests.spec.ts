import { expect, type Page, request, test } from '@playwright/test';
import type { GenerateRequest, GenerateRequests, RequestableGame } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { fits, signIn } from './people';

const section = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Make more puzzles' }) });

async function choose(page: Page, name: string) {
  const s = section(page);
  await expect(s.getByRole('button', { name: /^Make more for/ }).first()).toBeVisible();
  const find = s.getByLabel('Find a game');
  if (await find.count()) await find.fill(name);
  await s.getByRole('button', { name: `Make more for ${name}` }).click();
  return page.getByRole('dialog', { name });
}

test('a moderator makes more puzzles and withdraws one @phone', async ({ page }) => {
  const server = await billingServer({ ZOLVERY_FLAGS: '' });
  try {
    const api = await request.newContext({ baseURL: server.url });
    await signIn(api, 'e2e-mod');
    await page.context().addCookies((await api.storageState()).cookies);
    await api.dispose();
    await page.goto(`${server.url}/moderation/puzzles`);
    const s = section(page);

    const ask = await choose(page, 'From the Easel');
    await expect(ask).toContainText('Nothing scheduled');
    const count = ask.getByLabel(/Puzzles to make/);
    await count.fill('500');
    await expect(ask.getByRole('button', { name: 'Make puzzles' })).toBeDisabled();
    await ask.getByRole('button', { name: '7', exact: true }).click();
    await expect(count).toHaveValue('7');
    await count.fill('3');
    expect(await fits(page)).toBe(true);
    await ask.getByRole('button', { name: 'Make 3 puzzles' }).click();
    await expect(ask).toBeHidden();

    const made = s.getByRole('listitem', { name: 'From the Easel, 3 puzzles' });
    await expect(made).toContainText('Finished', { timeout: 20_000 });
    await expect(made).toContainText('3 of 3 puzzles made');
    await expect(s.getByText(/3 days left, through/)).toBeVisible();
    await made.getByRole('button', { name: 'Show days' }).click();
    await expect(made.getByText('Scheduled')).toHaveCount(3);
    await made.getByText('Show puzzle').first().click();
    await expect(made.locator('pre').first()).toBeVisible();
    expect(await fits(page)).toBe(true);
    await made.getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(made.getByText('Withdrawn')).toBeVisible();
    await expect(s.getByText(/2 days left, through/)).toBeVisible();

    const weeks = await choose(page, 'Little Snares');
    await weeks.getByRole('button', { name: '12', exact: true }).click();
    await weeks.getByRole('button', { name: 'Make 12 weeks' }).click();
    const long = s.getByRole('listitem', { name: 'Little Snares, 12 weeks' });
    await long.getByRole('button', { name: 'Stop' }).click();
    await expect(long).toContainText('Stopped by a moderator');
  } finally {
    await server.close();
  }
});

const game = (i: number, o: Partial<RequestableGame> = {}): RequestableGame => ({
  game: `g${i}`,
  name: `Game ${i}`,
  icon: null,
  kind: 'code',
  span: 'day',
  most: 100,
  ahead: 0,
  until: null,
  builtIn: null,
  approval: false,
  ...o,
});

test('explains empty lists, errors, and failures @phone', async ({ page }) => {
  await signIn(page.request, 'e2e-mod');
  let answer: GenerateRequests | null = null;
  await page.route('**/api/generate/requests', (r) => {
    if (!answer) return r.fulfill({ status: 500, json: { error: 'Busy now' } });
    if (r.request().method() === 'POST')
      return r.fulfill({ status: 409, json: { error: "Today's budget is used up" } });
    return r.fulfill({ json: answer });
  });
  await page.goto('/moderation/puzzles');
  const s = section(page);
  await expect(s.getByText('Busy now')).toBeVisible();
  answer = { games: [], requests: [] };
  await s.getByRole('button', { name: 'Try again' }).click();
  await expect(s.getByText('No generators yet.')).toBeVisible();

  const failed: GenerateRequest = {
    id: 1,
    game: 'g1',
    name: 'Game 1',
    kind: 'code',
    span: 'day',
    count: 10,
    made: 0,
    ceiling: 0,
    spent: 0,
    held: 0,
    status: 'stopped',
    active: false,
    error: 'Stopped after 3 failures in a row. Too easy',
    failed: 3,
    failures: ['Too easy', 'Too hard', 'Too long'].map((error) => ({ day: '2027-01-04', error })),
    from: null,
    to: null,
    at: Date.now(),
  };
  answer = {
    games: [
      game(1, { kind: 'model', most: 5, approval: true, builtIn: 120 }),
      game(2, { most: 0, ahead: 400, until: '2028-02-01' }),
      ...[3, 4, 5, 6, 7, 8].map((i) => game(i)),
    ],
    requests: [failed],
  };
  await page.reload();
  await expect(s.getByText('Full')).toBeVisible();
  await expect(s.getByText('Stopped after 3 failures in a row. Too easy')).toBeVisible();
  await s.getByText('Failures', { exact: true }).click();
  await expect(s.getByText(/Too long/)).toBeVisible();
  expect(await fits(page)).toBe(true);

  await expect(s.getByText('Game 8')).toHaveCount(0);
  await s.getByRole('button', { name: 'Show all 8 games' }).click();
  await expect(s.getByText('Game 8')).toBeVisible();
  await s.getByLabel('Find a game').fill('zzz');
  await expect(s.getByText(/No game matches/)).toBeVisible();
  await s.getByLabel('Find a game').fill('Game 1');
  await s.getByRole('button', { name: 'Make more for Game 1' }).click();
  const ask = page.getByRole('dialog', { name: 'Game 1' });
  await expect(ask).toContainText('waits for your approval');
  await ask.getByRole('button', { name: 'Make 3 puzzles' }).click();
  await expect(ask.getByRole('alert')).toContainText("Today's budget is used up");
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toBeHidden();
});

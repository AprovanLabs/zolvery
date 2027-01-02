import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import type { MakerGeneration } from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { billingServer } from './billing-server';
import { fits, list, maker, release } from './people';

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

let s: Awaited<ReturnType<typeof billingServer>>;
let context: BrowserContext;
let page: Page;
test.beforeAll(async () => {
  s = await billingServer({ ZOLVERY_AI_FAKE: '1' });
});
test.afterAll(() => s?.close());
test.beforeEach(async ({ browser }) => {
  context = await browser.newContext({ baseURL: s.url });
  page = await context.newPage();
  await maker(page, s.url);
});
test.afterEach(() => context?.close());

const section = (name: string) =>
  page.locator('section', { has: page.getByRole('heading', { name, exact: true }) });
const panel = () => section('Make puzzles with AI');

test('a maker pays with credits for puzzles @phone', async () => {
  test.slow();
  const { slug } = await release(page, { 'game.tsx': WORDS });
  const at = `/boards/${slug}/content`;
  await page.goto(at);
  await expect(panel().getByRole('link', { name: 'See Max' })).toBeVisible();

  await s.subscribe(page.request, 'max');
  await page.reload();
  await page.getByRole('checkbox', { name: "I'm 18 or older" }).check();
  await panel().getByRole('button', { name: 'Continue' }).click();
  const balance = panel().getByRole('region', { name: 'AI credits' });
  await expect(balance).toContainText('500 credits left');

  await panel().getByRole('button', { name: 'Make puzzles' }).click();
  const ask = page.getByRole('dialog', { name: 'Make puzzles with AI' });
  const send = ask.getByRole('button', { name: /^Make/ });
  await expect(send).toBeDisabled();
  await ask.getByLabel(/What should they be like/).fill('Nature words');
  const example = ask.getByLabel(/An example/);
  await example.fill('{"a": 1}');
  await send.click();
  await expect(ask.getByRole('alert')).toContainText('The word must be text');
  await example.fill('river');
  await ask.getByRole('button', { name: '1', exact: true }).click();
  await expect(ask).not.toContainText(/about \d+ credit/);
  expect(await fits(page)).toBe(true);
  await ask.getByRole('button', { name: 'Make 1 puzzle' }).click();
  await expect(ask).toBeHidden();

  const made = panel().getByRole('listitem', { name: 'Word of the Day, 1 puzzle' });
  await expect(made).toContainText('Finished', { timeout: 20_000 });
  await expect(made).toContainText('6 credits used');
  await expect(balance).toContainText('494 credits left');
  const tomorrow = `river (${addDays(platformDay(), 1)})`;
  await expect(section('Scheduled')).toContainText(tomorrow);
  expect(await fits(page)).toBe(true);

  // The same credits pay in the editor.
  await page.goto('/make');
  await expect(page.getByRole('region', { name: 'AI credits' })).toContainText('494 credits left');

  // Once listed, new puzzles wait for review.
  await list(page.request, slug);
  await page.goto(at);
  await panel().getByRole('button', { name: 'Make puzzles' }).click();
  await expect(ask.getByLabel(/What should they be like/)).toHaveValue('Nature words');
  await expect(ask).toContainText('once a moderator approves them');
  await ask.getByRole('button', { name: '7', exact: true }).click();
  await ask.getByRole('button', { name: 'Make 7 puzzles' }).click();
  await expect(section('Scheduled').getByText('In review').first()).toBeVisible({
    timeout: 20_000,
  });
  await panel().getByRole('button', { name: 'Stop' }).click();
  await expect(panel().getByText('You stopped this')).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('explains errors, failures, and spent credits @phone', async () => {
  const { slug } = await release(page, { 'game.tsx': WORDS });
  await s.subscribe(page.request, 'max');
  const renewsAt = Date.now() + 3 * 3600_000;
  const credits = { left: 200, month: 500, today: 150, day: 150, renewsAt };
  let answer: MakerGeneration | null = null;
  await page.route('**/api/games/*/generate', (r) => {
    if (!answer) return r.fulfill({ status: 500, json: { error: 'Busy now' } });
    if (r.request().method() === 'POST')
      return r.fulfill({ status: 429, json: { error: 'Too many requests are waiting.' } });
    return r.fulfill({ json: answer });
  });
  await page.goto(`/boards/${slug}/content`);
  await expect(panel().getByText('Busy now')).toBeVisible();
  answer = {
    ai: { enabled: true, spent: false, renewsAt, credits },
    most: 7,
    needsExample: false,
    reviewed: false,
    prompt: '',
    requests: [
      {
        id: 1,
        game: slug,
        name: 'Word of the Day',
        kind: 'model',
        span: 'day',
        count: 3,
        made: 0,
        ceiling: 0,
        spent: 0,
        credits: 0,
        held: 0,
        status: 'stopped',
        active: false,
        error: 'Stopped after 2 failures in a row. Too easy',
        failed: 2,
        failures: ['Too easy', 'Too long'].map((error) => ({ day: '2027-01-04', error })),
        from: null,
        to: null,
        at: Date.now(),
      },
    ],
  };
  await panel().getByRole('button', { name: 'Try again' }).click();
  await panel().getByText('Failures', { exact: true }).click();
  await expect(panel().getByText(/Too long/)).toBeVisible();
  expect(await fits(page)).toBe(true);

  await panel().getByRole('button', { name: 'Make puzzles' }).click();
  const ask = page.getByRole('dialog');
  await ask.getByText('Give an example to follow').click();
  await ask.getByLabel('Example').fill('{');
  await ask.getByRole('button', { name: 'Make 3 puzzles' }).click();
  await expect(ask.getByRole('alert')).toContainText("That JSON isn't valid");
  await ask.getByLabel('Example').fill('stone');
  await ask.getByRole('button', { name: 'Make 3 puzzles' }).click();
  await expect(ask.getByRole('alert')).toContainText('Too many requests');
  await ask.getByRole('button', { name: 'Cancel' }).click();

  answer = {
    ...answer,
    ai: { ...answer.ai, spent: true, share: true, credits: { ...credits, today: 0 } },
  };
  await page.reload();
  await expect(panel().getByText(/You've used today's 150 credits/)).toBeVisible();
  await expect(panel().getByRole('button', { name: 'Make puzzles' })).toHaveCount(0);
});

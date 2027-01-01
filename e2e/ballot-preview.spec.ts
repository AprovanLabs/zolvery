import { expect, test } from '@playwright/test';
import { cleanUp, draft, fits, maker } from './people';

test.afterEach(({ page }) => cleanUp(page));

const fixture = (board: string) => ({
  'game.tsx': `
  import { Board, Button, defineGame } from 'zolvery';
  export const game = defineGame({
    name: 'Trial',
    daily: {},
    setup: ({ dealt }) => ({ dealt, done: false }),
    moves: { enter(s) { s.done = true; } },
    end: (s) => (s.done ? { winners: [0], label: 'All done' } : null),
    boards: { today: { title: 'Favorites', period: 'day', ...${board} } },
  });
  export default function View({ state, move, myTurn }) {
    return <Board width={440}>
      {state.dealt.map((d, i) => <p key={i}>{d.entry.text}</p>)}
      {myTurn ? <Button primary onClick={() => move('enter')}>Enter</Button> : <p>Thanks</p>}
    </Board>;
  }`,
});

test('tries the ballot of the creative template in the editor @phone', async ({
  page,
  baseURL,
}) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (/\/boards\//.test(r.url())) sent.push(r.url());
  });
  await maker(page, baseURL!);
  await page.goto('/make');
  await page.getByRole('button', { name: /Creative game/ }).click();
  const game = page.frameLocator('iframe');
  await game.getByRole('textbox', { name: 'Your answer' }).fill('An answer of my own');
  await game.getByRole('button', { name: 'Submit' }).click();

  const ballot = page.getByRole('region', { name: 'Which answer is funniest?' });
  await expect(ballot.getByRole('article')).toHaveCount(2);
  await expect(ballot.getByRole('status')).toHaveText('1 of 3');
  await expect(ballot.getByRole('button', { name: /Options/ })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  const first = await ballot.getByRole('article').first().textContent();
  await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
  await expect(ballot.getByRole('status')).toHaveText('2 of 3');
  await ballot.getByRole('button', { name: 'Pick entry 2' }).click();
  await expect(ballot.getByRole('status')).toHaveText('3 of 3');
  await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
  await page.getByRole('button', { name: 'Judge again' }).click();
  await expect(ballot.getByRole('article').first()).toHaveText(first!);

  await page.getByRole('button', { name: 'See your entry in results' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'An answer of my own' })).toBeVisible();
  expect(sent).toEqual([]);
});

test('asks for examples when a ballot has none', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(page, fixture(`{ entry: () => 'Mine', votes: { style: 'pick' } }`));
  await page.goto(`/make/${d.id}`);
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Add at least 2 examples')).toBeVisible();
});

test('suggests more examples when they run short', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(
    page,
    fixture(`{ entry: () => 'Mine', examples: () => ['One', 'Two'], votes: { style: 'pick' } }`),
  );
  await page.goto(`/make/${d.id}`);
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Give each prompt 6 examples')).toBeVisible();
});

test('deals a maker their own entry in the next preview', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(
    page,
    fixture(`{ entry: () => ({ text: 'My fib' }),
      examples: () => [{ entry: { text: 'House fib' }, secret: 'x' }],
      votes: { style: 'play', unit: 'fooled' },
      deal: { count: 2, secret: () => 'hidden', judge: (s) => s.dealt.map(() => 1) } }`),
  );
  await page.goto(`/make/${d.id}`);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Enter' }).click();
  await page.getByRole('button', { name: 'Play your entry' }).click();
  await expect(game.getByText('My fib')).toBeVisible();
  await game.getByRole('button', { name: 'Enter' }).click();
  await page.getByRole('button', { name: 'What you played (1)' }).click();
  await expect(page.getByText('Fooled you')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByRole('button', { name: 'Enter' })).toBeVisible();
  await expect(game.getByText('My fib')).toHaveCount(0);
});

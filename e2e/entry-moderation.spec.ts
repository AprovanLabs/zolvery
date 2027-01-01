import { expect, type Page, test } from '@playwright/test';
import { platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { fits, pick } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const fixture = (name: string, more = '', board = '') =>
  s.custom(`
  import { Board, Button, defineGame } from 'zolvery';
  export const game = defineGame({
    name: '${name}',
    daily: {},
    setup: () => ({ done: false }),
    moves: { enter(s) { s.done = true; } },
    end: (s) => (s.done ? { winners: [0], label: 'All done' } : null),
    boards: { today: { title: 'Favorites', period: 'day', prompt: () => 'A windy cliff',
      entry: () => 'The gulls hold still', ${board}
      votes: { style: 'rate', labels: ['Meh', 'Fine', 'Great'], ask: 'How is this line?', ${more} } } },
  });
  export default function View({ move, myTurn }) {
    return <Board width={440}>
      {myTurn ? <Button primary onClick={() => move('enter')}>Enter</Button> : <p>Thanks</p>}
    </Board>;
  }`);

const signIn = async (page: Page, name: string) => {
  await page.context().clearCookies();
  await page.context().addCookies([await s.cookie(name)]);
};
const enter = async (page: Page, slug: string) => {
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('All done')).toBeVisible();
};
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

test('drops reported and blocked entries and withdraws an own one @phone', async ({
  page,
}, info) => {
  const slug = await fixture('Cliffs');
  const me = `ann-${info.project.name}`;
  await s.put(slug, 'today', 'mira', 'First line');
  await s.put(slug, 'today', 'theo', 'Second line');
  await signIn(page, me);
  await enter(page, slug);
  const ballot = page.getByRole('region', { name: 'How is this line?' });
  const card = ballot.getByRole('article');
  await expect(card).toContainText(/line/);
  const first = (await card.textContent())!.match(/(First|Second) line/)![0];

  await button(page, 'Options for entry 1').click();
  await button(page, /^Report entry/).click();
  await page.getByLabel('Personal information').check();
  await button(page, 'Send report').click();
  await expect(page.getByText("You won't see this entry again.")).toBeVisible();
  await button(page, 'Done').click();
  await expect(card).toContainText(/line/);
  await expect(card).not.toContainText(first);

  await button(page, 'Options for entry 1').click();
  await button(page, /^Block this author/).click();
  await button(page, 'Block').click();
  await expect(page.getByText('No entries to judge yet.')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await button(page, 'Options for your entry').click();
  await expect(button(page, /^Report/)).toHaveCount(0);
  await button(page, /^Withdraw entry/).click();
  await button(page, 'Withdraw').click();
  await expect(page.getByText('You withdrew your entry.')).toBeVisible();
  await expect(button(page, 'Share your entry')).toHaveCount(0);

  await page.goto(`${s.url}/account`);
  await expect(page.getByText('Named once results are out')).toBeVisible();
  await button(page, 'Unblock A player you blocked').click();
  await expect(page.getByText('A player you blocked')).toHaveCount(0);
});

test('blocks an example like any other entry', async ({ page }) => {
  const slug = await fixture('Coves', '', `examples: () => ['A line from the house'],`);
  await signIn(page, 'lena');
  await enter(page, slug);
  const ballot = page.getByRole('region', { name: 'How is this line?' });
  await expect(ballot.getByRole('article')).toContainText('A line from the house');
  await button(page, 'Options for entry 1').click();
  await button(page, /^Block this author/).click();
  await button(page, 'Block').click();
  await expect(page.getByText('No entries to judge yet.')).toBeVisible();
  await page.goto(`${s.url}/account`);
  await button(page, 'Unblock A player you blocked').click();
  await expect(page.getByText('A player you blocked')).toHaveCount(0);
});

test('withdraws an entry from results', async ({ page }) => {
  const slug = await fixture('Dunes');
  const day = s.finished(slug, 'today');
  await s.put(slug, 'today', 'ines', 'Sand in my shoes', { day });
  await s.put(slug, 'today', 'omar', 'Hills that walk', { day });
  await signIn(page, 'ines');
  await page.goto(`${s.url}/boards/${slug}`);
  await expect(page.getByText('Sand in my shoes')).toBeVisible();
  await button(page, 'Options for your entry').click();
  await button(page, /^Withdraw entry/).click();
  await button(page, 'Withdraw').click();
  await expect(page.getByText('Sand in my shoes')).toHaveCount(0);
  await expect(page.getByText('Hills that walk')).toBeVisible();
});

test('holds a reported entry until a moderator puts it back', async ({ page }) => {
  const slug = await fixture('Harbors');
  await s.put(slug, 'today', 'omar', 'A doubtful line');
  await s.report(slug, 'today', 'omar', ['r1', 'r2', 'r3']);
  await signIn(page, 'omar');
  await page.goto(`${s.url}/boards/${slug}?board=today&vote=1`);
  await expect(page.getByText('Your entry is on hold')).toBeVisible();
  await expect(button(page, 'Options for your entry')).toBeVisible();

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation`);
  const held = page.getByRole('listitem').filter({ hasText: 'A doubtful line' });
  await expect(held).toContainText('Held for review');
  await held.getByRole('button', { name: 'Put back' }).click();
  await expect(held).toHaveCount(0);

  await signIn(page, 'omar');
  await page.goto(`${s.url}/boards/${slug}?board=today&vote=1`);
  await expect(page.getByText('A doubtful line')).toBeVisible();
});

test('moderators review favorites, look over rounds, and pause a game @phone', async ({
  page,
}, info) => {
  const name = `Lighthouse ${info.project.name}`;
  const slug = await fixture(name, 'showcase: 5,');
  const day = s.finished(slug, 'today');
  for (const [i, who] of ['mira', 'theo'].entries())
    await s.put(slug, 'today', who, `Beam ${i}`, { day, prompt: 'A quiet pond' });
  for (const j of ['j1', 'j2']) await s.rate(slug, 'today', j, () => 3, 2, day);
  await s.put(slug, 'today', 'ines', 'Fog horn', { prompt: 'A windy cliff' });
  const shelf = async () =>
    (await (await page.request.get(`${s.url}/api/games/${slug}/boards/today/showcase`)).json())
      .entries.length;
  expect(await shelf()).toBe(0);

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation`);
  await page
    .getByRole('navigation', { name: 'Moderation areas' })
    .getByRole('link', { name: /Entries/ })
    .click();
  await expect(page).toHaveURL(/moderation\/entries/);
  const one = page.getByRole('article', { name: `mira's entry in ${name}` });
  const two = page.getByRole('article', { name: `theo's entry in ${name}` });
  await expect(one).toContainText('Beam 0');
  expect(await fits(page)).toBe(true);
  await one.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByText('Entry added to favorites')).toBeVisible();
  await two.getByRole('button', { name: 'Leave out' }).click();
  await expect(two).toHaveCount(0);
  expect(await shelf()).toBe(1);

  await button(page, 'By round').click();
  const game = page.getByRole('combobox', { name: 'Game' });
  if (await game.count()) await pick(game, slug);
  const now = page.getByRole('article', { name: "ines's entry" });
  await expect(now).toContainText('Fog horn');
  await expect(page.getByText('A windy cliff')).toBeVisible();
  await now.getByRole('button', { name: 'Hide' }).click();
  await expect(now).toContainText('Hidden');
  await now.getByRole('button', { name: 'Restore' }).click();
  await expect(now).not.toContainText('Hidden');

  // Judging runs 12 hours past the day, so the latest results may be two days back.
  const back = Math.round((Date.parse(platformDay()) - Date.parse(day)) / 86_400_000);
  for (let i = 0; i < back; i++) await button(page, 'Earlier').click();
  await expect(page.getByText('A quiet pond')).toBeVisible();
  const old = page.getByRole('article', { name: "theo's entry" });
  await old.getByRole('button', { name: 'Add to favorites' }).click();
  await expect(old).toContainText('Favorite');
  expect(await shelf()).toBe(2);
  expect(await fits(page)).toBe(true);

  const pause = page.getByRole('switch', { name: `Pause entries in ${name}` });
  await pause.click();
  await expect(pause).toBeChecked();
  await signIn(page, `bo-${info.project.name}`);
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await expect(page.getByText('Entries and judging are paused')).toBeVisible();
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByRole('region', { name: 'Entries are paused' })).toContainText(
    'Entries and judging are paused',
  );
  await expect(button(page, 'Share your entry')).toHaveCount(0);

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation/entries`);
  await button(page, 'By round').click();
  if (await game.count()) await pick(game, slug);
  await expect(pause).toBeChecked();
  await pause.click();
  await expect(pause).not.toBeChecked();
});

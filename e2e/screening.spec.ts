import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { type GameSummary, screeningCovers } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { boardsServer } from './boards-server';
import { fits, signIn as signInAs } from './people';

type Server = Awaited<ReturnType<typeof boardsServer>>;
let s: Server;
test.beforeEach(async () => {
  s = await boardsServer({ screened: true });
});
test.afterEach(() => s?.close());

const fixture = (name: string) =>
  s.custom(`
  import { useState } from 'react';
  import { Board, Button, defineGame, Field } from 'zolvery';
  export const game = defineGame({
    name: '${name}',
    daily: {},
    setup: () => ({ line: '' }),
    moves: { enter(s, line) { s.line = line; } },
    end: (s) => (s.line ? { winners: [0], label: 'All done' } : null),
    boards: { today: { title: 'Favorites', period: 'day', prompt: () => 'A windy cliff',
      entry: (s) => s.line,
      votes: { style: 'rate', labels: ['Meh', 'Fine', 'Great'], ask: 'How is this line?' } } },
  });
  export default function View({ move, myTurn }) {
    const [line, set] = useState('');
    return <Board width={440}>
      {myTurn ? <>
        <Field label="Your line" value={line} onChange={set} />
        <Button primary onClick={() => move('enter', line)}>Enter</Button>
      </> : <p>Thanks</p>}
    </Board>;
  }`);

const signIn = async (page: Page, name: string) => {
  await page.context().clearCookies();
  await page.context().addCookies([await s.cookie(name)]);
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const write = async (page: Page, line: string) => {
  const game = page.frameLocator('iframe');
  await game.getByLabel('Your line').fill(line);
  await game.getByRole('button', { name: 'Enter' }).click();
};
const held = (page: Page, who: string, game: string) =>
  page.getByRole('article', { name: `Held entry by ${who} in ${game}` });
const ballot = (slug: string) => `${s.url}/boards/${slug}?board=today&vote=1`;

test('refuses an entry, holds another, and lets a moderator decide @phone', async ({ page }) => {
  const slug = await fixture('Cliffs');
  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation/entries`);
  await expect(page.getByText('No entries held.')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await write(page, 'A snark too far');
  await expect(page.getByText("That can't be shared here")).toBeVisible();
  await write(page, 'Gulls grumble at the wind');
  await expect(page.getByText('Your entry is on hold')).toBeVisible();
  await expect(button(page, 'Options for your entry')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await s.enter(slug, 'bo', 'A forlorn evening');
  await s.enter(slug, 'cy', 'Grumble grumble');

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation`);
  const area = page
    .getByRole('navigation', { name: 'Moderation areas' })
    .getByRole('link', { name: /Entries/ });
  await expect(area).toContainText('3');
  await area.click();
  const list = page.getByRole('list', { name: 'Held entries' }).getByRole('article');
  await expect(list).toHaveCount(3);
  await expect(list.first()).toContainText('Possible self-harm');
  await expect(list.first()).toContainText('Urgent');
  await expect(list.first().getByRole('button', { name: 'Remove and hide player' })).toHaveCount(0);

  const ann = held(page, 'ann', 'Cliffs');
  await expect(ann).toContainText('Possible harassment');
  await expect(ann).toContainText('A windy cliff');
  await expect(ann).toContainText('Judging closes in');
  await ann.getByText('Scores').click();
  await expect(ann).toContainText('60%');
  expect(await fits(page)).toBe(true);

  await ann.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Entry removed')).toBeVisible();
  await expect(ann).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(ann).toBeVisible();
  await ann.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(ann).toHaveCount(0);

  const cy = held(page, 'cy', 'Cliffs');
  await cy.getByRole('button', { name: 'Remove and hide player' }).click();
  expect(await fits(page)).toBe(true);
  await cy.getByRole('button', { name: 'Cancel' }).click();
  await cy.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByText('Entry allowed')).toBeVisible();
  await expect(list).toHaveCount(1);

  await signIn(page, 'ann');
  await page.goto(ballot(slug));
  await expect(page.getByText('Your entry was removed because it may break the')).toContainText(
    'rules on harassment.',
  );
  await expect(page.getByRole('link', { name: 'rules', exact: true })).toHaveAttribute(
    'href',
    '/terms',
  );
  expect(await fits(page)).toBe(true);
  await signIn(page, 'bo');
  await page.goto(ballot(slug));
  await expect(page.getByText('call or text 988')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Find A Helpline' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await signIn(page, 'cy');
  await page.goto(ballot(slug));
  await expect(page.getByText('Grumble grumble')).toBeVisible();
});

test('keeps unchecked entries private and reports failures to moderators @phone', async ({
  page,
}) => {
  const slug = await fixture('Coves');
  await s.enter(slug, 'ann', 'An outage at sea');
  await signIn(page, 'ann');
  await page.goto(ballot(slug));
  await expect(page.getByText('Your entry will appear once it has been checked.')).toBeVisible();
  await button(page, 'Options for your entry').click();
  await page.getByRole('button', { name: /^Withdraw entry/ }).click();
  await button(page, 'Withdraw').click();
  await expect(page.getByText('You withdrew your entry.')).toBeVisible();

  await s.enter(slug, 'cy', 'Grumble');
  await s.enter(slug, 'bo', 'Another outage');
  await s.put(slug, 'today', 'dee', 'An old line', { day: s.finished(slug, 'today') });
  await s.hold(slug, 'dee');

  await signIn(page, 'mod');
  await page.route('**/api/screening', (r) => r.fulfill({ status: 503, json: { error: 'Busy' } }));
  await page.goto(`${s.url}/moderation/entries`);
  await expect(page.getByText('Busy')).toBeVisible();
  await page.unroute('**/api/screening');
  await button(page, 'Try again').click();
  await expect(page.getByText('1 entry waiting to be checked')).toBeVisible();
  await expect(page.getByText("The AI service isn't answering.")).toBeVisible();

  const cy = held(page, 'cy', 'Coves');
  await page.route('**/api/screening/*', (r) =>
    r.fulfill({ status: 409, json: { error: 'Someone already decided on that entry' } }),
  );
  await cy.getByRole('button', { name: 'Allow' }).click();
  await expect(cy.getByText('Someone already decided')).toBeVisible();
  await page.unroute('**/api/screening/*');
  await cy.getByRole('button', { name: 'Remove and hide player' }).click();
  await cy.getByRole('button', { name: 'Hide player' }).click();
  await expect(page.getByText('cy is hidden')).toBeVisible();

  const dee = held(page, 'dee', 'Coves');
  await expect(dee).toContainText('Judging has closed');
  expect(await fits(page)).toBe(true);
  await dee.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByText('Entry added to results')).toBeVisible();
  await expect(page.getByText('No entries held.')).toBeVisible();
});

test('screens boards without a style, caps spending, and tells players', async ({ page }) => {
  const slug = s.add('poem');
  await s.content(slug, 'Rain');
  await s.enter(slug, 'ann', 'Grumble in the rain');
  await signIn(page, 'ann');
  await page.goto(`${s.url}/boards/${slug}?board=crowd&vote=1`);
  await expect(page.getByText('Your entry is on hold')).toBeVisible();

  await page.goto(`${s.url}/privacy`);
  await expect(page.getByRole('heading', { name: 'Checking entries' })).toBeVisible();
  await expect(page.getByText('an AI model from Microsoft')).toBeVisible();

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation/entries`);
  await expect(held(page, 'ann', 'One Line')).toContainText('Voting closes in');
  await page.goto(`${s.url}/moderation/settings`);
  const budget = page.locator('section', {
    has: page.getByRole('heading', { name: 'Entry screening budget' }),
  });
  await expect(budget.locator('.kv', { hasText: 'Held in 30 days' })).toContainText('1');
  await budget.getByLabel('Screening cap in dollars').fill('0');
  await button(page, 'Set screening cap').click();
  await expect(budget.getByText('Cap updated')).toBeVisible();
  await s.enter(slug, 'bo', 'Puddles everywhere');
  await page.goto(`${s.url}/moderation/entries`);
  await expect(page.getByText("Today's screening budget is spent.")).toBeVisible();
  await page.getByRole('link', { name: 'raise the cap' }).click();
  await expect(page).toHaveURL(/moderation\/settings/);
});

test('a moderator relists one held game while screening is on @phone', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  const built: GameSummary[] = JSON.parse(readFileSync('dist/games/index.json', 'utf8'));
  const game = built.find(
    (g) => screeningCovers(g) && g.manifest.boards.some((b) => b.kind === 'votes'),
  );
  test.skip(!game, 'No game shows the public free text');
  const { slug, manifest } = game!;
  const full = await billingServer({
    ZOLVERY_FLAGS: 'zolvery-screening',
    ZOLVERY_AI_FAKE: '1',
    ZOLVERY_PUBLIC_CONTENT: 'limited',
  });
  const context = await browser.newContext({ baseURL: full.url, viewport: page.viewportSize() });
  const mod = await context.newPage();
  const open = async () => (await fetch(`${full.url}/api/games/${slug}`)).ok;
  try {
    await signInAs(mod.request, 'e2e-mod');
    await mod.goto('/moderation/catalog');
    await expect(mod.locator(`a[href="/play/${slug}"]`)).toContainText(
      'Can return with entry screening',
    );
    expect(await open()).toBe(false);
    expect(await fits(mod)).toBe(true);
    await button(mod, `Relist ${manifest.name}`).click();
    const ask = mod.getByRole('dialog', { name: 'Relist this game?' });
    await expect(ask).toContainText('New entries are screened');
    expect(await fits(mod)).toBe(true);
    await button(mod, 'Relist game').click();
    await expect(mod.getByText(`${manifest.name} is back in the catalog`)).toBeVisible();
    expect(await open()).toBe(true);

    await full.restart({ ZOLVERY_FLAGS: '' });
    expect(await open()).toBe(false);
    await mod.reload();
    await expect(mod.locator(`a[href="/play/${slug}"]`)).toContainText(
      "Players' entries can't be public for now",
    );
    await full.restart({});
    expect(await open()).toBe(true);
  } finally {
    await context.close();
    await full.close();
  }
});

import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  cleanUp,
  draft,
  fits,
  listable,
  maker,
  openPanel,
  release,
  signIn,
  source,
  unique,
} from './people';

test.afterEach(({ page }) => cleanUp(page));

const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });
const board = (p: Page) => p.frameLocator('.game-frame iframe');

async function tapOut(p: Page) {
  for (let i = 1; i <= 3; i++) {
    await board(p).getByRole('button', { name: 'Tap' }).click();
    if (i < 3) await expect(board(p).getByText(`Taps: ${i}`)).toBeVisible();
  }
}

test('shares a private game with a guest and takes it back @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  const author = await maker(page, baseURL!);
  const name = unique('Secret');
  const { slug } = await release(page, { 'game.tsx': source(name) });

  await page.goto(`/play/${slug}`);
  await expect(page.locator('.play-notice')).toContainText('Not reviewed');
  expect(await fits(page)).toBe(true);
  await button(page, 'Invite players').click();
  await button(page, 'Create invite link').click();
  const link = await page.getByLabel('Invite link').inputValue();

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const guest = await context.newPage();
  await guest.goto(`/play/${slug}`);
  await expect(guest.getByText('Game not found')).toBeVisible();
  await guest.goto(link);
  await expect(guest.getByText(`${author} invited you to play`)).toBeVisible();
  expect(await fits(guest)).toBe(true);
  const who = unique('gus');
  await guest.getByLabel('Your name').fill(who);
  await button(guest, 'Join game').click();
  await expect(guest.locator('.play-notice')).toContainText(`${author} shared this with you`);
  await openPanel(guest);
  await expect(button(guest, 'Report or block')).toBeVisible();
  await guest.goto('/');
  await expect(guest.getByRole('heading', { name: /Shared with you/ })).toBeVisible();
  await expect(guest.getByRole('link', { name: new RegExp(name) })).toBeVisible();

  await page.reload();
  await button(page, 'Invite players').click();
  await button(page, `Remove ${who}`).click();
  await expect(button(page, `Remove ${who}`)).toBeHidden();
  await guest.goto(link);
  await expect(guest.getByText("This invitation doesn't work")).toBeVisible();
  await button(page, 'Turn off link').click();
  await expect(button(page, 'Create invite link')).toBeVisible();
  await context.close();
});

test('submits a game and a reviewer lists it @phone', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  await maker(page, baseURL!);
  const name = unique('Reviewed');
  const d = await draft(page, listable(source(name)));

  await page.goto(`/make/${d.id}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await button(page, 'Submit for review').click();
  await expect(page).toHaveURL(new RegExp(`/review/submit/${d.id}`));
  await expect(button(page, 'Submit for review')).toBeDisabled();
  await tapOut(page);
  await expect(page.getByText('Recorded a match of 3 moves.')).toBeVisible();
  await expect(page.getByText('All 9 checks passed')).toBeVisible({ timeout: 20_000 });
  expect(await fits(page)).toBe(true);
  await page.getByLabel(/Note for the reviewer/).fill('My first game');
  await button(page, 'Submit for review').click();
  await expect(page.getByText('Submitted for review')).toBeVisible({ timeout: 20_000 });
  await page.goto('/make');
  await expect(page.getByText('Version 1: In review')).toBeVisible();

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const mod = await context.newPage();
  await signIn(mod.request, 'e2e-mod');
  await mod.goto('/moderation/reviews');
  await mod.getByRole('link', { name: new RegExp(name) }).click();
  await expect(mod.getByText('My first game')).toBeVisible();
  await expect(board(mod).getByText('Taps: 0')).toBeVisible();
  await expect(button(mod, 'Check layout again')).toBeVisible({ timeout: 20_000 });
  await expect(mod.getByText(/All \d{2,} checks passed/)).toBeVisible();
  expect(await fits(mod)).toBe(true);
  if ((mod.viewportSize()?.width ?? 0) > 900) {
    const width = () => mod.locator('.game-frame iframe').evaluate((f) => f.clientWidth);
    expect(await width()).toBe(360);
    await button(mod, 'Desktop').click();
    expect(await width()).toBeGreaterThan(700);
  }
  await button(mod, 'Playthrough').click();
  await button(mod, 'Step forward').click();
  await expect(board(mod).getByText('Taps: 1')).toBeVisible();
  await button(mod, 'Source').click();
  await expect(mod.locator('.rv-source pre')).toContainText('defineGame');
  await button(mod, 'Rules').click();
  await expect(mod.getByText('Tap three times.')).toBeVisible();

  await button(mod, 'Request changes').click();
  await expect(mod.getByRole('alert')).toContainText('Tell the maker why');
  const approve = button(mod, 'Approve and list');
  await expect(approve).toBeDisabled();
  for (const box of await mod.getByRole('checkbox').all()) await box.check();
  await approve.click();
  await expect(mod.locator('.rv-standing')).toContainText('Approved');

  await page.goto(`/make/${d.id}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Version 1 is in the public catalog.')).toBeVisible();
  await button(page, 'Unlist game').click();
  await page.getByRole('button', { name: 'Unlist', exact: true }).click();
  await expect(button(page, 'Invite players')).toBeVisible();
  await context.close();
});

const duel = (
  piece: string,
) => `import { Board, defineGame, Figure, Grid, Token, type ViewProps } from 'zolvery';
export const game = defineGame({
  name: '${unique('Duel')}',
  seats: 2,
  setup: () => ({ cells: [0, 1, -1, -1, -1, -1, -1, -1, -1] }),
  turn: (s) => s.cells.filter((c) => c >= 0).length % 2,
  moves: { put(s, i: number) { s.cells[i] = s.cells.filter((c) => c >= 0).length % 2; } },
  end: (s) => (s.cells.includes(-1) ? null : { winners: [0] }),
  bot: (s) => ['put', s.cells.indexOf(-1)],
});
export default function View({ state, move }: ViewProps<typeof game>) {
  return (
    <Board accent="sky">
      <Grid columns={3} look="framed" cell={(i) => (state.cells[i] < 0 ? null : ${piece})} onCell={(i) => move('put', i)} />
    </Board>
  );
}`;

async function layoutOf(page: Page, files: Record<string, string>) {
  const d = await draft(page, files);
  await page.goto(`/review/submit/${d.id}`);
  await expect(button(page, 'Check layout again')).toBeVisible({ timeout: 20_000 });
  return page.locator('.rv-findings');
}

test('passes the layout of the example game and tells figures apart', async ({ page, baseURL }) => {
  test.slow();
  await maker(page, baseURL!);
  const example = readFileSync('packages/kit/src/maker/example/game.tsx', 'utf8');
  const passed = /All \d+ checks passed/;
  await expect(await layoutOf(page, { ...listable(''), 'game.tsx': example })).toContainText(
    passed,
  );
  const same = await layoutOf(
    page,
    listable(duel('<Figure name="cat" seat={state.cells[i]} color="#c00" />')),
  );
  await expect(same).toContainText('pieces look the same');
  const apart = duel(
    `<>
      <Figure name={state.cells[i] ? 'cat' : 'fish'} seat={state.cells[i]} color="#c00" />
      <Token marked seat={state.cells[i]} color="#c00" />
    </>`,
  );
  await expect(await layoutOf(page, listable(apart))).toContainText(passed);
});

test('finds layout problems', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const code = `import { defineGame, Grid, Seats, Token, type ViewProps } from 'zolvery';
export const game = defineGame({
  name: '${unique('Broken')}',
  seats: 2,
  setup: () => ({ cells: [0, 1, -1, -1, -1, -1, -1, -1, -1] }),
  turn: (s) => s.cells.filter((c) => c >= 0).length % 2,
  moves: { put(s, i: number) { s.cells[i] = s.cells.filter((c) => c >= 0).length % 2; } },
  end: (s) => (s.cells.includes(-1) ? null : { winners: [0] }),
  bot: (s) => ['put', s.cells.indexOf(-1)],
});
export default function View({ state, move, seats }: ViewProps<typeof game>) {
  return (
    <div style={{ width: 600 }}>
      <Seats />
      <p>{seats[1].name} waits. Ask {seats[1].name}.</p>
      <p style={{ color: '#eee' }}>Faint words</p>
      <div style={{ height: 40 * state.cells.filter((c) => c >= 0).length }} />
      <button type="button" style={{ width: 10, height: 10, padding: 0 }} />
      <div style={{ width: 30, overflow: 'hidden' }}>
        <Grid columns={3} cell={(i) => (state.cells[i] < 0 ? null : <Token seat={state.cells[i]} color="#c00" />)} onCell={(i) => move('put', i)} />
      </div>
    </div>
  );
}`;
  const d = await draft(page, listable(code));
  await page.goto(`/review/submit/${d.id}`);
  const found = page.locator('.rv-findings');
  await expect(found).toContainText('is only', { timeout: 20_000 });
  await expect(found).toContainText('Phone, start: Content runs');
  await expect(found).toContainText('hard to tap');
  await expect(found).toContainText('without a label');
  await expect(found).toContainText('Faint words');
  await expect(found).toContainText('pieces look the same');
  await expect(found).toContainText('The layout moved on');
  await expect(found).toContainText('is named 2 times');
});

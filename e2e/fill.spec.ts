import { expect, type Locator, test } from '@playwright/test';
import { cleanUp, maker, release, unique } from './people';

const fixture = (name: string, board: string) => `
import { Board, Button, defineGame, Grid, Hand, refuse, Status } from 'zolvery';

export const game = defineGame({
  name: '${name}',
  setup: () => ({ n: 0 }),
  moves: {
    add(s) { s.n++; },
    no() { refuse('Not that one'); },
  },
  end: (s) => (s.n >= 3 ? { winners: [0] } : null),
});

export default function View({ state, move }) {
  return <Board width={360} ${board}>
    <Grid columns={4} rows={3} maxCell={60} label="Field" onCell={() => move('add')}
      cell={(i) => ({ label: 'cell ' + i, content: i === state.n ? 'x' : null })} />
    <Status>Moves: {state.n}</Status>
    <Hand cards={['AS', 'KH', '7D']} label="Hand" onPlay={() => move('no')} />
    <Button onClick={() => move('add')}>Go</Button>
  </Board>;
}`;

const width = async (l: Locator) => (await l.boundingBox())!.width;

test.afterEach(({ page }) => cleanUp(page));

test('a new board grows to fill the screen @phone', async ({ page, baseURL, isMobile }) => {
  await maker(page, baseURL!);
  const { slug } = await release(page, { 'game.tsx': fixture(unique('Fill'), 'accent="sea"') });
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/play/${slug}?mode=local`);
  const frame = page.locator('.game-frame[data-ready][data-fill]');
  await expect(frame).toBeVisible();
  const game = page.frameLocator('iframe');
  const field = game.locator('.z-cells');
  const card = game.locator('.z-hand .z-card').first();

  await expect.poll(() => width(field)).toBeGreaterThan(280);
  expect(await width(card)).toBeGreaterThan(isMobile ? 72 : 84);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  expect(await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

  // Play leaves the size alone, and a refusal floats over the game.
  const grown = await width(field);
  await game.getByRole('button', { name: 'Go' }).click();
  await expect(game.getByText('Moves: 1')).toBeVisible();
  expect(await width(field)).toBe(grown);
  await card.click();
  await expect(page.getByText('Not that one')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);

  if (!isMobile) {
    await page.setViewportSize({ width: 1280, height: 560 });
    await expect.poll(() => width(field)).toBeLessThan(grown);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(() => width(field)).toBeGreaterThan(grown - 4);
  }

  await game.getByRole('button', { name: 'Go' }).click();
  await expect(game.getByText('Moves: 2')).toBeVisible();
  await game.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
});

test('a board can opt out', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await release(page, {
    'game.tsx': fixture(unique('Still'), 'accent="sea" fill={false}'),
  });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(page.locator('.game-frame[data-fill]')).toHaveCount(0);
  expect(await width(page.frameLocator('iframe').locator('.z-cells'))).toBeLessThan(260);
});

test('hex boards, points boards, and racks grow and fit @phone', async ({
  page,
  baseURL,
  isMobile,
}) => {
  await maker(page, baseURL!);
  const { slug } = await release(page, {
    'game.tsx': `
import { Board, defineGame, Grid, Hand, hexGrid, MAHJONG_FACES, Status } from 'zolvery';
const H = hexGrid(2);
export const game = defineGame({
  name: '${unique('Shapes')}',
  setup: () => ({ n: 0 }),
  moves: { add(s) { s.n++; } },
});
export default function View({ state, move }) {
  const cell = (i) => ({ label: 'cell ' + i });
  const add = () => move('add');
  return <Board width={400} accent="sand">
    <Grid hex={H} look="pegs" maxCell={44} label="Hexes" onCell={add} cell={cell} />
    <Grid columns={6} rows={3} points maxCell={44} label="Points" onCell={add} cell={cell} />
    <Status>Moves: {state.n}</Status>
    <Hand cards={['1d', '5b', '9c', '1w']} faces={MAHJONG_FACES} layout="rack" confirm label="Rack" onPlay={add} />
  </Board>;
}`,
  });
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready][data-fill]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hexes = game.getByRole('group', { name: 'Hexes' });
  const points = game.getByRole('group', { name: 'Points' });
  // Ungrown, neither board is wider than 280px.
  for (const board of [hexes, points]) await expect.poll(() => width(board)).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  expect(await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

  await hexes.getByRole('button').first().click();
  await expect(game.getByText('Moves: 1')).toBeVisible();
  await points.getByRole('button').first().click();
  await expect(game.getByText('Moves: 2')).toBeVisible();

  const tile = game.getByRole('group', { name: 'Rack' }).getByRole('button').first();
  expect(await width(tile)).toBeGreaterThan(64);
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await tile.click();
  await expect(game.getByText('Moves: 3')).toBeVisible();
});

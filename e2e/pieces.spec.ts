import { expect, test } from '@playwright/test';
import { cleanUp, maker, publish, unique } from './people';

const fixture = (name: string) => `
import { Badge, Board, defineGame, Figure, Grid, Heading, Meter, Panel, Row, Scorecard, Stat, Stats, Tile, Token } from 'zolvery';

export const game = defineGame({
  name: '${name}',
  setup: () => ({ n: 0, at: -1 }),
  moves: {
    add(s, i) { s.n++; s.at = i; },
  },
  end: (s) => (s.n >= 9 ? { winners: [0] } : null),
});

export default function View({ state, move }) {
  return <Board accent="leaf" width={480}>
    <Heading kicker="Round 1">Pick a flower</Heading>
    <Stats>
      <Stat label="Picked" value={state.n} figure="flower" />
      <Stat label="Goal" value={9} tone="good" />
    </Stats>
    <Meter label="Progress" value={state.n} max={9} />
    <div style={{ padding: 8 }}>
      <Grid columns={5} rows={3} look="framed" label="Wrapped"
        clues={{ right: [1, { content: 2, tone: 'good' }, 3], bottom: [1, 2, 3, 4, 5] }}
        onCell={(i) => move('add', i)}
        cell={(i) => ({ label: 'cell ' + i, last: i === state.at, empty: i === 14, content: i === state.at ? <Figure name="flower" /> : i === 0 ? <Token shape="glyph" color="rgb(255, 0, 0)">★</Token> : i === 1 ? <Token shape="glyph">★</Token> : i === 2 ? <Token seat={1} marked /> : null })} />
    </div>
    <Panel title="Shop" aside={<Badge tone="accent">Open</Badge>}>
      <Row>
        <Tile figure="gem" caption="3 coins" onClick={() => move('add', 5)}>Gem</Tile>
        <Tile empty>Free</Tile>
      </Row>
      <Scorecard rows={[{ label: 'Bonus', value: 4, onClick: () => move('add', 6) }, { label: 'Total', value: state.n, total: true }]} />
    </Panel>
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

test('shared pieces work and a wrapped grid keeps its width @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': fixture(unique('Pieces')) });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');

  const board = game.getByRole('group', { name: 'Wrapped' });
  const box = (await board.boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

  const color = (i: number) =>
    game
      .getByRole('button', { name: `cell ${i}`, exact: true })
      .locator('.z-token')
      .evaluate((el) => getComputedStyle(el).color);
  expect(await color(0)).toBe('rgb(255, 0, 0)');
  expect(await color(1)).toBe('rgb(22, 22, 22)');

  await game.getByRole('button', { name: 'cell 7' }).click();
  await expect(game.getByRole('img', { name: 'Progress: 1 of 9' })).toBeVisible();
  await game.getByRole('button', { name: /Gem/ }).click();
  await expect(game.getByRole('img', { name: 'Progress: 2 of 9' })).toBeVisible();
  await game.getByRole('button', { name: /Bonus/ }).click();
  await expect(game.getByRole('img', { name: 'Progress: 3 of 9' })).toBeVisible();
  expect(errors).toEqual([]);
});

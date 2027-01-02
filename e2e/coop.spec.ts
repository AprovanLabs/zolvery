import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { choose, fits, gameAction, player, startGame } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const crew = (seats: string) => `
import { Board, Button, coopResult, defineGame, Seats } from 'zolvery';
export const game = defineGame({
  name: 'Crew',
  seats: ${seats},
  coop: true,
  setup: ({ seats }) => ({ seats, turn: 0, n: 0, end: '' }),
  turn: (s) => s.turn,
  moves: {
    go(s) { s.n++; s.turn = (s.turn + 1) % s.seats; },
    end(s, how) { s.end = how; },
  },
  end: (s) => (s.end ? coopResult(s.seats, s.end === 'win') : s.n > 20 ? { winners: [] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  return <Board><Seats /><p>Moved {state.n}</p>
    <Button disabled={!myTurn} onClick={() => move('go')}>Go</Button>
    <Button disabled={!myTurn} onClick={() => move('end', 'win')}>Win</Button>
    <Button disabled={!myTurn} onClick={() => move('end', 'lose')}>Lose</Button></Board>;
}`;

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const press = (p: Page, name: string) =>
  p.frameLocator('iframe').getByRole('button', { name, exact: true }).click();
const said = (p: Page) => p.locator('.play-result strong');
const option = (p: Page, label: string) => p.locator('.options').getByLabel(label, { exact: true });

test('sets up teammates and shares one outcome @phone', async ({ page }) => {
  await page.goto(`${s.url}/play/${await s.custom(crew('[1, 3]'))}`);
  await expect(page.locator('.entry')).toBeVisible();
  await expect(option(page, 'Teammate skill')).toHaveCount(0);

  await choose(page, 'Players', '2');
  await expect(option(page, 'Teammate')).toBeVisible();
  await expect(option(page, 'Opponent')).toHaveCount(0);
  await expect(option(page, 'Difficulty')).toHaveCount(0);
  await choose(page, 'Teammate skill', 'hard');
  expect(await fits(page)).toBe(true);
  await startGame(page);
  await press(page, 'Go');
  await expect(page.frameLocator('iframe').getByText('Moved 2')).toBeVisible({ timeout: 15_000 });
  await press(page, 'Win');
  await expect(said(page)).toHaveText('You won together');
  await button(page, 'Play again').click();
  await press(page, 'Lose');
  await expect(said(page)).toHaveText('You lost together');
});

test('ends a shared game at a table', async ({ page, browser }) => {
  const slug = await s.custom(crew('2'));
  const ada = await player(s, browser, page, 'Ada');
  const bo = await player(s, browser, page, 'Bo');
  const post = async (p: Page, path: string, data: object = {}) =>
    (await p.request.post(`${s.url}/api${path}`, { data })).json();
  const t = await post(ada.page, '/tables', { game: slug, pace: 'unhurried' });
  await post(bo.page, `/tables/${t.id}/join`);
  for (const p of [ada.page, bo.page]) await p.goto(`${s.url}/table/${t.id}`);

  await press(ada.page, 'Win');
  for (const p of [ada.page, bo.page]) {
    await expect(said(p)).toHaveText('You won together');
    await expect(button(p, 'Rematch')).toHaveCount(0);
  }
  await button(ada.page, 'Play again').click();
  await expect(bo.page.getByText(`${ada.name} wants to play again.`)).toBeVisible();
  await button(bo.page, 'Play again').click();

  await (await gameAction(ada.page, 'Forfeit')).click();
  const ask = ada.page.getByRole('dialog');
  await expect(ask).toContainText('The game ends now for everyone at the table.');
  await ask.getByRole('button', { name: 'Forfeit' }).click();
  await expect(said(bo.page)).toHaveText(`${ada.name} forfeited`);
  await ada.page.context().close();
  await bo.page.context().close();
});

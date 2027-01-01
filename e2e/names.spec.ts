import { expect, test } from '@playwright/test';
import { boardsServer } from './boards-server';

const game = (seats: string) => `
import { Board, Button, defineGame, Scorecard, Seats, SeatTag, Status, Trick, useTable } from 'zolvery';
export const game = defineGame({
  name: 'Names',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => (s.n + 1) % 2,
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 9 ? { winners: [0] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  const t = useTable();
  return <Board width={420}>
    ${seats}
    <SeatTag seat={1}>{t.name(1)} +3</SeatTag>
    <Trick plays={[{ seat: 1, card: 'AS' }]} />
    <Scorecard columns={[t.name(0), t.name(1)]} rows={[{ label: 'Round', value: [1, 2] }]} />
    <Status>{myTurn ? t.name(1) + ' took 8. ' + t.name(1) + ' wins 4. Give one to ' + t.them(1) + '.' : t.waiting}</Status>
    {myTurn && <Button primary onClick={() => move('go')}>Go {state.n}</Button>}
  </Board>;
}`;

test('seats name players once @phone', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(game('<Seats />'));
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const view = page.frameLocator('iframe');
    await expect(view.getByRole('status')).toHaveText('Bot took 8 and wins 4. Give one to them.');
    await expect(view.locator('.z-seats')).toContainText('Bot');
    await expect(view.locator('.z-seats .z-mark')).toHaveCount(2);
    await expect(view.getByRole('img', { name: 'Bot +3' })).toHaveText('+3');
    await expect(view.locator('.z-scorecard').getByRole('img', { name: 'Bot' })).toBeVisible();
    await expect(view.getByLabel('Bot: Ace of spades', { exact: false })).toBeVisible();
    // Once in the seats and once in the status line.
    expect((await view.locator('.z-board').innerText()).split('Bot')).toHaveLength(3);
  } finally {
    await s.close();
  }
});

test('without seats, tags and tricks keep names', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(game(''));
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const view = page.frameLocator('iframe');
    await expect(view.locator('.z-tag')).toHaveText('Bot +3');
    await expect(view.locator('.z-play-name')).toHaveText('Bot');
    await expect(view.locator('.z-scorecard')).toContainText('Bot');
  } finally {
    await s.close();
  }
});

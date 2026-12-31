import { expect, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { defaultSpeed } from './returning';

const REPLAY = `
import { Board, Button, defineGame, remember, replays, useReplay } from 'zolvery';
export const game = defineGame({
  name: 'Slow Finish',
  daily: {},
  setup: () => ({ plays: replays() }),
  moves: { go(s) { remember(s.plays, { seat: 0 }); } },
  end: (s) => (s.plays.count ? { winners: [0], label: 'Finished' } : null),
});
export default function View({ state, move, myTurn, result }) {
  const show = useReplay(state.plays, () => ({ time: 30 }));
  return <Board width={440}>
    <p>{show.busy ? 'Rolling' : result ? 'Landed' : 'Ready'}</p>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
    {show.busy && <Button onClick={show.skip}>Skip</Button>}
  </Board>;
}`;

const BEAT = `
import { Board, Button, defineGame, Status, useBeat } from 'zolvery';
export const game = defineGame({
  name: 'Last Word',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 2,
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 2 ? { winners: [1] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn, result }) {
  const beat = useBeat(state, (was, now) => (now.n === 2 ? { by: 1, text: 'The last word.', long: true } : null));
  return <Board width={440}>
    <Status beat={beat}>{result ? 'All told' : 'Your move'}</Status>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
  </Board>;
}`;

test('holds the result back until the last play is shown', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(REPLAY);
    await page.context().addCookies([await s.cookie('ada')]);
    await page.goto(`${s.url}/play/${slug}?mode=daily`);
    const game = page.frameLocator('iframe');
    const result = page.locator('.play-result');
    await game.getByRole('button', { name: 'Go' }).click();
    await expect(game.getByText('Rolling')).toBeVisible();
    // Longer than the page waits for a view that never answers.
    await page.waitForTimeout(1500);
    await expect(result).toHaveCount(0);
    await game.getByRole('button', { name: 'Skip' }).click();
    await expect(result).toContainText('Finished');

    await page.reload();
    await expect(game.getByText('Landed')).toBeVisible();
    await expect(result).toContainText('Finished');
  } finally {
    await s.close();
  }
});

test('holds the result back while the last beat is told', async ({ page, context }) => {
  const s = await boardsServer();
  try {
    await defaultSpeed(context);
    const slug = await s.custom(BEAT);
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const result = page.locator('.play-result');
    await game.getByRole('button', { name: 'Go' }).click();
    await expect(status).toContainText('The last word.', { timeout: 10_000 });
    expect(await result.count()).toBe(0);
    await expect(result).toBeVisible({ timeout: 10_000 });
    await expect(status).toHaveText('All told', { timeout: 500 });
  } finally {
    await s.close();
  }
});

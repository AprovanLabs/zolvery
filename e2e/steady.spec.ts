import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { choose, closePanel, openPanel, signIn, startGame, toSetup, unique } from './people';
import { defaultSpeed } from './returning';

const SOURCE = `
import { Board, Button, Controls, Council, defineGame, RoleHeader, Roster, Steady, useBeat, useStanceBeat, useTable } from 'zolvery';
export const game = defineGame({
  name: 'Steady',
  seats: 3,
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 3,
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 9 ? { winners: [0] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn, result }) {
  const table = useTable();
  const stance = useStanceBeat();
  const beat = useBeat(state, (was, now, { by }) => (by === 0 ? null : stance(by, { kind: 'suspect', target: 0 })));
  const over = !!result && !beat.busy;
  const active = myTurn && !beat.busy;
  return <Board accent="sea" width={600}>
    <Council head={<RoleHeader title={over ? 'Finished' : 'Move ' + state.n} prompt={active ? 'Go on.' : 'Wait for the others to take their turns around the table.'} news={state.n ? 'Someone went.' : 'Nobody has gone yet, so there is a little more to say here.'} beat={beat} active={active} />}>
      <Roster beat={beat} seat={(i) => ({ note: state.n % 2 ? 'A note' : '' })} />
      <Controls>{active && <Button primary onClick={() => move('go')}>Go</Button>}</Controls>
      <Steady><p>{state.n % 2 ? 'One line' : 'One line'}</p>{state.n % 2 === 0 && <p>Another line</p>}</Steady>
      <p data-below>{table.name(0)}: move {state.n}</p>
    </Council>
  </Board>;
}`;

const below = (game: FrameLocator) =>
  game.locator('[data-below]').evaluate((el) => Math.round(el.getBoundingClientRect().top));
const speedOf = (page: Page, speed: string) =>
  page.getByLabel('Computer speed', { exact: true }).locator(`[data-value="${speed}"]`);

test('tells bot moves without moving the layout, and remembers a faster pace @phone', async ({
  page,
  context,
}) => {
  const s = await boardsServer();
  try {
    await defaultSpeed(context);
    const slug = await s.custom(SOURCE);
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = page.frameLocator('iframe');
    const go = game.getByRole('button', { name: 'Go' });
    await expect(go).toBeVisible();
    await page.waitForTimeout(500);
    const y = await below(game);

    await go.click();
    await expect(game.locator('[data-below]')).toHaveText('You: move 1');
    expect(await below(game)).toBe(y);
    await expect(game.getByRole('status')).toHaveText('Bot 1 suspects you.');
    await expect(game.locator('.z-roster-seat[data-acted]')).toContainText('Bot 1');
    await expect(game.locator('.z-roster-seat[data-hit]')).toContainText('Suspected');
    expect(await below(game)).toBe(y);
    await expect(go).toBeVisible({ timeout: 10_000 });
    expect(await below(game)).toBe(y);

    await openPanel(page);
    await expect(speedOf(page, 'relaxed')).toHaveAttribute('aria-pressed', 'true');
    await choose(page, 'Computer speed', 'fast');
    await closePanel(page);
    await go.click();
    await expect(game.locator('[data-below]')).toHaveText('You: move 6');
    await expect(go).toBeVisible();
    await expect(game.locator('[data-beat]')).toHaveCount(0);

    await page.reload();
    await expect(go).toBeVisible();
    await toSetup(page);
    await expect(speedOf(page, 'fast')).toHaveAttribute('aria-pressed', 'true');
    await choose(page, 'Computer speed', 'brisk');
    await startGame(page);
    await go.click();
    await expect(game.getByRole('status')).toHaveText('Bot 1 suspects you.');
  } finally {
    await s.close();
  }
});

test('shows each bot move at an online table', async ({ page, context }) => {
  await defaultSpeed(context);
  await signIn(page.request, unique('ada'));
  await page.goto('/play/crossed-beacons?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Computer speed', 'brisk');
  await page.getByRole('button', { name: /^Start with/ }).click();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(status).toHaveText('Choose a square to search.', { timeout: 15_000 });
  const cell = game.locator('[data-cell]:not([aria-disabled]):not(.cb-hit)').first();
  await cell.click();
  await game.locator('.z-controls button[data-primary]').click();
  await expect(game.locator('.z-beat-who', { hasText: /^Bot/ })).toBeVisible({ timeout: 10_000 });
  await expect(status).toHaveText('Choose a square to search.', { timeout: 15_000 });
  expect(await game.locator('.cb-hit').count()).toBeGreaterThanOrEqual(4);
  await openPanel(page);
  await expect(speedOf(page, 'brisk')).toHaveAttribute('aria-pressed', 'true');
});

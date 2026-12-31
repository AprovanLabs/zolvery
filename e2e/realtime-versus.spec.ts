import { expect, test } from '@playwright/test';
import { cleanUp, draft, maker } from './people';
import { begin, frameOf } from './realtime';

const DUEL = `
import { Board, defineGame, leaders, Playfield, readPad, toPad, useRealtime } from 'zolvery';
export const game = defineGame({
  name: 'Duel',
  seats: [2, 3],
  setup: ({ seats }) => ({ x: Array(seats).fill(0) }),
  moves: {},
  realtime: {
    rate: 30,
    maxSteps: 600,
    tick(s, inputs) { s.x = s.x.map((x, i) => x + (readPad(inputs[i]).held ? 4 : 0)); },
    bot: (s, { random }) => toPad({ held: random.next() < 0.5 }),
  },
  end: (s) => (Math.max(...s.x) >= 120 ? { winners: leaders(s.x) } : null),
});
export default function View() {
  const run = useRealtime();
  return <Board width={960}>
    <p>Score {run.state.x[0]}</p>
    <Playfield width={400} height={200} label="Field" controls="hold" button="Push" onInput={run.input} />
  </Board>;
}`;

test('previews and checks a real-time game for several players in the editor', async ({
  page,
  baseURL,
}) => {
  await maker(page, baseURL!);
  try {
    const { id } = await draft(page, { 'game.tsx': DUEL });
    await page.goto(`/make/${id}`);
    await begin(page);
    await page.keyboard.down(' ');
    await expect(frameOf(page).getByText(/Score [1-9]/)).toBeVisible();
    await page.keyboard.up(' ');
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByText(/\d+ steps match/)).toBeVisible({ timeout: 15_000 });
  } finally {
    await cleanUp(page);
  }
});

test('asks visitors to sign in before hosting a real-time game', async ({ page }) => {
  await page.goto('/play/paddle-rally?mode=online');
  await expect(page.getByRole('link', { name: 'Sign in to host' })).toBeVisible();
});

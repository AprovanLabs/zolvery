import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';

const SOURCE = `
import { Board, Button, defineGame, useReveal } from 'zolvery';
export const game = defineGame({
  name: 'Hurry',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 2,
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 20 ? { winners: [0] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  const shown = useReveal(state.n, 0, 1235);
  return <Board>
    <p>Shown {shown}</p>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
  </Board>;
}`;

type Watched = Window & { waits: number[] };
const waits = () => (window as unknown as Watched).waits;

/** Plays a turn and returns the pauses the host and the view asked for. */
async function pauses(page: Page, url: string) {
  await page.goto(url);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Go' }).click();
  await expect(game.getByText('Shown 2')).toBeVisible();
  return {
    host: await page.evaluate(waits),
    view: await game.locator('body').evaluate(waits),
  };
}

test('hurries play only on a development server', async ({ page, context }) => {
  await context.addInitScript(() => {
    const w = window as unknown as Watched;
    w.waits = [];
    const later = window.setTimeout.bind(window);
    w.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) => {
      w.waits.push(Math.round(ms ?? 0));
      return later(run, ms, ...rest);
    }) as typeof setTimeout;
  });
  const s = await boardsServer();
  try {
    // A match left open would resume, so each pass gets its own game.
    const url = async () => `${s.url}/play/${await s.custom(SOURCE)}?mode=local`;
    const hurried = await pauses(page, await url());
    expect(hurried.host).toContain(50);
    expect(hurried.host).not.toContain(450);
    expect(hurried.view).toContain(247);

    await page.route('**/api/session', async (r) => {
      const { dev, ...session } = await (await r.fetch()).json();
      expect(dev).toBe(true);
      await r.fulfill({ json: session });
    });
    const real = await pauses(page, await url());
    expect(real.host).toContain(450);
    expect(real.view).toContain(1235);
    expect(real.view).not.toContain(247);
  } finally {
    await s.close();
  }
});

import { expect, type Locator, type Page, test } from '@playwright/test';
import { cleanUp, maker, publish, unique } from './people';

const fixture = (name: string) => `
import { Board, Button, Controls, decodeDrawing, defineGame, DrawingView, encodeDrawing, isBlankDrawing, readDrawing, refuse, SketchPad, useSketchPad } from 'zolvery';

const LIMITS = { size: 600 };
const SAMPLE = encodeDrawing({ width: 320, height: 320, strokes: [{ points: [80, 240, 160, 80, 240, 240] }] });
export const game = defineGame({
  name: '${name}',
  setup: () => ({ kept: [], pings: 0 }),
  moves: {
    ping(s) { s.pings++; },
    keep(s, d) {
      const drawing = readDrawing(d, LIMITS);
      if (isBlankDrawing(drawing)) refuse('Draw something first');
      s.kept.push(drawing);
    },
  },
  end: (s) => (s.kept.length >= 3 ? { winners: [0] } : null),
  bot: () => ['keep', SAMPLE],
});

export default function View({ state, move, myTurn }) {
  const pad = useSketchPad({ ...LIMITS, key: state.kept.length });
  const last = state.kept[state.kept.length - 1];
  return <Board accent="clay">
    <p>Round {state.kept.length + 1}, pings {state.pings}</p>
    <SketchPad pad={pad} hint="Draw here" locked={!myTurn} />
    <Controls>
      <Button onClick={() => move('ping')}>Ping</Button>
      <Button primary disabled={pad.empty} onClick={() => move('keep', pad.take())}>Keep</Button>
    </Controls>
    {last && <DrawingView drawing={last} label={'Kept ' + decodeDrawing(last).strokes.map((s) => (s.thick ? 'thick' : 'thin')).join(' ')} />}
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

async function drag(page: Page, pad: Locator, path: [number, number][], steps = 4) {
  const b = (await pad.boundingBox())!;
  const at = ([x, y]: [number, number]) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(path[0]));
  await page.mouse.down();
  for (const p of path.slice(1)) await page.mouse.move(...at(p), { steps });
  await page.mouse.up();
}

test('the sketch pad draws, undoes, and sends a drawing @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': fixture(unique('Sketch')) });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const pad = game.getByRole('application', { name: /Drawing pad/ });
  const ink = pad.locator('path:not(:last-of-type)');
  const button = (name: string) => game.getByRole('button', { name, exact: true });

  await expect(game.getByText('Draw here')).toBeVisible();
  await expect(button('Keep')).toBeDisabled();
  await expect(button('Keep')).toBeInViewport();
  const box = (await pad.boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThan(2);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

  await drag(page, pad, [
    [0.2, 0.2],
    [0.5, 0.3],
    [0.8, 0.2],
  ]);
  await expect(ink).toHaveCount(1);
  await expect(game.getByText('Draw here')).toBeHidden();
  // The line lands where it was drawn.
  const drawn = (await ink.first().boundingBox())!;
  expect(Math.abs(drawn.x - (box.x + box.width * 0.2))).toBeLessThan(4);

  await button('Thick line').click();
  await expect(button('Thick line')).toHaveAttribute('aria-pressed', 'true');
  await drag(page, pad, [
    [0.3, 0.6],
    [0.7, 0.7],
  ]);
  await expect(ink).toHaveCount(2);

  await button('Undo').click();
  await expect(ink).toHaveCount(1);
  await button('Clear').click();
  await expect(ink).toHaveCount(0);
  await button('Undo').click();
  await expect(ink).toHaveCount(1);

  // Another move in the same round leaves the drawing alone.
  await button('Ping').click();
  await expect(game.getByText('pings 1')).toBeVisible();
  await expect(ink).toHaveCount(1);

  await pad.focus();
  await page.keyboard.press('Space');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Space');
  await expect(ink).toHaveCount(2);

  await button('Keep').click();
  const kept = game.getByRole('img', { name: 'Kept thin thick' });
  await expect(kept.locator('path')).toHaveCount(2);
  await expect(game.getByText('Round 2')).toBeVisible();
  await expect(ink).toHaveCount(0);

  // Ink runs out within the limit, and what was drawn is still accepted.
  for (let k = 0; k < 12; k++) {
    if (await game.getByText(/Out of ink/).isVisible()) break;
    await drag(
      page,
      pad,
      Array.from({ length: 40 }, (_, i) => [0.05 + i * 0.023, i % 2 ? 0.2 : 0.8]),
      1,
    );
  }
  await expect(game.getByText(/Out of ink/)).toBeVisible();
  await button('Keep').click();
  await expect(game.getByText('Round 3')).toBeVisible();
  expect(errors).toEqual([]);
});

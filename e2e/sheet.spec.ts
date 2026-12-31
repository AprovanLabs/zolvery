import { expect, test } from '@playwright/test';
import { cleanUp, maker, publish, unique } from './people';
import { openSheet } from './sheet';

const fixture = (name: string) => `
import { AutoSwitch, Board, defineGame, Grid, onlySolution, SheetControls, SheetHeader, sheetPuzzle, solutions, useSheet } from 'zolvery';

function solve({ clues }) {
  const cells = [];
  return onlySolution(solutions({
    choices: () => (cells.length < clues.length ? [clues[cells.length]] : null),
    play: (c) => cells.push(c),
    undo: () => cells.pop(),
    answer: () => cells.slice(),
  }));
}

export const game = defineGame(sheetPuzzle({
  name: '${name}',
  description: 'Copy the clues.',
  make: (level, random) => ({ clues: [1, 1, 1, 2, 2, 2, 1, 2, random.int(1, 2)] }),
  solve,
  most: 2,
}));

export default function View({ state, move }) {
  const sheet = useSheet(move);
  const { cells, clues } = sheet.state;
  return <Board accent="leaf" width={400}>
    <SheetHeader sheet={sheet} />
    <Grid columns={3} label="Copies" regions={clues.map((c) => c - 1)} maxCell={80}
      onCell={sheet.live ? (i) => sheet.fill([[i, (sheet.at(i) + 1) % 3]]) : undefined}
      onAlt={(i) => sheet.fill([[i, 2]])}
      onPaint={(i, from, stroke) => sheet.fill([[i, 1]], stroke)}
      cell={(i) => ({ content: cells[i] || '', label: clues[i] + ':' + cells[i], tone: sheet.isWrong(i) ? 'bad' : undefined })} />
    <SheetControls sheet={sheet} status="Copy each clue."><AutoSwitch label="Help me" /></SheetControls>
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

test('fill-in puzzles paint, undo, check, and finish @phone', async ({
  page,
  baseURL,
  hasTouch,
}) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': fixture(unique('Sheet')) });
  const { game, cells, labels, status, button, drag, errors } = await openSheet(
    page,
    slug,
    'Copies',
  );
  const meter = (n: number) => game.getByRole('img', { name: `Filled: ${n} of 9` });
  await expect(cells.nth(0)).toHaveAttribute('data-edge', 'b');
  await expect(cells.nth(3)).toHaveAttribute('data-edge', 'bt');

  await drag(0, 2);
  await expect(meter(3)).toBeVisible();
  // A quick swipe must not swallow the tap after it.
  await (hasTouch ? button('Undo').tap() : button('Undo').click());
  await expect(meter(0)).toBeVisible();

  await cells.nth(3).click({ button: 'right' });
  await expect(cells.nth(3)).toHaveText('2');
  await button('Check').click();
  await expect(status).toHaveText('No mistakes so far.');
  await expect(status).toHaveAttribute('data-tone', 'good');
  await cells.nth(4).click();
  await button('Check').click();
  await expect(status).toHaveText('1 cell is wrong.');
  await expect(status).toHaveAttribute('data-tone', 'bad');

  // Clearing sits quietly beside the switch, under the other tools.
  const tools = game.getByRole('group', { name: 'Puzzle tools' });
  const box = async (name: string) => (await button(name).boundingBox())!;
  const undo = await box('Undo');
  expect(undo.height).toBeGreaterThanOrEqual(44);
  expect((await box('Hint')).y).toBe(undo.y);
  expect((await box('Clear')).y).toBeGreaterThan(undo.y + undo.height - 1);
  const toggle = tools.getByRole('switch', { name: 'Help me' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(cells.nth(4)).toHaveAttribute('data-tone', 'bad');
  await button('Hint').click();
  await expect(cells.nth(4)).toHaveText('2');
  await button('Clear').click();
  await expect(meter(0)).toBeVisible();

  for (const [i, l] of labels.entries()) {
    for (let k = 0; k < Number(l[0]); k++) await cells.nth(i).click();
  }
  await expect(page.getByText(/Solved medium .* with 3 hints/)).toBeVisible();
  await expect(button('Undo')).toHaveCount(0);
  await expect(tools).toHaveCount(0);
  expect(errors).toEqual([]);
});

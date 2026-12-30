import { expect, test } from '@playwright/test';
import { cleanUp, maker, publish, unique } from './people';

const fixture = (name: string) => `
import { useState } from 'react';
import { Board, Card, defineGame, Grid, grid, Hand, parseCards, search, Token, Trick, trickWinner, useMove, without } from 'zolvery';

const g = grid(8);
const p = grid(3);
const steps = (at) => g.ray(at, [-1, 0]).concat(g.ray(at, [0, 1])).map((to) => ({ from: at, to }));
export const game = defineGame({
  name: '${name}',
  seats: 4,
  shared: false,
  setup: () => ({
    hand: parseCards('AS KS QS TS 9S AH JH 8H KC 7C 5C QD 3D'),
    trick: [{ seat: 1, card: '9H' }, { seat: 2, card: 'KH' }, { seat: 3, card: '2C' }],
    at: g.parse('b2'),
    n: 0,
  }),
  view: (s) => s,
  turn: () => 0,
  moves: {
    play(s, card) { s.hand = without(s.hand, card); s.trick.push({ seat: 0, card }); s.n++; },
    go(s, m) { s.at = m.to; s.n++; },
  },
  end: (s) => (s.n >= 5 ? { winners: [0] } : null),
  bot: (v, { strength, random }) => ['go', search(v.at, {
    moves: steps, apply: (_, m) => m.to, score: (i) => -i, depth: 2, nodes: 200, strength, random,
  }).move],
});

export default function View({ state, move }) {
  const sel = useMove(steps(state.at), (m) => move('go', m));
  const [text, setText] = useState('');
  const [line, setLine] = useState([]);
  const won = state.trick.length === 4 ? trickWinner(state.trick).seat : null;
  return <Board>
    <Trick plays={state.trick} winner={won} />
    <Hand cards={state.hand} onPlay={(c) => move('play', c)} playable={(c) => c[1] === 'H'} />
    <Hand cards={['AS', 'KD']} layout="row" small label="Table" />
    <Card card={null} />
    <Grid columns={8} look="checkered" coords label="Pieces" onCell={sel.pick}
      cell={(i) => ({ ...sel.cell(i), content: i === state.at ? <Token seat={0} crowned /> : i === 0 ? <Token color="dark" /> : i === 7 ? <Token shape="glyph">♞</Token> : null })} />
    <Grid columns={3} blocks={[1, 1]} label="Letters" maxCell={60}
      onKey={(k) => { if (k.length === 1) { setText(k); return true; } }}
      cell={(i) => ({ content: i === 0 ? text : '', note: i === 0 ? '1' : undefined, tone: i === 4 ? 'ink' : undefined })} />
    <Grid columns={3} look="tiles" label="Drag" maxCell={60}
      onDrag={(a, b, done) => done && setLine(p.line(a, b) ?? [])}
      cell={(i) => ({ tone: line.includes(i) ? 'good' : undefined, hidden: i === 8, content: <Token shape="square" seat={1} count={i} /> })} />
    <Grid columns={3} rows={2} points flip look="framed" label="Points" maxCell={60}
      cell={(i) => ({ hidden: i === 5, tone: i === 0 ? 'good' : undefined, content: i === 0 ? <Token seat={0} /> : undefined })} />
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

test('cards, hands, tricks, and grid boards work @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': fixture(unique('Kit')) });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(13);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  const box = (await hand.boundingBox())!;
  const last = (await hand.getByRole('button').last().boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width + 1);

  await expect(hand.getByRole('button', { name: 'Ace of spades' })).toBeDisabled();
  await hand.getByRole('button', { name: 'Jack of hearts' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(hand.getByRole('button', { name: 'Ace of hearts' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('img', { name: /Ace of hearts, wins/ })).toBeVisible();

  const pieces = game.getByRole('group', { name: 'Pieces' });
  await pieces.getByRole('button', { name: 'b2' }).click();
  await expect(pieces.getByRole('button', { name: 'b2' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(pieces.getByRole('button', { name: 'b3' }).locator('.z-token')).toBeVisible();

  const letters = game.getByRole('group', { name: 'Letters' });
  await letters.getByRole('button').first().focus();
  await page.keyboard.press('q');
  await expect(letters.getByRole('button').first()).toContainText('q');

  const drag = game.getByRole('group', { name: 'Drag' });
  await drag.scrollIntoViewIfNeeded();
  const a = (await drag.getByRole('button', { name: 'a3' }).boundingBox())!;
  const b = (await drag.getByRole('button', { name: 'c3' }).boundingBox())!;
  await page.mouse.move(a.x + 20, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(drag.locator('[data-tone="good"]')).toHaveCount(3);

  // Lines join the centers of neighboring points, also on a turned board.
  const points = game.getByRole('group', { name: 'Points' });
  await points.scrollIntoViewIfNeeded();
  const path = points.locator('.z-points path');
  expect((await path.getAttribute('d'))!.split('M')).toHaveLength(6);
  const ink = (await path.boundingBox())!;
  const mid = (await points.getByRole('img', { name: 'b2' }).boundingBox())!;
  expect(Math.abs(ink.x + ink.width / 2 - (mid.x + mid.width / 2))).toBeLessThan(2);
  expect(Math.abs(ink.y + ink.height / 2 - mid.y)).toBeLessThan(2);
  expect(errors).toEqual([]);
});

const puzzle = (name: string) => `
import { useState } from 'react';
import { Board, Button, Controls, defineGame, FASTEST_SOLVE, Grid, HintButton, Keypad, solved, useEdits } from 'zolvery';

const apply = (s, [i, k]) => ({ ...s, cells: s.cells.map((c, j) => (j === i ? k : c)) });
export const game = defineGame({
  name: '${name}',
  daily: { optional: true },
  setup: () => ({ cells: ['', '', '', ''], hints: 0 }),
  moves: {
    fill(s, edits) { return edits.reduce(apply, s); },
    hint(s) { s.hints++; },
  },
  end: (s) => (s.cells.every(Boolean) ? solved(s.hints) : null),
  bot: () => ['fill', [[0, 'a'], [1, 'b'], [2, 'c'], [3, 'd']]],
  boards: { today: FASTEST_SOLVE },
});

export default function View({ move }) {
  const edits = useEdits(apply, (list) => move('fill', list));
  const [at, setAt] = useState(0);
  const type = (k) => {
    if (!/^[a-z]$/.test(k)) return;
    edits.add([at, k]);
    setAt(Math.min(3, at + 1));
    return true;
  };
  return <Board>
    <Grid columns={2} label="Cells" cursor={at} onCursor={setAt} onKey={type}
      cell={(i) => ({ content: edits.state.cells[i], label: 'Cell ' + i })} />
    <Keypad onKey={type} />
    <Controls status={'Hints: ' + edits.state.hints} hints={edits.state.hints}>
      <HintButton onClick={() => edits.after(() => move('hint'))}>Hint</HintButton>
      <Button onClick={() => {}}>Start over</Button>
    </Controls>
  </Board>;
}`;

test('typed puzzles take quick edits and guard hints @phone', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': puzzle(unique('Typed')) });
  await page.goto(`/play/${slug}?mode=daily`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cell = (i: number) => game.getByRole('button', { name: `Cell ${i}` });
  const status = game.getByRole('status');
  await expect(cell(0)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(cell(1)).toHaveAttribute('aria-pressed', 'true');
  await cell(0).click();
  await page.keyboard.type('ab');
  await expect(cell(0)).toHaveText('a');
  await expect(cell(1)).toHaveText('b');
  await expect(cell(2)).toBeFocused();
  await game.getByRole('button', { name: 'C', exact: true }).click();
  await expect(cell(2)).toHaveText('c');

  const hint = game.getByRole('button', { name: 'Hint' });
  await expect(game.getByRole('button', { name: 'Start over' })).toHaveAttribute(
    'data-weight',
    'drop',
  );
  await hint.press('Enter');
  await expect(game.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(hint).toBeFocused();
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('leaderboard');
  await game.getByRole('button', { name: 'Cancel' }).click();
  await expect(status).toHaveText('Hints: 0');
  await game.getByRole('button', { name: 'Hint' }).click();
  await game.getByRole('button', { name: 'Use hint' }).click();
  await expect(status).toHaveText('Hints: 1');
  await page.keyboard.press('d');
  await expect(page.getByText('Solved with 1 hint')).toBeVisible();
  await expect(game.getByRole('button', { name: 'Hint' })).toHaveCount(0);
});

const race = (name: string) => `
import { Button, Board, Dice, defineGame, raceStart, raceTurns, Status, stepAlong, sumDice, usePassed, useSend, useTable } from 'zolvery';

// The first throw is dead, so the same seat throws again in this solo race.
const turns = raceTurns({ seats: 1, roll: (_, s) => (s.throws ? [3, 4] : [1, 1]), canMove: (s) => sumDice(s.dice) > 2 });
export const game = defineGame({
  name: '${name}',
  setup: () => ({ ...raceStart(), at: 0 }),
  moves: {
    roll(s, _, { random }) { turns.roll(s, random); },
    go(s, _, { random }) { turns.ready(s); s.at = stepAlong(s.at, sumDice(s.dice), 14, false); turns.done(s, random); },
  },
  end: (s) => (s.at >= 14 ? { winners: [0], label: 'Home' } : null),
  bot: (s) => [s.dice.length ? 'go' : 'roll'],
});

export default function View({ state, move }) {
  const table = useTable();
  const send = useSend();
  const passed = usePassed(state.passed);
  const ready = state.dice.length > 0;
  return <Board>
    <Dice race={state} total onRoll={table.active && !ready ? () => send(() => move('roll')) : undefined} />
    <Dice values={[1, 0]} pyramid spent={[true, false]} />
    <Status>{passed || table.turnOf(state.turn)}</Status>
    {ready && <Button onClick={() => send(() => move('go'))}>Go</Button>}
  </Board>;
}`;

test('dice roll and pass in a race game', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': race(unique('Race')) });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-die[data-pyramid][data-spent]')).toHaveCount(1);
  await game.getByRole('button', { name: 'Roll' }).click();
  await expect(game.getByRole('status')).toHaveText('You rolled 1 and 1 and had no move.');
  await page.keyboard.press('r');
  await expect(game.getByRole('group', { name: 'Dice, total 7' })).toBeVisible();
  await game.getByRole('button', { name: 'Go' }).click();
  await expect(game.locator('.z-dice-row[data-faded]')).toBeVisible();
  await game.getByRole('button', { name: 'Roll' }).click();
  await game.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByText('Home', { exact: true })).toBeVisible();
});

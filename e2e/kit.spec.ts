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
  expect(errors).toEqual([]);
});

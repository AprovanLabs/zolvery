import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { belief } from './bot';
import { game } from './game';
import {
  ARMY,
  distances,
  FLAG,
  fight,
  G,
  HIDDEN,
  HOME,
  LAKE,
  layoutOf,
  legalMoves,
  makeLakes,
  piece,
  QUIET_LIMIT,
  rankOf,
  type State,
  shuffleLayout,
  sideOf,
  soldiers,
  start,
  TRAP,
  walled,
} from './rules';
import summary from './summary';

const random = chance('ab'.repeat(32));
const RANKS: Record<string, number> = { t: TRAP, f: FLAG };

/** `a:c3=4 b:c4=t` puts seat 0's 4 on c3 and seat 1's trap on c4. Unplaced pieces count as lost. */
function pos(text: string, turn = 0): State {
  const s = start(random);
  s.board = G.fill(0);
  s.ready = [true, true];
  s.turn = turn;
  s.lost = [ARMY.slice(), ARMY.slice()];
  for (const part of text.split(' ')) {
    const [who, at, what] = part.split(/[:=]/);
    const seat = who === 'a' ? 0 : 1;
    const r = RANKS[what] ?? Number(what);
    s.board[G.parse(at)] = piece(seat, r);
    s.lost[seat].splice(s.lost[seat].indexOf(r), 1);
  }
  return s;
}
const from = (s: State) => play<typeof game>({ ...game, setup: () => s });
const step = (line: string) => {
  const [a, b] = line.split('-');
  return { from: G.parse(a), to: G.parse(b) };
};
const go = (line: string): ['move', ReturnType<typeof step>] => ['move', step(line)];
const at = (s: State, name: string) => s.board[G.parse(name)];

const BASE = 'a:a1=f b:f6=f';
// Front row, then back row.
const LAYOUT = [TRAP, 3, 4, 5, 6, 0, FLAG, 2, TRAP, 1, 0, 0];

describe("l'attaque", () => {
  it('hides both armies until setup ends and then hides ranks', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0, 1]);
    expect((await m.view(0)).board.filter((p) => p && sideOf(p) === 1)).toHaveLength(0);
    expect((await m.summary(summary))?.note).toBe('Arranging armies');
    expect(await m.refused(go('a2-a3'), 0)).toMatch(/Wait/);
    await m.move(['deploy', LAYOUT], 0);
    expect(await m.refused(['deploy', LAYOUT], 0)).toBeTruthy();
    await m.move(['deploy', LAYOUT], 1);
    expect(m.turn).toEqual([0]);
    expect(layoutOf(m.state.board, 1)).toEqual(LAYOUT);
    expect(at(m.state, 'f6')).toBe(piece(1, FLAG));
    const v = await m.view(0);
    expect(v.board.filter((p) => p && sideOf(p) === 1).every((p) => rankOf(p) === HIDDEN)).toBe(
      true,
    );
    expect(at(v, 'a1')).toBe(piece(0, FLAG));
    expect((await m.view(null)).board.filter((p) => p > 0).every((p) => rankOf(p) === HIDDEN)).toBe(
      true,
    );
    expect((await m.summary(summary))?.scores).toEqual([6, 6]);
  });

  it('checks layouts', async () => {
    const m = await play(game);
    const edit = (a: number, b: number) => {
      const l = LAYOUT.slice();
      [l[a], l[b]] = [l[b], l[a]];
      return l;
    };
    expect(await m.refused(['deploy', [1, 2]])).toMatch(/two rows/);
    expect(await m.refused(['deploy', edit(5, 6)])).toMatch(/back row/);
    expect(await m.refused(['deploy', edit(7, 8)])).toMatch(/way to your flag/);
    expect(await m.refused(['deploy', LAYOUT.map((r) => (r === 6 ? 5 : r))])).toMatch(/once/);
    expect(await m.refused(['deploy', LAYOUT.map((r) => (r === 6 ? 0 : r))])).toMatch(/nine/);
    for (let n = 0; n < 100; n++) {
      const l = shuffleLayout(random, n % 2);
      expect(l.slice(6)).toContain(FLAG);
      expect(walled(l)).toBe(false);
      expect(l.filter(Boolean).sort()).toEqual(ARMY.slice().sort());
    }
    expect(HOME[1][6]).toBe(G.parse('f6'));
  });

  it('puts one or two lakes in the middle, fair to both sides', () => {
    const kinds = new Set<string>();
    for (let n = 0; n < 100; n++) {
      const b = makeLakes(random);
      const lakes = G.cells.filter((i) => b[i] === LAKE);
      expect(lakes).toHaveLength(2);
      for (const i of lakes) {
        expect([2, 3]).toContain(G.row(i));
        expect(G.col(i) % 5).not.toBe(0);
      }
      const [x, y] = lakes;
      expect(y === x + 6 || y === 35 - x).toBe(true);
      kinds.add(y === x + 6 ? 'one' : 'two');
    }
    expect(kinds.size).toBe(2);
  });

  it('keeps pieces out of lakes', async () => {
    const s = pos(`${BASE} a:c2=3 b:f5=2`);
    s.board[G.parse('c3')] = LAKE;
    s.board[G.parse('c4')] = LAKE;
    expect(legalMoves(s.board, 0).map((m) => m.to)).not.toContain(G.parse('c3'));
    expect(distances(s.board)[G.parse('c2') * 36 + G.parse('c5')]).toBe(5);
    const m = await from(s);
    expect(await m.refused(go('c2-c3'))).toMatch(/lake/);
    expect(await m.refused(go('c3-b3'))).toMatch(/your pieces/);
    expect(at(await m.view(null), 'c3')).toBe(LAKE);
    expect((await m.summary(summary))?.board?.cells[G.parse('c3')]?.tint).toBe('accent');
    const fresh = await play(game);
    expect((await fresh.view(0)).board.filter((p) => p === LAKE)).toHaveLength(2);
  });

  it('moves soldiers one square straight', async () => {
    const m = await from(pos(`${BASE} a:c3=3 a:d3=4 a:b1=t b:c6=2`));
    expect(await m.refused(['move', 3])).toMatch(/Pick a piece/);
    expect(await m.refused(go('c6-c5'))).toMatch(/your pieces/);
    expect(await m.refused(go('a1-a2'))).toMatch(/flag never/);
    expect(await m.refused(go('b1-b2'))).toMatch(/Traps never/);
    expect(await m.refused(go('c3-c5'))).toMatch(/one square/);
    expect(await m.refused(go('c3-b4'))).toMatch(/one square/);
    expect(await m.refused(go('c3-d3'))).toMatch(/already there/);
    await m.move(go('c3-c4'));
    expect(m.turn).toEqual([1]);
    expect(m.state.steps[G.parse('c4')]).toBe(1);
  });

  it('settles fights', () => {
    expect(fight(5, 3)).toBe(1);
    expect(fight(3, 5)).toBe(-1);
    expect(fight(4, 4)).toBe(0);
    expect(fight(1, 6)).toBe(1);
    expect(fight(6, 1)).toBe(1);
    expect(fight(6, TRAP)).toBe(-1);
    expect(fight(1, FLAG)).toBe(1);
  });

  it('keeps survivors revealed', async () => {
    const m = await from(pos(`${BASE} a:c3=5 a:e3=2 b:c4=3 b:e4=t b:b6=2`));
    await m.move(go('c3-c4'));
    expect(at(await m.view(1), 'c4')).toBe(piece(0, 5));
    expect(soldiers(m.state.lost)).toEqual([2, 1]);
    await m.move(go('b6-b5'));
    await m.move(go('e3-e4'));
    expect(at(m.state, 'e3')).toBe(0);
    expect(at(await m.view(0), 'e4')).toBe(piece(1, TRAP));
    expect(m.state.recent[1].fight).toEqual([2, TRAP]);
  });

  it('removes both on a tie', async () => {
    const m = await from(pos(`${BASE} a:c3=3 a:a2=2 b:c4=3 b:f5=2`));
    await m.move(go('c3-c4'));
    expect(at(m.state, 'c3') + at(m.state, 'c4')).toBe(0);
    expect(soldiers(m.state.lost)).toEqual([1, 1]);
  });

  it('wins by taking the flag or leaving no move', async () => {
    const m = await from(pos(`${BASE} a:f5=2 b:a6=3`));
    await m.move(go('f5-f6'));
    expect(m.result).toEqual({ winners: [0], label: 'Captured the flag' });
    expect(at(await m.view(0), 'a6')).toBe(piece(1, 3));
    expect((await m.summary(summary))?.board?.cells[5]?.won).toBe(true);
    const n = await from(pos(`${BASE} a:c3=5 b:c4=3`));
    await n.move(go('c3-c4'));
    expect(n.result?.winners).toEqual([0]);
    expect(n.state.over).toBe('stuck');
  });

  it('draws after a long spell without a fight', async () => {
    const s = pos(`${BASE} a:c3=5 b:c6=3`);
    s.quiet = QUIET_LIMIT - 2;
    const m = await from(s);
    await m.move(go('c3-c4'));
    expect(m.result).toBeNull();
    expect((await m.summary(summary))?.note).toBe('Draw in 1 move');
    await m.move(go('c6-c5'));
    expect(m.result).toEqual({ winners: [], label: 'Draw after 20 moves each without a fight' });
    const t = pos(`${BASE} a:c3=5 b:c4=3 b:f5=2`);
    t.quiet = QUIET_LIMIT - 1;
    const n = await from(t);
    await n.move(go('c3-c4'));
    expect(n.state.quiet).toBe(0);
  });

  it('gives the computer only what its seat knows', async () => {
    const m = await from(pos(`${BASE} a:f5=2 b:a6=3 b:c5=4`));
    const b = belief(await m.view(0), 0);
    expect(b.back.sort()).toEqual([0, 5]);
    for (const level of ['medium', 'hard'] as const) {
      const n = await from(pos(`${BASE} a:f5=2 b:c5=4`));
      expect(await n.bot(0, level)).toEqual(go('f5-f6'));
    }
  });

  it('plays whole games', async () => {
    const m = await play(game, { seats: ['easy', 'medium'], seed: 'one' });
    await m.autoplay();
    expect(m.result).toBeTruthy();
    const h = await play(game, { seed: 'two' });
    await h.move((await h.bot(0, 'hard'))!, 0);
    await h.move((await h.bot(1, 'hard'))!, 1);
    await h.move((await h.bot(0, 'hard'))!);
    expect(h.turn).toEqual([1]);
  });
});

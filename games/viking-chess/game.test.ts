import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, LONGEST, QUIET } from './game';
import {
  ATTACK,
  ATTACKER,
  board,
  type Cells,
  count,
  DEFEND,
  DEFENDER,
  EMPTY,
  encircled,
  fingerprint,
  KING,
  opening,
  parse,
} from './tafl';

const at = board.parse;
const go = (from: string, to: string): ['slide', { from: number; to: number }] => [
  'slide',
  { from: at(from), to: at(to) },
];

/** A match set up from lists of squares, with `side` to move. */
async function position(side: number, k: string, a: string, d = '') {
  const cells = Array<number>(121).fill(EMPTY);
  cells[at(k)] = KING;
  for (const s of a.split(' ').filter(Boolean)) cells[at(s)] = ATTACKER;
  for (const s of d.split(' ').filter(Boolean)) cells[at(s)] = DEFENDER;
  const m = await play(game);
  Object.assign(m.state, { cells, side, seen: [fingerprint(cells, side)] });
  m.match.turn = [side];
  return m;
}
const piece = (m: { state: { cells: Cells } }, s: string) => m.state.cells[at(s)];

describe('viking chess', () => {
  it('sets up 24 attackers around the king and 12 defenders', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(count(m.state.cells, ATTACK)).toBe(24);
    expect(count(m.state.cells, DEFEND)).toBe(13);
    expect(piece(m, 'f6')).toBe(KING);
    expect(m.turn).toEqual([0]);
    const swapped = await play(game, { settings: { side: 'defend' } });
    expect(swapped.turn).toEqual([1]);
  });

  it('moves in straight lines over empty squares', async () => {
    const m = await play(game);
    expect(await m.refused(['slide', null])).toMatch(/two squares/);
    expect(await m.refused(['slide', { from: 0, to: 500 }])).toMatch(/two squares/);
    expect(await m.refused(go('f8', 'f9'))).toMatch(/own pieces/);
    expect(await m.refused(go('d11', 'c10'))).toMatch(/straight/);
    expect(await m.refused(go('f10', 'f7'))).toMatch(/straight/);
    expect(await m.refused(go('d11', 'a11'))).toMatch(/Only the king/);
    await m.move(go('d11', 'd9'));
    expect(m.turn).toEqual([1]);
  });

  it('lets pieces cross the empty throne but only the king stop there', async () => {
    const m = await position(ATTACK, 'c3', 'f9 j2', 'c6');
    expect(await m.refused(go('f9', 'f6'))).toMatch(/Only the king/);
    await m.move(go('f9', 'f4'));
    await m.move(go('c6', 'c8'));
    await m.move(go('f4', 'h4'));
    await m.move(go('c3', 'f3'));
    await m.move(go('j2', 'j3'));
    await m.move(go('f3', 'f6'));
    expect(piece(m, 'f6')).toBe(KING);
  });

  it('captures on several sides at once, and lets a piece step between two', async () => {
    const n = await position(ATTACK, 'j3', 'c9 h9', 'd8 d9');
    await n.move(go('h9', 'e9'));
    expect(piece(n, 'd9')).toBe(EMPTY);
    const o = await position(ATTACK, 'j3', 'b8 d10 f8', 'c8 d9');
    await o.move(go('f8', 'd8'));
    expect(o.state.last?.taken).toHaveLength(2);
    // Stepping between two enemies is safe.
    const p = await position(DEFEND, 'j3', 'c8 e8', 'd10');
    await p.move(go('d10', 'd8'));
    expect(piece(p, 'd8')).toBe(DEFENDER);
  });

  it('captures with the king and against hostile squares', async () => {
    const king = await position(DEFEND, 'c8', 'd8 j2', 'e10');
    await king.move(go('e10', 'e8'));
    expect(piece(king, 'd8')).toBe(EMPTY);

    const corner = await position(ATTACK, 'f6', 'c8', 'b11');
    await corner.move(go('c8', 'c11'));
    expect(piece(corner, 'b11')).toBe(EMPTY);

    const occupied = await position(DEFEND, 'f6', 'g6 j2', 'h9');
    await occupied.move(go('h9', 'h6'));
    expect(piece(occupied, 'g6')).toBe(EMPTY);

    const guarded = await position(ATTACK, 'f6', 'h9', 'g6');
    await guarded.move(go('h9', 'h6'));
    expect(piece(guarded, 'g6')).toBe(DEFENDER);

    const empty = await position(ATTACK, 'c3', 'h9', 'g6');
    await empty.move(go('h9', 'h6'));
    expect(piece(empty, 'g6')).toBe(EMPTY);

    const wall = await position(ATTACK, 'f6', 'h10', 'd11');
    await wall.move(go('h10', 'd10'));
    expect(piece(wall, 'd11')).toBe(DEFENDER);
  });

  it('ends when the king reaches a corner', async () => {
    const m = await position(DEFEND, 'a5', 'h8');
    await m.move(go('a5', 'a11'));
    expect(m.result).toEqual({ winners: [1] });
    expect(m.state.over?.ending).toBe('escaped');
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
  });

  it('captures the king from four sides, or three beside the throne', async () => {
    const m = await position(ATTACK, 'd8', 'c8 e8 d9 h7');
    await m.move(go('h7', 'd7'));
    expect(m.result).toEqual({ winners: [0] });
    expect(m.state.over?.ending).toBe('captured');

    const t = await position(ATTACK, 'f7', 'e7 g7 b8');
    await t.move(go('b8', 'f8'));
    expect(t.state.over?.ending).toBe('captured');

    const throne = await position(ATTACK, 'f6', 'e6 g6 f7 b5');
    await throne.move(go('b5', 'f5'));
    expect(throne.state.over?.ending).toBe('captured');

    const two = await position(ATTACK, 'd8', 'c8 e10');
    await two.move(go('e10', 'e8'));
    expect(two.result).toBeNull();

    const edge = await position(ATTACK, 'e1', 'd1 e2 h1', 'h8');
    await edge.move(go('h1', 'f1'));
    expect(edge.result).toBeNull();
  });

  it('wins by encircling every defender', async () => {
    const ring = parse([
      '...........',
      '...........',
      '...aaaaa...',
      '..a.....a..',
      '..a..d..a..',
      '..a..k..a..',
      '..a.....a..',
      '..a.....a..',
      '...aaaaa...',
      '...........',
      '...........',
    ]);
    expect(encircled(opening(), 60)).toBe(false);
    expect(encircled(ring, 60)).toBe(true);
    ring[at('j10')] = DEFENDER;
    expect(encircled(ring, 60)).toBe(false);

    const m = await position(ATTACK, 'd8', 'c9 d10 e9 c8 e8 c7 e7 d4', 'd9');
    await m.move(go('d4', 'd7'));
    expect(m.state.over?.ending).toBe('encircled');
  });

  it('loses when a side cannot move', async () => {
    const m = await position(ATTACK, 'e1', 'd1 e2 h1');
    await m.move(go('h1', 'f1'));
    expect(m.result).toEqual({ winners: [0] });
    expect(m.state.over?.ending).toBe('stuck');

    const n = await position(DEFEND, 'd11', 'b11 c11', 'b10 c8');
    await n.move(go('c8', 'c10'));
    expect(n.result).toEqual({ winners: [1] });
  });

  it('draws on repetition and on long quiet stretches', async () => {
    const m = await play(game);
    const cycle = [go('d11', 'd9'), go('f8', 'f9'), go('d9', 'd11'), go('f9', 'f8')];
    for (const mv of [...cycle, ...cycle]) await m.move(mv);
    expect(m.result).toEqual({ winners: [] });
    expect(m.state.over?.ending).toBe('repeated');

    const q = await play(game);
    q.state.seen = Array.from({ length: QUIET }, (_, i) => `x${i}`);
    await q.move(go('d11', 'd9'));
    expect(q.state.over?.ending).toBe('quiet');

    const l = await play(game);
    l.state.plies = LONGEST - 1;
    await l.move(go('d11', 'd9'));
    expect(l.state.over?.ending).toBe('long');
  });

  it('takes wins and blocks escapes', async () => {
    for (const level of ['medium', 'hard'] as const) {
      const out = await position(DEFEND, 'a5', 'a3 h8 g3', 'e4');
      expect(await out.bot(1, level)).toEqual(go('a5', 'a11'));
      const kill = await position(ATTACK, 'd8', 'c8 e8 d9 h7 j2', 'h4');
      expect(await kill.bot(0, level)).toEqual(go('h7', 'd7'));
      const block = await position(ATTACK, 'a5', 'a3 g8 j2', 'e3');
      await block.move((await block.bot(0, level))!);
      expect(block.state.last?.to).toBe(at('a8'));
      const grab = await position(ATTACK, 'f6', 'd6 h8 c11 i11 c1 i1', 'd7 e6 g6 f7 f5');
      await grab.move((await grab.bot(0, level))!);
      expect(grab.state.last?.taken.length).toBeGreaterThan(0);
    }
  });

  it('closes the ring, stops double threats, and saves the king', async () => {
    for (const level of ['medium', 'hard'] as const) {
      const ring = await position(
        ATTACK,
        'f6',
        'e9 f9 g9 d8 h8 c7 i7 c6 i6 c5 i5 d4 h4 e3 g3 f1',
        'f7 e6 g6',
      );
      await ring.move((await ring.bot(0, level))!);
      expect(ring.state.over?.ending).toBe('encircled');

      // Only a piece on the c file above the king keeps him from reaching both corners.
      const fork = await position(ATTACK, 'c6', 'a9 c3 e10 h2 j9 i1', 'f6');
      await fork.move((await fork.bot(0, level))!);
      expect([at('c9'), at('c10')]).toContain(fork.state.last?.to);

      const save = await position(DEFEND, 'd8', 'c8 e8 d9 h7 j2', 'h4');
      await save.move((await save.bot(1, level))!);
      expect(save.state.last?.from).toBe(at('d8'));
    }
  });

  it('builds a ring to finish the attack', async () => {
    const m = await position(
      ATTACK,
      'f6',
      'e9 f9 g9 d8 h8 c7 i7 i6 c5 i5 d4 h4 e3 g3 f1 a6 b8 j6',
      'f7 e6 g6',
    );
    for (let i = 0; i < 9 && !m.result; i++)
      await m.move((await m.bot(undefined, i % 2 ? 'easy' : 'hard'))!);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('avoids returning to an earlier position', async () => {
    const m = await play(game);
    const first = (await m.bot(0, 'hard'))!;
    const after = [...m.state.cells];
    const [, { from, to }] = first as ['slide', { from: number; to: number }];
    after[to] = after[from];
    after[from] = EMPTY;
    m.state.seen = [fingerprint(after, DEFEND), 'x', 'y', ...m.state.seen];
    expect(await m.bot(0, 'hard')).not.toEqual(first);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game);
      for (let i = 0; i < 4; i++) await m.move((await m.bot(undefined, level))!);
      expect(m.state.plies).toBe(4);
    }
  });
});

import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { LEVELS, think } from './bot';
import { moveName, Position } from './chess';
import { game } from './game';
import { advance, newMatch, type State } from './match';
import summary, { widget } from './summary';

const LEVEL_NAMES: Strength[] = ['easy', 'medium', 'hard'];
const from = (fen: string) => play<typeof game>({ ...game, setup: () => newMatch(0, fen) });
const moves = (fen: string) => new Position(fen).legal().map(moveName);
const at = (s: State, sq: string) => {
  const pos = new Position(s.fen);
  const p = pos.board[(Number(sq[1]) - 1) * 16 + 'abcdefgh'.indexOf(sq[0])];
  const c = '.pnbrqk'[p & 7];
  return p & 8 ? c : c.toUpperCase();
};
function run(s: State, line: string) {
  for (const m of line.split(' ')) expect(advance(s, m), m).toBe(true);
  return s;
}
const SHUFFLE = 'g1f3 g8f6 f3g1 f6g8';

describe('chess rules', () => {
  it('starts with white and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['move', 'e2e5'])).toMatch(/allowed/);
    expect(await m.refused(['move', 'e7e5'])).toMatch(/allowed/);
    expect(await m.refused(['move', 42])).toMatch(/e2e4/);
    expect(await m.refused(['move', 'e7e5'], 1)).toMatch(/turn/);
    await m.move(['move', 'e2e4']);
    expect(m.turn).toEqual([1]);
    expect(m.state.last).toBe('e2e4');
    expect((await play(game, { settings: { color: 'black' } })).turn).toEqual([1]);
  });

  it('ends on checkmate', async () => {
    const m = await play(game);
    for (const x of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await m.move(['move', x]);
    expect(m.result).toEqual({ winners: [1] });
    expect(m.state.end?.why).toBe('checkmate');
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
  });

  it('castles both ways', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const s = run(newMatch(0, fen), 'e1g1 e8c8');
    expect([at(s, 'g1'), at(s, 'f1'), at(s, 'h1')]).toEqual(['K', 'R', '.']);
    expect([at(s, 'c8'), at(s, 'd8'), at(s, 'a8')]).toEqual(['k', 'r', '.']);
    expect(s.fen.split(' ')[2]).toBe('-');
  });

  it('forbids castling out of, through, or into check', () => {
    expect(moves('4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    expect(moves('5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    expect(moves('6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    // The rook may be attacked and may cross an attacked square.
    expect(moves('1r4k1/8/8/8/8/8/8/R3K2R w KQ - 0 1')).toContain('e1c1');
    expect(moves('r5k1/8/8/8/8/8/8/R3K2R w KQ - 0 1')).toContain('e1c1');
    expect(moves('6k1/8/8/8/8/8/8/RN2K2R w KQ - 0 1')).not.toContain('e1c1');
  });

  it('loses castling rights for good', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(advance(run(newMatch(0, fen), 'h1h2 a8a7 h2h1 a7a8'), 'e1g1')).toBe(false);
    expect(run(newMatch(0, fen), 'e1e2 a8a7 e2e1').fen.split(' ')[2]).toBe('k');
    expect(run(newMatch(0, fen), 'h1h8').fen.split(' ')[2]).toBe('Qq');
  });

  it('captures en passant only at once', () => {
    const fen = '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1';
    const s = run(newMatch(0, fen), 'd7d5 e5d6');
    expect([at(s, 'd6'), at(s, 'd5')]).toEqual(['P', '.']);
    expect(advance(run(newMatch(0, fen), 'd7d5 e1e2 e8e7'), 'e5d6')).toBe(false);
    // Taking would expose the king along the rank.
    expect(moves('8/8/8/K2pP2r/8/8/8/7k w - d6 0 1')).not.toContain('e5d6');
  });

  it('promotes to any of four pieces', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
    expect(advance(newMatch(0, fen), 'a7a8')).toBe(false);
    for (const c of 'qrbn')
      expect(at(run(newMatch(0, fen), `a7a8${c}`), 'a8')).toBe(c.toUpperCase());
  });

  it('keeps pinned pieces in place', () => {
    expect(moves('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1').some((m) => m.startsWith('e2'))).toBe(false);
  });
});

describe('chess draws', () => {
  it('draws on stalemate', async () => {
    const m = await from('7k/8/5QK1/8/8/8/8/8 w - - 0 1');
    await m.move(['move', 'f6f7']);
    expect(m.result).toEqual({ winners: [] });
    expect(m.state.end?.why).toBe('stalemate');
  });

  it.each([
    ['8/8/4k3/8/8/4K3/8/8 w - - 0 1', true],
    ['8/8/4k3/8/8/4KN2/8/8 w - - 0 1', true],
    ['8/8/4k3/8/8/4KB2/8/8 w - - 0 1', true],
    ['8/8/4kb2/8/8/2B1K3/8/8 w - - 0 1', true],
    ['8/8/4k1b1/8/8/2B1K3/8/8 w - - 0 1', false],
    ['8/8/4kn2/8/8/4KN2/8/8 w - - 0 1', false],
    ['8/8/4k3/8/8/3NKN2/8/8 w - - 0 1', false],
    ['8/8/4k3/8/8/4KP2/8/8 w - - 0 1', false],
  ])('judges the material in %s', (fen, dead) => {
    expect(new Position(fen).bare()).toBe(dead);
  });

  it('draws when a capture leaves too little material', () => {
    expect(run(newMatch(0, '8/8/4k3/8/8/4Kr2/8/8 w - - 0 1'), 'e3f3').end?.why).toBe('material');
  });

  it('lets a player claim threefold repetition', async () => {
    const m = await play(game);
    expect(await m.refused(['claim'])).toMatch(/no draw/);
    const line = `${SHUFFLE} ${SHUFFLE}`.split(' ');
    for (const x of line.slice(0, 7)) {
      expect(m.state.claim).toBeNull();
      await m.move(['move', x]);
    }
    // Black may claim on the move that would repeat the start.
    expect(m.state.claim).toBe('repetition');
    await m.move(['move', line[7]]);
    expect(m.result).toBeNull();
    await m.move(['claim']);
    expect(m.result).toEqual({ winners: [] });
    expect(m.state.end?.why).toBe('repetition');
  });

  it('draws by itself on fivefold repetition', () => {
    const s = run(newMatch(), [SHUFFLE, SHUFFLE, SHUFFLE, SHUFFLE].join(' '));
    expect(s.end).toEqual({ winner: null, why: 'fivefold' });
  });

  it('counts castling rights and en passant in repetition', () => {
    const id = (fen: string) => new Position(fen).identity();
    expect(id('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1')).not.toBe(id('4k3/8/8/8/8/8/8/R3K3 w - - 0 1'));
    expect(id('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).not.toBe(
      id('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1'),
    );
    expect(id('4k3/8/8/3p4/8/8/8/4K3 w - d6 0 1')).toBe(id('4k3/8/8/3p4/8/8/8/4K3 w - - 0 1'));
  });

  it('applies the fifty- and seventy-five-move rules', () => {
    const fen = (n: number) => `4k3/8/8/8/8/8/R7/4K3 w - - ${n} 80`;
    expect(newMatch(0, fen(98)).claim).toBeNull();
    expect(newMatch(0, fen(99)).claim).toBe('fifty');
    expect(run(newMatch(0, fen(99)), 'a2a3').claim).toBe('fifty');
    expect(run(newMatch(0, fen(149)), 'a2a3').end?.why).toBe('seventyfive');
    expect(run(newMatch(0, '6k1/5ppp/8/8/8/8/8/R5K1 w - - 149 90'), 'a1a8').end?.why).toBe(
      'checkmate',
    );
  });

  it('agrees or declines a draw', async () => {
    const m = await play(game);
    expect(await m.refused(['answer', true])).toMatch(/Nobody/);
    await m.move(['offer']);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['move', 'e7e5'])).toMatch(/answer/);
    expect(await m.refused(['answer', 'yes'])).toMatch(/Accept/);
    await m.move(['answer', false]);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['offer'])).toMatch(/already/);
    await m.move(['move', 'e2e4']);
    await m.move(['offer']);
    await m.move(['answer', true]);
    expect(m.result).toEqual({ winners: [] });
  });

  it('ends on resignation', async () => {
    const m = await play(game);
    await m.move(['resign']);
    expect(m.result).toEqual({ winners: [1] });
  });
});

describe('chess bots', () => {
  it.each(LEVEL_NAMES)('%s mates in one', async (level) => {
    const m = await from('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 20');
    expect(await m.bot(0, level)).toEqual(['move', 'a1a8']);
  });

  it.each(['medium', 'hard'] as const)('%s wins a hanging queen', async (level) => {
    const m = await from('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 5');
    expect(await m.bot(0, level)).toEqual(['move', 'c1g5']);
  });

  it('hard finds a mate in two', async () => {
    const m = await from('r5k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 20');
    await m.autoplay('hard', 4);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('hard mates with king and rook', () => {
    const random = chance('ab'.repeat(32));
    const s = newMatch(0, '8/8/8/4k3/8/8/8/K6R w - - 0 20');
    const level = { ...LEVELS.hard, nodes: 400 };
    for (let i = 0; i < 80 && !s.end; i++)
      advance(s, moveName(think(new Position(s.fen), 'hard', [], random, level).move));
    expect(s.end?.why).toBe('checkmate');
  });

  it('stays inside its node budget', () => {
    const random = chance('cd'.repeat(32));
    const pos = new Position(
      'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 10',
    );
    for (const level of LEVEL_NAMES)
      expect(think(pos, level, [], random).nodes).toBeLessThanOrEqual(LEVELS[level].nodes + 400);
  });

  it('judges draw offers and claims', async () => {
    const start = await play(game);
    await start.move(['offer']);
    expect(await start.bot(1, 'medium')).toEqual(['answer', false]);
    const lost = await from('4k3/8/8/8/8/8/8/QQ2K3 w - - 0 30');
    await lost.move(['offer']);
    expect(await lost.bot(1, 'medium')).toEqual(['answer', true]);
    const level = await from('4k3/6r1/8/8/8/8/R7/4K3 w - - 100 80');
    expect(await level.bot(0, 'medium')).toEqual(['claim']);
  });
});

describe('chess widget', () => {
  it('offers every legal move to the side to move only', async () => {
    const m = await play(game);
    const w = await m.widget(widget, summary, 0);
    expect(w.moves).toHaveLength(20);
    expect(w.flip).toBe(false);
    expect(w.board.cells[60]?.label).toBe('e1, white king');
    const other = await m.widget(widget, summary, 1);
    expect(other.moves).toEqual([]);
    expect(other.flip).toBe(true);
  });

  it('promotes to a queen and calls check', async () => {
    const m = await from('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const w = await m.widget(widget, summary);
    expect(w.moves.filter((x) => x.from === 8).map((x) => x.move)).toEqual([['move', 'a7a8q']]);
    await m.move(['move', 'a7a8q']);
    const after = await m.widget(widget, summary);
    expect(after.note).toBe('Check!');
    expect(after.board.cells[4]?.alert).toBe(true);
  });

  it('ends on checkmate', async () => {
    const m = await play(game);
    for (const x of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await m.move(['move', x]);
    const w = await m.widget(widget, summary, 0);
    expect(w.note).toBe('Checkmate');
    expect(w.moves).toEqual([]);
  });
});

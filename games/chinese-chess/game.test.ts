import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { BOARD, fromOf, inCheck, legal, pack, parse, toOf, write } from './board';
import { choose, evaluate, LEVELS, think } from './bot';
import { game } from './game';
import { advance, allowed, LONGEST, newMatch, QUIET, type State } from './match';

const LEVEL_NAMES: Strength[] = ['easy', 'medium', 'hard'];

/** A position from pieces such as `Kd1 ke10 Ra5`. */
function setup(pieces: string, side = 0) {
  const board = new Array<number>(90).fill(0);
  for (const x of pieces.split(' ')) board[BOARD.parse(x.slice(1))] = parse(`${x[0]} w`).board[0];
  return write(board, side);
}
const from = (fen: string) => play<typeof game>({ ...game, setup: () => newMatch(0, fen) });
const step = (x: string) => {
  const [a, b] = x.split('-');
  return { from: BOARD.parse(a), to: BOARD.parse(b) };
};
const packed = (x: string) => pack(step(x).from, step(x).to);
const named = (m: number) => `${BOARD.name(fromOf(m))}-${BOARD.name(toOf(m))}`;
/** Where the piece on `at` may go. */
const reach = (pieces: string, at: string, side = 0) =>
  legal(parse(setup(pieces)).board, side)
    .filter((m) => fromOf(m) === BOARD.parse(at))
    .map((m) => BOARD.name(toOf(m)))
    .sort();
function run(s: State, line: string) {
  for (const x of line.split(' ')) {
    expect(allowed(s).map(named), x).toContain(x);
    advance(s, packed(x));
  }
  return s;
}
const random = () => chance('ab'.repeat(32));

const KINGS = 'Kd1 kf10';
const CHECKS = 'e5-d5 d10-e10 d5-e5 e10-d10';
const CHECKER = setup('Kf1 kd10 Re5');
const CHASE = 'a7-a6 c6-c7 a6-a7 c7-c6';

describe('xiangqi rules', () => {
  it('starts with red and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['move', step('a4-a6')])).toMatch(/allowed/);
    expect(await m.refused(['move', step('a7-a6')])).toMatch(/allowed/);
    expect(await m.refused(['move', { from: 0, to: 90 }])).toMatch(/two points/);
    expect(await m.refused(['move', 42])).toMatch(/two points/);
    expect(await m.refused(['move', step('a7-a6')], 1)).toMatch(/turn/);
    await m.move(['move', step('h3-e3')]);
    expect(m.turn).toEqual([1]);
    expect(m.state.last).toBe(packed('h3-e3'));
    expect((await play(game, { settings: { color: 'black' } })).turn).toEqual([1]);
  });

  it('keeps the general and guards inside the palace', () => {
    expect(reach(KINGS, 'd1')).toEqual(['d2', 'e1']);
    expect(reach(`${KINGS} Ae2`, 'e2')).toEqual(['d3', 'f1', 'f3']);
    expect(reach(`${KINGS} Af1`, 'f1')).toEqual(['e2']);
    expect(reach(`${KINGS} ad10`, 'd10', 1)).toEqual(['e9']);
  });

  it('stops elephants at the river and when blocked', () => {
    expect(reach(`${KINGS} Ec5`, 'c5')).toEqual(['a3', 'e3']);
    expect(reach(`${KINGS} Ec5 Pb4`, 'c5')).toEqual(['e3']);
    expect(reach(`${KINGS} eg6`, 'g6', 1)).toEqual(['e8', 'i8']);
  });

  it('blocks a horse by the piece beside it', () => {
    expect(reach(`${KINGS} Ha1`, 'a1')).toEqual(['b3', 'c2']);
    expect(reach(`${KINGS} Ha1 Pa2`, 'a1')).toEqual(['c2']);
    expect(reach(`${KINGS} Ha1 pb1`, 'a1')).toEqual(['b3']);
  });

  it('makes cannons jump exactly one piece to capture', () => {
    const open = reach(`${KINGS} Ca1 ha5`, 'a1');
    expect(open).toContain('a4');
    expect(open).not.toContain('a5');
    const jump = reach(`${KINGS} Ca1 Pa3 ha5 hc1`, 'a1');
    expect(jump).toContain('a5');
    expect(jump).not.toContain('a4');
    expect(jump).not.toContain('c1');
    expect(reach(`${KINGS} Ca1 Pa3 pa4 ha5`, 'a1')).not.toContain('a5');
  });

  it('moves soldiers forward, and sideways across the river', () => {
    expect(reach(`${KINGS} Pc5`, 'c5')).toEqual(['c6']);
    expect(reach(`${KINGS} Pc6`, 'c6')).toEqual(['b6', 'c7', 'd6']);
    expect(reach(`${KINGS} Pc10`, 'c10')).toEqual(['b10', 'd10']);
    expect(reach(`${KINGS} pc5`, 'c5', 1)).toEqual(['b5', 'c4', 'd5']);
  });

  it('never lets the generals face each other', () => {
    expect(reach('Kd1 ke10', 'd1')).toEqual(['d2']);
    expect(reach('Ke1 ke10 He5', 'e5')).toEqual([]);
  });

  it('ends on checkmate', async () => {
    const m = await from(setup('Kf1 kd10 Ra9 Rb8'));
    await m.move(['move', step('b8-b10')]);
    expect(m.result).toEqual({ winners: [0] });
    expect(m.state.end?.why).toBe('checkmate');
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('counts having no move as a loss', async () => {
    const m = await from(setup('Ke1 kd10 Rb5'));
    await m.move(['move', step('b5-b9')]);
    expect(inCheck(m.state.board, 1)).toBe(false);
    expect(m.result).toEqual({ winners: [0] });
    expect(m.state.end?.why).toBe('stalemate');
  });

  it('ends on resignation', async () => {
    const m = await play(game);
    await m.move(['resign']);
    expect(m.result).toEqual({ winners: [1] });
  });
});

describe('xiangqi repetition and draws', () => {
  const SHUFFLE = 'b1-c3 b10-c8 c3-b1 c8-b10';

  it('draws when a harmless position comes up three times', () => {
    const s = run(newMatch(), `${SHUFFLE} b1-c3 b10-c8 c3-b1`);
    expect(s.end).toBeNull();
    expect(s.banned).toEqual([]);
    expect(run(s, 'c8-b10').end).toEqual({ winner: null, why: 'repeated' });
  });

  it('forbids endless checks', async () => {
    const s = run(newMatch(0, CHECKER), `${CHECKS} e5-d5 d10-e10`);
    expect(s.fault).toBe('checking');
    expect(s.banned.map(named)).toEqual(['d5-e5']);
    const m = await from(CHECKER);
    for (const x of `${CHECKS} e5-d5 d10-e10`.split(' ')) await m.move(['move', step(x)]);
    expect(await m.refused(['move', step('d5-e5')])).toMatch(/checking forever/);
    await m.move(['move', step('d5-d4')]);
    expect(m.state.fault).toBeNull();
  });

  it('forbids the check that would itself repeat a third time', () => {
    // Black moves first, so Red's check completes the cycle.
    const s = run(
      newMatch(0, setup('Kf1 ke10 Re5', 1)),
      'e10-d10 e5-d5 d10-e10 d5-e5 e10-d10 e5-d5 d10-e10',
    );
    expect(s.banned.map(named)).toEqual(['d5-e5']);
  });

  it('gives the game away if endless checks happen anyway', () => {
    const s = run(newMatch(0, CHECKER), `${CHECKS} e5-d5 d10-e10`);
    advance(s, packed('d5-e5'));
    advance(s, packed('e10-d10'));
    expect(s.end).toEqual({ winner: 1, why: 'checking' });
  });

  it('forbids chasing the same piece forever', () => {
    const s = run(newMatch(0, setup(`${KINGS} Ra7 cc6`)), `${CHASE} a7-a6 c6-c7`);
    expect(s.fault).toBe('chasing');
    expect(s.banned.map(named)).toEqual(['a6-a7']);
  });

  it('allows chasing a protected piece', () => {
    const s = run(newMatch(0, setup(`${KINGS} Ra7 cc6 rc10`)), `${CHASE} ${CHASE}`);
    expect(s.end).toEqual({ winner: null, why: 'repeated' });
  });

  it('allows a soldier to chase forever', () => {
    const cycle = 'b7-c7 c8-b8 c7-b7 b8-c8';
    const s = run(newMatch(0, setup(`${KINGS} Pb7 cc8`)), `${cycle} ${cycle}`);
    expect(s.end).toEqual({ winner: null, why: 'repeated' });
  });

  it('draws when neither side can attack', () => {
    const s = run(newMatch(0, setup(`${KINGS} pd2 Af1`)), 'd1-d2');
    expect(s.end).toEqual({ winner: null, why: 'bare' });
  });

  it('draws after long stretches without a capture, and very long games', () => {
    const quiet = newMatch();
    quiet.trail = new Array(QUIET - 1).fill(0);
    quiet.seen = Array.from({ length: QUIET }, (_, i) => i);
    expect(run(quiet, 'a4-a5').end?.why).toBe('quiet');
    const long = newMatch();
    long.plies = LONGEST - 1;
    expect(run(long, 'a4-a5').end?.why).toBe('long');
    const mate = newMatch(0, setup('Kf1 kd10 Ra9 Rb8'));
    mate.plies = LONGEST - 1;
    expect(run(mate, 'b8-b10').end?.why).toBe('checkmate');
  });

  it('agrees or declines a draw', async () => {
    const m = await play(game);
    expect(await m.refused(['answer', true])).toMatch(/Nobody/);
    await m.move(['offer']);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['move', step('a7-a6')])).toMatch(/answer/);
    expect(await m.refused(['answer', 'yes'])).toMatch(/Accept/);
    await m.move(['answer', false]);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['offer'])).toMatch(/already/);
    await m.move(['move', step('a4-a5')]);
    await m.move(['offer']);
    await m.move(['answer', true]);
    expect(m.result).toEqual({ winners: [] });
  });
});

describe('xiangqi bots', () => {
  it.each(LEVEL_NAMES)('%s mates in one', (level) => {
    const s = newMatch(0, setup('Kf1 kd10 Ra9 Rb5 pi7'));
    advance(s, think(s, level, random()).move);
    expect(s.end?.winner).toBe(0);
  });

  it.each(['medium', 'hard'] as const)('%s wins a hanging chariot', (level) => {
    const s = newMatch(0, setup(`${KINGS} Hb1 rc3 ri7`));
    expect(named(think(s, level, random()).move)).toBe('b1-c3');
  });

  it('hard mates in two', () => {
    const s = newMatch(0, setup('Kf1 ke10 Ra5 Rb6'));
    for (let i = 0; i < 3 && !s.end; i++) advance(s, think(s, 'hard', random()).move);
    expect(s.end).toEqual({ winner: 0, why: 'checkmate' });
  });

  it('hard wins with a lone chariot', () => {
    const r = random();
    const s = newMatch(0, '4k4/9/9/9/9/9/9/9/R8/3K5 w');
    const level = { ...LEVELS.hard, nodes: 200 };
    for (let i = 0; i < 80 && !s.end; i++) advance(s, think(s, 'hard', r, level).move);
    expect(s.end?.winner).toBe(0);
  });

  it('avoids forbidden moves', () => {
    const s = run(newMatch(0, CHECKER), `${CHECKS} e5-d5 d10-e10`);
    expect(allowed(s)).toContain(choose(s, 'medium', random()));
  });

  it('stays inside its node budget', () => {
    const s = newMatch(0, 'r1ea1a3/4kh3/2h1e4/pHp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2EAKAE2 w');
    for (const level of LEVEL_NAMES)
      expect(think(s, level, random()).nodes).toBeLessThanOrEqual(LEVELS[level].nodes + 200);
  });

  it('judges both sides alike', () => {
    expect(evaluate(newMatch().board)).toBe(0);
  });

  it('judges draw offers', async () => {
    const start = await play(game);
    await start.move(['offer']);
    expect(await start.bot(1, 'medium')).toEqual(['answer', false]);
    const lost = await from(setup(`${KINGS} Ra5 Rb6 pi7`));
    await lost.move(['offer']);
    expect(await lost.bot(1, 'medium')).toEqual(['answer', true]);
  });
});

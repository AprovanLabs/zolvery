import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { gift, type Piece, type State, start } from './rules';

const h = (s: string) => s.split('') as Piece[];

function from(hands: string[], more: Partial<State> = {}) {
  return play<typeof game>({
    ...game,
    setup: ({ random }) => ({
      ...start(150, random),
      hands: hands.map(h),
      dealer: 0,
      turn: 0,
      phase: 'play',
      fives: [],
      scored: null,
      scores: [0, 0],
      ...more,
    }),
  });
}

describe('goita', () => {
  it('deals eight each and hides the rest', async () => {
    const m = await play(game);
    expect(m.state.hands.flat()).toHaveLength(32);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v).not.toHaveProperty('hands');
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('matches, passes, and hides the lead', async () => {
    const m = await from(['PLSS', 'GGBB', 'SNNR', 'LLNN']);
    expect(await m.refused(['pass'])).toMatch(/lead/);
    expect(await m.refused(['play', ['P', 'P']])).toMatch(/in your hand/);
    expect(await m.refused(['play', 'x'])).toMatch(/in your hand/);
    await m.move(['play', ['P', 'S']]);
    expect(m.turn).toEqual([1]);
    await m.move(['pass']);
    expect(m.turn).toEqual([2]);
    expect(m.state.passed).toEqual([1]);
    expect((await m.view(0)).pairs[0].first).toBe('P');
    expect((await m.view(2)).pairs[0].first).toBeNull();
    expect(await m.refused(['play', ['N', 'R']])).toMatch(/Match the silver/);
    await m.move(['play', ['S', 'R']]);
    for (let i = 0; i < 3; i++) await m.move(['pass']);
    expect(m.turn).toEqual([2]);
    expect(m.state.passed).toEqual([3, 0, 1]);
  });

  it('limits kings', async () => {
    const m = await from(['PPLNSS', 'KGGR', 'KNSS', 'LLBB']);
    await m.move(['play', ['P', 'L']]);
    expect(await m.refused(['play', ['K', 'G']])).toMatch(/Match the lance/);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.turn).toEqual([3]);
    await m.move(['pass']);
    await m.move(['play', ['P', 'N']]);
    expect(await m.refused(['play', ['K', 'K']])).toMatch(/in your hand/);
    await m.move(['pass']);
    await m.move(['play', ['N', 'S']]);
    await m.move(['pass']);
    expect(m.turn).toEqual([0]);
    const k = await from(['KKPL', 'GGSS', 'NNSS', 'LLBB']);
    await k.move(['play', ['K', 'K']]);
    for (let i = 0; i < 3; i++) await k.move(['pass']);
    expect(k.turn).toEqual([0]);
    const n = await from(['KGSS', 'PPLL', 'PPLL', 'PPLL']);
    expect(await n.refused(['play', ['G', 'K']])).toMatch(/other king/);
  });

  it('scores the last attack and doubles a pair', async () => {
    const m = await from(['RR', 'PPLL', 'PPLL', 'PPLL']);
    await m.move(['play', ['R', 'R']]);
    expect(m.state.scores).toEqual([80, 0]);
    expect(m.turn).toEqual([0, 1, 2, 3]);
    for (const s of [0, 1, 2, 3]) await m.move(['next'], s);
    expect(m.state.hand).toBe(2);
    expect(m.state.dealer).toBe(0);

    const n = await from(['PGLL', 'GG', 'PPSS', 'PPSS'], { scores: [0, 130] });
    await n.move(['play', ['P', 'G']]);
    await n.move(['play', ['G', 'G']]);
    expect(n.state.scores).toEqual([0, 160]);
    expect(n.result?.winners).toEqual([1, 3]);
  });

  it('rewards many pawns', async () => {
    expect(gift(['PPPPPPPP', 'L', 'L', 'L'].map(h))?.points).toBe(100);
    expect(gift(['PPPPPPPR', 'L', 'L', 'L'].map(h))?.points).toBe(80);
    expect(gift(['PPPPPPGR', 'L', 'L', 'L'].map(h))?.points).toBe(40);
    expect(gift(['PPPPPLLL', 'L', 'PPPPPNNN', 'L'].map(h))?.points).toBe(150);
    const m = await from(['PPPPPLLL', 'GGBB', 'SSNN', 'LLNN'], {
      phase: 'ask',
      fives: [0],
      turn: 2,
    });
    expect(await m.refused(['play', ['S', 'N']])).toMatch(/No pieces/);
    await m.move(['keep', true]);
    expect(m.state.phase).toBe('play');
    expect(m.turn).toEqual([0]);
  });

  it('finishes on its best piece', async () => {
    const m = await from(['PR', 'PPLL', 'PPLL', 'PPLL']);
    expect(await m.bot(0, 'hard')).toEqual(['play', ['P', 'R']]);
    const n = await from(['PGLL', 'GR', 'PPSS', 'PPSS']);
    await n.move(['play', ['P', 'G']]);
    expect(await n.bot(1, 'medium')).toEqual(['play', ['G', 'R']]);
  });
});

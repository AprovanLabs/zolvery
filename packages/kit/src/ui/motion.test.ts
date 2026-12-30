import { describe, expect, it } from 'vitest';
import type { Race } from '../play/dice';
import { preferBridge, preferencesOf, withPreferences } from '../runtime/prefer';
import { hold, holding, release, shownRace } from './hold';
import { follow, type Held, infer } from './shifts';

const board = (cells: string) =>
  cells.split(' ').map((c, i): Held | null => {
    if (c === '.') return null;
    const [kind, n] = c.split(':');
    return { kind, side: kind[0], count: Number(n ?? 1), x: i * 10, y: 0 };
  });

describe('guessing moves', () => {
  it('moves a piece and takes the one it lands on', () => {
    const s = infer(board('a1 . b1'), board('. . a1'));
    expect(s.moves).toEqual([{ path: [0, 2], after: -1 }]);
    expect(s.taken).toEqual([{ at: 2, by: 0 }]);
  });

  it('follows a piece that changed on the way', () => {
    expect(infer(board('a1 .'), board('. a2')).moves).toHaveLength(1);
  });

  it('places new pieces and turns changed ones', () => {
    expect(infer(board('a .'), board('b c'))).toMatchObject({ turned: [0], placed: [1] });
  });

  it('keeps pieces apart when they only land', () => {
    expect(infer(board('a .'), board('. a'), false)).toMatchObject({
      moves: [],
      placed: [1],
      taken: [{ at: 0, by: -1 }],
    });
  });

  it('ignores a whole new board', () => {
    const full = Array(20).fill('a').join(' ');
    const empty = Array(20).fill('.').join(' ');
    expect(infer(board(empty), board(full)).placed).toEqual([]);
  });
});

describe('following paths', () => {
  it('sends a knocked-off piece home after the hit', () => {
    const s = follow(board('a:3 a b b:2'), board('a:3 . a b:3'), [[1, 2]]);
    expect(s?.moves).toEqual([
      { path: [1, 2], after: -1 },
      { path: [2, 3], after: 0 },
    ]);
    expect(s?.taken).toEqual([]);
  });

  it('takes what a jump passed over', () => {
    const s = follow(board('a b . b .'), board('. . . . a'), [[0, 2, 4]]);
    expect(s?.taken.map((t) => t.at)).toEqual([1, 3]);
  });

  it('goes on from partway along', () => {
    const s = follow(board('. a . b .'), board('. . . . a'), [[0, 1, 4]]);
    expect(s?.moves[0].path).toEqual([1, 4]);
    const t = follow(board('. . . a .'), board('a . . . .'), [[4, 3, 0]]);
    expect(t?.moves[0].path).toEqual([3, 0]);
  });

  it('refuses paths from an earlier move', () => {
    expect(follow(board('a:2 a:2'), board('a:3 a:1'), [[0, 1]])).toBeNull();
    expect(follow(board('. a'), board('a .'), [[0, 1]])).toBeNull();
  });
});

describe('holding throws', () => {
  const mine = (s: number) => s === 0;
  const was = { throws: 4, thrown: { seat: 1, dice: [2] } };
  const race: Race = { turn: 0, dice: [3], thrown: { seat: 0, dice: [3] }, passed: [], throws: 5 };

  it('hides a throw until the player rolls', () => {
    const h = hold(race, was, mine);
    expect(shownRace(race, h)).toMatchObject({ dice: [], thrown: was.thrown, throws: 4 });
    expect(shownRace(race, release(h, mine))).toBe(race);
  });

  it('shows a dead throw and waits again', () => {
    const passed = [
      { seat: 0, dice: [0] },
      { seat: 1, dice: [0] },
    ];
    const r = { ...race, passed, throws: 7 };
    const h = release(hold(r, was, mine), mine);
    expect(shownRace(r, h)).toMatchObject({ turn: 0, dice: [], passed, throws: 6 });
    expect(holding(release(h, mine))).toBe(false);
  });

  it('leaves throws for other players alone', () => {
    expect(holding(hold({ ...race, turn: 1 }, was, mine))).toBe(false);
  });
});

describe('preferences', () => {
  it('keeps only known choices', () => {
    expect(preferencesOf({ auto: false, other: 1 })).toEqual({ auto: false });
    expect(preferencesOf({ auto: 'yes' })).toEqual({});
    expect(preferencesOf(null)).toEqual({});
    expect(withPreferences({ seq: 1 }, { auto: true })).toEqual({ seq: 1, prefer: { auto: true } });
  });

  it('answers its own call and passes on the rest', () => {
    const kept: unknown[] = [];
    const call = preferBridge(
      () => 'next',
      (p) => kept.push(p),
    );
    expect(call('match', 'prefer', { auto: true })).toEqual({ ok: true });
    expect(call('match', 'prefer', {})).toMatchObject({ ok: false });
    expect(call('match', 'move', {})).toBe('next');
    expect(kept).toEqual([{ auto: true }]);
  });
});

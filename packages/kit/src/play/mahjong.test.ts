import { describe, expect, it } from 'vitest';
import { chance } from '../runtime';
import {
  isMahjongTile,
  MAHJONG,
  mahjongName,
  mahjongRank,
  mahjongSet,
  mahjongSuit,
  parseMahjong as P,
  setsAndPair,
} from '.';

describe('mahjong tiles', () => {
  it('makes a set of 136', () => {
    const all = mahjongSet();
    expect(all).toHaveLength(136);
    expect(new Set(all).size).toBe(34);
    expect(all.every(isMahjongTile)).toBe(true);
    expect(mahjongSet(chance('ab'.repeat(32)))).not.toEqual(all);
  });

  it('reads and names tiles', () => {
    expect(P('12d 4w, 3r')).toEqual(['1d', '2d', '4w', '3r']);
    expect(() => P('5w')).toThrow();
    expect(() => P('12')).toThrow();
    for (const bad of ['0d', '4r', '1x', '11d', 5, null, '1constructor'])
      expect(isMahjongTile(bad)).toBe(false);
    expect(mahjongName('5d')).toBe('5 of dots');
    expect(mahjongName('2w')).toBe('South wind');
    expect(mahjongName('3r')).toBe('White dragon');
    expect(mahjongSuit('7b')).toBe('b');
    expect(mahjongRank('7b')).toBe(7);
  });
});

describe('sets and a pair', () => {
  it('recognizes complete hands', () => {
    expect(MAHJONG.complete(P('123d 456b 789c 111w 22r'))).toBe(true);
    expect(MAHJONG.complete(P('123w 456b 789c 111d 22r'))).toBe(false);
    expect(MAHJONG.complete(P('89d 1b 456b 789c 111w 22r'))).toBe(false);
    expect(MAHJONG.complete(P('123d 22r'), 1)).toBe(true);
    expect(MAHJONG.complete(P('123d 22r'))).toBe(false);
  });

  it('finds every split and every wait', () => {
    expect(MAHJONG.splits(P('111222333d 55c'), 3)).toHaveLength(2);
    expect(MAHJONG.waits(P('1112345678999d'))).toEqual(P('123456789d'));
    expect(MAHJONG.waits(P('123d 456b 789c 111w 2r'))).toEqual(['2r']);
    expect(MAHJONG.waits(P('147d 258b 369c 1234w'))).toEqual([]);
  });

  it('measures the distance to a ready hand', () => {
    expect(MAHJONG.away(P('123d 456b 789c 111w 22r'))).toBe(-1);
    expect(MAHJONG.away(P('123d 456b 789c 111w 2r'))).toBe(0);
    expect(MAHJONG.away(P('123d 456b 789c 11w 2r 9d'))).toBe(1);
    expect(MAHJONG.away(P('147d 258b 369c 1234w'))).toBe(8);
  });

  it('arranges hands consistently with their distance', () => {
    const random = chance('cd'.repeat(32));
    for (let i = 0; i < 300; i++) {
      const sets = 1 + (i % 4);
      const hand = mahjongSet(random).slice(0, sets * 3 + 1 + (i % 2));
      const d = MAHJONG.away(hand, sets);
      const a = MAHJONG.arrange(hand, sets);
      const used = [...a.sets.flat(), ...a.partials.flat(), ...a.loose];
      if (a.pair) used.push(a.pair, a.pair);
      expect(MAHJONG.sort(used)).toEqual(MAHJONG.sort(hand));
      expect(
        2 * sets -
          2 * a.sets.length -
          Math.min(a.partials.length, sets - a.sets.length) -
          (a.pair ? 1 : 0),
      ).toBe(d);
      if (hand.length === sets * 3 + 1) expect(MAHJONG.waits(hand, sets).length > 0).toBe(d === 0);
    }
  });

  it('works for other sets of tiles', () => {
    const r = setsAndPair([[1, 2, 3, 4, 5]], [9], 2, 3);
    expect(r.complete([1, 2, 3, 9, 9, 9, 5, 5])).toBe(true);
    expect(r.waits([1, 2, 3, 9, 9, 9, 5])).toEqual([5]);
    expect(r.sort([9, 2, 1])).toEqual([1, 2, 9]);
  });
});

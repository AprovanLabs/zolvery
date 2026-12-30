import { describe, expect, it } from 'vitest';
import {
  type Domino,
  dominoHalves,
  dominoId,
  dominoName,
  dominoPips,
  dominoSet,
  emptyLine,
  endsFor,
  isDomino,
  layDomino,
  lineEnds,
  linePlays,
  otherHalf,
  sortDominoes,
} from '../play/dominoes';
import { type Box2, frameOf, snake } from './snake';

const rect = (b: Box2) => [b.x, b.y, b.x + (b.across ? 2 : 1), b.y + (b.across ? 1 : 2)];
const overlap = (a: Box2, b: Box2) => {
  const [p, q] = [rect(a), rect(b)];
  return p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
};

describe('dominoes', () => {
  it('makes and reads a set', () => {
    expect(new Set(dominoSet())).toHaveProperty('size', 28);
    expect(dominoSet(undefined, 9)).toHaveLength(55);
    expect(dominoHalves('36')).toEqual([3, 6]);
    expect(dominoPips('36')).toBe(9);
    expect(otherHalf('36', 3)).toBe(6);
    expect(dominoId('63')).toBe('36');
    expect(dominoName('55')).toBe('Double 5');
    expect(sortDominoes(['12', '66', '34'])).toEqual(['66', '34', '12']);
    expect([isDomino('36'), isDomino('3'), isDomino(36)]).toEqual([true, false, false]);
  });

  it('lays a line from both ends', () => {
    let l = layDomino(emptyLine(), '36', 'right');
    l = layDomino(l, '46', 'right');
    l = layDomino(l, '34', 'left');
    expect(l).toEqual({ tiles: ['43', '36', '64'], start: 1 });
    expect(lineEnds(l)).toEqual([4, 4]);
    expect(endsFor(l, '14')).toEqual(['left', 'right']);
    expect(linePlays(l, ['12', '45'])).toHaveLength(2);
  });

  it('winds long lines without overlaps', () => {
    for (let k = 0; k < 40; k++) {
      const set = dominoSet().sort(
        (a, b) =>
          ((dominoPips(a) * 7 + k * Number(a)) % 31) - ((dominoPips(b) * 7 + k * Number(b)) % 31),
      );
      let l = layDomino(emptyLine(), set[k % 28], 'right');
      const used = new Set<Domino>(l.tiles);
      for (let i = 0; i < 28; i++) {
        const plays = linePlays(
          l,
          set.filter((d) => !used.has(d)),
        );
        if (!plays.length) break;
        const want = k % 3 === 0 ? 'left' : k % 3 === 1 ? 'right' : i % 2 ? 'left' : 'right';
        const p = plays.find((x) => x.end === want) ?? plays[0];
        used.add(p.tile);
        l = layDomino(l, p.tile, p.end);
      }
      for (const s of [snake(l, 11), snake(l)]) {
        expect(frameOf(s).w).toBeGreaterThan(0);
        const boxes = [...s.laid, s.left!, s.right!];
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++)
            expect(overlap(boxes[i], boxes[j])).toBe(false);
        for (const t of s.laid) expect([t.a, t.b].sort()).toEqual(dominoHalves(t.tile).sort());
      }
    }
  });
});

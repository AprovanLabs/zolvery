import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { routes } from './flood';
import { ALL_DIRS, grid } from './grid';
import { hexGrid } from './hex';
import { fairStarts, landmasses, noiseField, terrain } from './terrain';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const g = grid(14);

describe('noiseField', () => {
  it('repeats for one seed and stays smooth', () => {
    const a = noiseField(seed(3), g, { scale: 6, layers: 1 });
    expect(noiseField(seed(3), g, { scale: 6, layers: 1 })).toEqual(a);
    expect(noiseField(seed(4), g)).not.toEqual(a);
    expect(Math.min(...a)).toBe(0);
    expect(Math.max(...a)).toBe(1);
    let near = 0;
    let far = 0;
    for (const i of g.cells) {
      near += Math.abs(a[i] - a[g.neighbors(i)[0]]);
      far += Math.abs(a[i] - a[g.size - 1 - i]);
    }
    expect(near).toBeLessThan(far / 2);
  });
});

describe('landmasses', () => {
  it('groups joined cells, largest first', () => {
    const b = grid(3);
    const land = [1, 0, 1, 0, 1, 1, 0, 0, 1];
    expect(landmasses(b, (i) => !!land[i]).map((l) => l.length)).toEqual([4, 1]);
    expect(landmasses(b, (i) => !!land[i], ALL_DIRS)).toHaveLength(1);
  });
});

describe('fairStarts', () => {
  it('keeps starts apart and off the edge', () => {
    const s = fairStarts(seed(), g, 4, { gap: 5 });
    expect(s).toHaveLength(4);
    for (const a of s) {
      expect(g.neighbors(a)).toHaveLength(4);
      for (const b of s) if (a !== b) expect(g.distance(a, b)).toBeGreaterThanOrEqual(5);
    }
  });

  it('evens out what surrounds each start', () => {
    const worth = (i: number) => (g.col(i) < 7 ? 3 : 1);
    const sum = (i: number) =>
      [i, ...routes(g, i, { most: 2 }).reached].reduce((n, j) => n + worth(j), 0);
    const [a, b] = fairStarts(seed(2), g, 2, { worth, gap: 4 });
    expect(Math.abs(sum(a) - sum(b))).toBeLessThanOrEqual(4);
  });

  it('stays on one joined area and copes with too little room', () => {
    const open = (i: number) => g.col(i) !== 4;
    const s = fairStarts(seed(), g, 3, { open, gap: 30 });
    expect(s).toHaveLength(3);
    for (const i of s) expect(g.col(i)).toBeGreaterThan(4);
    expect(fairStarts(seed(), g, 3, { fits: (i) => i === 20 })).toEqual([20]);
  });
});

describe('terrain', () => {
  it('makes the same map from the same seed', () => {
    const a = terrain(seed(5), g, { starts: 3 });
    expect(terrain(seed(5), g, { starts: 3 })).toEqual(a);
    expect(new Set(a.tiles)).toEqual(new Set(['water', 'plain', 'forest', 'mountain']));
    expect(a.starts).toHaveLength(3);
    for (const i of a.starts) expect(a.tiles[i]).toBe('plain');
  });

  it('joins starts by land around blocked ground', () => {
    for (let i = 1; i <= 6; i++) {
      const t = terrain(seed(i), g, {
        sea: 0.6,
        starts: 4,
        biomes: [{ id: 'mountain', share: 0.3, on: 'high', blocked: true }, { id: 'plain' }],
      });
      const { steps } = routes(g, t.starts[0], { open: (c) => t.tiles[c] === 'plain' });
      expect(t.starts).toHaveLength(4);
      for (const c of t.starts) expect(steps[c]).toBeGreaterThanOrEqual(0);
    }
  });

  it('makes several islands', () => {
    for (let i = 1; i <= 5; i++) {
      const t = terrain(seed(i), grid(16), { shape: 'islands', starts: 2 });
      expect(t.islands.length).toBeGreaterThan(1);
      expect(t.starts).toHaveLength(2);
    }
  });

  it('places biomes of its own and gives every start its surroundings', () => {
    const t = terrain<'sea' | 'snow' | 'sand'>(seed(7), g, {
      shape: 'lakes',
      sea: 0.1,
      water: 'sea',
      biomes: [{ id: 'snow', share: 0.3, on: 'cold' }, { id: 'sand' }],
      starts: 2,
      reach: 1,
      home: ['snow', 'sand'],
    });
    const snow = g.cells.filter((i) => t.tiles[i] === 'snow');
    expect(snow.reduce((n, i) => n + g.row(i), 0) / snow.length).toBeLessThan(6);
    for (const s of t.starts) {
      const near = g.neighbors(s).map((i) => t.tiles[i]);
      expect(near).toContain('snow');
      expect(near).toContain('sand');
    }
  });

  it('works on hex boards and falls back to dry land', () => {
    const h = hexGrid(5);
    const t = terrain(seed(), h, { starts: 3 });
    expect(t.tiles).toHaveLength(h.size);
    expect(t.starts).toHaveLength(3);
    const dry = terrain(seed(), h, { starts: 2, playable: () => false });
    expect(dry.tiles).not.toContain('water');
    expect(dry.islands).toHaveLength(1);
  });
});

describe('routes with halt', () => {
  it('enters halting cells without passing through', () => {
    const b = grid(1, 5);
    const r = routes(b, 0, { halt: (i) => i === 2 });
    expect(r.steps).toEqual([0, 1, 2, -1, -1]);
    expect(routes(b, 2, { halt: (i) => i === 2 }).reached).toHaveLength(4);
    const c = grid(2, 3);
    const around = routes(c, 0, { halt: (i) => i === 1 });
    expect(around.path(5)).toEqual([5, 4, 3, 0]);
    expect(around.away(1)).toBe(-1);
  });
});

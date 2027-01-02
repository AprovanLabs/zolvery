import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { ARENA_STYLES } from './arenagen';
import {
  type ArenaKind,
  type ArenaMap,
  type ArenaPiece,
  type ArenaSymmetry,
  arenaMaps,
} from './arenamap';
import { court, type SportSpot } from './sport';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const W = 1200;
const H = 700;
const field = court({ width: W, height: H, line: 100 });
const keep = [{ x: 100, y: 350, r: 160 }];
const far = (a: SportSpot, b: SportSpot) => Math.hypot(a.x - b.x, a.y - b.y);
const piece = (kind: ArenaKind, ax: number, ay: number, bx = ax, by = ay, r = 15): ArenaPiece => ({
  kind,
  ax,
  ay,
  bx,
  by,
  r,
});
const made = (pieces: ArenaPiece[], more = {}) => {
  const maps = arenaMaps({ court: field, symmetry: 'none', fixed: { one: pieces }, ...more });
  return maps.of(maps.fixed('one'));
};

/** Walks from a to b by following `route`, as a bot would. */
function walk(m: ArenaMap, a: SportSpot, b: SportSpot) {
  const p = { x: a.x, y: a.y };
  for (let i = 0; i < 600 && far(p, b) > 8; i++) {
    const r = m.route(p, b);
    const d = far(p, r) || 1;
    const k = Math.min(6, d) / d;
    p.x += (r.x - p.x) * k;
    p.y += (r.y - p.y) * k;
    m.push(p);
  }
  return far(p, b);
}

describe('generated arena maps', () => {
  const maps = arenaMaps({ court: field, keep });

  it('makes the same map from the same number', () => {
    const n = maps.draw(seed(3));
    expect(maps.draw(seed(3))).toBe(n);
    expect(maps.draw(seed(4))).not.toBe(n);
    const again = arenaMaps({ court: field, keep }).of(n);
    expect(again.solids).toEqual(maps.of(n).solids);
    expect(again.grounds).toEqual(maps.of(n).grounds);
    expect(maps.of(n)).toBe(maps.of(n));
  });

  it.each(ARENA_STYLES)('makes fair, reachable %s maps', (style) => {
    for (let i = 1; i <= 8; i++) {
      const m = maps.of(maps.draw(seed(i), style));
      expect(m.style).toBe(style);
      expect(m.solids.length).toBeGreaterThan(0);
      expect(m.joined()).toBe(true);
      expect(m.room(100, 350)).toBeGreaterThanOrEqual(160);
      for (let x = 50; x < W / 2; x += 70)
        for (let y = 40; y < H; y += 70) {
          expect(m.room(W - x, H - y)).toBeCloseTo(m.room(x, y), 6);
          expect(m.pace(W - x, H - y)).toBe(m.pace(x, y));
        }
      const way = m.path(field.home(0), field.home(1));
      for (let k = 1; k < way.length; k++)
        expect(m.clear(way[k - 1].x, way[k - 1].y, way[k].x, way[k].y)).toBe(true);
      if (i <= 3) expect(walk(m, field.home(0), field.home(1))).toBeLessThanOrEqual(8);
    }
  });

  it('walks between any two open places', () => {
    for (let i = 1; i <= 12; i++) {
      const m = maps.of(maps.draw(seed(i)));
      const spots = m.spread(5, seed(i));
      expect(spots).toHaveLength(5);
      for (let k = 0; k < 4; k++) expect(walk(m, spots[k], spots[k + 1])).toBeLessThanOrEqual(8);
    }
  });

  it.each<ArenaSymmetry>(['left-right', 'four-way', 'none'])('supports %s symmetry', (how) => {
    const other = arenaMaps({ court: { width: 900, height: 900 }, radius: 16, symmetry: how });
    for (const style of ARENA_STYLES) {
      const m = other.of(other.draw(seed(2), style));
      expect(m.style).toBe(style);
      expect(m.joined()).toBe(true);
      if (how === 'none') continue;
      for (let x = 30; x < 450; x += 60)
        for (let y = 30; y < 450; y += 60) {
          expect(m.room(900 - x, y)).toBeCloseTo(m.room(x, y), 6);
          if (how === 'four-way') expect(m.room(x, 900 - y)).toBeCloseTo(m.room(x, y), 6);
        }
    }
  });

  it('builds only with the kinds asked for', () => {
    const stone = arenaMaps({ court: field, solids: ['wall', 'rock'], grounds: [] });
    for (let i = 1; i <= 10; i++) {
      const m = stone.of(stone.draw(seed(i), i === 1 ? 'river' : undefined));
      expect(m.style).not.toBe('river');
      expect(m.grounds).toHaveLength(0);
      expect(m.solids.every((p) => p.kind === 'wall' || p.kind === 'rock')).toBe(true);
    }
  });

  it('falls back to open ground when nothing is playable', () => {
    const never = arenaMaps({ court: field, playable: () => false });
    const m = never.of(never.draw(seed()));
    expect(m.style).toBe('open');
    expect(m.solids).toHaveLength(0);
  });
});

describe('arena terrain', () => {
  const wall = piece('wall', 600, 200, 600, 500);
  const a = { x: 500, y: 350 };
  const b = { x: 700, y: 350 };

  it('repeats hand-made maps for the other side', () => {
    const maps = arenaMaps({
      court: field,
      fixed: { home: [piece('rock', 300, 200, 300, 200, 30)] },
    });
    const m = maps.of(maps.draw(seed(), 'home'));
    expect(m.style).toBe('home');
    expect(m.solids.map((p) => [p.ax, p.ay])).toEqual([
      [300, 200],
      [900, 500],
    ]);
  });

  it('stops runners and slides them along', () => {
    const m = made([wall]);
    const body = { x: 575, y: 350, vx: 100, vy: 50 };
    expect(m.push(body)).toBe(true);
    expect(body).toEqual({ x: 565, y: 350, vx: 0, vy: 50 });
    expect(m.push(body)).toBe(false);
    const s = m.stand(600, 350);
    expect(m.room(s.x, s.y)).toBeGreaterThanOrEqual(20);
  });

  it('finds the way around', () => {
    const m = made([wall]);
    expect(m.clear(a.x, a.y, b.x, b.y)).toBe(false);
    expect(m.route(a, b).far).toBeGreaterThan(350);
    expect(m.route(a, { x: 400, y: 350 })).toEqual({ x: 400, y: 350, far: 100 });
    expect(walk(m, a, b)).toBeLessThanOrEqual(8);
    // A goal inside an obstacle ends beside it.
    const r = m.route(a, { x: 600, y: 350 });
    expect(m.room(r.x, r.y)).toBeGreaterThanOrEqual(19);
  });

  it('blocks sight with tall terrain only', () => {
    const m = made([wall]);
    expect(m.sight(a, b)).toBe(false);
    expect(m.cast(a, b)).toBeCloseTo(85 / 200, 2);
    const hide = m.shelter({ x: 700, y: 150 }, a)!;
    expect(m.sight(a, hide)).toBe(false);
    const low = made([{ ...wall, kind: 'hedge' }]);
    expect(low.sight(a, b)).toBe(true);
    expect(low.cast(a, b)).toBe(1);
    expect(low.cast(a, b, 0, true)).toBeLessThan(0.5);
    expect(made([wall], { traits: { wall: { tall: false } } }).sight(a, b)).toBe(true);
  });

  it('changes pace on ground and leads around mud', () => {
    const m = made([piece('mud', 600, 330, 600, 370, 50), piece('track', 200, 100, 400, 100, 25)]);
    expect(m.under(600, 350)?.kind).toBe('mud');
    expect(m.under(100, 600)).toBeNull();
    expect(m.pace(600, 350)).toBeLessThan(1);
    expect(m.pace(300, 100)).toBeGreaterThan(1);
    expect(m.pace(100, 600)).toBe(1);
    const way = m.path({ x: 400, y: 350 }, { x: 800, y: 350 });
    expect(way.length).toBeGreaterThan(2);
  });

  it('lists openings and tells when ground is shut off', () => {
    const m = made([wall]);
    const ways = m.openings(600);
    expect(ways).toHaveLength(2);
    expect(ways[0].to).toBeLessThan(200);
    expect(ways[1].from).toBeGreaterThan(500);
    expect(m.joined()).toBe(true);
    expect(made([piece('wall', 600, 0, 600, H)]).joined()).toBe(false);
  });
});

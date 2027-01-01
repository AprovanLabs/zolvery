import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { arena, type Replays, toShot } from '../play/physics';
import { BallIcon, framing, lens, ShotTable, split, turnBy } from './aim';
import { indexOf, resume, spotsAt, trim } from './replay';
import { BAR, COLUMN, GAP, ROW, stance, turns } from './stance';

const a = arena({ width: 800, height: 400, radius: 10, holes: [{ at: [700, 200], r: 20 }] });

describe('aiming', () => {
  it('maps between the table and a turned picture', () => {
    const f = framing(800, 400, true);
    expect([f.w, f.h]).toEqual([400, 800]);
    expect(f.toView([0, 0])).toEqual([0, 800]);
    expect(f.toTable(f.toView([120, 30]))).toEqual([120, 30]);
    // Up the screen is along the table.
    expect(f.dirToTable([0, -1])[0]).toBe(1);
  });

  it('maps directions both ways in either orientation', () => {
    for (const turned of [false, true, 0, 1, 2, 3, -1]) {
      const f = framing(800, 400, turned);
      const o = f.toView([300, 200]);
      const p = f.toView([303, 204]);
      const v = f.dirToView([3, 4]);
      expect([p[0] - o[0], p[1] - o[1]]).toEqual(v);
      expect(f.dirToTable(v)).toEqual([3, 4]);
      expect(f.toTable(p)).toEqual([303, 204]);
    }
  });

  it('finds the point under a finger in a letterboxed picture', () => {
    const l = lens({ left: 10, top: 20, width: 300, height: 400 }, 400, 800);
    expect(l.k).toBe(0.5);
    expect(l.at(60, 20)).toEqual([0, 0]);
    expect(l.at(260, 420)).toEqual([400, 800]);
  });

  it('turns with the finger and damps turns near the body', () => {
    expect(turnBy([0, 0], [200, 0], [200, 10], 100)).toBeCloseTo(0.05);
    expect(turnBy([0, 0], [20, 0], [20, 10], 100)).toBeCloseTo(0.1);
    expect(turnBy([0, 0], [200, 0], [250, 0], 100)).toBe(0);
  });

  it('splits a cut shot', () => {
    const c = a.cast(
      [
        [100, 100],
        [300, 110],
      ],
      0,
      1,
      0,
    );
    const s = split([1, 0], c);
    expect(s.struck[1]).toBeCloseTo(0.5);
    expect(s.after[1]).toBeLessThan(0);
    expect(s.struck[0] * s.after[0] + s.struck[1] * s.after[1]).toBeCloseTo(0);
  });

  it('makes a table from its options', () => {
    const draw = (arena: Parameters<typeof ShotTable>[0]['arena']) =>
      renderToStaticMarkup(
        createElement(ShotTable, {
          arena,
          spots: [
            [100, 100],
            [300, 100],
          ],
          ball: (i) => ({ name: `Puck ${i}` }),
          onShoot: () => {},
          toward: [1, 0],
        }),
      );
    expect(draw(a.options)).toBe(draw(a));
  });

  it('draws the table and its controls', () => {
    const html = renderToStaticMarkup(
      createElement(ShotTable, {
        arena: a,
        spots: [[100, 100], [300, 100], null],
        ball: (i) => ({ seat: i, name: `Puck ${i}` }),
        onShoot: () => {},
        toward: [1, 0],
        spin: true,
      }),
    );
    expect(html.match(/data-ball=/g)).toHaveLength(2);
    expect(html).toContain('toward Puck 1');
    expect(html).toContain('Shoot power');
    expect(html).toContain('data-shape="ring"');
    expect(renderToStaticMarkup(createElement(BallIcon, { label: 8, name: 'Ball 8' }))).toContain(
      'aria-label="Ball 8"',
    );
  });
});

describe('stance', () => {
  const shape = { w: 1000, h: 500, margin: 40, turn: 'auto' as const, column: COLUMN };

  it('stands wide tables upright on portrait screens only', () => {
    expect(turns(1000, 500, true)).toBe(true);
    expect(turns(1000, 500, false)).toBe(false);
    expect(turns(500, 1000, true)).toBe(false);
    expect(turns(520, 500, true)).toBe(false);
    expect(
      stance({ ...shape, turn: false }, { width: 380, height: 600, portrait: true }).turned,
    ).toBe(false);
  });

  it('fits the table and its controls in the space', () => {
    for (const [width, height] of [
      [360, 360],
      [380, 480],
      [400, 700],
      [780, 960],
      [900, 480],
      [800, 200],
    ]) {
      const s = stance(shape, { width, height, portrait: height > width });
      const w = s.width + BAR + GAP + (s.beside ? COLUMN + GAP : 0);
      const h = s.height + (s.beside ? 0 : ROW + GAP);
      expect(w).toBeLessThanOrEqual(width);
      expect(h).toBeLessThanOrEqual(height);
      expect(s.height > s.width).toBe(height > width);
    }
  });

  it('moves controls aside when height is short', () => {
    expect(stance(shape, { width: 380, height: 460, portrait: true }).beside).toBe(true);
    expect(stance(shape, { width: 380, height: 760, portrait: true }).beside).toBe(false);
    expect(stance(shape, { width: 1200, height: 460, portrait: false }).beside).toBe(false);
    expect(stance(shape, { width: 800, height: 200, portrait: false }).beside).toBe(true);
  });

  it('honors a cap and keeps a usable size', () => {
    expect(
      stance({ ...shape, tall: 300 }, { width: 1200, height: 900, portrait: false }).height,
    ).toBe(300);
    expect(stance(shape, { width: 1200, height: 20, portrait: false }).width).toBe(260);
  });
});

describe('replays', () => {
  const r = (count: number, kept: number): Replays<unknown> => ({
    count,
    recent: Array(kept).fill(0),
  });

  it('resumes where it left off, within what is kept', () => {
    expect(resume(3, r(5, 5))).toBe(3);
    expect(resume(3, r(30, 16))).toBe(20);
    expect(resume(3, r(8, 2))).toBe(6);
    expect(resume(9, r(0, 0))).toBe(0);
    expect(indexOf(r(30, 16), 20)).toBe(6);
  });

  it('reads positions between frames', () => {
    const roll = a.roll([[100, 200]], 0, toShot(1, 0, 0.8), { record: true });
    expect(spotsAt(roll, -1)).toEqual([[100, 200]]);
    const f = roll.track!.frames;
    expect(spotsAt(roll, 0.5 / 60)[0]![0]).toBeCloseTo((f[0][0] + f[1][0]) / 2);
    expect(spotsAt(roll, roll.time)).toEqual([null]);
  });

  it('trims only the unseen tail', () => {
    const roll = a.roll([[100, 100]], 0, toShot(1, 0, 0.6), { record: true });
    const cut = trim(roll, 1.5);
    expect(cut.time).toBeLessThan(roll.time);
    expect(cut.time).toBeGreaterThan(roll.time * 0.7);
  });
});

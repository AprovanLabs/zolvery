import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { arena, type Replays, toShot } from '../play/physics';
import { BallIcon, framing, ShotTable, split, turnBy } from './aim';
import { indexOf, resume, spotsAt, trim } from './replay';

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

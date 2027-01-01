import { describe, expect, it } from 'vitest';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import {
  BRIDGE_ROOM,
  readRoom,
  readShape,
  roomBridge,
  roomNotice,
  shapeNotice,
} from '../runtime/room';
import { chooseGrowth, columnWidth, MOST, scaled, share } from './grow';
import { grownWidth, rack, rackFor, rackRows, stripFor } from './layout';

const tall = (at: (g: number) => number) => (g: number) => ({ height: at(g), spill: 0 });

describe('growth', () => {
  it('takes the largest size that fits', () => {
    const g = chooseGrowth(
      600,
      tall((x) => 200 + 300 * x),
    );
    expect(g).toBeGreaterThan(1.3);
    expect(200 + 300 * g).toBeLessThanOrEqual(600);
    expect(
      chooseGrowth(
        2000,
        tall((x) => 300 * x),
      ),
    ).toBe(MOST);
  });

  it('never shrinks and leaves alone what does not answer', () => {
    expect(
      chooseGrowth(
        400,
        tall((x) => 500 * x),
      ),
    ).toBe(1);
    expect(
      chooseGrowth(
        800,
        tall(() => 300),
      ),
    ).toBe(1);
  });

  it('stops where the width holds the board back', () => {
    const g = chooseGrowth(
      2000,
      tall((x) => 300 * Math.min(x, 1.2)),
    );
    expect(g).toBeGreaterThanOrEqual(1.19);
    expect(g).toBeLessThan(1.22);
  });

  it('refuses sizes that spill sideways', () => {
    const g = chooseGrowth(2000, (x) => ({ height: 300 * x, spill: x > 1.25 ? 20 : 0 }));
    expect(g).toBeLessThanOrEqual(1.25);
    expect(g).toBeGreaterThan(1.2);
  });

  it('shares spare height within limits', () => {
    expect(share(4, 1, 3, 80)).toEqual({ table: 0, gap: 0 });
    const s = share(100, 1, 3, 80);
    expect(s.table + s.gap * 3).toBeLessThanOrEqual(100);
    expect(share(1000, 2, 3, 80)).toEqual({ table: 80, gap: 14 });
  });

  it('widens the column only as far as its grids need', () => {
    expect(columnWidth(500, 1.2, 400, 0, false)).toBeCloseTo(580);
    expect(columnWidth(500, 1.2, 400, 60, false)).toBeCloseTo(520);
    expect(columnWidth(500, 1.1, 300, 100, false)).toBe(500);
    expect(columnWidth(500, 1.5, 0, 0, true)).toBe(625);
  });

  it('scales lengths and keeps their limits', () => {
    expect(scaled('72px', '2')).toBe('calc((72px) * 2)');
    expect(scaled('min( 76px, calc(100cqw / 2))', '2')).toBe(
      'min(calc(76px * 2), calc(100cqw / 2))',
    );
    expect(scaled('20cqw', '2')).toBeNull();
    expect(scaled('calc(40px * var(--z-grow, 1))', '2')).toBeNull();
    expect(scaled('', '2')).toBeNull();
    expect(scaled('calc(68px * 1)', '2', 'calc(68px * 1.37)')).toBeNull();
    expect(scaled('72px', '2', '72px')).toBe('calc((72px) * 2)');
  });
});

describe('grown hands', () => {
  it('grows a short hand and caps it', () => {
    expect(grownWidth(3, 600, 80, 1.25, 'fan')).toBe(100);
    expect(grownWidth(3, 600, 100, 1.4, 'fan')).toBe(112);
    expect(grownWidth(3, 600, 80, 1, 'fan')).toBe(80);
  });

  it('keeps faces showing in a hand that showed them', () => {
    const w = grownWidth(5, 378, 68, 1.4, 'fan');
    expect(w).toBeGreaterThan(80);
    expect((378 - w) / 4).toBeGreaterThanOrEqual(w * 0.86);
  });

  it('keeps crowded hands pressable and never smaller', () => {
    for (const [n, width, w, rows] of [
      [7, 366, 68, 1],
      [13, 366, 68, 2],
      [13, 536, 80, 1],
      [30, 340, 68, 3],
    ]) {
      const big = grownWidth(n, width, w, 1.4, 'fan', rows);
      expect(big).toBeGreaterThanOrEqual(w);
      const c = Math.ceil(n / rows);
      if (big > w) expect((width - big) / (c - 1)).toBeGreaterThanOrEqual(stripFor(width));
    }
  });

  it('keeps the lines of a wrapping row', () => {
    // Four cards of 68 fit one line of 340.
    const w = grownWidth(4, 340, 68, 1.4, 'row');
    expect(w).toBeGreaterThan(68);
    expect(4 * w + 3 * 8).toBeLessThanOrEqual(340);
  });

  it('keeps tiles on a rack side by side in their rows', () => {
    for (const [n, width] of [
      [7, 600],
      [14, 876],
      [14, 374],
      [20, 340],
    ]) {
      const { w, rows } = rackFor(n, width, 58, 4);
      const big = grownWidth(n, width, w, 1.4, 'rack', rows, width, 4);
      expect(big).toBeGreaterThanOrEqual(w);
      const rowOf = rackRows(n, width, w, rows, []);
      const laid = rack(width, big, rowOf);
      expect(laid.w).toBe(big);
      expect(laid.rows).toBe(rows);
    }
    expect(grownWidth(7, 600, 58, 1.4, 'rack')).toBe(81);
  });
});

describe('room', () => {
  it('answers and passes other calls on', () => {
    const call = roomBridge(
      () => 'next',
      () => 640.4,
    );
    expect(readRoom(call(BRIDGE_NAMESPACE, BRIDGE_ROOM, {}))).toBe(640);
    expect(call(BRIDGE_NAMESPACE, 'move', {})).toBe('next');
    expect(readRoom(roomNotice(512))).toBe(512);
  });

  it('tells the shape of the window apart from the height', () => {
    const call = roomBridge(
      () => 'next',
      () => 640,
      () => true,
    );
    const answer = call(BRIDGE_NAMESPACE, BRIDGE_ROOM, {});
    expect([readRoom(answer), readShape(answer)]).toEqual([640, true]);
    expect(readShape(shapeNotice(false))).toBe(false);
    expect(readRoom(shapeNotice(true))).toBe(0);
    expect(readShape(roomNotice(512))).toBe(null);
    expect(readShape({ height: 512 })).toBe(null);
  });

  it('ignores anything else', () => {
    for (const v of [null, undefined, 'other:4', 'room:x', { height: -3 }, { ok: false }])
      expect(readRoom(v)).toBe(0);
    expect(readRoom({ height: 1e9 })).toBe(4000);
  });
});

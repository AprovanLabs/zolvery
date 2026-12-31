import { describe, expect, it } from 'vitest';
import { BRIDGE_NAMESPACE } from './bridge';
import { BRIDGE_TILT, facing, holdOf, readTilt, tiltBridge, tiltNotice, tiltReader } from './tilt';

describe('tilt', () => {
  it('reads which way the screen faces however the device is turned', () => {
    expect(facing(0, 0)).toBeCloseTo(1);
    expect(facing(90, 0)).toBeCloseTo(0);
    expect(facing(0, -90)).toBeCloseTo(0);
    expect(facing(180, 0)).toBeCloseTo(-1);
    expect(facing(180, -60)).toBeCloseTo(-0.5);
  });

  it('tells which way the device is held', () => {
    expect(holdOf(90, 0)).toBe('straight');
    expect(holdOf(0, -85)).toBe('left');
    expect(holdOf(0, 85)).toBe('right');
    expect(holdOf(180, -85)).toBe('right');
    expect(holdOf(5, 5)).toBeNull();
    expect(readTilt(tiltNotice('left'))).toBe('left');
  });

  it('counts each tip once and waits for upright between them', () => {
    const read = tiltReader();
    // Lying on a table before it is picked up.
    expect(read(1, 0)).toBeNull();
    expect(read(0.1, 100)).toBeNull();
    expect(read(-0.5, 200)).toBeNull();
    expect(read(-0.8, 300)).toBe('down');
    expect(read(-0.9, 1000)).toBeNull();
    expect(read(0.9, 1100)).toBeNull();
    expect(read(0, 1200)).toBeNull();
    expect(read(0.8, 1300)).toBe('up');
    expect(read(0, 1400)).toBeNull();
    expect(read(-0.8, 1500)).toBeNull();
  });

  it('carries notices and calls', async () => {
    expect(readTilt(tiltNotice('down'))).toBe('down');
    expect(readTilt(tiltNotice('ready'))).toBe('ready');
    expect(readTilt('tilt:sideways')).toBeNull();
    expect(readTilt('room:300')).toBeNull();
    const asked: string[] = [];
    const call = tiltBridge(
      () => 'next',
      (want) => {
        asked.push(want);
        return 'ask';
      },
    );
    expect(await call(BRIDGE_NAMESPACE, BRIDGE_TILT, { want: 'on' })).toEqual({ tilt: 'ask' });
    await call(BRIDGE_NAMESPACE, BRIDGE_TILT, { want: 'everything' });
    expect(asked).toEqual(['on', 'check']);
    expect(call(BRIDGE_NAMESPACE, 'move', {})).toBe('next');
  });
});

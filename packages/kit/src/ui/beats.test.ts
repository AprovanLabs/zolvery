import { describe, expect, it } from 'vitest';
import { botWait, DEFAULT_SPEED, preferencesOf, runLimit, SPEEDS } from '../runtime/prefer';
import { judgeShifts, shiftOf } from '../view/shift';
import { type Beat, beatFor, beatsOf, enqueueBeats, MOST_BEATS, targetsOf } from './beats';
import { keepHeight } from './steady';

const b = (text: string, o: Partial<Beat> = {}): Beat => ({ text, ...o });
const texts = (q: Beat[]) => q.map((x) => x.text);

describe('computer speed', () => {
  const at = (speed: keyof typeof SPEEDS | null) => ({ speed: () => speed });

  it('is slower by default and keeps the old pace when fast', () => {
    expect(botWait(at(DEFAULT_SPEED))).toBeGreaterThan(1000);
    expect(botWait(at('fast'))).toBe(450);
    expect(botWait(at('fast'), true, 40)).toBe(450);
    expect(botWait(undefined)).toBe(450);
    expect(botWait(20)).toBe(20);
    expect(botWait(() => 0)).toBe(0);
    expect(botWait(at(null))).toBe(0);
  });

  it('hurries secret votes and long runs, never past the fastest pace', () => {
    expect(botWait(at('relaxed'), true)).toBeLessThan(SPEEDS.relaxed.ms);
    expect(botWait(at('relaxed'), false, 12)).toBe(1000);
    expect(botWait(at('relaxed'), false, 100)).toBe(450);
    expect(runLimit(at('relaxed'))).toBe(SPEEDS.relaxed.run);
    expect(runLimit(450)).toBe(3000);
  });

  it('accepts only known speeds', () => {
    expect(preferencesOf({ auto: true, speed: 'brisk' })).toEqual({ auto: true, speed: 'brisk' });
    expect(preferencesOf({ speed: 'toString' })).toEqual({});
  });
});

describe('beats', () => {
  it('reads one beat, several, or none', () => {
    expect(beatsOf(null)).toEqual([]);
    expect(beatsOf(b('a'))).toEqual([b('a')]);
    expect(beatsOf([b('a'), null, false, b('c')])).toHaveLength(2);
    expect(targetsOf(b('a', { at: 0 }))).toEqual([0]);
    expect(targetsOf(b('a'))).toEqual([]);
  });

  it('lets a lone beat give way and keeps runs and big news', () => {
    const one = enqueueBeats([], [b('a')], 0);
    expect(enqueueBeats(one, [b('c')], 1)).toEqual([{ text: 'c', id: 1 }]);
    expect(enqueueBeats(one, [], 1)).toBe(one);
    const big = enqueueBeats([], [b('a', { long: true })], 0);
    expect(texts(enqueueBeats(big, [b('c')], 1))).toEqual(['a', 'c']);
    const many = enqueueBeats(
      [],
      Array.from({ length: 9 }, (_, i) => b(String(i))),
      0,
    );
    expect(many).toHaveLength(MOST_BEATS);
    expect(many.at(-1)?.text).toBe('8');
  });

  it('fits a beat between two moves', () => {
    expect(beatFor(b('a'), 1500)).toBeLessThan(1500);
    expect(beatFor(b('a', { long: true }), 1500)).toBeGreaterThan(1500);
    expect(beatFor(b('a'), 1500, 2)).toBeLessThan(beatFor(b('a'), 1500));
    expect(beatFor(b('a'), 1500, 0, true)).toBeGreaterThan(1500);
  });
});

describe('steady layout', () => {
  it('keeps the tallest height up to a cap', () => {
    expect(keepHeight(80, 40)).toBe(80);
    expect(keepHeight(40, 80)).toBe(80);
    expect(keepHeight(40, 400, 130)).toBe(130);
  });

  it('reports layouts that move on most moves', () => {
    const look = (top: number, height = 50) => [
      { name: 'the header', top: 0, height, grows: true },
      { name: 'the board', top, height: 300 },
    ];
    expect(shiftOf(look(100), look(104))).toBeNull();
    expect(shiftOf(look(100), look(100, 90))).toEqual({ name: 'the header', by: 40 });
    expect(judgeShifts([look(100), look(200), look(200), look(200)])).toBeNull();
    expect(judgeShifts([look(100), look(140), look(100), look(160)])).toContain(
      '3 of 3 moves, the board by up to 60px',
    );
  });
});

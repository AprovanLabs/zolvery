import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SeatInfo } from '../api';
import { SOUND_LIMITS, type Sound, type SoundBatch, type SoundCall } from '../runtime/sound';
import { playSound } from '../ui/sound';
import { receive } from './prefer';
import { audible, listenTo, loop, merge, resultSound, sound, warm } from './sound';

const call = (name: Sound, delay = 0, more: Partial<SoundCall> = {}): SoundCall => ({
  name,
  force: 1,
  pitch: 0,
  delay,
  ...more,
});
const names = (calls: SoundCall[]) => calls.map((c) => c.name);

it('merges sounds asked for together', () => {
  expect(merge([call('tap'), call('place', 0, { force: 0.4 }), call('place', 20)])).toEqual([
    call('place'),
  ]);
  expect(names(merge([call('tap')]))).toEqual(['tap']);
  expect(merge([call('roll'), call('roll', 300)])).toHaveLength(1);
  expect(merge([0, 100, 200, 300, 400].map((d) => call('card', d)))).toHaveLength(4);
  expect(merge([call('note'), call('note', 0, { pitch: 7 })])).toHaveLength(2);
  expect(names(merge([call('good'), call('win', 120)]))).toEqual(['win']);
});

const seat = (n: number, local: boolean): SeatInfo => ({ seat: n, name: '', bot: false, local });
const end = (winners: number[], ...local: boolean[]) =>
  resultSound({ result: { winners }, seats: local.map((l, i) => seat(i, l)) });

it('sounds a result from the side of whoever plays here', () => {
  expect(end([0], true, false)).toBe('win');
  expect(end([1], true, false)).toBe('lose');
  expect(end([0, 2], false, false, true, false)).toBe('win');
  expect(end([1, 3], false, false, true, false)).toBe('lose');
  expect(end([], true, false)).toBe('draw');
  expect(end([0, 1], true, false)).toBe('draw');
  expect(end([0], true, true)).toBe('draw');
  expect(end([0], true)).toBe('win');
  expect(end([], true)).toBe('lose');
  expect(resultSound({ result: { winners: [] }, seats: [seat(0, true)] }, true)).toBe('end');
});

it('sounds a shared result for everyone playing together', () => {
  const seats = [seat(0, true), seat(1, true)];
  expect(resultSound({ result: { winners: [0, 1], coop: 'won' }, seats })).toBe('win');
  expect(resultSound({ result: { winners: [], coop: 'lost' }, seats }, true)).toBe('lose');
  expect(resultSound({ result: { winners: [], coop: 'done' }, seats })).toBe('end');
  expect(resultSound({ result: { winners: [], coop: 'lost', forfeit: 1 }, seats })).toBe('end');
});

let sent: SoundBatch[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  sent = [];
  listenTo((b) => sent.push(b));
});
afterEach(() => {
  receive({ sound: true }, () => {});
  listenTo(null);
  vi.useRealTimers();
});
const wait = (ms = SOUND_LIMITS.gap * 2) => vi.advanceTimersByTimeAsync(ms);

it('sends one call for everything asked at once', async () => {
  playSound('place', { material: 'stone', force: 0.5 });
  playSound('hit', { material: 'wood' });
  playSound('coin', { material: 'glass', pitch: 30 });
  warm(['coin', 'coin', 'wood']);
  await wait();
  expect(sent).toEqual([
    {
      play: [
        call('place', 0, { force: 0.5, material: 'stone' }),
        call('hit'),
        call('coin', 0, { pitch: 12 }),
      ],
      warm: ['coin'],
    },
  ]);
});

it('spaces calls and drops sounds that are too late', async () => {
  let answer = () => {};
  listenTo((b) => {
    sent.push(b);
    return new Promise<void>((r) => {
      answer = r;
    });
  });
  sound('hit');
  await wait(1);
  sound('bump');
  sound('drop', { delay: 600 });
  await wait(400);
  expect(sent).toHaveLength(1);
  answer();
  await wait(5);
  expect(sent).toHaveLength(2);
  expect(names(sent[1].play)).toEqual(['drop']);
  expect(sent[1].play[0].delay).toBeLessThan(250);
});

it('keeps loops going until they stop', async () => {
  const k = {};
  loop(k, 'rolling', 0.5);
  await wait();
  loop(k, 'rolling', 0.5);
  await wait();
  loop(k, 'rolling', 0);
  await wait();
  expect(sent.map((b) => b.loops)).toEqual([[{ name: 'rolling', force: 0.5, pitch: 0 }], []]);
});

it('stays silent when the host turns sound off', async () => {
  receive({ sound: false }, () => {});
  expect(audible()).toBe(false);
  sound('hit');
  await wait();
  expect(sent).toEqual([]);
  receive({ sound: true }, () => {});
  sound('hit');
  await wait();
  expect(sent).toHaveLength(1);
});

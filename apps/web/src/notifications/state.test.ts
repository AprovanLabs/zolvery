import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Table } from 'zolvery/platform';
import { type Alerts, type AlertsState, setHost } from '../app/host';
import { claim, hush, momentsAt, offerAt, quiet } from './offer';
import { look, turn } from './state';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
});
afterEach(() => {
  setHost(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const table = (t: object = {}, o: object = {}) =>
  ({
    id: 't1',
    status: 'playing',
    host: 'a',
    pace: 'unhurried',
    left: [],
    players: [{ id: 'a' }, { id: 'b' }],
    match: { id: 'm1', observation: { me: 0, turn: [1], result: null, ...o } },
    ...t,
  }) as unknown as Table;
const alone = { players: [{ id: 'a' }] };
const over = { result: { winners: [0] } };

it('offers notifications while playing with someone, whoever moves', () => {
  expect(momentsAt(table(), 'a', false)).toEqual(['together']);
  expect(momentsAt(table({}, { turn: [0] }), 'a', false)).toEqual(['together']);
  expect(momentsAt(table(alone), 'a', false)).toEqual([]);
  expect(momentsAt(table(), 'c', false)).toEqual([]);
  expect(momentsAt(table(), null, false)).toEqual([]);
});

it('leaves live games alone until they end', () => {
  expect(momentsAt(table({ pace: undefined }), 'a', false)).toEqual([]);
  expect(momentsAt(table({ pace: undefined, status: 'over' }, over), 'a', false)).toEqual([
    'together',
  ]);
  expect(momentsAt(table({ ...alone, status: 'over' }, over), 'a', false)).toEqual([]);
  expect(momentsAt(table({ ...alone, left: ['Bo'], status: 'over' }, over), 'a', false)).toEqual([
    'together',
  ]);
});

it('offers them after joining a lobby or sending an invite', () => {
  const lobby = { status: 'waiting', match: null, pace: undefined };
  expect(momentsAt(table(lobby), 'b', false)).toEqual(['together']);
  expect(momentsAt(table(lobby), 'a', false)).toEqual([]);
  expect(momentsAt(table({ ...lobby, ...alone }), 'a', true)).toEqual(['invited']);
  const ahead = table({ ...alone, invitation: { players: 2, open: [1] } });
  expect(momentsAt(ahead, 'a', false)).toEqual([]);
  expect(momentsAt(ahead, 'a', true)).toEqual(['invited']);
});

it('asks at one table for each moment, and rests after a refusal', () => {
  vi.useFakeTimers();
  expect(offerAt(['together'], 't1')).toBe('together');
  claim('together', 't1');
  expect(offerAt(['together'], 't1')).toBe('together');
  expect(offerAt(['together'], 't2')).toBeNull();
  expect(offerAt(['together', 'invited'], 't2')).toBe('invited');
  expect(quiet()).toBe(false);
  hush();
  expect(quiet()).toBe(true);
  vi.advanceTimersByTime(31 * 86_400_000);
  expect(quiet()).toBe(false);
  expect(offerAt(['together'], 't2')).toBe('together');
});

it('holds checks back while notifications are being turned on', async () => {
  let finish!: (on: boolean) => void;
  let now: AlertsState = 'off';
  const state = vi.fn(async () => now);
  const alerts: Alerts = {
    known: () => false,
    state,
    enable: () => new Promise((r) => (finish = r)),
    disable: async () => {},
  };
  setHost({ alerts });
  await look('p1');
  expect(state).toHaveBeenCalledWith('p1');
  const going = turn('p1', true);
  const checked = look('p1', true);
  await Promise.resolve();
  expect(state).toHaveBeenCalledTimes(1);
  now = 'on';
  finish(true);
  expect(await going).toBe(true);
  await checked;
  expect(JSON.parse(localStorage.getItem('zolvery.alerts.last')!)).toEqual({
    who: 'p1',
    state: 'on',
  });
});
